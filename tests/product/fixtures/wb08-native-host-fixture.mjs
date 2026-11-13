import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

// An asynchronous wire peer, never a NativeHost substitute used by the product.
const mode = process.argv[2];
const input = JSON.parse(process.argv[3]);
const sid = 'S-1-15-2-1-2-3-4-5-6-7';
const controls = [
  { protocolVersion: 1, type: 'host.prepare', jobId: input.jobId, installRoot: input.installRoot, recoveryRoot: input.recoveryRoot },
  ...['host.run', 'host.terminate', 'host.cleanup'].map(type => ({ protocolVersion: 1, type, jobId: input.jobId })),
];
const keepAlive = setInterval(() => {}, 1000);
let buffered = Buffer.alloc(0), received = 0, queue = Promise.resolve(), cleaned = false;
let wire = Promise.resolve();

function frame(value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8'), header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}
function host(event, extra = {}) {
  return { protocolVersion: 1, type: 'host', jobId: input.jobId, event, ...extra };
}
function writeChunks(bytes) {
  wire = wire.then(async () => {
    let offset = 0;
    for (const size of [1, 2, 7, 13, bytes.length]) {
      if (offset === bytes.length) break;
      const end = Math.min(bytes.length, offset + size);
      await delay(3);
      await new Promise((resolve, reject) => process.stdout.write(bytes.subarray(offset, end), error => error ? reject(error) : resolve()));
      offset = end;
    }
  });
  return wire;
}
const send = value => writeChunks(frame(value));
const diagnostic = (sequence, phase = 'native-intent') => host('diagnostic', {
  diagnosticSequence: sequence, source: 'native',
  diagnostic: { phase, outcome: 'started', elapsedMs: 69, code: null, osError: null, errno: null, winerror: null, count: null },
});
async function stop(code) {
  await wire;
  clearInterval(keepAlive);
  process.stdin.pause();
  process.stdout.end(() => process.exit(code));
}
function fixtureError(error) {
  process.stderr.write('FIXTURE_CONTROL_ASSERTION: ' + error.message + '\n', () => process.exit(97));
}
async function accept(value) {
  assert.ok(received < controls.length, 'No fifth or repeated control is permitted');
  // This checks the bytes actually received, independently of outcome.controls.
  assert.deepEqual(value, controls[received], 'Exact control sequence and complete production parameters');
  const index = received++;
  await delay(20);
  if (index === 0) {
    if (mode === 'diagnostic-only') {
      for (let sequence = 1; sequence <= 128; sequence++) {
        await send(diagnostic(sequence)); await delay(35);
      }
      return;
    }
    if (input.diagnosticText) {
      const body = Buffer.from(input.diagnosticText), header = Buffer.alloc(4);
      header.writeUInt32BE(body.length); await writeChunks(Buffer.concat([header, body]));
    }
    for (const value of input.diagnosticFrames ?? []) await send(value);
    if (mode === 'production-diagnostics') {
      for (const [offset, [phase, outcome]] of [
        ['native-intent', 'started'], ['native-intent', 'passed'], ['native-runtime', 'started'],
        ['native-runtime', 'passed'], ['native-runtime-acl', 'started'], ['native-runtime-acl', 'passed'],
      ].entries()) {
        const value = diagnostic(offset + 1, phase); value.diagnostic.outcome = outcome; await send(value);
      }
    }
    if (mode === 'prepare-timeout') return;
    if (mode === 'early-close') { await stop(0); return; }
    if (mode === 'prepare-refused') {
      await send({ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_INTEGRITY' });
      return;
    }
    if (mode === 'wrong-ready') { await send(host('ready', { sid })); return; }
    if (mode === 'wrong-job') { await send({ ...host('prepared', { sid }), jobId: '99999999-9999-4999-8999-999999999999' }); return; }
    if (mode === 'invalid-sid') { await send(host('prepared', { sid: 'S-1-15-2-1-2' })); return; }
    if (mode === 'extra-field') { await send(host('prepared', { sid, fixtureExtra: true })); return; }
    if (mode === 'unsolicited-started') { await send(host('started', { pid: 4242 })); return; }
    if (mode === 'truncated-frame') {
      await writeChunks(frame(host('prepared', { sid })).subarray(0, 17));
      await stop(0);
      return;
    }
    if (mode === 'invalid-utf8') {
      await writeChunks(Buffer.from([0, 0, 0, 2, 0xc3, 0x28]));
      return;
    }
    await send(host('prepared', { sid }));
    if (mode === 'duplicate-prepared') await send(host('prepared', { sid }));
  } else if (index === 1) {
    if (mode === 'production-diagnostics') {
      const value = diagnostic(7, 'started'); value.diagnostic.outcome = 'passed'; await send(value);
    }
    if (mode === 'run-timeout') return;
    if (mode === 'run-refused') {
      await send({ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_CREATE_PROCESS' });
      return;
    }
    await send(host('started', { pid: 4242 }));
  } else if (index === 2) {
    if (mode === 'terminate-timeout') return;
    await send(host('exited', { exitCode: mode === 'worker-exit2' ? 2 : input.workerExitCode ?? 125, stderrBytes: 0, treeReaped: mode !== 'tree-not-reaped' }));
  } else {
    if (mode === 'production-diagnostics') {
      for (const [sequence, outcome] of [[8, 'started'], [9, 'passed']]) {
        const value = diagnostic(sequence, 'native-cleanup'); value.diagnostic.outcome = outcome; await send(value);
      }
    }
    if (mode === 'cleanup-timeout') return;
    if (mode === 'cleanup-refused') {
      await send({ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_CLEANUP' });
      return;
    }
    await send(host('cleaned', { runtimeAclRemoved: mode !== 'acl-not-removed', profileDeleted: mode !== 'profile-not-deleted' }));
    cleaned = true;
  }
}
process.stdin.on('data', chunk => {
  buffered = Buffer.concat([buffered, chunk]);
  try {
    while (buffered.length >= 4) {
      const bytes = buffered.readUInt32BE(0);
      assert.ok(bytes > 0 && bytes <= 1_048_576, 'Bounded control frame');
      if (buffered.length < bytes + 4) break;
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffered.subarray(4, bytes + 4)));
      buffered = buffered.subarray(bytes + 4);
      queue = queue.then(() => accept(value)).catch(fixtureError);
    }
  } catch (error) { fixtureError(error); }
});
process.stdin.on('end', () => {
  queue.then(async () => {
    assert.equal(buffered.length, 0, 'No truncated control');
    if (!cleaned) return; // Fault paths are terminated by the caller, not upgraded.
    assert.equal(received, controls.length, 'All four controls reached the wire');
    if (mode === 'cleaned-hang') return;
    await delay(20);
    await stop(mode === 'host-exit-nonzero' ? 7 : 0);
  }).catch(fixtureError);
});
process.stdin.on('error', () => {});
process.stdout.on('error', () => process.exit(98));
