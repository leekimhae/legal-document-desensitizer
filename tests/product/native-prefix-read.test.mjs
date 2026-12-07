import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, realpath, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { importLimits } from '../../desktop/shared/import-contract.ts';

test('Electron accepts a 1 GiB source receipt and budgets copy and lease rechecks by size', async t => {
  const broker = new NativePathBroker();
  const leaseId = randomUUID(), identity = '00000000:0000000000000001', sha256 = 'a'.repeat(64);
  const held = { leaseId, identity, bytes: 1073741824, sha256 };
  const check = { anchor: 'root', anchorIdentity: identity, identity, expectedSha256: sha256 };
  const observed = new Map();
  t.mock.method(broker, 'request', async (op, _path, options, timeout) => {
    observed.set(op, { options, timeout });
    if (op === 'hold-source-file') return held;
    if (op === 'copy-source-new') return { identity, bytes: held.bytes, sha256 };
    if (op === 'activate-held') return { ...held, bytes: 1 };
    if (op === 'release-held') return { applied: true };
    throw Error('unexpected request: ' + op);
  });
  await assert.rejects(broker.holdSourceFile('source.pdf', { ...check, expectedBytes: held.bytes + 1 }),
    { code: 'PATH_LIMIT' });
  assert.equal(observed.size, 0);
  assert.deepEqual(await broker.holdSourceFile('source.pdf', { ...check, expectedBytes: held.bytes }), held);
  const copy = await broker.copySourceNew('source.pdf', 'copy.pdf',
    { ...check, destinationAnchor: 'root', destinationAnchorIdentity: identity });
  assert.equal(copy.bytes, held.bytes);
  assert.equal(observed.get('copy-source-new').options.maxBytes, held.bytes);
  assert.ok(observed.get('copy-source-new').timeout > observed.get('hold-source-file').timeout);
  await broker.activateHeld('activation', Buffer.of(1), { ...check, leases: [leaseId] });
  assert.ok(observed.get('activate-held').timeout > 15000);
  await broker.releaseHeld(leaseId);
  await broker.activateHeld('activation', Buffer.of(1), { ...check, leases: [] });
  assert.equal(observed.get('activate-held').timeout, 15000);
});

test('native broker reads only a pinned header from a page larger than its full-read limit', {
  skip: process.platform !== 'win32',
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-prefix-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'page.png');
  const image = Buffer.alloc(1_100_000);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(image);
  image.writeUInt32BE(2400, 16);
  image.writeUInt32BE(2400, 20);
  image[24] = 8; image[25] = 2;
  await writeFile(path, image);
  const broker = new NativePathBroker();
  try {
    const info = await broker.inspect(path);
    const prefix = await broker.readPrefix(path, 26, { identity: info.identity });
    assert.deepEqual(prefix, image.subarray(0, 26));
    await assert.rejects(broker.readPrefix(path, 26, { identity: '00000000:0000000000000000' }),
      { code: 'PATH_CHANGED' });
  } finally { await broker.close(); }
});

test('native source probes, hashes, leases and copies a 40 MiB PDF and rejects over 1 GiB', {
  skip: !['win32', 'darwin'].includes(process.platform),
}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'native-source-capacity-')));
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const path = join(root, 'source.pdf'), destination = join(root, 'copy.pdf');
  await writeFile(path, '%PDF-1.7\n');
  const size = 40 * 1024 ** 2;
  await truncate(path, size);
  const referenceHash = createHash('sha256');
  for await (const chunk of createReadStream(path)) referenceHash.update(chunk);
  const expectedSha256 = referenceHash.digest('hex');
  const rootIdentity = (await broker.inspect(root)).identity;
  const info = await broker.inspect(path);
  assert.equal(info.bytes, size);
  const check = { anchor: root, anchorIdentity: rootIdentity, identity: info.identity };
  assert.equal(await broker.hash(path, { ...check, maxBytes: size }), expectedSha256);
  const sourceCheck = { ...check, expectedBytes: size, expectedSha256 };
  const held = await broker.holdSourceFile(path, sourceCheck);
  assert.equal(held.bytes, size);
  await assert.rejects(broker.readHeldFile(held.leaseId), { code: 'PATH_LIMIT' });
  await assert.rejects(broker.holdFile(path, sourceCheck), { code: 'PATH_LIMIT' });
  const copyCheck = { ...check, destinationAnchor: root, destinationAnchorIdentity: rootIdentity, expectedSha256 };
  await assert.rejects(broker.copySourceNew(path, destination, { ...copyCheck, expectedSha256: '0'.repeat(64) }),
    { code: 'PATH_CHANGED' });
  assert.deepEqual(await readdir(root), ['source.pdf']);
  const copied = await broker.copySourceNew(path, destination, copyCheck);
  assert.equal(copied.bytes, size);
  assert.equal((await broker.inspect(destination)).readonly, true);
  assert.equal(await broker.hash(destination, { identity: copied.identity, maxBytes: size }), expectedSha256);
  await broker.releaseHeld(held.leaseId);
  await truncate(path, importLimits.fileBytes + 1);
  assert.equal((await broker.inspect(path)).bytes, 1073741825);
  await assert.rejects(broker.hash(path, { ...check, maxBytes: importLimits.fileBytes }), { code: 'PATH_LIMIT' });
  await assert.rejects(broker.holdSourceFile(path, { ...sourceCheck, expectedBytes: importLimits.fileBytes }),
    { code: 'PATH_LIMIT' });
  await assert.rejects(broker.copySourceNew(path, join(root, 'oversize.pdf'), copyCheck), { code: 'PATH_LIMIT' });
  await truncate(path, 0);
  const emptyCheck = { ...copyCheck, expectedSha256: createHash('sha256').digest('hex'), maxBytes: 1 };
  const emptyCopy = join(root, 'empty.pdf');
  assert.equal((await broker.copySourceNew(path, emptyCopy, emptyCheck)).bytes, 0);
  assert.equal((await broker.inspect(emptyCopy)).readonly, true);
  await assert.rejects(broker.copyNew(path, join(root, 'image.png'), emptyCheck), { code: 'PATH_LIMIT' });
});
