import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';

const request = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), action, ...extra });
const workspace = {workspaceId:randomUUID(),caseLabel:'合成路由测试',revision:1,publication:'unpublished'};
const materialId = randomUUID();
const route = {schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:workspace.workspaceId,materialId,routeJobId:randomUUID(),mode:'auto',attempts:[],status:'failed',finalEngine:null,errorCode:'TIMEOUT',failureStage:'sampling',productionReady:false,completedAt:'2026-09-10T12:00:00.000Z',durationMs:20,sample:null,quality:null};
test('routing IPC binds active workspace, holds busy and replay protection, cancels renderer-gone and suppresses late results', async () => {
  const {createWorkspaceController} = await import('../../desktop/electron/workspace/workspace-controller.ts');
  let resolveRoute, signal, received;
  const router = {list:async id => {assert.equal(id,workspace.workspaceId); return [route];},route:async (input,options) => {received=input;signal=options.signal;return new Promise(resolve=>{resolveRoute=resolve;});}};
  const controller = createWorkspaceController({create:async()=>workspace,open:async()=>workspace},async()=>'/unused',undefined,router);
  assert.equal((await controller.handle(request('list-routes'))).error.code,'IMPORT_NO_WORKSPACE');
  await controller.handle(request('create',{caseLabel:'合成路由测试'}));
  assert.deepEqual((await controller.handle(request('list-routes'))).routes,[route]);
  let alive = true;
  const input=request('route-material',{materialId,mode:'auto',timeoutMs:1000});
  const pending=controller.handle(input,()=>alive);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(received,{workspaceId:workspace.workspaceId,materialId,mode:'auto',timeoutMs:1000});
  assert.equal((await controller.handle(request('status'))).error.code,'BUSY');
  alive=false;controller.cancelActive();assert.equal(signal.aborted,true);
  resolveRoute(route);assert.equal((await pending).error.code,'FORBIDDEN');
  assert.equal((await controller.handle(input)).error.code,'INVALID_REQUEST');
});
test('routing bridge rejects wrong workspace, material, mode, missing summaries and extra route data', async () => {
  const {createWorkspaceBridge}=await import('../../desktop/shared/workspace-client.ts');
  for(const bad of [{},{route:{...route,materialId:randomUUID()}},{route:{...route,mode:'force-mineru'}},{route:{...route,workspaceId:randomUUID()}},{route,routes:[route]}]) {
    const bridge=createWorkspaceBridge(async(_channel,input)=>({protocolVersion:1,requestId:input.requestId,ok:true,workspace,cancelled:false,...bad}));
    assert.equal((await bridge.request(request('route-material',{materialId,mode:'auto',timeoutMs:1000}))).error.code,'INVALID_RESPONSE');
  }
});
test('workspace boundary validates requests and responses before exposing any capability', async () => {
  const { createWorkspaceBridge } = await import('../../desktop/shared/workspace-client.ts');
  let sent = 0;
  const bridge = createWorkspaceBridge(async (_channel, input) => { sent++; return { protocolVersion: 1, requestId: input.requestId, ok: true, workspace: null, cancelled: false }; });
  assert.equal((await bridge.request(request('status'))).ok, true);
  assert.equal((await bridge.request(request('create', { caseLabel: 'A', path: 'C:/private' }))).error.code, 'INVALID_REQUEST');
  assert.equal((await bridge.request(request('delete'))).error.code, 'INVALID_REQUEST');
  assert.equal(sent, 1);
  for (const invoke of [async () => { throw Error('PRIVATE_PATH'); }, async () => ({ privatePath: 'PRIVATE_PATH' }), async () => ({ protocolVersion: 1, requestId: randomUUID(), ok: true, workspace: null, cancelled: false })]) {
    const result = await createWorkspaceBridge(invoke).request(request('status'));
    assert.equal(result.ok, false); assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PATH/);
  }
});
test('real store/controller supports cancel, create, reload status, reopen, collision and replay without leaking paths', async (t) => {
  const { createWorkspaceController } = await import('../../desktop/electron/workspace/workspace-controller.ts');
  const root = await mkdtemp(join(tmpdir(), 't021-ipc-'));
  t.after(async () => { const child = relative(resolve(tmpdir()), resolve(root)); assert.ok(!isAbsolute(child) && child.startsWith('t021-ipc-') && !child.includes('..')); await rm(root, { recursive: true, force: true }); });
  const internal = join(root, 'internal'); const parent = join(root, 'parent'); await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
  let selected;
  const controller = createWorkspaceController(store, async () => selected);
  assert.equal((await controller.handle(request('create', { caseLabel: 'A' }))).cancelled, true);
  assert.deepEqual(await readdir(internal), []);
  selected = parent;
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 23, 6) });
  const input = request('create', { caseLabel: '合成案件' });
  const result = await controller.handle(input); assert.equal(result.ok, true);
  assert.equal(result.workspace.publishRootName, '2026-11-29_23-06');
  assert.doesNotMatch(JSON.stringify(result), /internal|parent|"publishRoot"/);
  assert.equal((await controller.handle(input)).ok, false);
  assert.deepEqual((await controller.handle(request('status'))).workspace, result.workspace);
  assert.equal((await controller.handle(request('create', { caseLabel: 'B' }))).error.code, 'WORKSPACE_COLLISION');
  selected = join(internal, result.workspace.workspaceId);
  const next = createWorkspaceController(store, async () => selected);
  assert.deepEqual((await next.handle(request('open'))).workspace, result.workspace);
  selected = parent;
  assert.equal((await next.handle(request('open'))).ok, false);
  let resume;
  let alive = true;
  const pending = createWorkspaceController(store, () => new Promise((done) => { resume = done; }));
  const wait = pending.handle(request('create', { caseLabel: 'C' }), () => alive);
  assert.equal((await pending.handle(request('open'))).error.code, 'BUSY');
  alive = false; resume(parent);
  assert.equal((await wait).error.code, 'FORBIDDEN');
  assert.equal((await next.handle(request('status', { path: parent }))).error.code, 'INVALID_REQUEST');
  selected = join(internal, result.workspace.workspaceId);
  await writeFile(join(selected, '00_任务配置/current.json'), '{broken');
  assert.equal((await controller.handle(request('open'))).ok, false);
  selected = undefined;
  const cancelled = await controller.handle(request('open'));
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.workspace, null, 'cancel resurrected a workspace whose open failed validation');
  assert.equal((await controller.handle(request('status'))).workspace, null);
});
