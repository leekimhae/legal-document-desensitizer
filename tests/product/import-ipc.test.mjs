import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { createWorkspaceBridge } from '../../desktop/shared/workspace-client.ts';

const req = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), action, ...extra });
test('import action is scoped to active case, validates both sides and survives a real disk reopen', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 't022-ipc-'));
  t.after(async () => { const child = relative(resolve(tmpdir()), resolve(root)); assert.ok(!isAbsolute(child) && child.startsWith('t022-ipc-') && !child.includes('..')); await rm(root, { recursive: true, force: true }); });
  const internal = join(root, '内部'); const parent = join(root, '发布'); const source = join(root, 'source.txt');
  await mkdir(internal); await mkdir(parent); await writeFile(source, 'synthetic source');
  const store = new WorkspaceStore(internal, '0.1.0'); let folder = parent; let selected; let calls = 0;
  const controller = createWorkspaceController(store, async () => folder, async () => { calls++; return selected; });
  const api = createWorkspaceBridge(async (_channel, raw) => controller.handle(raw));
  assert.equal((await api.request(req('import-files'))).error.code, 'IMPORT_NO_WORKSPACE'); assert.equal(calls, 0);
  const created = await api.request(req('create', { caseLabel: 'A' })); assert.equal(created.ok, true);
  assert.equal((await api.request(req('import-files', { paths: [source] }))).error.code, 'INVALID_REQUEST'); assert.equal(calls, 0);
  assert.equal((await api.request(req('import-files'))).cancelled, true);
  selected = [source]; const result = await api.request(req('import-files'));
  assert.equal(result.ok, true); assert.equal(result.imports.documents.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /sourcePath|selectionRoot|内部/);
  const listed = await api.request(req('list-imports')); assert.deepEqual(listed.imports, result.imports);
  folder = join(internal, created.workspace.workspaceId);
  const reopened = createWorkspaceController(store, async () => folder);
  assert.equal((await reopened.handle(req('open'))).ok, true);
  assert.deepEqual((await reopened.handle(req('list-imports'))).imports, result.imports);
  const hostile = createWorkspaceBridge(async (_channel, input) => ({ ...result, requestId: input.requestId, imports: { ...result.imports, sourcePath: 'PRIVATE' } }));
  assert.equal((await hostile.request(req('list-imports'))).error.code, 'INVALID_RESPONSE');
});

test('window invalidation while picking files cannot start an import', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 't022-lifecycle-'));
  t.after(async () => { const child = relative(resolve(tmpdir()), resolve(root)); assert.ok(!isAbsolute(child) && child.startsWith('t022-lifecycle-') && !child.includes('..')); await rm(root, { recursive: true, force: true }); });
  const internal = join(root, '内部'); const parent = join(root, '发布'); await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0'); let alive = true; let resume;
  const controller = createWorkspaceController(store, async () => parent, () => new Promise((done) => { resume = done; }));
  await controller.handle(req('create', { caseLabel: 'A' }));
  const running = controller.handle(req('import-folder'), () => alive);
  while (!resume) await new Promise((done) => setImmediate(done));
  assert.equal((await controller.handle(req('open'))).error.code, 'BUSY');
  alive = false; resume([root]);
  assert.equal((await running).error.code, 'FORBIDDEN');
  assert.deepEqual((await controller.handle(req('list-imports'))).imports.documents, []);
});
