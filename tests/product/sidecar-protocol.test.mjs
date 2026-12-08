import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { hostFrame, HostFrameDecoder } from '../../desktop/electron/sidecar/host-transport.ts';
const module = await import('../../desktop/electron/ipc/sidecar-codec.ts').catch((error) => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
const contracts = await import('../../desktop/shared/sidecar-contract.ts');
const { PUBLISH_CHECKPOINTS, PUBLISH_MAX_ENTRIES } = await import('../../desktop/shared/atomic-release-contract.ts');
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

test('large scan, resolution and vault frames retain their method and fragmented byte framing', () => {
  const payload = '样'.repeat(520_000);
  for (const method of ['sensitive.scan', 'sensitive.resolve', 'sensitive.vault-seal']) {
    const input = { ...request(), method, params: {
      inputPath: 'C:\\case', outputPath: 'C:\\case\\job', input: { payload }, format: 'txt',
      inputIdentity: '00000001:0000000000000001', outputDirectoryIdentity: '00000001:0000000000000002',
      sourceSha256: 'a'.repeat(64),
    } };
    const encoded = module.encodeFrame(input);
    assert.ok(encoded.readUInt32BE(0) > contracts.MAX_FRAME_BYTES);
    assert.deepEqual(decoder().push(hostFrame(input)), [input]);
    const stream = decoder();
    assert.deepEqual(stream.push(encoded.subarray(0, 4)), []);
    assert.deepEqual(stream.push(encoded.subarray(4)), [input]);
    stream.end();

    const reply = { ...result(input), result: { engine: 'sensitive', state: 'complete',
      receipt: { payload }, productionReady: false } };
    const chunks = module.encodeFrame(reply);
    const native = new HostFrameDecoder(() => method);
    for (let at = 0; at < chunks.length; at += 16_384)
      assert.deepEqual(native.push(chunks.subarray(at, at + 16_384)),
        at + 16_384 >= chunks.length ? [reply] : []);
    native.end();
    assert.throws(() => new HostFrameDecoder(() => 'core.status').push(chunks.subarray(0, 4)),
      { message: 'PROTOCOL_ERROR' });
  }
});

test('a large frame stays restricted to case engine requests and terminal results', () => {
  const oversizedControl = Buffer.from(JSON.stringify(request()) + ' '.repeat(1_048_576));
  const oversizedProgress = Buffer.from(JSON.stringify(progress(request())) + ' '.repeat(1_048_576));
  assert.throws(() => decoder().push(rawFrame(oversizedControl)), { message: 'PROTOCOL_ERROR' });
  assert.throws(() => new HostFrameDecoder(() => 'sensitive.scan').push(rawFrame(oversizedProgress)),
    { message: 'PROTOCOL_ERROR' });
  assert.throws(() => module.assertSidecarRequestFrameSize({ ...request(), method: 'sensitive.scan',
    params: { input: { text: 'x'.repeat(contracts.MAX_CASE_FRAME_BYTES) } } }),
  { message: 'SENSITIVE_SCAN_LIMIT_EXCEEDED' });
});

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

test('Agent material conversation admits worker completion after checking', () => {
  const releaseId = randomUUID(), documentId = randomUUID();
  const input = { ...request(), method: 'agent.read-material', params: {
    filePath: `C:\\case\\02_Agent脱敏材料\\versions\\${releaseId}\\documents\\${documentId}.md`,
    fileIdentity: '00000001:0000000000000001',
    relativePath: `documents/${documentId}.md`, sourceSha256: 'a'.repeat(64),
    sourceBytes: 30, releaseId,
  }, timeoutMs: 30_000 };
  const conversation = new module.SidecarConversation(input);
  for (const [index, stage] of ['starting', 'checking', 'complete'].entries()) {
    assert.equal(conversation.accept({ ...progress(input, index + 1, (index + 1) * 25),
      stage })?.type, 'progress', stage);
  }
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
  oversized.writeUInt32BE(contracts.MAX_CASE_FRAME_BYTES + 1);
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

test('publish sidecar methods require pinned root, a closed operation and no frame SID', () => {
  const common = { rootPath: 'C:\\case\\02_Agent脱敏材料',
    rootIdentity: '00000001:0000000000000002', rootKey: 'a'.repeat(64) };
  for (const [method, extra] of [
    ['publish.inspect', {}], ['publish.recover', { adopt: false }],
    ['publish.rollback', { releaseId: randomUUID() }],
  ]) {
    const input = { ...request(), method, params: { ...common, ...extra } };
    for (const rootPath of [common.rootPath, 'C:\\case\\2026-11-29_23-06', 'C:\\case\\2026-11-29', 'C:\\case\\02_aGeNt脱敏材料']) {
      const expected = { ...input, params: { ...input.params, rootPath } };
      assert.deepEqual(new module.FrameDecoder().push(rawFrame(expected)), [expected]);
    }
    for (const bad of [{ secureSid: 'S-1-15-2-1' }, { rootIdentity: 'bad' }, { rootKey: 'bad' },
      { rootPath: 'C:\\case\\2026-1-29' }, { rootPath: 'C:\\case\\2026-04-31_23-59' },
      { rootPath: 'C:\\case\\2026-11-29_24-00' }, { rootPath: 'C:\\case\\2026-11-29.private' }])
      assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...input, params: { ...input.params, ...bad } })),
        { message: 'PROTOCOL_ERROR' });
  }
  const recover = { ...request(), method: 'publish.recover', params: { ...common, adopt: false } };
  assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...recover,
    params: { ...recover.params, adopt: 'false' } })), { message: 'PROTOCOL_ERROR' });
  assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...recover,
    params: { ...recover.params, rootPath: 'C:\\case\\..\\02_Agent脱敏材料' } })),
    { message: 'PROTOCOL_ERROR' });
  assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...recover,
    method: 'publish.delete' })), { message: 'PROTOCOL_ERROR' });
  const terminal = { ...result(recover), result: { engine: 'publish', state: 'complete',
    operation: 'inspect', receipt: { current: null, versions: [], unclaimed: [], issues: [] },
    productionReady: false } };
  assert.deepEqual(new module.FrameDecoder().push(rawFrame(terminal)), [terminal]);
  for (const receipt of [
    { ...terminal.result.receipt, ledger: { entries: [] } },
    { ...terminal.result.receipt, versions: Array.from({ length: PUBLISH_MAX_ENTRIES + 1 }, () => randomUUID()) },
    { ...terminal.result.receipt, versions: ['foreign-release'] },
  ]) assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...terminal,
    result: { ...terminal.result, receipt } })), { message: 'PROTOCOL_ERROR' });
  const recovery = { ...terminal, result: { ...terminal.result, operation: 'recover',
    receipt: { pointerRepaired: false, current: null, actions: ['nothing-to-do'],
      unreferenced: [] } } };
  assert.deepEqual(new module.FrameDecoder().push(rawFrame(recovery)), [recovery]);
  assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...recovery,
    result: { ...recovery.result, receipt: { ...recovery.result.receipt,
      after: { ledger: { entries: [{ secret: 'not-on-wire' }] } } } } })),
  { message: 'PROTOCOL_ERROR' });
  const target = randomUUID();
  const rollback = { ...terminal, result: { ...terminal.result, operation: 'rollback',
    receipt: { releaseId: target, previousReleaseId: null,
      current: { releaseId: target, manifestSha256: 'a'.repeat(64) } } } };
  assert.deepEqual(new module.FrameDecoder().push(rawFrame(rollback)), [rollback]);
  for (const receipt of [{}, { ...rollback.result.receipt, versionPath: `versions/${target}` },
    { ...rollback.result.receipt, current: { ...rollback.result.receipt.current,
      releaseId: randomUUID() } }])
    assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...rollback,
      result: { ...rollback.result, receipt } })), { message: 'PROTOCOL_ERROR' });
});

