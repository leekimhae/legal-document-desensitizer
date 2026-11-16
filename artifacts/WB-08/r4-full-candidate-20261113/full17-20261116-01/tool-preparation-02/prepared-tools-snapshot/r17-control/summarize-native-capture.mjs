// Read-only host-side extraction. Never invokes the guest, app or OCR.
// Preserve protocol stderrBytes separately from ordinary library stderr.log bytes.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const filename = process.argv[2];
assert.ok(filename, 'NATIVE_CAPTURE_JSON_REQUIRED');
const bridge = JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
const report = bridge.output?.[0] ?? bridge;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
assert.match(report.workspaceId, uuid);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function verifyRaw(raw) {
  assert.equal(typeof raw?.path, 'string', 'RAW_PATH_REQUIRED');
  const bytes = Buffer.from(raw.base64, 'base64');
  assert.equal(bytes.length, raw.bytes, 'RAW_LENGTH_MISMATCH');
  assert.equal(sha(bytes), raw.sha256, 'RAW_SHA_MISMATCH');
  return { path: raw.path, bytes: raw.bytes, sha256: raw.sha256, stable: raw.stable };
}
const jobs = (report.sources ?? []).map(source => {
  assert.match(source.jobId, uuid);
  const raw = verifyRaw(source);
  const records = Buffer.from(source.base64, 'base64').toString('utf8').trim().split(/\r?\n/)
    .filter(Boolean).map(line => JSON.parse(line));
  assert.deepEqual(records, source.records, 'TRACE_RECORDS_DIFFER_FROM_RAW');
  assert.ok(records.every(row => row.workspaceId === report.workspaceId && row.jobId === source.jobId));
  const started = records.filter(row => row.source === 'main' && row.phase === 'started' && row.pid !== null);
  const exited = records.filter(row => row.source === 'main' && row.phase === 'exited');
  const streams = (report.streamLogs ?? []).filter(item => item.engine === 'mineru' && item.jobId === source.jobId)
    .map(item => ({ kind: item.kind, binding: item.binding, raw: verifyRaw(item.raw) }));
  return { jobId: source.jobId, trace: raw, lastPhase: records.at(-1)?.phase ?? null,
    snapshotState: exited.length ? 'EXIT_RECORDED' : 'TERMINAL_NOT_YET_CAPTURED',
    started: started.map(row => ({ pid: row.pid, elapsedMs: row.elapsedMs, terminalState: row.terminalState })),
    exited: exited.map(row => ({ pid: row.pid, exitCode: row.exitCode,
      protocolStderrBytes: row.stderrBytes, terminalState: row.terminalState, elapsedMs: row.elapsedMs })),
    libraryStreams: streams,
    rawLibraryStderrFileBytes: streams.filter(item => item.kind === 'stderr').map(item => item.raw.bytes),
    missingStreams: (report.missingStreams ?? []).filter(item => item.engine === 'mineru' && item.jobId === source.jobId),
    lifecycleComplete: started.length > 0 && exited.length > 0
      && exited.every(row => Number.isInteger(row.exitCode) && Number.isInteger(row.stderrBytes)
        && ['none', 'result', 'error'].includes(row.terminalState)),
  };
});
console.log(JSON.stringify({ workspaceId: report.workspaceId, capturedUtc: report.utc,
  sources: jobs, captureErrors: report.errors ?? [], dumpMetadata: report.dumps ?? [],
  limits: ['Terminal missing from an in-flight snapshot is not a business failure.',
    'protocolStderrBytes counts WorkerError pipe bytes; rawLibraryStderrFileBytes counts ordinary stderr.log bytes.',
    'No raw text, raw streams, secrets, VM commands or reruns are emitted by this summarizer.'] }, null, 2));
