import { closeSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { errorCodeSchema } from '../../shared/ipc-contract.ts';
import { openPrivateDiagnosticLog } from './mineru-diagnostics.ts';

const phases = ['prepare', 'prepared', 'grant-applied', 'started', 'worker-terminal', 'exited', 'cleaned'] as const;
export type MarkitdownPhase = typeof phases[number];
export type MarkitdownObserver = (phase: MarkitdownPhase, event: 'reached' | 'expired', code?: string) => void;

// Outside the case/workspaces tree. Only the filename carries the opaque job ID.
export function createMarkitdownTrace(internalRoot: string, jobId: string) {
  let fd: number | undefined;
  try {
    if (isAbsolute(internalRoot)) fd = openPrivateDiagnosticLog(join(dirname(internalRoot), 'markitdown-diagnostics'), jobId);
  } catch { /* Diagnostics never authorize or interrupt processing. */ }
  const start = performance.now();
  let lastPhase: MarkitdownPhase = 'prepare', firstExpiredPhase: MarkitdownPhase | null = null;
  const reached = new Set<MarkitdownPhase>();
  const close = () => {
    if (fd === undefined) return;
    try { closeSync(fd); } catch { /* Best effort. */ }
    fd = undefined;
  };
  function write(phase: MarkitdownPhase, event: 'reached' | 'expired' | 'final', rawCode?: string) {
    if (fd === undefined) return;
    const safe = errorCodeSchema.safeParse(rawCode);
    const code = rawCode === undefined ? null : safe.success ? safe.data : 'UNKNOWN_CODE';
    const elapsedMs = Math.max(0, Math.floor(performance.now() - start));
    try { writeFileSync(fd, JSON.stringify({ phase, event, elapsedMs, firstExpiredPhase, code }) + '\n'); }
    catch { close(); }
  }
  const note: MarkitdownObserver = (phase, event, code) => {
    if (!phases.includes(phase)) return;
    if (event === 'expired') {
      if (firstExpiredPhase !== null) return;
      firstExpiredPhase = phase;
    } else if (event === 'reached' && !reached.has(phase)) {
      reached.add(phase);
      lastPhase = phase;
    } else return;
    write(phase, event, code);
  };
  note('prepare', 'reached');
  return { note, finish(code?: string) { try { write(lastPhase, 'final', code); } finally { close(); } } };
}
