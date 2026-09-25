import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
const module = await import('../../desktop/electron/ipc/sidecar-codec.ts').catch((error) => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
const request = () => ({
  protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId: randomUUID(), caseId: randomUUID(),
  method: 'core.status', params: {}, timeoutMs: 100,
});
const progress = (input, sequence = 1, percent = 25) => ({
  protocolVersion: 1, type: 'progress', requestId: input.requestId, jobId: input.jobId, caseId: input.caseId,
  sequence, stage: 'checking', percent,
});
const result = (input, sequence = 1) => ({
  protocolVersion: 1, type: 'result', requestId: input.requestId, jobId: input.jobId, caseId: input.caseId,
  sequence, result: { core: 'ready' },
});
function decoder() {
  assert.equal(typeof module.FrameDecoder, 'function', 'sidecar frame decoder is not implemented');
  return new module.FrameDecoder();
}
function rawFrame(content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(JSON.stringify(content));
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

test('sidecar frames use a four-byte big-endian UTF-8 byte length and survive fragmentation', () => {
  const stream = decoder();
  const input = request();
  const encoded = module.encodeFrame(input);
  assert.equal(encoded.readUInt32BE(0), Buffer.byteLength(JSON.stringify(input)));
  const received = [];
  for (const byte of encoded) received.push(...stream.push(Buffer.from([byte])));
  assert.deepEqual(received, [input]);
  stream.end();
});

test('coalesced messages preserve order and strict UTF-8 Chinese errors round-trip', () => {
  const stream = decoder();
  const input = request();
  const failed = { ...result(input, 2), type: 'error', error: { code: 'CANCELLED', message: '操作已取消。' } };
  delete failed.result;
  const bytes = Buffer.concat([module.encodeFrame(progress(input)), module.encodeFrame(failed)]);
  assert.deepEqual(stream.push(bytes), [progress(input), failed]);
  stream.end();
});

test('a named sensitive-engine refusal crosses the worker frame unchanged', () => {
  const stream = decoder();
  const input = request();
  const failed = { ...result(input), type: 'error',
    error: { code: 'SENSITIVE_REGION_REGION_STALE', message: '操作未能完成。' } };
  delete failed.result;
  assert.deepEqual(stream.push(rawFrame(failed)), [failed]);
});

test('invalid lengths, UTF-8, JSON, schemas and truncation permanently poison a decoder', () => {
  const input = request();
  const oversized = Buffer.alloc(4);
  oversized.writeUInt32BE(1_048_577);
  for (const bytes of [
    Buffer.alloc(4), oversized, rawFrame(Buffer.from([0xc0, 0xaf])),
    rawFrame(Buffer.from('not json')), rawFrame({ ...input, secret: 'private' }),
    rawFrame({ ...input, protocolVersion: 2 }), rawFrame({ ...input, params: { path: '/private' } }),
  ]) {
    const stream = decoder();
    assert.throws(() => stream.push(bytes), { message: 'PROTOCOL_ERROR' });
    assert.throws(() => stream.push(rawFrame(input)), { message: 'PROTOCOL_ERROR' });
  }
  for (const bytes of [rawFrame(input).subarray(0, 2), rawFrame(input).subarray(0, -1)]) {
    const stream = decoder();
    stream.push(bytes);
    assert.throws(() => stream.end(), { message: 'PROTOCOL_ERROR' });
  }
});

test('unapproved payloads cannot be encoded for a sidecar', () => {
  decoder();
  assert.throws(() => module.encodeFrame({ ...request(), method: 'shell.exec' }), { message: 'PROTOCOL_ERROR' });
  assert.throws(() => module.encodeFrame({ ...request(), params: { data: 'x'.repeat(1_048_577) } }), { message: 'PROTOCOL_ERROR' });
});

test('conversation rejects cross-job references, sequence gaps and duplicate or late terminal messages', () => {
  decoder();
  const input = request();
  for (const invalid of [
    { ...progress(input), caseId: randomUUID() },
    { ...progress(input), jobId: randomUUID() },
    { ...progress(input), requestId: randomUUID() },
    progress(input, 2), input,
  ]) {
    const conversation = new module.SidecarConversation(input);
    assert.throws(() => conversation.accept(invalid), { message: 'PROTOCOL_ERROR' });
    assert.throws(() => conversation.accept(result(input)), { message: 'PROTOCOL_ERROR' });
  }
  const conversation = new module.SidecarConversation(input);
  conversation.accept(progress(input));
  assert.deepEqual(conversation.accept(result(input, 2)), result(input, 2));
  assert.throws(() => conversation.accept(result(input, 3)), { message: 'PROTOCOL_ERROR' });
});

test('progress cannot regress and cancellation prevents later success', () => {
  decoder();
  const input = request();
  const conversation = new module.SidecarConversation(input);
  conversation.accept(progress(input, 1, 80));
  assert.throws(() => conversation.accept(progress(input, 2, 30)), { message: 'PROTOCOL_ERROR' });
  const cancelling = new module.SidecarConversation(input);
  assert.deepEqual(cancelling.cancel('CANCELLED'), {
    protocolVersion: 1, type: 'cancel', requestId: input.requestId, jobId: input.jobId, caseId: input.caseId, reason: 'CANCELLED',
  });
  assert.throws(() => cancelling.accept(result(input)), { message: 'PROTOCOL_ERROR' });
});

test('sidecar deadline emits timeout cancellation and demands termination after its grace period', () => {
  decoder();
  let now = 0;
  const input = request();
  const conversation = new module.SidecarConversation(input, () => now);
  assert.deepEqual(conversation.poll(), { cancel: null, terminate: false });
  now = 100;
  assert.equal(conversation.poll().cancel.reason, 'TIMEOUT');
  now = 1099;
  assert.deepEqual(conversation.poll(), { cancel: null, terminate: false });
  now = 1100;
  assert.deepEqual(conversation.poll(), { cancel: null, terminate: true });
  const graceful = new module.SidecarConversation(input, () => now);
  graceful.cancel('CANCELLED');
  const failed = { ...result(input), type: 'error', error: { code: 'CANCELLED', message: '操作已取消。' } };
  delete failed.result;
  graceful.accept(failed);
  now += 2000;
  assert.deepEqual(graceful.poll(), { cancel: null, terminate: false });
});

test('cancellation drains in-flight progress and accepts an error while preserving the local cancellation result', () => {
  decoder();
  const input = request();
  const conversation = new module.SidecarConversation(input);
  conversation.cancel('CANCELLED');
  assert.equal(conversation.accept(progress(input)), null, 'in-flight progress must not be delivered after cancel');
  assert.deepEqual(conversation.poll(), { cancel: null, terminate: false });
  const error = { ...result(input, 2), type: 'error', error: { code: 'INTERNAL_ERROR', message: '操作未能完成。' } };
  delete error.result;
  assert.equal(conversation.accept(error).error.code, 'CANCELLED');
  assert.deepEqual(conversation.poll(), { cancel: null, terminate: false });
});

test('wire error codes cannot be paired with a contradictory fixed message', () => {
  decoder();
  const input = request();
  const error = { ...result(input), type: 'error', error: { code: 'CANCELLED', message: '操作已超时。' } };
  delete error.result;
  assert.throws(() => module.encodeFrame(error), { message: 'PROTOCOL_ERROR' });
});
