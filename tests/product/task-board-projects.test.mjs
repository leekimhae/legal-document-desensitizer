import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { createProjectHandler } from '../../desktop/electron/workspace/projects-controller.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';

const ROOT = resolve('.');

test('TaskBoardProjects lists exported and in-progress projects, copies publishRoot without leaking paths, and confirms before safe removal', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'c11-task-projects-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const internal = join(base, 'internal');
  const parentA = join(base, 'case-a');
  const parentB = join(base, 'case-b');
  await mkdir(internal);
  await mkdir(parentA);
  await mkdir(parentB);

  const store = new WorkspaceStore(internal, '0.1.0');
  store.activateProductStoragePolicy();
  const caseA = await store.create(parentA, '甲案');
  const caseB = await store.create(parentB, '乙案');

  // Simulate caseA having a committed v2 publication successor.
  const ctxA = await store.businessContext(caseA.workspaceId);
  const successorFile = join(ctxA.publishRoot, 'activation-v2', 'successors', `next-${'a'.repeat(64)}.json`);
  await mkdir(join(ctxA.publishRoot, 'activation-v2', 'successors'), { recursive: true });
  await writeFile(successorFile, '{"synthetic":true}\n');
  const externalMarker = join(ctxA.publishRoot, 'versions', 'keep-me.txt');
  await writeFile(externalMarker, 'must-not-be-deleted');

  const session = new CaseSessionRegistry();
  const wsController = createWorkspaceController(store, async () => undefined, async () => undefined, undefined, undefined, undefined, session);
  const opened = await wsController.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open-registered', workspaceId: caseA.workspaceId });
  assert.equal(opened.ok, true);
  await session.settle(caseA.workspaceId);

  let copied = '';
  let confirmCalls = 0;
  let confirmResult = false;
  const handle = createProjectHandler({
    store,
    workspace: wsController,
    session,
    copyText: (text) => { copied = text; },
    confirmRemove: async () => { confirmCalls += 1; return confirmResult; },
  });

  // 1. List projects: caseA exported, caseB in-progress, no absolute paths in response.
  const listed = await handle({ protocolVersion: 1, requestId: randomUUID(), action: 'list' });
  assert.equal(listed.ok, true);
  assert.ok('projects' in listed.result);
  assert.equal(listed.result.projects.length, 2);
  const byId = new Map(listed.result.projects.map((p) => [p.workspaceId, p]));
  assert.equal(byId.get(caseA.workspaceId)?.status, 'exported');
  assert.equal(byId.get(caseB.workspaceId)?.status, 'in-progress');
  assert.ok(!JSON.stringify(listed).includes(base), 'list IPC response must not leak absolute host paths');

  // 2. Copy directory: writes exact publishRoot to clipboard, IPC returns only { copied: true }.
  const copyRes = await handle({ protocolVersion: 1, requestId: randomUUID(), action: 'copy-directory', workspaceId: caseA.workspaceId });
  assert.equal(copyRes.ok, true);
  assert.deepEqual(copyRes.result, { copied: true });
  assert.equal(copied, ctxA.publishRoot);
  assert.ok(!JSON.stringify(copyRes).includes(base), 'copy-directory IPC response must not leak paths');

  // 3. Remove cancelled: confirmation dialog called, zero disk mutations.
  confirmResult = false;
  const cancelledRes = await handle({ protocolVersion: 1, requestId: randomUUID(), action: 'remove', workspaceId: caseA.workspaceId });
  assert.equal(confirmCalls, 1);
  assert.equal(cancelledRes.ok, true);
  assert.deepEqual(cancelledRes.result, { cancelled: true });
  assert.equal(existsSync(join(internal, caseA.workspaceId)), true);
  assert.equal(wsController.currentWorkspace()?.workspaceId, caseA.workspaceId);

  // 4. Remove active workspace confirmed: drains session, clears active workspace, removes internal records, preserves external publishRoot.
  confirmResult = true;
  const removedRes = await handle({ protocolVersion: 1, requestId: randomUUID(), action: 'remove', workspaceId: caseA.workspaceId });
  assert.equal(confirmCalls, 2);
  assert.equal(removedRes.ok, true);
  assert.deepEqual(removedRes.result, { workspace: null });
  assert.equal(session.snapshot().workspaceId, null);
  assert.equal(wsController.currentWorkspace(), null);
  assert.equal(existsSync(join(internal, caseA.workspaceId)), false);
  assert.equal(existsSync(join(internal, `.v2-creation-${caseA.workspaceId}`)), false);
  assert.equal(existsSync(externalMarker), true, 'external desktop publish directory must NOT be deleted');

  // 5. Removing a workspace with an active crash transaction must fail with WORKSPACE_RECOVERY.
  await writeFile(join(internal, caseB.workspaceId, '04_审计与恢复', '.transaction.json'), '{"pending":true}');
  const blockedRes = await handle({ protocolVersion: 1, requestId: randomUUID(), action: 'remove', workspaceId: caseB.workspaceId });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.error.code, 'WORKSPACE_RECOVERY');
  assert.equal(existsSync(join(internal, caseB.workspaceId)), true);
});

test('TaskBoardProjects UI exposes scrollable list, open, copy-directory, and remove actions', () => {
  const tsx = readFileSync(resolve(ROOT, 'desktop/renderer/src/TaskBoardProjects.tsx'), 'utf8');
  const css = readFileSync(resolve(ROOT, 'desktop/renderer/src/styles.css'), 'utf8');
  assert.match(tsx, /data-task-projects/);
  assert.match(tsx, /data-action="open-project"/);
  assert.match(tsx, /data-action="copy-project-dir"/);
  assert.match(tsx, /data-action="remove-project"/);
  assert.match(css, /\.soft-cards-shell \.task-projects-list[^}]*overflow-y:\s*auto/);
});
