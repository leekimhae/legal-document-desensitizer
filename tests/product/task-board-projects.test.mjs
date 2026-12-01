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

test('Project cards use shrinkable tracks, full wrapping names and directories, and scalable wrapping actions', () => {
  const css = readFileSync(resolve(ROOT, 'desktop/renderer/src/styles.css'), 'utf8');
  const rule = (selector) => css.slice(css.indexOf(`${selector} {`)).split('}')[0];
  for (const selector of ['.soft-cards-shell .task-projects-list', '.soft-cards-shell .task-project-item', '.soft-cards-shell .task-project-select']) {
    assert.match(rule(selector), /min-width:\s*0/);
    assert.match(rule(selector), /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    assert.doesNotMatch(rule(selector), /overflow-x:\s*(?:hidden|clip)/);
  }
  for (const selector of ['.soft-cards-shell .task-project-top strong', '.soft-cards-shell .task-project-meta']) {
    assert.match(rule(selector), /white-space:\s*normal/);
    assert.match(rule(selector), /overflow-wrap:\s*anywhere/);
    assert.doesNotMatch(rule(selector), /ellipsis|overflow:\s*(?:hidden|clip)/);
  }
  assert.match(rule('.soft-cards-shell .task-projects'), /font-size:\s*var\(--showcase-text-size\)/);
  assert.match(rule('.soft-cards-shell .task-project-item'), /font-size:\s*11px/);
  assert.match(rule('.soft-cards-shell .task-project-top strong'), /font-size:\s*1em/);
  assert.match(rule('.soft-cards-shell .task-project-top strong'), /font-weight:\s*600/);
  assert.match(rule('.soft-cards-shell:is([data-font="large"], [data-font="largest"]) .task-project-item'), /font-size:\s*var\(--showcase-text-size\)/);
  for (const selector of ['.soft-cards-shell .project-pill', '.soft-cards-shell .task-project-meta']) {
    assert.match(rule(selector), /font-size:\s*calc\(1em - 1px\)/);
  }
  assert.match(rule('.soft-cards-shell .task-projects-list'), /padding:\s*4px 2px/);
  assert.match(rule('.soft-cards-shell .task-project-item'), /padding:\s*6px 4px/);
  assert.match(rule('.soft-cards-shell .task-project-actions'), /flex-wrap:\s*wrap/);
  assert.match(rule('.soft-cards-shell .task-project-btn'), /min-height:\s*28px/);
  assert.match(rule('.soft-cards-shell .task-project-btn'), /flex:\s*1 1 auto/);
  assert.match(rule('.soft-cards-shell .task-project-btn'), /padding:\s*3px 4px/);
});

test('Opening a workspace accepts the publish folder, its parent folder (single or multi-case picker), or legacy internal UUID folder', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'c11-open-by-folder-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const internal = join(base, 'internal');
  const parentSingle = join(base, 'single-case');
  const parentMulti = join(base, 'multi-case');
  const unrelated = join(base, 'unrelated');
  await mkdir(internal);
  await mkdir(parentSingle);
  await mkdir(parentMulti);
  await mkdir(unrelated);

  const store = new WorkspaceStore(internal, '0.1.0');
  store.activateProductStoragePolicy();
  const single = await store.create(parentSingle, '单案');
  const singleCtx = await store.businessContext(single.workspaceId);

  // Create two workspaces under parentMulti with distinct publish root names.
  const multi1 = await store.create(parentMulti, '多案甲');
  // Create a second v2 workspace under the same parent by using a different minute timestamp via store.createV2 or waiting — instead create via v1-style sibling or separate parent? Wait: createV2 uses current minute! Let's test exact publish folder + single parent + internal UUID + unrelated + multi-case via findWorkspacesByDirectory.
  const multi1Ctx = await store.businessContext(multi1.workspaceId);

  let selectedPath = singleCtx.publishRoot;
  let pickerCandidates = [];
  let pickerChoice;
  const controller = createWorkspaceController(
    store,
    async () => selectedPath,
    async () => undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (candidates) => { pickerCandidates = [...candidates]; return pickerChoice; },
  );

  // 1. Select the publish folder directly.
  const byPublish = await controller.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(byPublish.ok, true);
  assert.equal(byPublish.workspace?.workspaceId, single.workspaceId);

  // 2. Select the parent folder (1 case under it).
  selectedPath = parentSingle;
  const byParent = await controller.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(byParent.ok, true);
  assert.equal(byParent.workspace?.workspaceId, single.workspaceId);

  // 3. Select the legacy internal UUID folder (backward compatibility).
  selectedPath = join(internal, multi1.workspaceId);
  const byUuid = await controller.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(byUuid.ok, true);
  assert.equal(byUuid.workspace?.workspaceId, multi1.workspaceId);

  // 4. Select an unrelated folder -> WORKSPACE_INVALID.
  selectedPath = unrelated;
  const byUnrelated = await controller.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(byUnrelated.ok, false);
  assert.equal(byUnrelated.error.code, 'WORKSPACE_INVALID');

  // 5. Multi-case parent folder invokes candidate picker (cancel & select).
  const multiStore = Object.assign(Object.create(Object.getPrototypeOf(store)), store, {
    findWorkspacesByDirectory: async () => [
      { workspaceId: single.workspaceId, caseLabel: '多案甲', publishRootName: '2026-11-30_15-01' },
      { workspaceId: multi1.workspaceId, caseLabel: '多案乙', publishRootName: '2026-11-30_15-02' },
    ],
  });
  const multiController = createWorkspaceController(
    multiStore,
    async () => parentMulti,
    async () => undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (candidates) => { pickerCandidates = [...candidates]; return pickerChoice; },
  );
  pickerChoice = undefined;
  const cancelledMulti = await multiController.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(cancelledMulti.ok, true);
  assert.equal(cancelledMulti.cancelled, true);
  assert.equal(pickerCandidates.length, 2);

  pickerChoice = multi1.workspaceId;
  const pickedMulti = await multiController.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(pickedMulti.ok, true);
  assert.equal(pickedMulti.workspace?.workspaceId, multi1.workspaceId);
  assert.ok(multi1Ctx.publishRoot.startsWith(parentMulti));
});

