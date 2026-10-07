import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rename, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-activation-'));
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const info = await broker.inspect(root);
  return { root, broker, check: { anchor: root, anchorIdentity: info.identity } };
}
async function hold(broker, path, bytes, check) {
  const info = await broker.inspect(path, check);
  return broker.holdFile(path, { ...check, identity: info.identity,
    expectedBytes: Buffer.byteLength(bytes), expectedSha256: sha(bytes) });
}
const blockedWrite = error => ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);

test('WB05 activation primitives are exposed only on the Main native broker', () => {
  for (const name of ['holdFile', 'createHeldFile', 'activateHeld', 'releaseHeld'])
    assert.equal(typeof NativePathBroker.prototype[name], 'function', `missing ${name}`);
});

test('WB05 activation keeps predecessor and newly written material protected through insertion', async t => {
  const { root, broker, check } = await fixture(t);
  const old = join(root, 'previous.json'), next = join(root, 'next-object.json');
  await writeFile(old, 'old');
  const previous = await hold(broker, old, 'old', check);
  const candidate = await broker.createHeldFile(next, Buffer.from('new'), check);
  assert.equal(candidate.sha256, sha('new'));
  assert.equal(previous.sha256, sha('old'));
  for (const path of [old, next]) {
    await assert.rejects(writeFile(path, 'changed'), blockedWrite);
    await assert.rejects(rename(path, path + '.moved'), blockedWrite);
  }
  const target = join(root, 'next-H.json'), record = Buffer.from('{"generation":"synthetic"}');
  const result = await broker.activateHeld(target, record, { ...check, leases: [previous.leaseId, candidate.leaseId] });
  assert.equal(result.sha256, sha(record));
  assert.deepEqual(await readFile(target), record);
  await assert.rejects(writeFile(old, 'late-change'), blockedWrite);
  await assert.rejects(writeFile(next, 'late-change'), blockedWrite);
  await broker.releaseHeld(previous.leaseId);
  await broker.releaseHeld(candidate.leaseId);
  await writeFile(old, 'released');
  assert.deepEqual(await readFile(target), record, 'releasing leases must not delete a committed record');
  assert.deepEqual((await readdir(root)).sort(), ['next-H.json', 'next-object.json', 'previous.json']);
});

