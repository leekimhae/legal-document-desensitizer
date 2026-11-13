import { TextDecoder } from 'node:util';
import { exactKeys, UUID } from './policy.mjs';

const MAX_FRAME = 1_048_576;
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
      values.push(JSON.parse(raw)); this.pending = this.pending.subarray(bytes + 4);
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
    forcedTermination: false, controls: [], events: [], lifecycle: [], cleanupConfirmed: false, naturalHostExit: false };
  if (!UUID.test(jobId)) throw Error('JOB_ID');
  for (const key of ['prepareMs', 'runMs', 'terminateMs', 'cleanupMs', 'exitMs']) {
    if (!Number.isSafeInteger(deadlines?.[key]) || deadlines[key] < 1) throw Error('DEADLINES_REQUIRED');
  }
  const started = performance.now(), decoder = new HostFrameDecoder();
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
          eventShape(event, jobId); outcome.events.push(event); record('event', { value: event });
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
