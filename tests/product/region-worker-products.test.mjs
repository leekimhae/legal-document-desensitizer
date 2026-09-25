import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('verified file staging copies a 2 MiB OCR page without a Sidecar frame', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb03-region-copy-'));
  const source = join(root, 'source');
  const output = join(root, 'output');
  await mkdir(source);
  await mkdir(output);
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const bytes = Buffer.alloc(2 * 1024 * 1024, 37);
  const sourceFile = join(source, 'page.png');
  await writeFile(sourceFile, bytes);
  const sourceInfo = await broker.inspect(sourceFile);
  const sourceRoot = await broker.inspect(source);
  const outputRoot = await broker.inspect(output);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const target = join(output, 'page-0001.png');
  const copied = await broker.copyNew(sourceFile, target, {
    identity: sourceInfo.identity, anchor: source, anchorIdentity: sourceRoot.identity,
    destinationAnchor: output, destinationAnchorIdentity: outputRoot.identity,
    expectedSha256: digest, maxBytes: 4 * 1024 * 1024,
  });
  assert.equal(copied.sha256, digest);
  assert.equal(copied.bytes, bytes.length);
  assert.deepEqual(await readFile(target), bytes);
  const { encodeFrame } = await import('../../desktop/electron/ipc/sidecar-codec.ts');
  const request = {
    protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId: randomUUID(),
    caseId: randomUUID(), method: 'sensitive.region-final-plan', timeoutMs: 1000,
    params: { inputPath: root, outputPath: output, inputIdentity: (await broker.inspect(root)).identity,
      outputDirectoryIdentity: outputRoot.identity, format: 'txt', sourceSha256: digest,
      input: { indexSha256: digest, indexBytes: 500, indexIdentity: sourceInfo.identity } },
  };
  const frame = encodeFrame(request);
  assert.ok(frame.length < 4096, 'the 2 MiB image must stay outside the Sidecar frame');
  const renderFrame = encodeFrame({ ...request, method: 'sensitive.region-render',
    params: { ...request.params, input: { ...request.params.input, planDigest: digest } } });
  assert.ok(renderFrame.length < 4096);
  await assert.rejects(broker.copyNew(sourceFile, target, {
    identity: sourceInfo.identity, anchor: source, anchorIdentity: sourceRoot.identity,
    destinationAnchor: output, destinationAnchorIdentity: outputRoot.identity,
    expectedSha256: digest, maxBytes: 4 * 1024 * 1024,
  }));
  const wrong = join(output, 'wrong.png');
  await assert.rejects(broker.copyNew(sourceFile, wrong, {
    identity: sourceInfo.identity, anchor: source, anchorIdentity: sourceRoot.identity,
    destinationAnchor: output, destinationAnchorIdentity: outputRoot.identity,
    expectedSha256: '0'.repeat(64), maxBytes: 4 * 1024 * 1024,
  }));
  await assert.rejects(readFile(wrong));
  const hardlink = join(source, 'link.png');
  await link(sourceFile, hardlink);
  await assert.rejects(broker.copyNew(hardlink, join(output, 'link.png'), {
    anchor: source, anchorIdentity: sourceRoot.identity,
    destinationAnchor: output, destinationAnchorIdentity: outputRoot.identity,
    expectedSha256: digest, maxBytes: 4 * 1024 * 1024,
  }));
  const oversize = join(source, 'oversize.png');
  const tooLarge = Buffer.alloc(4 * 1024 * 1024 + 1, 53);
  await writeFile(oversize, tooLarge);
  const largeInfo = await broker.inspect(oversize);
  const largeTarget = join(output, 'oversize.png');
  await assert.rejects(broker.copyNew(oversize, largeTarget, {
    identity: largeInfo.identity, anchor: source, anchorIdentity: sourceRoot.identity,
    destinationAnchor: output, destinationAnchorIdentity: outputRoot.identity,
    expectedSha256: createHash('sha256').update(tooLarge).digest('hex'), maxBytes: 4 * 1024 * 1024,
  }), { code: 'PATH_LIMIT' });
  await assert.rejects(readFile(largeTarget));
});