test('WB05 two real broker processes contend for one successor without overwriting the winner', async t => {
  const { root, broker: a, check } = await fixture(t);
  const b = new NativePathBroker(); t.after(() => b.close());
  const old = join(root, 'previous.json'); await writeFile(old, 'old');
  const first = await hold(a, old, 'old', check), second = await hold(b, old, 'old', check);
  const target = join(root, 'next-H.json');
  const records = [Buffer.from('writer-a'), Buffer.from('writer-b')];
  const results = await Promise.allSettled([
    a.activateHeld(target, records[0], { ...check, leases: [first.leaseId] }),
    b.activateHeld(target, records[1], { ...check, leases: [second.leaseId] }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const loser = results.find(result => result.status === 'rejected');
  assert.equal(loser.reason.code, 'PATH_COLLISION');
  const winner = results.findIndex(result => result.status === 'fulfilled');
  assert.deepEqual(await readFile(target), records[winner]);
  assert.equal(await readFile(old, 'utf8'), 'old');
  assert.deepEqual((await readdir(root)).sort(), ['next-H.json', 'previous.json']);
  await b.close();
});

test('WB05 a pre-existing successor remains untouched and no temporary record remains', async t => {
  const { root, broker, check } = await fixture(t);
  const old = join(root, 'old'); await writeFile(old, 'before');
  const lease = await hold(broker, old, 'before', check);
  const record = join(root, 'occupied.json'); await writeFile(record, 'someone-else');
  await assert.rejects(broker.activateHeld(record, Buffer.from('ours'), { ...check, leases: [lease.leaseId] }), { code: 'PATH_COLLISION' });
  assert.equal(await readFile(record, 'utf8'), 'someone-else');
  assert.deepEqual((await readdir(root)).sort(), ['occupied.json', 'old']);
});

test('WB05 held-file checks refuse wrong digest, identity, size and changed roots', async t => {
  const { root, broker, check } = await fixture(t);
  const path = join(root, 'object'); await writeFile(path, 'bytes');
  const identity = (await broker.inspect(path)).identity;
  const correct = { ...check, identity, expectedBytes: 5, expectedSha256: sha('bytes') };
  for (const wrong of [{ expectedSha256: sha('other') }, { expectedBytes: 4 },
    { identity: '00000000:0000000000000000' }, { anchorIdentity: '00000000:0000000000000000' }])
    await assert.rejects(broker.holdFile(path, { ...correct, ...wrong }), { code: 'PATH_CHANGED' });
  await writeFile(path, 'no leaked handle');
});

test('WB05 empty files are valid and invalid or cross-session leases cannot activate', async t => {
  const { root, broker, check } = await fixture(t);
  const empty = join(root, 'empty');
  const held = await broker.createHeldFile(empty, Buffer.alloc(0), check);
  assert.equal(held.bytes, 0); assert.equal(held.sha256, sha(''));
  const other = new NativePathBroker(); t.after(() => other.close());
  const target = join(root, 'successor');
  await assert.rejects(other.activateHeld(target, Buffer.from('record'), { ...check, leases: [held.leaseId] }), { code: 'PATH_EXPIRED' });
  await assert.rejects(broker.activateHeld(target, Buffer.from('record'), { ...check, leases: [randomUUID()] }), { code: 'PATH_EXPIRED' });
  await assert.rejects(broker.activateHeld(target, Buffer.from('record'), { ...check, leases: [] }), { code: 'PATH_PROTOCOL' });
  await assert.rejects(broker.activateHeld(target, Buffer.from('record'), { ...check, leases: [held.leaseId, held.leaseId] }), { code: 'PATH_PROTOCOL' });
  await broker.releaseHeld(held.leaseId); await broker.releaseHeld(held.leaseId);
  await writeFile(empty, 'released');
  assert.deepEqual(await readdir(root), ['empty']);
});

test('WB05 record bounds and create-only collisions fail without modifying owned objects', async t => {
  const { root, broker, check } = await fixture(t);
  const path = join(root, 'object');
  const held = await broker.createHeldFile(path, Buffer.from('ours'), check);
  await assert.rejects(broker.createHeldFile(path, Buffer.from('overwrite'), check), { code: 'PATH_COLLISION' });
  await assert.rejects(broker.createHeldFile(join(root, 'too-large'), Buffer.alloc(1_048_577), check), { code: 'PATH_LIMIT' });
  await assert.rejects(broker.activateHeld(join(root, 'too-large-record'), Buffer.alloc(4097), { ...check, leases: [held.leaseId] }), { code: 'PATH_LIMIT' });
  await broker.releaseHeld(held.leaseId);
  assert.equal(await readFile(path, 'utf8'), 'ours');
  assert.deepEqual(await readdir(root), ['object']);
});

test('WB05 closing the native pipe releases held files without deleting their bytes', async t => {
  const { root, broker, check } = await fixture(t);
  const path = join(root, 'object'); await broker.createHeldFile(path, Buffer.from('ours'), check);
  await assert.rejects(writeFile(path, 'too-early'), blockedWrite);
  await broker.close();
  await writeFile(path, 'after-close');
  assert.equal(await readFile(path, 'utf8'), 'after-close');
});

test('WB05 createHeldFile refuses a leaf used as its own anchor before creating any file', async t => {
  const { root, broker } = await fixture(t);
  const path = join(root, 'invalid-anchor');
  await assert.rejects(broker.createHeldFile(path, Buffer.from('data'), {
    anchor: path, anchorIdentity: '00000000:0000000000000000',
  }));
  await assert.rejects(readFile(path), { code: 'ENOENT' });
});
