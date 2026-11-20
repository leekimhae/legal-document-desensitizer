import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdir, mkdtemp, readFile, rm, rmdir, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {importSelected} from '../../desktop/electron/import/import-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {RouteRecordStore} from '../../desktop/electron/sidecar/route-record-store.ts';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';

const sha = data => createHash('sha256').update(data).digest('hex');
const output = 'synthetic parsed text';

async function fixture(t, workspaceCount, materialsPerWorkspace) {
  const root = await mkdtemp(join(tmpdir(), 'route-recovery-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const store = new WorkspaceStore(join(root, 'workspaces'), '0.1.0');
  store.activateProductStoragePolicy();
  const sources = [];
  for (let index = 0; index < materialsPerWorkspace; index++) {
    const path = join(root, 'input-' + index + '.txt');
    await writeFile(path, 'synthetic source ' + index);
    sources.push(path);
  }
  const workspaces = [];
  for (let index = 0; index < workspaceCount; index++) {
    const parent = join(root, 'publication-' + index);
    await mkdir(parent);
    const {workspaceId} = await store.create(parent, 'Synthetic recovery ' + index);
    const {documents} = await importSelected(store, workspaceId, sources);
    assert.equal(documents.length, materialsPerWorkspace);
    const caseRoot = join(store.internalRoot, workspaceId);
    const jobsRoot = join(caseRoot, '02_解析中间产物');
    const routes = [];
    for (const document of documents) {
      const jobId = randomUUID(), routeJobId = randomUUID();
      const job = join(jobsRoot, jobId), route = join(jobsRoot, routeJobId);
      const markdown = join(job, 'document.md'), receipt = join(route, 'route.json');
      await mkdir(job);
      await mkdir(route);
      const row = {schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId,materialId:document.materialId,
        routeJobId,sourceSha256:document.sha256,mode:'force-markitdown',sample:null,
        attempts:[{engine:'markitdown',engineVersion:'0.1.7',status:'succeeded',durationMs:7,jobId}],
        status:'succeeded',finalEngine:'markitdown',artifact:{jobId,output:'document.md',bytes:output.length,sha256:sha(output)},
        productionReady:false,completedAt:'2026-09-10T12:00:00.000Z',durationMs:10};
      await writeFile(markdown, output);
      await writeFile(receipt, JSON.stringify(row));
      routes.push({markdown,receipt,row});
    }
    const raw = join(jobsRoot, randomUUID(), 'region-input');
    await mkdir(raw,{recursive:true});
    await writeFile(join(raw, 'page-0001.png'), 'private synthetic source copy');
    workspaces.push({workspaceId,caseRoot,jobsRoot,raw,routes});
  }
  return {root,store,workspaces,records:new RouteRecordStore(store)};
}

test('route recovery keeps native process starts constant across registered v2 workspaces and validates their records', async t => {
  const {store,workspaces,records} = await fixture(t, 8, 3);
  const {workspaceId,caseRoot} = workspaces[0];
  const batchId = randomUUID();
  const journal = join(caseRoot, '04_审计与恢复', '.transaction.json');
  const importLock = join(caseRoot, '00_任务配置', '.import-lock');
  await store.beginImport(workspaceId, batchId);
  await mkdir(importLock);

  const originalStart = NativePathBroker.prototype.start;
  let starts = 0;
  const native = t.mock.method(NativePathBroker.prototype, 'start', function () {
    if (!this.child) starts++;
    return originalStart.call(this);
  });
  const since = performance.now();
  await records.recover();
  const elapsed = Math.round(performance.now() - since);
  native.mock.restore();
  t.diagnostic('8 registered v2 workspaces, 24 imports, 24 routes, 8 abandoned inputs and 1 interrupted import: ' +
    starts + ' native process starts, ' + elapsed + ' ms');
  assert(starts <= 3, 'expected one lock owner, one read-only broker and at most one initial root inspection');
  assert(elapsed < 25000, 'route recovery used the entire startup budget on the host');
  await assert.rejects(readFile(journal), {code:'ENOENT'});
  await assert.rejects(lstat(importLock), {code:'ENOENT'});
  for (const workspace of workspaces) {
    await assert.rejects(readFile(join(workspace.raw, 'page-0001.png')), {code:'ENOENT'});
    for (const route of workspace.routes) {
      assert.equal(await readFile(route.markdown, 'utf8'), output);
      assert.deepEqual(JSON.parse(await readFile(route.receipt, 'utf8')), route.row);
    }
  }
});

test('route recovery rejects a reparse-point job, modified output, and invalid journal without escaping the workspace', async t => {
  const {root,records,workspaces:[workspace]} = await fixture(t, 1, 1);
  const outside = join(root, 'outside'), link = join(workspace.jobsRoot, randomUUID());
  await mkdir(outside);
  await mkdir(join(outside, 'region-input'));
  const marker = join(outside, 'region-input', 'protected.txt');
  await writeFile(marker, 'keep');
  await symlink(outside, link, 'junction');
  await assert.rejects(records.recover());
  assert.equal(await readFile(marker, 'utf8'), 'keep');
  await rmdir(link);

  const [route] = workspace.routes;
  await writeFile(route.markdown, 'edited');
  await assert.rejects(records.recover(), {code:'INVALID_RESPONSE'});
  await writeFile(route.markdown, output);

  const journal = join(workspace.caseRoot, '04_审计与恢复', '.transaction.json');
  await writeFile(journal, '{}');
  await assert.rejects(records.recover(), {code:'WORKSPACE_RECOVERY'});
  assert.equal(await readFile(journal, 'utf8'), '{}');
  assert.equal(await readFile(marker, 'utf8'), 'keep');
});

test('route recovery releases the workspace lock after cancellation during native verification', async t => {
  const {store,records} = await fixture(t, 1, 1);
  const controller = new AbortController();
  const reason = Error('synthetic recovery cancellation');
  const originalHash = NativePathBroker.prototype.hash;
  const hash = t.mock.method(NativePathBroker.prototype, 'hash', async function (path, options) {
    const pending = originalHash.call(this, path, options);
    controller.abort(reason);
    return pending;
  });
  await assert.rejects(records.recover(controller.signal), error => error === reason);
  assert.equal(hash.mock.callCount(), 1);
  hash.mock.restore();
  const owner = new NativePathBroker();
  try { await owner.lock(store.internalRoot, 'workspace'); }
  finally { await owner.close(); }
  await records.recover();
});
