import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

// WB-03.  Where a case may be created *from*.
//
// The window board drives `create` through the real interface, and on 2026-09-22 that call
// was answered `WORKSPACE_INVALID` ("工作区结构或清单校验未通过，已停止操作。") before any
// tree was written.  The board's injected picker returns one constant for both kinds of
// choice - a directory that is right for `open` and, as it turned out, illegal for `create`.
//
// This file separates the candidate reasons rather than picking one: a directory inside the
// internal root, a directory that is an existing case root, and a directory already holding
// a publication tree are three different inputs, and they do not have to fail for the same
// reason or with the same code.  The product's validation is not relaxed anywhere here - the
// check is about which inputs are legal.

const storeUrl = new URL('../../desktop/electron/workspace/workspace-store.ts', import.meta.url);
const controllerUrl = new URL('../../desktop/electron/workspace/workspace-controller.ts', import.meta.url);

/** The exact words the report carried, so the reproduction is checkable against it. */
const REPORTED_MESSAGE = '工作区结构或清单校验未通过，已停止操作。';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-create-'));
  t.after(async () => {
    const child = relative(resolve(tmpdir()), resolve(root));
    assert.ok(!isAbsolute(child) && child.startsWith('wb03-create-') && !child.includes('..'));
    await rm(root, { recursive: true, force: true });
  });
  const { WorkspaceStore } = await import(storeUrl);
  const { createWorkspaceController } = await import(controllerUrl);
  const internal = join(root, '内部');
  await mkdir(internal);
  const store = new WorkspaceStore(internal, '0.1.0');

  // An existing case, created the way the product creates one: from a publish parent of
  // its own. Afterwards that parent holds this minute's publication tree, so it is also the
  // "already occupied" input.
  const occupied = join(root, '成果');
  await mkdir(occupied);
  const existing = await store.createV2(occupied, '既有案件');
  const caseRoot = join(internal, existing.workspaceId);
  // Both are empty and fresh; they differ only in whether they sit inside the internal root.
  const freshOutside = join(root, '新的成果');
  const freshInside = join(internal, '在内部根里的空目录');
  await mkdir(freshOutside); await mkdir(freshInside);
  return { root, internal, store, createWorkspaceController, existing, caseRoot, occupied, freshOutside, freshInside };
}

const request = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), action, ...extra });
const create = (controller, chosen) => controller.handle(request('create', { caseLabel: '最小创建场景' }),
  () => true).then(async (response) => ({ response, chosen }));

test('the reported failure reproduces: an existing case root is not a legal creation parent', async (t) => {
  const { store, createWorkspaceController, caseRoot } = await fixture(t);
  const controller = createWorkspaceController(store, async () => caseRoot);
  const { response } = await create(controller, caseRoot);
  assert.equal(response.ok, false, 'a case root must not be accepted as a creation parent');
  assert.equal(response.error.code, 'WORKSPACE_INVALID');
  assert.equal(response.error.message, REPORTED_MESSAGE);
});

test('what makes it illegal is being inside the internal root, not being a case root', async (t) => {
  const { store, createWorkspaceController, freshInside } = await fixture(t);
  const controller = createWorkspaceController(store, async () => freshInside);
  const { response } = await create(controller, freshInside);
  assert.equal(response.ok, false,
    'an empty directory inside the internal root is refused too, so the rule is about the parent\'s position');
  assert.equal(response.error.code, 'WORKSPACE_INVALID');
});

test('an occupied parent is a different branch, with its own code', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 23, 6) });
  const { store, createWorkspaceController, occupied } = await fixture(t);
  const controller = createWorkspaceController(store, async () => occupied);
  const { response } = await create(controller, occupied);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'WORKSPACE_COLLISION',
    'being occupied is answered by the collision branch, so the two failures cannot be summarised as one');
});

test('a fresh parent outside the internal root creates the case, with the fixed tree', async (t) => {
  const { store, createWorkspaceController, internal, freshOutside, root } = await fixture(t);
  const controller = createWorkspaceController(store, async () => freshOutside);
  const { response } = await create(controller, freshOutside);
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.equal(response.workspace.caseLabel, '最小创建场景');
  assert.equal(response.workspace.storageFormat, 'activation-v2');
  assert.deepEqual((await readdir(join(internal, response.workspace.workspaceId))).sort(),
    ['00_任务配置', '01_原始材料', '02_解析中间产物', '03_实体与映射', '04_审计与恢复', '05_发布暂存', 'storage-format.v2.json']);
  assert.match(response.workspace.publishRootName, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/u);
  assert.deepEqual((await readdir(join(freshOutside, response.workspace.publishRootName))).sort(),
    ['activation-v2', 'publication-format.v2.json', 'versions']);
  // The two trees are disjoint: neither one is inside the other.
  const inside = (a, b) => { const rel = relative(a, b); return rel === '' || (!isAbsolute(rel) && !rel.startsWith('..')); };
  assert.equal(inside(join(root, '内部'), freshOutside), false);
});

test('the same constant the board injects is right for open, which is why it survived', async (t) => {
  const { store, createWorkspaceController, caseRoot, existing } = await fixture(t);
  const controller = createWorkspaceController(store, async () => caseRoot);
  const response = await controller.handle(request('open'), () => true);
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.equal(response.workspace.workspaceId, existing.workspaceId);
});
