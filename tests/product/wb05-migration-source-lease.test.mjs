import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

test('WB05 migration holds originals above generation limit without widening generation reads', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-migration-source-'));
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const path = join(root, 'original.bin'), bytes = Buffer.alloc(1048577, 17);
  await writeFile(path, bytes);
  const check = { anchor: root, anchorIdentity: (await broker.inspect(root)).identity,
    identity: (await broker.inspect(path)).identity, expectedBytes: bytes.length,
    expectedSha256: createHash('sha256').update(bytes).digest('hex') };
  await assert.rejects(broker.holdFile(path, check), { code: 'PATH_LIMIT' });
  const held = await broker.holdSourceFile(path, check);
  assert.equal(held.bytes, bytes.length);
  await assert.rejects(writeFile(path, 'changed'));
  await assert.rejects(broker.readHeldFile(held.leaseId), { code: 'PATH_LIMIT' });
  await broker.copySourceNew(path, join(root, 'copy.bin'), { ...check,
    destinationAnchor: root, destinationAnchorIdentity: check.anchorIdentity });
  assert.deepEqual(await readFile(join(root, 'copy.bin')), bytes);
  assert.equal((await broker.inspect(join(root, 'copy.bin'))).readonly, true);
  await assert.rejects(writeFile(join(root, 'copy.bin'), 'changed'));
  await broker.releaseHeld(held.leaseId);
  await writeFile(path, 'released');
});