test('publish inspection accepts its complete progress stage before the terminal receipt', () => {
  const input = { ...request(), method: 'publish.inspect', timeoutMs: 30000,
    params: { rootPath: 'C:\\case\\02_Agent脱敏材料',
      rootIdentity: '00000001:0000000000000002', rootKey: 'a'.repeat(64) } };
  const conversation = new module.SidecarConversation(input);
  for (const [sequence, stage, percent] of [[1, 'starting', 0], [2, 'checking', 40], [3, 'complete', 100]]) {
    assert.equal(conversation.accept({ ...progress(input, sequence, percent), stage })?.type, 'progress');
  }
  const terminal = { ...result(input, 4), result: { engine: 'publish', state: 'complete',
    operation: 'inspect', receipt: { current: null, versions: [], unclaimed: [], issues: [] },
    productionReady: false } };
  assert.deepEqual(conversation.accept(terminal), terminal);
});

test('publish recovery and rollback accept only their ordered progress stages', () => {
  const common = { rootPath: 'C:\\case\\02_Agent脱敏材料',
    rootIdentity: '00000001:0000000000000002', rootKey: 'a'.repeat(64) };
  for (const [method, extra, stages] of [
    ['publish.recover', { adopt: false }, ['starting', 'checking', 'recovered', 'complete']],
    ['publish.rollback', { releaseId: randomUUID() }, ['starting', 'checking', 'pointer-written', 'pointer-switched', 'complete']],
  ]) {
    const input = { ...request(), method, timeoutMs: 30000, params: { ...common, ...extra } };
    const conversation = new module.SidecarConversation(input);
    stages.forEach((stage, index) => {
      assert.equal(conversation.accept({ ...progress(input, index + 1, index * 20), stage })?.type, 'progress');
    });
    assert.throws(() => new module.SidecarConversation(input).accept({ ...progress(input), stage: 'unknown' }),
      { message: 'PROTOCOL_ERROR' });
  }
});

