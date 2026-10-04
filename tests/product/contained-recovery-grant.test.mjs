import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rename, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { recoverPathLease } from '../../desktop/electron/paths/path-recovery.ts';
import { serializePathLease } from '../../desktop/electron/paths/path-recovery.ts';
const sid = 'S-1-15-2-109-209-309-409-509-609-709';
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb04b-recovery-grant-'));
  const internal = join(root, 'internal'), publish = join(root, 'publish');
  await mkdir(internal); await mkdir(publish);
  const store = new WorkspaceStore(internal, '0.1.0');
  const created = await store.create(publish, '恢复权限合成案件');
  const caseRoot = join(internal, created.workspaceId), directory = join(caseRoot, '04_审计与恢复');
  const broker = new NativePathBroker(), service = new PathGrantService(store, { broker });
  let abandoned = false;
  t.after(async () => { try { if (!abandoned) await service.close(); } finally { await broker.close(); await rm(root, { recursive: true, force: true }); } });
  return { root, store, caseRoot, directory, broker, service,
    abandon: () => { abandoned = true; }, binding: { owner: randomUUID(), workspaceId: created.workspaceId, jobId: randomUUID() },
    publishRoot: join(publish, '02_Agent脱敏材料') };
}
test('recovery grant names only fixed internal artifacts and revokes a renamed staged file', async t => {
  const f = await fixture(t);
  assert.equal(typeof f.service.grantContainedRecovery, 'function');
  const stage = join(f.directory, '.recovered-mapping.json.staging');
  const target = join(f.directory, 'recovered-mapping.json');
  const sentinel = join(f.directory, 'unrelated.json');
  await writeFile(sentinel, 'preserved');
  const grant = await f.service.grantContainedRecovery(f.binding);
  await f.service.applyAcl(grant.id, f.binding, sid);
  const journal = JSON.parse(await readFile(join(f.directory, '.path-lease.json'), 'utf8')).payload;
  assert.equal(journal.schemaVersion, 10);
  assert.deepEqual(journal.targets.map(t => t.resource.path).sort(),
    [f.caseRoot, f.directory, stage, join(f.directory, 'audit-log.jsonl')].sort());
  await f.broker.checkAclAbsent(sentinel, sid);
  await writeFile(stage, 'synthetic engine product');
  await rename(stage, target);
  await f.service.revoke(grant.id, f.binding);
  await f.broker.checkAclAbsent(target, sid);
  await f.broker.checkAclAbsent(f.directory, sid);
  assert.equal(await readFile(target, 'utf8'), 'synthetic engine product');
  assert.equal(await readFile(sentinel, 'utf8'), 'preserved');
  assert.equal((await readdir(f.directory)).includes('.path-lease.json'), false);
});
test('restart cleanup derives renamed/staged reaches even if a checksummed detail is omitted', async t => {
  const f = await fixture(t);
  assert.equal(typeof f.service.grantContainedRecovery, 'function');
  const grant = await f.service.grantContainedRecovery(f.binding);
  await f.service.applyAcl(grant.id, f.binding, sid);
  const journalPath = join(f.directory, '.path-lease.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')).payload;
  journal.targets = journal.targets.filter(t => t.access !== 'publish-file');
  await writeFile(journalPath, serializePathLease(journal));
  f.abandon(); await f.broker.close();
  const fresh = new NativePathBroker();
  try {
    assert.equal(await recoverPathLease(fresh, f.caseRoot, f.binding.workspaceId,
      async () => ({ publishRoot: f.publishRoot })), 1);
    await fresh.checkAclAbsent(join(f.directory, 'audit-log.jsonl'), sid);
    await fresh.checkAclAbsent(f.directory, sid);
    assert.equal((await readdir(f.directory)).includes('.recovered-mapping.json.staging'), false);
    assert.equal((await readdir(f.directory)).includes('.path-lease.json'), false);
  } finally { await fresh.close(); }
  // Restart recovery reclaimed the original owner's lease; use a new service
  // for subsequent work rather than treating its obsolete in-memory lease as live.
});
