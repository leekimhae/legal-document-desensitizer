import fs from 'node:fs';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { ERROR_MESSAGES, uuidSchema } from '../../shared/ipc-contract.ts';

const phases = ['main-start', 'main-scan-input', 'main-grant', 'main-bind-output', 'prepare-sent', 'native-intent', 'native-runtime', 'native-runtime-acl', 'prepared', 'grant-applied', 'run-sent', 'started', 'worker-job-check', 'worker-runtime', 'worker-network-denial', 'worker-model-load', 'worker-progress', 'native-failure', 'exited', 'revoke', 'native-cleanup', 'cleaned', 'host-close', 'fault', 'abort', 'final'] as const;
const outcomes = ['started', 'passed', 'failed', 'observed'] as const;
const hostCodes = ['UNKNOWN_CODE', 'HOST_NATIVE', 'HOST_INTEGRITY', 'HOST_PROTOCOL', 'HOST_PATH', 'HOST_PATH_OPEN', 'HOST_PATH_LINK', 'HOST_PATH_ID', 'HOST_COLLISION', 'HOST_BUSY', 'HOST_STATE', 'HOST_PROFILE', 'HOST_PROFILE_PATH', 'HOST_RUNTIME', 'HOST_CLEANUP', 'HOST_IO', 'HOST_PIPE', 'HOST_REAP', 'HOST_WORKER_EXIT'] as const;
type DiagnosticCode = keyof typeof ERROR_MESSAGES | typeof hostCodes[number];
const codes: [DiagnosticCode, ...DiagnosticCode[]] = [hostCodes[0], ...(Object.keys(ERROR_MESSAGES) as (keyof typeof ERROR_MESSAGES)[]), ...hostCodes.slice(1)];
const codeSchema = z.enum(codes).nullable();
const osNumber = z.number().int().min(-2147483648).max(2147483647).nullable();
export const mineruDiagnosticPayloadSchema = z.strictObject({
  phase: z.enum(phases), outcome: z.enum(outcomes),
  elapsedMs: z.number().int().min(0).max(900000), code: codeSchema,
  osError: osNumber, errno: osNumber, winerror: osNumber,
  count: z.number().int().min(0).max(1000000).nullable(),
  pid: z.number().int().min(1).max(4294967295).nullable().default(null),
  exitCode: osNumber.default(null),
  stderrBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().default(null),
  terminalState: z.enum(['none', 'result', 'error']).nullable().default(null),
});
export type MineruDiagnosticPayload = z.infer<typeof mineruDiagnosticPayloadSchema>;
export type MineruDiagnosticSource = 'main' | 'native' | 'worker';
export function parseMineruDiagnosticPayload(value: unknown): MineruDiagnosticPayload {
  return mineruDiagnosticPayloadSchema.parse(value);
}
export function diagnosticPayload(
  phase: MineruDiagnosticPayload['phase'], outcome: MineruDiagnosticPayload['outcome'],
  fields: Partial<Omit<MineruDiagnosticPayload, 'phase' | 'outcome'>> = {},
): MineruDiagnosticPayload {
  return parseMineruDiagnosticPayload({ elapsedMs: 0, code: null, osError: null, errno: null, winerror: null, count: null, ...fields, phase, outcome });
}

const MAX_RECORDS = 256, MAX_BYTES = 128 * 1024;
// Reserve one real start/exit, the first failure, truncation marker and final outcome.
const RESERVED_BYTES = 4096;

