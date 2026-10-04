import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

async function fixture(t, options = {}) {
  const repo = resolve('.'), root = await mkdtemp(join(repo, '.wb04a-pin-'));
  assert.match(relative(repo, root), /^\.wb04a-pin-[A-Za-z0-9]+$/u);
  const internal = join(root, 'internal'), parent = join(root, 'publish');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0', options);
  const workspace = await store.create(parent, '合成身份钉定案件');
  const binding = { owner: randomUUID(), workspaceId: workspace.workspaceId, jobId: randomUUID() };
  const publication = join(parent, '02_Agent脱敏材料');
  const pin = join(internal, workspace.workspaceId, '00_任务配置/publication-root.json');
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  return { root, internal, parent, store, workspace, binding, publication, pin, broker };
}

test('creation persists approved parent and publication identities before its journal disappears', async t => {
  const f = await fixture(t), pin = JSON.parse(await readFile(f.pin, 'utf8')).payload;
  assert.equal(pin.workspaceId, f.workspace.workspaceId);
  assert.equal(pin.parentIdentity, (await f.broker.inspect(f.parent)).identity);
  assert.equal(pin.rootIdentity, (await f.broker.inspect(f.publication)).identity);
  const service = new PathGrantService(new WorkspaceStore(f.internal, '0.1.0'));
  try { assert.equal((await service.grantPublisher(f.binding, randomUUID())).role, 'publisher'); }
  finally { await service.close(); }
});

test('fresh service refuses replacement parent even when original publication identity is preserved', async t => {
  const f = await fixture(t), originalRoot = (await f.broker.inspect(f.publication)).identity;
  const oldParent = join(f.root, 'old-parent');
  await rename(f.parent, oldParent); await mkdir(f.parent);
  await rename(join(oldParent, '02_Agent脱敏材料'), f.publication);
  assert.equal((await f.broker.inspect(f.publication)).identity, originalRoot);
  const service = new PathGrantService(new WorkspaceStore(f.internal, '0.1.0'));
  try { await assert.rejects(service.grantPublisher(f.binding, randomUUID()), error => error.code === 'PATH_CHANGED'); }
  finally { await service.close(); }
});

test('fresh service refuses a valid-looking replacement publication root under original parent', async t => {
  const f = await fixture(t), oldRoot = join(f.root, 'old-publication');
  await rename(f.publication, oldRoot); await cp(oldRoot, f.publication, { recursive: true });
  const service = new PathGrantService(new WorkspaceStore(f.internal, '0.1.0'));
  try { await assert.rejects(service.grantPublisher(f.binding, randomUUID()), error => error.code === 'PATH_CHANGED'); }
  finally { await service.close(); }
});

test('missing creation pin closes publication authorization without silently repinning an old case', async t => {
  const f = await fixture(t); await rm(f.pin, { force: true });
  const service = new PathGrantService(new WorkspaceStore(f.internal, '0.1.0'));
  try { await assert.rejects(service.grantPublisher(f.binding, randomUUID()), error => error.code === 'PATH_RECOVERY'); }
  finally { await service.close(); }
});

test('damaged pin is refused rather than replaced with current physical identities', async t => {
  const f = await fixture(t), record = JSON.parse(await readFile(f.pin, 'utf8'));
  record.sha256 = '0'.repeat(64); await writeFile(f.pin, JSON.stringify(record));
  const service = new PathGrantService(new WorkspaceStore(f.internal, '0.1.0'));
  try { await assert.rejects(service.grantPublisher(f.binding, randomUUID()), error => error.code === 'PATH_RECOVERY'); }
  finally { await service.close(); }
  assert.equal(JSON.parse(await readFile(f.pin, 'utf8')).sha256, record.sha256);
});

test('interruption after durable pin write recovers idempotently and retains original identity', async t => {
  const f = await fixture(t), secondParent = join(f.root, 'second-parent'); await mkdir(secondParent);
  const store = new WorkspaceStore(f.internal, '0.1.0', { checkpoint: async point => {
    if (point === 'creation:publication-binding') throw Error('acceptance interruption');
  } });
  await assert.rejects(store.create(secondParent, '合成中断案件'), /acceptance interruption/u);
  const reopened = new WorkspaceStore(f.internal, '0.1.0'); await reopened.recover(); await reopened.recover();
  const ids = (await readdir(f.internal)).filter(id => /^[a-f0-9-]{36}$/u.test(id));
  const created = await reopened.open(ids.find(id => id !== f.workspace.workspaceId));
  const service = new PathGrantService(reopened);
  try { assert.equal((await service.grantPublisher({ ...f.binding, workspaceId: created.workspaceId }, randomUUID())).role, 'publisher'); }
  finally { await service.close(); }
});
