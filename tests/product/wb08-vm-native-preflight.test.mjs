import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { runNativeLifecycle, encodeControl, HostFrameDecoder } from '../../tools/wb08/vm-native-preflight/lifecycle.mjs';

const fixture = fileURLToPath(new URL('./fixtures/wb08-native-host-fixture.mjs', import.meta.url));
const jobId = '10000000-0000-4000-8000-000000000001';
const installRoot = 'C:\\WB08-fixture\\候选软件';
const recoveryRoot = 'C:\\WB08-fixture\\本轮恢复';
const expectedControls = [
  { protocolVersion: 1, type: 'host.prepare', jobId, installRoot, recoveryRoot },
  ...['host.run', 'host.terminate', 'host.cleanup'].map(type => ({ protocolVersion: 1, type, jobId })),
];
// Scheduling headroom for an actual Node child on a loaded Windows host.
// Dedicated timeout cases below shorten only their target phase; production
// deadlines are fixed separately and are never widened by these fixture values.
const deadlines = { prepareMs: 5000, runMs: 2000, terminateMs: 2000, cleanupMs: 2000, exitMs: 2000 };
function host(event, extra = {}) { return { protocolVersion: 1, type: 'host', jobId, event, ...extra }; }
function frame(value) {
  const body = Buffer.from(JSON.stringify(value)), header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}
async function runPeer(t, mode, options = {}) {
  const child = spawn(process.execPath, [fixture, mode, JSON.stringify({ jobId, installRoot, recoveryRoot, workerExitCode: options.workerExitCode })],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'close');
    child.kill(); // Exactly the process this test created; no PID/name search.
    await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 1000))]);
  });
  const records = [];
  const outcome = await runNativeLifecycle({ child, jobId, installRoot, recoveryRoot, deadlines,
    onRecord: row => records.push(row), ...options.lifecycle });
  assert.equal(stderr, '', 'Fake peer independently accepted the complete controls actually received');
  return { outcome, records, child };
}

test('control encoder emits complete production controls using UInt32BE UTF8 frames', () => {
  for (const control of expectedControls) {
    const bytes = encodeControl(control);
    assert.equal(bytes.readUInt32BE(0), bytes.length - 4);
    assert.deepEqual(JSON.parse(bytes.subarray(4).toString('utf8')), control);
  }
  for (const wrong of [
    { ...expectedControls[0], installRoot: undefined },
    { ...expectedControls[0], recoveryRoot: undefined },
    { ...expectedControls[0], extra: true },
    { ...expectedControls[1], installRoot },
    { ...expectedControls[1], jobId: 'invalid' },
    { ...expectedControls[1], type: 'host.recover' },
  ]) assert.throws(() => encodeControl(wrong));
});

test('frame decoder preserves complete frames across asynchronous-like byte splits', () => {
  const events = [host('prepared', { sid: 'S-1-15-2-1-2-3-4-5-6-7' }), host('started', { pid: 4242 })];
  const bytes = Buffer.concat(events.map(frame)), decoder = new HostFrameDecoder(), decoded = [];
  for (let index = 0; index < bytes.length; index += 3) decoded.push(...decoder.push(bytes.subarray(index, index + 3)));
  decoder.end();
  assert.deepEqual(decoded, events);
  assert.throws(() => decoder.push(Buffer.from([0])));
});

test('decoder refuses truncated, oversized, zero-length and invalid UTF8 frames', () => {
  const partial = new HostFrameDecoder();
  partial.push(frame(host('started', { pid: 4242 })).subarray(0, 10));
  assert.throws(() => partial.end());
  for (const bytes of [Buffer.alloc(4), Buffer.from([0, 16, 0, 1]), Buffer.from([0, 0, 0, 2, 0xc3, 0x28])]) {
    assert.throws(() => new HostFrameDecoder().push(bytes));
  }
});

