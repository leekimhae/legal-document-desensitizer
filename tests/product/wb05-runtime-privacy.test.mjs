import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createRuntimePrivacy } from './wb05-runtime-privacy.mjs';

const secret = 'WB05_SYNTHETIC_PASSWORD_秘密';
const content = 'WB05_SYNTHETIC_CONTENT_恢复值';
test('real bytes in every supported encoding fail without echoing private content', () => {
  for (const bytes of [Buffer.from(secret), Buffer.from(secret, 'utf16le'),
    Buffer.from(JSON.stringify(secret).replace(/[\u0080-\uffff]/gu, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)),
    Buffer.from(Buffer.from(secret).toString('base64')),
    Buffer.from(JSON.stringify({ snapshotBase64: Buffer.from(`prefix:${secret}:suffix`).toString('base64') }))]) {
    const privacy = createRuntimePrivacy({ secrets: [secret], content: [content] });
    assert.throws(() => privacy.checkBytes('synthetic-output', bytes), error => {
      assert.equal(error.message.includes(secret), false);
      assert.equal(error.message.includes(content), false);
      const report = JSON.parse(error.message);
      return report.surface === 'synthetic-output' && report.clean === false && report.bytes > 0 && /^[a-f0-9]{64}$/u.test(report.sha256);
    });
  }
});
test('error message, stack and non-enumerable properties are measured', () => {
  const privacy = createRuntimePrivacy({ secrets: [secret], content: [content] });
  const error = Error(secret);
  assert.throws(() => privacy.checkValue('exception', error), /"clean":false/u);
  const hidden = Error('named refusal');
  Object.defineProperty(hidden, 'privateContext', { value: content });
  assert.throws(() => privacy.checkValue('exception-hidden', hidden), /"clean":false/u);
});
test('standard Buffer JSON and legal nested byte arrays cannot hide private bytes', () => {
  for (const value of [{ leaked: Buffer.from(secret) },
    { outer: { nested: Buffer.from(secret) } },
    { numericBytesWithoutType: [...Buffer.from(secret)] },
    { snapshotBase64: Buffer.from(JSON.stringify({ leaked: Buffer.from(secret) })).toString('base64') },
    { snapshotBase64: Buffer.from(JSON.stringify({ innerBase64:
      Buffer.from(JSON.stringify({ leaked: Buffer.from(secret) })).toString('base64') })).toString('base64') }]) {
    const privacy = createRuntimePrivacy({ secrets: [secret] });
    assert.throws(() => privacy.checkBytes('buffer-json', Buffer.from(JSON.stringify(value))), error => {
      assert.equal(error.message.includes(secret), false);
      return JSON.parse(error.message).clean === false;
    });
    assert.throws(() => privacy.checkValue('nested-buffer', value), /"clean":false/u);
  }
  const scientificBytes = Buffer.from(`{"data":[${[...Buffer.from(secret)].map(byte => `${byte}e0`).join(',')}]}`);
  assert.throws(() => createRuntimePrivacy({ secrets: [secret] }).checkBytes('json-integer-numbers', scientificBytes), /"clean":false/u);
});
test('an Error own Buffer field is measured even when non-enumerable', () => {
  const privacy = createRuntimePrivacy({ secrets: [secret] });
  const error = Error('named refusal');
  Object.defineProperty(error, 'originalBytes', { value: Buffer.from(secret) });
  assert.throws(() => privacy.checkValue('exception-buffer', error), /"clean":false/u);
});
test('only the exact authorized internal plaintext file may contain a content needle', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-privacy-unit-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const allowed = join(root, 'internal', 'recovered-mapping.json');
  await mkdir(join(root, 'internal'));
  await writeFile(allowed, content);
  const privacy = createRuntimePrivacy({ secrets: [secret], content: [content] });
  await privacy.checkTree('owned', root, { allowContentPaths: [allowed] });
  await writeFile(allowed, secret);
  await assert.rejects(privacy.checkTree('owned', root, { allowContentPaths: [allowed] }), /"clean":false/u);
  await writeFile(allowed, content);
  await writeFile(join(root, 'recovered-mapping.json'), content);
  await assert.rejects(privacy.checkTree('owned', root, { allowContentPaths: [allowed] }), /"clean":false/u);
});
test('native observer captures a needle split across raw stdout chunks without starting a process', t => {
  class FakeHost extends EventEmitter {
    child = { stdout: new PassThrough(), stderr: new PassThrough() };
    send() {}
    sendSecret(bytes) { bytes.fill(0); }
  }
  const privacy = createRuntimePrivacy({ secrets: [secret], content: [content] });
  const witness = privacy.observeNativeHost(t, FakeHost);
  const host = new FakeHost();
  host.send({ type: 'host.prepare' });
  const raw = Buffer.from(secret);
  host.child.stdout.write(raw.subarray(0, 9));
  host.child.stdout.write(raw.subarray(9));
  host.sendSecret(Buffer.from('permitted-input-channel'));
  assert.equal(witness.secretSends, 1);
  assert.throws(() => witness.check(), /"clean":false/u);
});
for (const channel of ['stderr', 'frames']) {
  test(`native observer measures actual ${channel} bytes and full extra fields`, t => {
    class FakeHost extends EventEmitter {
      child = { stdout: new PassThrough(), stderr: new PassThrough() };
      send() {}
      sendSecret() {}
    }
    const privacy = createRuntimePrivacy({ secrets: [secret], content: [content] });
    const witness = privacy.observeNativeHost(t, FakeHost);
    const host = new FakeHost(); host.send({ type: 'host.prepare' });
    if (channel === 'stderr') host.child.stderr.write(Buffer.from(secret));
    else host.emit('message', { type: 'result', nested: { ignoredByAnEventSummary: content } });
    assert.throws(() => witness.check(), /"clean":false/u);
  });
}
test('multiple complete messages and framed raw output detect Buffer JSON without starting a process', t => {
  for (const rawOnly of [false, true]) {
    class FakeHost extends EventEmitter {
      child = { stdout: new PassThrough(), stderr: new PassThrough() };
      send() {}
      sendSecret() {}
    }
    const privacy = createRuntimePrivacy({ secrets: [secret] });
    const witness = privacy.observeNativeHost(t, FakeHost);
    const host = new FakeHost(); host.send({ type: 'host.prepare' });
    const frames = [{ type: 'progress', stage: 'checking' },
      { type: 'result', nested: { bytes: Buffer.from(secret) } }];
    for (const value of frames) {
      if (rawOnly) {
        const body = Buffer.from(JSON.stringify(value)), header = Buffer.alloc(4);
        header.writeUInt32BE(body.length); host.child.stdout.write(Buffer.concat([header, body]));
      } else host.emit('message', value);
    }
    assert.throws(() => witness.check(), /"clean":false/u);
  }
});
test('safe output is reported by surface, length, digest and boolean only', () => {
  const privacy = createRuntimePrivacy({ secrets: [secret], content: [content] });
  const report = privacy.checkValue('metadata', { code: 'CANCELLED', count: 1 });
  assert.deepEqual(Object.keys(report), ['surface', 'bytes', 'sha256', 'clean']);
  assert.equal(report.clean, true);
  const safe = privacy.checkValue('safe-byte-array', { data: [0, 1, 2, 255], nested: Buffer.from('safe bytes') });
  assert.equal(safe.clean, true);
});
