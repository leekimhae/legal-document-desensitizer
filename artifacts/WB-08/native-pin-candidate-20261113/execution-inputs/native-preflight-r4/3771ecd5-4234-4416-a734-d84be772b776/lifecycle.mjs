import { TextDecoder } from 'node:util';
import { exactKeys, UUID } from './policy.mjs';

const MAX_FRAME = 1_048_576;
// Fixed R2 1eb769746b6c912c5fffdbf18dc20f22035c0c38 production contract:
// host-transport.ts, mineru-diagnostics.ts, ipc-contract.ts and strict-json.ts.
// Keep this standalone five-file QA tool independent of drifting Main sources.
const DIAGNOSTIC_PHASES = new Set(['main-start', 'main-grant', 'main-bind-output', 'prepare-sent',
  'native-intent', 'native-runtime', 'native-runtime-acl', 'prepared', 'grant-applied', 'run-sent',
  'started', 'worker-job-check', 'worker-runtime', 'worker-network-denial', 'worker-model-load',
  'worker-progress', 'native-failure', 'exited', 'revoke', 'native-cleanup', 'cleaned', 'host-close', 'fault', 'abort', 'final']);
const DIAGNOSTIC_OUTCOMES = new Set(['started', 'passed', 'failed', 'observed']);
const DIAGNOSTIC_CODES = new Set(['INVALID_REQUEST', 'UNSUPPORTED_VERSION', 'UNKNOWN_METHOD', 'FORBIDDEN',
  'INVALID_RESPONSE', 'INTERNAL_ERROR', 'CANCELLED', 'TIMEOUT', 'DUPLICATE_REQUEST', 'RESOURCE_LIMIT',
  'TRANSPORT_ERROR', 'PROTOCOL_ERROR', 'RUNTIME_INTEGRITY', 'MODEL_LOAD_FAILED', 'ISOLATION_REQUIRED',
  'MEMORY_LIMIT', 'PDF_ENCRYPTED', 'INVALID_PDF', 'DOCUMENT_LIMIT_EXCEEDED', 'MARKITDOWN_RUNTIME_INTEGRITY',
  'UNKNOWN_CODE', 'HOST_NATIVE', 'HOST_INTEGRITY', 'HOST_PROTOCOL', 'HOST_PATH', 'HOST_PATH_OPEN',
  'HOST_PATH_LINK', 'HOST_PATH_ID', 'HOST_COLLISION', 'HOST_BUSY', 'HOST_STATE', 'HOST_PROFILE',
  'HOST_PROFILE_PATH', 'HOST_RUNTIME', 'HOST_CLEANUP', 'HOST_IO', 'HOST_PIPE', 'HOST_REAP', 'HOST_WORKER_EXIT']);
function strictJson(text) {
  const stack = [];
  for (let index = 0; index < text.length; index++) {
    const ch = text[index];
    if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? new Set() : null);
      if (stack.length > 32) throw Error('PROTOCOL_ERROR');
    } else if (ch === '}' || ch === ']') stack.pop();
    else if (ch === '"') {
      const start = index++;
      while (index < text.length && text[index] !== '"') { if (text[index] === '\\') index++; index++; }
      let next = index + 1;
      while (/\s/u.test(text[next] ?? 'x')) next++;
      if (text[next] === ':') {
        const key = JSON.parse(text.slice(start, index + 1)), keys = stack.at(-1);
        if (!keys || keys.has(key)) throw Error('PROTOCOL_ERROR');
        keys.add(key);
      }
    }
  }
  return JSON.parse(text);
}
function diagnosticShape(value) {
  exactKeys(value, ['protocolVersion', 'type', 'event', 'jobId', 'diagnosticSequence', 'source', 'diagnostic']);
  if (!['native', 'worker'].includes(value.source) || !Number.isInteger(value.diagnosticSequence) ||
    value.diagnosticSequence < 1 || value.diagnosticSequence > 128) throw Error('PROTOCOL_ERROR');
  const data = value.diagnostic;
  exactKeys(data, ['phase', 'outcome', 'elapsedMs', 'code', 'osError', 'errno', 'winerror', 'count']);
  const integer = (number, min, max) => Number.isInteger(number) && number >= min && number <= max;
  if (!DIAGNOSTIC_PHASES.has(data.phase) || !DIAGNOSTIC_OUTCOMES.has(data.outcome) ||
    !integer(data.elapsedMs, 0, 900000) || (data.code !== null && !DIAGNOSTIC_CODES.has(data.code)) ||
    ['osError', 'errno', 'winerror'].some(key => data[key] !== null && !integer(data[key], -2147483648, 2147483647)) ||
    (data.count !== null && !integer(data.count, 0, 1000000))) throw Error('PROTOCOL_ERROR');
}
const CONTROL_KEYS = { 'host.prepare': ['protocolVersion', 'type', 'jobId', 'installRoot', 'recoveryRoot'],
  'host.run': ['protocolVersion', 'type', 'jobId'], 'host.terminate': ['protocolVersion', 'type', 'jobId'], 'host.cleanup': ['protocolVersion', 'type', 'jobId'] };