/** Reject known redirects at every component, including ancestors of the trusted store root. */
function directoryChain(path: string, create = false): void {
  const absolute = resolve(path), root = parse(absolute).root;
  let cursor = root;
  const segments = absolute.slice(root.length).split(/[\\/]/).filter(Boolean);
  for (const segment of ['', ...segments]) {
    if (segment) cursor = join(cursor, segment);
    let info;
    try { info = fs.lstatSync(cursor); }
    catch (error) {
      if (!create || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      try { fs.mkdirSync(cursor); }
      catch (mkdirError) { if ((mkdirError as NodeJS.ErrnoException).code !== 'EEXIST') throw mkdirError; }
      info = fs.lstatSync(cursor);
    }
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('DIAGNOSTIC_PATH');
  }
}

/** Main generates the filename. Pin all subsequent writes to this exclusive fd. */
export function openPrivateDiagnosticLog(directory: string, jobId: string): number {
  if (!isAbsolute(directory)) throw new Error('DIAGNOSTIC_PATH');
  uuidSchema.parse(jobId);
  directoryChain(directory, true);
  return fs.openSync(join(directory, `${jobId}.jsonl`), 'wx', 0o600);
}

/** A synchronous private observer. No exception or unvalidated value crosses this API. */
export function createMineruDiagnosticTrace(options: {
  internalRoot: string; workspaceId: string; jobId: string; now?: () => number;
}) {
  let fd: number | undefined, directory = '', workspaceId = '', jobId = '', start = 0, lastElapsed = 0;
  let recordCount = 0, byteCount = 0, truncated = false, writeFailed = false, rejected = 0, finished = false, firstFailureRecorded = false;
  const retainedLifecycle = new Set<MineruDiagnosticPayload['phase']>();
  const now = options.now ?? (() => performance.now());
  const close = () => {
    if (fd === undefined) return;
    const closing = fd; fd = undefined;
    try { fs.closeSync(closing); } catch { writeFailed = true; }
  };
  const failed = () => { writeFailed = true; close(); };
  try {
    workspaceId = uuidSchema.parse(options.workspaceId); jobId = uuidSchema.parse(options.jobId);
    if (!isAbsolute(options.internalRoot)) throw new Error('DIAGNOSTIC_PATH');
    directoryChain(options.internalRoot);
    directory = join(options.internalRoot, '.mineru-diagnostics', workspaceId);
    fd = openPrivateDiagnosticLog(directory, jobId);
    start = now();
    if (!Number.isFinite(start)) throw new Error('DIAGNOSTIC_CLOCK');
  } catch { failed(); }

  const append = (source: MineruDiagnosticSource, payload: MineruDiagnosticPayload, event: 'diagnostic' | 'truncated' | 'final', retainFailure = false, retainLifecycle = false) => {
    if (writeFailed || fd === undefined) return;
    try {
      directoryChain(directory);
      const tick = now();
      if (!Number.isFinite(tick)) throw new Error('DIAGNOSTIC_CLOCK');
      lastElapsed = Math.max(lastElapsed, Math.min(900000, Math.max(0, Math.floor(tick - start))));
      const { elapsedMs: sourceElapsedMs, ...safePayload } = payload;
      const line = Buffer.from(JSON.stringify({ diagnosticId: 'WB08-OCR-DIAG-20261109', version: 1,
        workspaceId, jobId, seq: recordCount + 1,
        event, source, elapsedMs: lastElapsed, sourceElapsedMs, ...safePayload,
        truncated, writeFailed, rejected }) + '\n', 'utf8');
      const reservedRecords = (firstFailureRecorded ? 2 : 3) + (2 - retainedLifecycle.size);
      if (event === 'diagnostic' && !retainFailure && !retainLifecycle && (recordCount >= MAX_RECORDS - reservedRecords || byteCount + line.length > MAX_BYTES - RESERVED_BYTES)) {
        if (!truncated) {
          truncated = true;
          append('main', diagnosticPayload('fault', 'observed', { code: 'RESOURCE_LIMIT' }), 'truncated');
        }
        return;
      }
      if (recordCount >= MAX_RECORDS || byteCount + line.length > MAX_BYTES) { truncated = true; return; }
      let offset = 0;
      while (offset < line.length) {
        const written = fs.writeSync(fd, line, offset, line.length - offset);
        if (written <= 0) throw new Error('DIAGNOSTIC_WRITE');
        offset += written; byteCount += written;
      }
      recordCount++;
      fs.fsyncSync(fd);
      if (retainFailure) firstFailureRecorded = true;
      if (retainLifecycle) retainedLifecycle.add(payload.phase);
    } catch { failed(); }
  };
  return Object.freeze({
    note(source: MineruDiagnosticSource, value: unknown): void {
      if (finished || writeFailed) return;
      try {
        if (source !== 'main' && source !== 'native' && source !== 'worker') throw new Error('DIAGNOSTIC_SOURCE');
        const payload = parseMineruDiagnosticPayload(value);
        const retainFailure = payload.outcome === 'failed' && !firstFailureRecorded;
        const retainLifecycle = source === 'main' && payload.pid !== null &&
          (payload.phase === 'started' || payload.phase === 'exited' && payload.exitCode !== null && payload.stderrBytes !== null) &&
          !retainedLifecycle.has(payload.phase);
        if (truncated && !retainFailure && !retainLifecycle) return;
        append(source, payload, 'diagnostic', retainFailure, retainLifecycle);
      } catch { rejected = Math.min(1000000, rejected + 1); }
    },
    finish(outcome: MineruDiagnosticPayload['outcome'], code: unknown = null): void {
      if (finished) return;
      finished = true;
      try {
        const safeCode = codeSchema.safeParse(code);
        append('main', diagnosticPayload('final', outcome, { code: safeCode.success ? safeCode.data : 'UNKNOWN_CODE' }), 'final');
      } catch { rejected = Math.min(1000000, rejected + 1); }
      finally { close(); }
    },
    stats() { return Object.freeze({ records: recordCount, bytes: byteCount, truncated, writeFailed, rejected, finished }); },
  });
}