test('sealed publication accepts the engine checkpoints in order before its terminal receipt', () => {
  const releaseId = randomUUID();
  const input = { ...request(), method: 'publish.publish', timeoutMs: 30000,
    params: { rootPath: 'C:\\case\\02_Agent脱敏材料',
      rootIdentity: '00000001:0000000000000002', rootKey: 'a'.repeat(64),
      releaseId, sourcePlanDigest: 'b'.repeat(64), indexDigest: 'c'.repeat(64),
      reportDigest: 'd'.repeat(64),
      safeText: { packagePath: `C:\\case\\02_解析中间产物\\${randomUUID()}\\publish-safe-text`,
        packageIdentity: '00000001:0000000000000003', contextDigest: 'e'.repeat(64),
        files: [{ name: `documents/${randomUUID()}.md`, bytes: 12,
          sha256: 'f'.repeat(64), identity: '00000001:0000000000000004' },
        { name: 'safety-report.json', bytes: 20,
          sha256: 'd'.repeat(64), identity: '00000001:0000000000000005' }] },
      safePages: [] } };
  assert.equal(contracts.sidecarRequestSchema.safeParse(input).success, true);
  const conversation = new module.SidecarConversation(input);
  const stages = ['starting', 'checking', ...PUBLISH_CHECKPOINTS, 'complete'];
  stages.forEach((stage, index) => {
    assert.equal(conversation.accept({ ...progress(input, index + 1, index * 9), stage })?.type,
      'progress', stage);
  });
  const terminal = { ...result(input, stages.length + 1), result: {
    engine: 'publish', state: 'complete', operation: 'publish',
    receipt: { current: { releaseId, manifestSha256: 'a'.repeat(64) },
      reached: [...PUBLISH_CHECKPOINTS] }, productionReady: false } };
  assert.deepEqual(conversation.accept(terminal), terminal);
  assert.throws(() => new module.SidecarConversation(input).accept({
    ...progress(input), stage: 'recovered' }), { message: 'PROTOCOL_ERROR' });
});

test('case safe-text method has a closed small-frame reference and body-free receipt', () => {
  const id = randomUUID();
  const common = { inputPath:'C:\\case', outputPath:'C:\\case\\02_解析中间产物\\job',
    inputIdentity:'00000001:0000000000000001',
    outputDirectoryIdentity:'00000001:0000000000000002', format:'txt',
    sourceSha256:'a'.repeat(64) };
  const input = { ...request(), method:'sensitive.publish-safe-text',
    params:{ ...common, input:{ indexSha256:'a'.repeat(64), indexBytes:100,
      indexIdentity:'00000001:0000000000000003', releaseId:id,
      expectedContextDigest:'b'.repeat(64) } } };
  assert.deepEqual(new module.FrameDecoder().push(rawFrame(input)), [input]);
  for (const patch of [{ sourcePath:'C:\\private\\original.txt' },
    { indexBytes:0 }, { expectedContextDigest:'wrong' }])
    assert.throws(() => new module.FrameDecoder().push(rawFrame({ ...input,
      params:{ ...input.params, input:{ ...input.params.input, ...patch } } })),
    { message:'PROTOCOL_ERROR' });
  assert.equal(typeof contracts.publishSafeTextReceiptSchema?.safeParse, 'function');
  const receipt = { releaseId:id, contextDigest:'b'.repeat(64), reportDigest:'c'.repeat(64),
    files:[{name:`documents/${id}.md`,bytes:9,sha256:'d'.repeat(64)},
      {name:'safety-report.json',bytes:12,sha256:'e'.repeat(64)}] };
  assert.equal(contracts.publishSafeTextReceiptSchema.safeParse(receipt).success, true);
  assert.equal(contracts.publishSafeTextReceiptSchema.safeParse({...receipt,
    files:[{...receipt.files[0],bytes:0},receipt.files[1]]}).success,true);
  for (const bad of [{...receipt, markdown:'private'}, {...receipt, files:[{...receipt.files[0],
    name:'../original.txt'},receipt.files[1]]}])
    assert.equal(contracts.publishSafeTextReceiptSchema.safeParse(bad).success, false);
  const terminal={...result(input),result:{engine:'sensitive',state:'complete',
    operation:'publish-safe-text',receipt,productionReady:false}};
  assert.deepEqual(new module.FrameDecoder().push(rawFrame(terminal)),[terminal]);
  for (const bad of [{...terminal.result,receipt:{...receipt,rawText:'private'}},
    {...terminal.result,receipt:{...receipt,files:[receipt.files[1],receipt.files[0]]}},
    {...terminal.result,operation:'region-render'}])
    assert.throws(()=>new module.FrameDecoder().push(rawFrame({...terminal,result:bad})),
      {message:'PROTOCOL_ERROR'});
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
