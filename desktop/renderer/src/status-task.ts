import type { ErrorCode, StatusResponse } from '../../shared/ipc-contract.ts';

export type TaskPhase = 'idle' | 'running' | 'succeeded' | 'cancelled' | 'timed-out' | 'failed';
export interface TaskSnapshot { readonly phase: TaskPhase; readonly errorCode: ErrorCode | null }
type RequestStatus = (options: { signal: AbortSignal }) => Promise<StatusResponse>;

/** Owns only the desktop status check, never a material-processing job. */
export function createStatusTask(request: RequestStatus) {
  let snapshot: TaskSnapshot = { phase: 'idle', errorCode: null };
  let generation = 0;
  let controller: AbortController | undefined;
  const listeners = new Set<() => void>();
  function update(phase: TaskPhase, errorCode: ErrorCode | null = null) {
    snapshot = { phase, errorCode };
    for (const listener of listeners) listener();
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async start(): Promise<void> {
      if (snapshot.phase === 'running') return;
      const ownGeneration = ++generation;
      const ownController = new AbortController();
      controller = ownController;
      update('running');
      try {
        const response = await request({ signal: ownController.signal });
        if (ownGeneration !== generation) return;
        if (response.ok) update('succeeded');
        else {
          const code = response.error.code;
          update(code === 'CANCELLED' ? 'cancelled' : code === 'TIMEOUT' ? 'timed-out' : 'failed', code);
        }
      } catch {
        if (ownGeneration === generation) update('failed', 'TRANSPORT_ERROR');
      } finally {
        if (ownGeneration === generation) controller = undefined;
      }
    },
    cancel() {
      if (snapshot.phase !== 'running') return;
      generation++;
      controller?.abort();
      controller = undefined;
      update('cancelled', 'CANCELLED');
    },
    dispose() {
      generation++;
      controller?.abort();
      controller = undefined;
      listeners.clear();
      snapshot = { phase: 'idle', errorCode: null };
    },
  };
}
