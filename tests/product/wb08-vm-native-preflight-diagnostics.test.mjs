import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { HostFrameDecoder, runNativeLifecycle } from '../../tools/wb08/vm-native-preflight/lifecycle.mjs';

const fixture = fileURLToPath(new URL('./fixtures/wb08-native-host-fixture.mjs', import.meta.url));
const jobId = 'addcde85-b1a8-40f0-8822-2ed8f3401a16';
const installRoot = 'C:\\WB08-fixture\\候选软件', recoveryRoot = 'C:\\WB08-fixture\\恢复';
const deadlines = { prepareMs: 5000, runMs: 2000, terminateMs: 2000, cleanupMs: 2000, exitMs: 2000 };
// Exact first frame observed from the pinned R4 Host in Run02. Only its jobId
// also serves as this isolated fake peer's identity; no real Native is started.
const observed = { protocolVersion: 1, type: 'host', event: 'diagnostic', jobId,
  diagnosticSequence: 1, source: 'native', diagnostic: { phase: 'native-intent', outcome: 'started',
    elapsedMs: 69, code: null, osError: null, errno: null, winerror: null, count: null } };
const diagnostic = (extra = {}, payload = {}) => ({ ...structuredClone(observed), ...extra,
  diagnostic: { ...observed.diagnostic, ...payload } });
async function run(t, mode, input = {}, limits = deadlines) {
  const child = spawn(process.execPath, [fixture, mode, JSON.stringify({ jobId, installRoot, recoveryRoot, ...input })],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'close'); child.kill();
    await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 1000))]);
  });
  let stderr = ''; child.stderr.on('data', value => { stderr += value; });
  const records = [], outcome = await runNativeLifecycle({ child, jobId, installRoot, recoveryRoot,
    deadlines: limits, onRecord: row => records.push(row) });
  assert.equal(stderr, '', 'The asynchronous peer independently accepts exact controls');
  return { outcome, records };
}
test('observed Run02 diagnostic and all nine production native diagnostics preserve the exact lifecycle', async t => {
  const { outcome, records } = await run(t, 'production-diagnostics');
  assert.equal(outcome.passed, true, JSON.stringify(outcome));
  assert.deepEqual(outcome.diagnostics[0], observed);
  assert.equal(outcome.diagnostics.length, 9);
  assert.deepEqual(outcome.events.map(value => value.event), ['prepared', 'started', 'exited', 'cleaned']);
  assert.equal(outcome.controls.length, 4);
  assert.equal(outcome.hostExitCode, 0); assert.equal(outcome.forcedTermination, false);
  assert.equal(records.filter(row => row.kind === 'diagnostic').length, 9);
});
test('native and worker sequences are independent; diagnostic outcomes and phases cannot decide lifecycle success', async t => {
  const frames = [observed, diagnostic({ source: 'worker' }, { phase: 'final', outcome: 'failed', code: 'ISOLATION_REQUIRED' }),
    diagnostic({ diagnosticSequence: 2 }, { phase: 'cleaned', elapsedMs: 0, outcome: 'observed', count: 1 })];
  const { outcome } = await run(t, 'success', { diagnosticFrames: frames });
  assert.equal(outcome.passed, true, JSON.stringify(outcome));
  assert.deepEqual(outcome.diagnostics, frames);
  assert.equal(outcome.events.length, 4);
});
const badCases = [
  ['wrong source', diagnostic({ source: 'main' })],
  ['wrong job', diagnostic({ jobId: '10000000-0000-4000-8000-000000000001' })],
  ['extra outer key', { ...observed, message: 'unexpected' }],
  ['extra payload key', diagnostic({}, { message: 'unexpected' })],
  ['missing nullable key', (() => { const value = diagnostic(); delete value.diagnostic.code; return value; })()],
  ['unknown phase', diagnostic({}, { phase: 'ready' })],
  ['unknown outcome', diagnostic({}, { outcome: 'success' })],
  ['unknown code', diagnostic({}, { code: 'HOST_ARBITRARY' })],
  ['fraction elapsed', diagnostic({}, { elapsedMs: 1.5 })],
  ['elapsed bound', diagnostic({}, { elapsedMs: 900001 })],
  ['osError bound', diagnostic({}, { osError: 2147483648 })],
  ['errno type', diagnostic({}, { errno: '2' })],
  ['winerror bound', diagnostic({}, { winerror: -2147483649 })],
  ['count bound', diagnostic({}, { count: 1000001 })],
  ['sequence zero', diagnostic({ diagnosticSequence: 0 })],
  ['sequence cap', diagnostic({ diagnosticSequence: 129 })],
  ['first sequence gap', diagnostic({ diagnosticSequence: 2 })],
];
for (const [name, value] of badCases) test('malformed diagnostic rejects ' + name + ' before run', async t => {
  const { outcome } = await run(t, 'success', { diagnosticFrames: [value] });
  assert.equal(outcome.passed, false); assert.equal(outcome.code, 'PROTOCOL_ERROR');
  assert.equal(outcome.controls.length, 1); assert.equal(outcome.cleanupConfirmed, false);
});
for (const [name, frames] of [
  ['repeated sequence', [observed, observed]],
  ['later gap', [observed, diagnostic({ diagnosticSequence: 3 })]],
]) test('diagnostic rejects ' + name + ' independently for its source', async t => {
  const { outcome } = await run(t, 'success', { diagnosticFrames: frames });
  assert.equal(outcome.code, 'PROTOCOL_ERROR'); assert.equal(outcome.controls.length, 1);
});
test('valid diagnostic traffic cannot advance prepare or extend its original deadline', async t => {
  const start = performance.now();
  const { outcome } = await run(t, 'diagnostic-only', {}, { ...deadlines, prepareMs: 450 });
  assert.equal(outcome.code, 'DEADLINE_prepare'); assert.equal(outcome.controls.length, 1);
  assert.ok(outcome.diagnostics.length > 1); assert.deepEqual(outcome.events, []);
  assert.equal(outcome.cleanupConfirmed, false); assert.equal(outcome.nativeFacts.profileSid, null);
  assert.ok(performance.now() - start < 1300, 'Continuous diagnostics did not rearm the phase timer');
});
test('framed diagnostic JSON rejects repeated keys (also escaped names) and excessive depth like fixed R2 strictJson', () => {
  const raw = JSON.stringify(observed);
  for (const text of [raw.replace('"source":"native"', '"source":"worker","source":"native"'),
    raw.replace('"code":null', '"code":"FORBIDDEN","co\\u0064e":null'), '['.repeat(33) + '0' + ']'.repeat(33)]) {
    const bytes = Buffer.from(text), header = Buffer.alloc(4); header.writeUInt32BE(bytes.length);
    assert.throws(() => new HostFrameDecoder().push(Buffer.concat([header, bytes])));
  }
});