export function encodeControl(value) {
  if (!CONTROL_KEYS[value?.type]) throw Error('CONTROL_NOT_ALLOWED');
  exactKeys(value, CONTROL_KEYS[value.type]);
  if (value.protocolVersion !== 1 || !UUID.test(value.jobId)) throw Error('CONTROL_IDENTITY');
  if (value.type === 'host.prepare' && (!value.installRoot || !value.recoveryRoot)) throw Error('CONTROL_ROOTS');
  const body = Buffer.from(JSON.stringify(value), 'utf8'), header = Buffer.alloc(4);
  header.writeUInt32BE(body.length); return Buffer.concat([header, body]);
}
export class HostFrameDecoder {
  pending = Buffer.alloc(0);
  closed = false;
  push(chunk) {
    if (this.closed) throw Error('PROTOCOL_ERROR');
    this.pending = Buffer.concat([this.pending, chunk]); const values = [];
    while (this.pending.length >= 4) {
      const bytes = this.pending.readUInt32BE(0);
      if (bytes < 1 || bytes > MAX_FRAME) throw Error('PROTOCOL_ERROR');
      if (this.pending.length < bytes + 4) break;
      const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(this.pending.subarray(4, bytes + 4));
      values.push(strictJson(raw)); this.pending = this.pending.subarray(bytes + 4);
    }
    if (this.pending.length > MAX_FRAME + 4) throw Error('PROTOCOL_ERROR');
    return values;
  }
  end() { if (this.closed || this.pending.length) throw Error('PROTOCOL_ERROR'); this.closed = true; }
}
function eventShape(value, jobId) {
  if (value?.protocolVersion !== 1 || value.type !== 'host') throw Error('PROTOCOL_ERROR');
  if (value.event === 'failed') {
    exactKeys(value, ['protocolVersion', 'type', 'event', 'code']);
    if (!/^[A-Z_]{1,64}$/u.test(value.code)) throw Error('PROTOCOL_ERROR');
    return;
  }
  if (value.event === 'diagnostic') {
    if (value.jobId !== jobId) throw Error('PROTOCOL_ERROR');
    diagnosticShape(value); return;
  }
  const fields = { prepared: ['sid'], started: ['pid'], exited: ['exitCode', 'stderrBytes', 'treeReaped'], cleaned: ['runtimeAclRemoved', 'profileDeleted'] };
  if (!fields[value.event] || value.jobId !== jobId) throw Error('PROTOCOL_ERROR');
  exactKeys(value, ['protocolVersion', 'type', 'event', 'jobId', ...fields[value.event]]);
  if (value.event === 'prepared' && !/^S-1-15-2(?:-\d+){7}$/u.test(value.sid)) throw Error('PROTOCOL_ERROR');
  if (value.event === 'started' && (!Number.isSafeInteger(value.pid) || value.pid <= 0)) throw Error('PROTOCOL_ERROR');
  if (value.event === 'exited' && (!Number.isInteger(value.exitCode) || !Number.isSafeInteger(value.stderrBytes) || value.stderrBytes < 0 || value.treeReaped !== true)) throw Error('PROTOCOL_ERROR');
  if (value.event === 'cleaned' && (value.runtimeAclRemoved !== true || value.profileDeleted !== true)) throw Error('PROTOCOL_ERROR');
}
export async function runNativeLifecycle({ child, jobId, installRoot, recoveryRoot, deadlines, onRecord = () => {} }) {
  const outcome = { passed: false, code: null, hostPid: child.pid ?? null, hostExitCode: null, hostSignal: null,
    forcedTermination: false, controls: [], events: [], diagnostics: [], lifecycle: [], cleanupConfirmed: false, naturalHostExit: false };
  if (!UUID.test(jobId)) throw Error('JOB_ID');
  for (const key of ['prepareMs', 'runMs', 'terminateMs', 'cleanupMs', 'exitMs']) {
    if (!Number.isSafeInteger(deadlines?.[key]) || deadlines[key] < 1) throw Error('DEADLINES_REQUIRED');
  }
  const started = performance.now(), decoder = new HostFrameDecoder();
  const diagnosticSequences = { native: 0, worker: 0 };
  let stage = 'prepare', timer, killTimer, settled = false, failure = null, closed = false, outputBytes = 0;
  return await new Promise(resolve => {
    const record = (kind, data = {}) => {
      const row = { utc: new Date().toISOString(), elapsedMs: Math.round(performance.now() - started), kind, stage, ...data };
      outcome.lifecycle.push(row);
      try { onRecord(row); } catch { fail('EVIDENCE_WRITE_FAILED'); }
    };
    const finish = () => {
      if (settled) return; settled = true; clearTimeout(timer); clearTimeout(killTimer);
      const observed = name => outcome.events.find(event => event.event === name);
      const prepared = observed('prepared'), worker = observed('started'), exited = observed('exited'), cleaned = observed('cleaned');
      outcome.nativeFacts = {
        profileSid: prepared?.sid ?? null, workerPid: worker?.pid ?? null,
        jobCreationAndLimitsAcceptedByPinnedHost: worker ? true : null,
        zeroCapabilityAppContainerCreateProcessAcceptedByPinnedHost: worker ? true : null,
        assignProcessToJobAcceptedByPinnedHost: worker ? true : null,
        treeReapedReported: exited?.treeReaped ?? null,
        runtimeAclRemovedReported: cleaned?.runtimeAclRemoved ?? null,
        profileDeletedReported: cleaned?.profileDeleted ?? null,
        independentWorkerTokenQuery: false, networkDenialTested: false, modelLoadRequested: false, ocrRequested: false,
      };
      outcome.code = failure ?? 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY';
      outcome.passed = !failure && closed && stage === 'exit' && outcome.cleanupConfirmed && outcome.naturalHostExit;
      if (!outcome.passed && !failure) outcome.code = 'HOST_CLOSED_EARLY';
      resolve(outcome);
    };
    const fail = code => {
      if (settled || failure) return; failure = code; clearTimeout(timer);
      outcome.forcedTermination = !closed;
      if (!closed) {
        // Only the process supplied by this caller is terminated. No PID/name sweep.
        try { child.stdin.destroy(); child.kill(); } catch { /* close evidence remains required */ }
        killTimer = setTimeout(finish, 5_000);
      } else finish();
    };
    const arm = next => { stage = next; clearTimeout(timer); timer = setTimeout(() => fail('DEADLINE_' + stage), deadlines[stage + 'Ms']); };
    const send = type => {
      if (failure || settled) return;
      const value = { protocolVersion: 1, type, jobId, ...(type === 'host.prepare' ? { installRoot, recoveryRoot } : {}) };
      const frame = encodeControl(value); outcome.controls.push(value); record('control', { value, wireBase64: frame.toString('base64') });
      if (!failure) try { child.stdin.write(frame, error => { if (error) fail('HOST_PIPE_ERROR'); }); } catch { fail('HOST_PIPE_ERROR'); }
    };
    child.on('error', () => fail('HOST_SPAWN_ERROR'));
    child.stdin.on('error', () => fail('HOST_PIPE_ERROR'));
    const rawOutput = (kind, chunk) => {
      outputBytes += chunk.length;
      if (outputBytes > 4 * MAX_FRAME) { fail('HOST_OUTPUT_LIMIT'); return false; }
      record(kind, { bytes: chunk.length, wireBase64: chunk.toString('base64') }); return true;
    };
    child.stderr.on('data', chunk => { if (!settled) rawOutput('stderr', chunk); fail('HOST_STDERR'); });
    child.stdout.on('data', chunk => {
      if (settled || !rawOutput('stdout-chunk', chunk) || failure) return;
      try {
        for (const event of decoder.push(chunk)) {
          eventShape(event, jobId);
          if (event.event === 'diagnostic') {
            if (event.diagnosticSequence !== diagnosticSequences[event.source] + 1) throw Error('PROTOCOL_ERROR');
            diagnosticSequences[event.source] = event.diagnosticSequence;
            outcome.diagnostics.push(event); record('diagnostic', { value: event });
            if (failure) return;
            // Production supervisor observes diagnostics without changing state,
            // sending controls or rearming a phase deadline (including 'failed').
            continue;
          }
          outcome.events.push(event); record('event', { value: event });
          if (failure) return;
          if (event.event === 'failed') { fail('HOST_FAILED_' + event.code); return; }
          const expected = { prepare: 'prepared', run: 'started', terminate: 'exited', cleanup: 'cleaned' }[stage];
          if (event.event !== expected) throw Error('PROTOCOL_ERROR');
          // This no-request worker should wait on stdin. Production terminate
          // uses exit 125; an earlier Python bootstrap failure must not pass.
          if (stage === 'terminate' && event.exitCode !== 125) { fail('WORKER_EXIT_UNEXPECTED'); return; }
          if (stage === 'prepare') { arm('run'); send('host.run'); }
          else if (stage === 'run') { arm('terminate'); send('host.terminate'); }
          else if (stage === 'terminate') { arm('cleanup'); send('host.cleanup'); }
          else if (stage === 'cleanup') { outcome.cleanupConfirmed = true; arm('exit'); child.stdin.end(); }
        }
      } catch { fail('PROTOCOL_ERROR'); }
    });
    child.on('close', (code, signal) => {
      closed = true; outcome.hostExitCode = code; outcome.hostSignal = signal ?? null;
      record('host-close', { exitCode: code, signal: signal ?? null });
      if (!failure) {
        try { decoder.end(); } catch { failure = 'PROTOCOL_ERROR'; }
        if (!failure && stage !== 'exit') failure = 'HOST_CLOSED_EARLY';
        if (!failure && (code !== 0 || signal)) failure = 'HOST_EXIT_NONZERO';
        outcome.naturalHostExit = code === 0 && !signal && !outcome.forcedTermination;
      }
      finish();
    });
    arm('prepare'); record('host-created', { pid: child.pid ?? null }); send('host.prepare');
  });
}
