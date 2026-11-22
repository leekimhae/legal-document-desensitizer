import { untilRecoveryAbort } from './recovery.ts';
import { SidecarError } from './supervisor.ts';
import { isParsingSession } from '../workspace/parsing-session.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';

// Siblings share the trusted session object. Release at worker start so Python
// conversions can overlap. Before start, keep the turn until cleanup is proven.
const sessions = new WeakMap<WorkspaceStore, MarkitdownPrepareGate>();

export function markitdownPrepareBudget(requestMs: number): number {
  return Math.min(180_000, requestMs);
}

export class MarkitdownPrepareGate {
  private holder?: Promise<void>;
  private isolated = false;

  async acquire(signal: AbortSignal): Promise<(safe: boolean) => void> {
    while (this.holder) {
      const holder = this.holder;
      await untilRecoveryAbort(signal, () => holder);
    }
    signal.throwIfAborted();
    if (this.isolated) throw new SidecarError('ISOLATION_REQUIRED');
    let wake!: () => void;
    const holder = new Promise<void>(resolve => { wake = resolve; });
    this.holder = holder;
    return safe => {
      if (this.holder !== holder) return;
      this.isolated = !safe;
      this.holder = undefined;
      wake();
    };
  }
}

export function batchPrepareGate(store: WorkspaceStore): MarkitdownPrepareGate | undefined {
  if (!isParsingSession(store)) return;
  let gate = sessions.get(store);
  if (!gate) {
    gate = new MarkitdownPrepareGate();
    sessions.set(store, gate);
  }
  return gate;
}
