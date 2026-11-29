import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { createCaseController } from '../../desktop/electron/case/case-controller.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { listRestoreCases } from '../../desktop/electron/restore/batch.ts';

test('historical case discovery reads registered V1 and V2 cases without opening, repairing or trusting a broken case', async t => {
  const base = await mkdtemp(join(tmpdir(), 'restore-catalog-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const internal = join(base, 'workspaces');
  const session = new CaseSessionRegistry();
  const store = new WorkspaceStore(internal, '0.1.0');
  const controller = createCaseController({ store, session, installRoot: process.cwd(), recoveryRoot: join(base, 'recovery'),
    scanTimeoutMs: 60_000, enforceLegacyReadOnly: true });
  const list = () => listRestoreCases(store, controller, () => {});
  const originalSession = session.snapshot();
  assert.deepEqual(await list(), []);
  await assert.rejects(readdir(internal), { code: 'ENOENT' });

  for (const dir of ['first', 'second', 'interrupted']) await mkdir(join(base, dir));
  const first = await store.create(join(base, 'first'), '旧案甲');
  const second = await store.createV2(join(base, 'second'), '新案乙');
  const pending = await store.createV2(join(base, 'interrupted'), '中断案');
  const marker = join((await store.restoreContext(second.workspaceId)).storage.publishRoot, 'publication-format.v2.json');
  const otherMarker = join((await store.restoreContext(pending.workspaceId)).storage.publishRoot, 'publication-format.v2.json');
  store.activateProductStoragePolicy();
  const pendingJournal = join(internal, pending.workspaceId, '04_审计与恢复', '.transaction.json');
  await writeFile(pendingJournal, 'interrupted');
  await mkdir(join(internal, randomUUID()));
  await mkdir(join(internal, 'non-workspace'));
  const cases = await list();
  assert.deepEqual(cases.map(row => row.caseLabel).sort(), ['新案乙', '旧案甲'].sort());
  for (const row of cases) {
    assert.deepEqual(Object.keys(row).sort(), ['workspaceId', 'caseLabel', 'createdAt', 'updatedAt', 'status', 'tokenCount'].sort());
    assert.equal(row.status, row.workspaceId === first.workspaceId ? 'needs-migration' : 'empty');
    assert.equal(row.tokenCount, 0);
  }
  assert.equal(await readFile(pendingJournal, 'utf8'), 'interrupted');
  assert.deepEqual(session.snapshot(), originalSession);
  let used = false;
  const attempt = id => controller.withArtifactRestoreMapping(id, async () => { used = true; });
  await assert.rejects(attempt(first.workspaceId), { code: 'MIGRATION_REQUIRED' });
  assert.equal(used, false);
  const workspaces = createWorkspaceController(store, async () => assert.fail('Unexpected path dialog'));
  const open = fields => workspaces.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open-registered', ...fields });
  const opened = await open({ workspaceId: first.workspaceId });
  assert.equal(opened.workspace?.workspaceId, first.workspaceId);
  assert.equal(opened.workspace?.storageFormat, 'legacy-v1');
  assert.equal((await open({ workspaceId: second.workspaceId, path: base })).error.code, 'INVALID_REQUEST');

  const pointer = join(internal, first.workspaceId, '00_任务配置', 'current.json');
  const realPointer = await readFile(pointer, 'utf8');
  await writeFile(pointer, JSON.stringify({ ...JSON.parse(realPointer), manifestSha256: '0'.repeat(64) }));
  assert.deepEqual((await list()).map(row => row.workspaceId), [second.workspaceId]);
  await assert.rejects(attempt(first.workspaceId));
  assert.equal(used, false);
  await writeFile(pointer, realPointer);

  await writeFile(marker, await readFile(otherMarker));
  assert.deepEqual((await list()).map(row => row.workspaceId), [first.workspaceId]);
  assert.equal((await open({ workspaceId: second.workspaceId })).ok, false);
  const status = await workspaces.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'status' });
  assert.equal(status.workspace?.workspaceId, first.workspaceId);
  await assert.rejects(attempt(second.workspaceId));
  assert.equal(used, false);
  assert.equal(await readFile(pendingJournal, 'utf8'), 'interrupted');
  assert.deepEqual(session.snapshot(), originalSession);
});
