// Diagnostic observer only. No request, response, secret, deadline or hook is changed.
import { appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const { NativeHostTransport } = await import(pathToFileURL(join(repo, 'desktop/electron/sidecar/host-transport.ts')).href);
const { readCaseFailureDiagnostics, readCaseFailureDiagnosticsDropped } = await import(pathToFileURL(join(repo, 'desktop/electron/case/case-controller.ts')).href);
const { sidecarRequestSchema } = await import(pathToFileURL(join(repo, 'desktop/shared/sidecar-contract.ts')).href);
const output = join(here, `host-lifecycle-${process.pid}.jsonl`);
const instances = new WeakMap();
let nextInstance = 0;
let lastDiagnosticSeq = 0;
let lastDropped = -1;
const jobs = new Map();
const token = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,100}$/.test(value) ? value : undefined;
function identity(host) {
  if (!instances.has(host)) instances.set(host, { instance: ++nextInstance });
  return instances.get(host);
}
function record(kind, data = {}) {
  try { appendFileSync(output, JSON.stringify({ utc: new Date().toISOString(), monotonicMs: performance.now(), pid: process.pid, kind, ...data }) + '\n'); }
  catch { /* Observation must never affect the original transport. */ }
}
function diagnostics() {
  try {
    const rows = readCaseFailureDiagnostics();
    for (const row of rows) if (row.seq > lastDiagnosticSeq) {
      record('controller-diagnostic', { seq: row.seq, requestId: token(row.requestId), workspaceId: token(row.workspaceId),
        action: token(row.action), diagnosticKind: row.kind, name: token(row.name), code: token(row.code),
        path: token(row.path), callsite: row.at === 'ok' || /^[-a-zA-Z0-9_.]+:\d+:\d+$/.test(row.at) ? row.at : undefined });
      lastDiagnosticSeq = row.seq;
    }
    const dropped = readCaseFailureDiagnosticsDropped();
    if (dropped !== lastDropped) { record('controller-diagnostic-bound', { lastSeq: lastDiagnosticSeq, dropped }); lastDropped = dropped; }
  } catch { /* No data or errors from the observer escape into the product. */ }
}
const originalParse = sidecarRequestSchema.parse;
sidecarRequestSchema.parse = function (...args) {
  const result = originalParse.apply(this, args);
  try {
    jobs.set(result.jobId, { jobId: result.jobId, method: token(result.method), timeoutMs: result.timeoutMs });
    if (jobs.size > 128) jobs.delete(jobs.keys().next().value);
  } catch { /* Original validation and returned object are unchanged. */ }
  return result;
};
for (const method of ['send', 'close', 'terminate']) {
  const original = NativeHostTransport.prototype[method];
  NativeHostTransport.prototype[method] = function (...args) {
    try {
      const id = identity(this);
      if (method === 'send') {
        const message = args[0];
        if (message && typeof message === 'object') {
          if (token(message.jobId)) { id.jobId = message.jobId; Object.assign(id, jobs.get(message.jobId)); }
          if (token(message.method)) id.method = message.method;
          if (Number.isFinite(message.timeoutMs)) id.timeoutMs = message.timeoutMs;
          record('send', { ...id, type: token(message.type), cancelReason: token(message.reason) });
        }
      } else record(method, id);
    } catch { /* Observer exceptions never replace the original operation. */ }
    return original.apply(this, args);
  };
}
const originalEmit = NativeHostTransport.prototype.emit;
NativeHostTransport.prototype.emit = function (event, ...args) {
  try {
    const id = identity(this);
    if (event === 'message') {
    const message = args[0];
    if (message && typeof message === 'object') {
      const metadata = { ...id, type: token(message.type), event: token(message.event) };
      for (const key of ['exitCode', 'stderrBytes', 'jobs', 'percent']) if (Number.isFinite(message[key])) metadata[key] = message[key];
      if (Number.isFinite(message.pid)) metadata.workerPid = message.pid;
      if (typeof message.treeReaped === 'boolean') metadata.treeReaped = message.treeReaped;
      if (typeof message.runtimeAclRemoved === 'boolean') metadata.runtimeAclRemoved = message.runtimeAclRemoved;
      if (typeof message.profileDeleted === 'boolean') metadata.profileDeleted = message.profileDeleted;
      if (token(message.stage)) metadata.stage = message.stage;
      if (token(message.code)) metadata.code = message.code;
      if (token(message.error?.code)) metadata.errorCode = message.error.code;
      record('receive', metadata);
    }
    } else if (event === 'close') record('host-close', { ...id, exitCode: typeof args[0] === 'number' ? args[0] : null });
    else if (event === 'fault') record('host-fault', id);
  } catch { /* Original emit and its listeners keep their original behavior. */ }
  return originalEmit.call(this, event, ...args);
};
let lastTick = performance.now();
const timer = setInterval(() => {
  const now = performance.now();
  if (now - lastTick > 3000) record('event-loop-delay', { intervalMs: now - lastTick });
  lastTick = now;
  diagnostics();
}, 1000);
timer.unref();
process.on('exit', () => { diagnostics(); record('observer-exit'); });
record('observer-start', { scope: 'metadata-only-original-v1-test-diagnostic' });