test('real asynchronous fake host proves prepare/run/terminate/cleanup and natural close0', { timeout: 15000 }, async t => {
  const { outcome, records, child } = await runPeer(t, 'success');
  assert.equal(outcome.passed, true, JSON.stringify(outcome));
  assert.equal(outcome.hostExitCode, 0);
  assert.equal(outcome.hostSignal, null);
  assert.equal(outcome.forcedTermination, false);
  assert.deepEqual(outcome.controls, expectedControls);
  assert.deepEqual(outcome.events.map(value => value.event), ['prepared', 'started', 'exited', 'cleaned']);
  assert.equal(outcome.events[2].treeReaped, true);
  assert.equal(outcome.events[2].stderrBytes, 0);
  assert.equal(outcome.events[2].exitCode, 125, 'The controlled production terminate result, not an earlier worker bootstrap failure');
  assert.equal(outcome.events[3].runtimeAclRemoved, true);
  assert.equal(outcome.events[3].profileDeleted, true);
  assert.equal(child.exitCode, 0);
  assert.ok(records.some(row => row.kind === 'host-close'));
  assert.ok(records.filter(row => row.kind === 'stdout-chunk').length > 4, 'Frames really arrived as multiple asynchronous chunks');
});

for (const [mode, code, controlCount] of [
  ['wrong-ready', 'PROTOCOL_ERROR', 1],
  ['prepare-refused', 'HOST_FAILED_HOST_INTEGRITY', 1],
  ['run-refused', 'HOST_FAILED_HOST_CREATE_PROCESS', 2],
  ['cleanup-refused', 'HOST_FAILED_HOST_CLEANUP', 4],
  ['tree-not-reaped', 'PROTOCOL_ERROR', 3],
  ['worker-exit2', 'WORKER_EXIT_UNEXPECTED', 3],
  ['acl-not-removed', 'PROTOCOL_ERROR', 4],
  ['profile-not-deleted', 'PROTOCOL_ERROR', 4],
  ['wrong-job', 'PROTOCOL_ERROR', 1],
  ['invalid-sid', 'PROTOCOL_ERROR', 1],
  ['extra-field', 'PROTOCOL_ERROR', 1],
  ['unsolicited-started', 'PROTOCOL_ERROR', 1],
  ['truncated-frame', 'PROTOCOL_ERROR', 1],
  ['invalid-utf8', 'PROTOCOL_ERROR', 1],
  ['duplicate-prepared', 'PROTOCOL_ERROR', 2],
  ['early-close', 'HOST_CLOSED_EARLY', 1],
  ['host-exit-nonzero', 'HOST_EXIT_NONZERO', 4],
]) {
  test('asynchronous fake host rejects ' + mode + ' without later out-of-order controls', { timeout: 15000 }, async t => {
    const { outcome } = await runPeer(t, mode);
    assert.equal(outcome.passed, false);
    assert.equal(outcome.code, code);
    assert.deepEqual(outcome.controls, expectedControls.slice(0, controlCount));
    if (mode === 'host-exit-nonzero') {
      assert.equal(outcome.hostExitCode, 7);
      assert.equal(outcome.forcedTermination, false);
    }
  });
}

for (const [mode, stage, count] of [
  ['prepare-timeout', 'prepare', 1],
  ['run-timeout', 'run', 2],
  ['terminate-timeout', 'terminate', 3],
  ['cleanup-timeout', 'cleanup', 4],
  ['cleaned-hang', 'exit', 4],
]) {
  test('deadline ' + stage + ' can only kill its created fake host and cannot pass', { timeout: 15000 }, async t => {
    const { outcome, child } = await runPeer(t, mode, { lifecycle: { deadlines: { ...deadlines, [stage + 'Ms']: 300 } } });
    assert.equal(outcome.passed, false);
    assert.equal(outcome.code, 'DEADLINE_' + stage);
    assert.equal(outcome.forcedTermination, true);
    assert.deepEqual(outcome.controls, expectedControls.slice(0, count));
    assert.ok(child.exitCode !== null || child.signalCode !== null, 'Own child process actually reached close');
  });
}
