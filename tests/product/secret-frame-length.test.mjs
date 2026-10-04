import assert from 'node:assert/strict';
import test from 'node:test';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';

// Isolate byte serialization from process startup. Native lifecycle and actual
// secret delivery are exercised in the recovery/audit session suites.
test('the actual secret sender preserves every supported byte length and wipes the pipe frame after flush', () => {
  for (const length of [256, 4096, 1, 255]) {
    const transport = Object.create(NativeHostTransport.prototype);
    transport.secretSalt = Buffer.alloc(8, 7); transport.secretSequence = 0;
    let frame, flushed;
    transport.child = { stdin: { destroyed: false, writableLength: 0,
      write: (bytes, callback) => { frame = bytes; flushed = callback; } } };
    const secret = Buffer.alloc(length, 97);
    transport.sendSecret(secret);
    assert.equal(frame.readUInt32BE(0), frame.length - 4);
    assert.equal(frame.subarray(4, 8).toString('ascii'), 'SEN1');
    assert.equal(frame.readUInt32BE(16), length, `declared secret length ${length}`);
    assert.equal(frame.length, length + 20);
    assert.ok(secret.every(byte => byte === 0));
    assert.equal(typeof flushed, 'function'); flushed();
    assert.ok(frame.every(byte => byte === 0));
  }
});