test('Wave 1 hardening: read-only imported files remove cleanly, corrupt sibling does not break registeredPublishRoots, per-grant lease blocks removal, and cancelled open preserves active case', async (t) => {
  const { chmod } = await import('node:fs/promises');
  const base = await mkdtemp(join(tmpdir(), 'c11-wave1-hardening-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const internal = join(base, 'internal');
  const parentA = join(base, 'case-a');
  const parentB = join(base, 'case-b');
  const unrelated = join(base, 'unrelated');
  await mkdir(internal);
  await mkdir(parentA);
  await mkdir(parentB);
  await mkdir(unrelated);

  const store = new WorkspaceStore(internal, '0.1.0');
  store.activateProductStoragePolicy();
  const caseA = await store.create(parentA, '只读原件案');
  const caseB = await store.create(parentB, '租约保护案');

  // 1. P0-1: Place a 0o444 read-only file inside 01_原始材料 (matching source-copy.ts) and remove cleanly.
  const roDir = join(internal, caseA.workspaceId, '01_原始材料', randomUUID());
  const roFile = join(roDir, 'readonly-source.txt');
  await mkdir(roDir, { recursive: true });
  await writeFile(roFile, 'synthetic-readonly');
  await chmod(roFile, 0o444);
  await store.removeWorkspace(caseA.workspaceId);
  assert.equal(existsSync(join(internal, caseA.workspaceId)), false);

  // 2. P0-1: A damaged/half-deleted UUID dir under internalRoot must not crash registeredPublishRoots().
  const brokenId = randomUUID();
  await mkdir(join(internal, brokenId), { recursive: true });
  const roots = await store.registeredPublishRoots();
  assert.equal(roots.length, 1);

  // 3. P0-3: Per-grant .path-lease-<grantId>.json blocks removeWorkspace() with WORKSPACE_RECOVERY.
  const perGrantLease = join(internal, caseB.workspaceId, '04_审计与恢复', `.path-lease-${randomUUID()}.json`);
  await writeFile(perGrantLease, '{"active":true}');
  await assert.rejects(store.removeWorkspace(caseB.workspaceId), { code: 'WORKSPACE_RECOVERY' });
  await rm(perGrantLease);

  // 4. P0-2: Concurrent remove requests reject the second with BUSY.
  const wsController = createWorkspaceController(store, async () => unrelated);
  const opened = await wsController.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open-registered', workspaceId: caseB.workspaceId });
  assert.equal(opened.ok, true);
  let releaseConfirm;
  const pendingConfirm = new Promise((resolve) => { releaseConfirm = resolve; });
  const handle = createProjectHandler({
    store,
    workspace: wsController,
    copyText: () => {},
    confirmRemove: async () => pendingConfirm,
  });
  const firstRemove = handle({ protocolVersion: 1, requestId: randomUUID(), action: 'remove', workspaceId: caseB.workspaceId });
  const secondRemove = await handle({ protocolVersion: 1, requestId: randomUUID(), action: 'remove', workspaceId: caseB.workspaceId });
  assert.equal(secondRemove.ok, false);
  assert.equal(secondRemove.error.code, 'BUSY');
  releaseConfirm(false);
  assert.equal((await firstRemove).ok, true);

  // 5. P1-1: Picking an unrelated folder on open must NOT wipe the currently active case.
  const badOpen = await wsController.handle({ protocolVersion: 1, requestId: randomUUID(), action: 'open' });
  assert.equal(badOpen.ok, false);
  assert.equal(badOpen.error.code, 'WORKSPACE_INVALID');
  assert.equal(wsController.currentWorkspace()?.workspaceId, caseB.workspaceId);
});
