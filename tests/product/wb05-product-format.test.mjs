import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {createWorkspaceController} from '../../desktop/electron/workspace/workspace-controller.ts';
import {createCaseController} from '../../desktop/electron/case/case-controller.ts';
import {createReleaseController} from '../../desktop/electron/release/release-controller.ts';
import {CaseSessionRegistry} from '../../desktop/electron/case/session-registry.ts';
const request=(action,fields={})=>({protocolVersion:1,requestId:randomUUID(),action,...fields});
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'wb05-product-format-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const internal=join(root,'internal'),parent=join(root,'parent');await mkdir(internal);await mkdir(parent);
 return {root,parent,store:new WorkspaceStore(internal,'0.1.0')};}
test('WB05 product creation defaults to v2 and reports the storage format without paths',async t=>{
 const f=await fixture(t),controller=createWorkspaceController(f.store,async()=>f.parent);
 const result=await controller.handle(request('create',{caseLabel:'新格式'}));assert.equal(result.ok,true);
 assert.equal((await f.store.read(result.workspace.workspaceId)).schemaVersion,2);
 assert.equal(result.workspace.storageFormat,'activation-v2');assert.doesNotMatch(JSON.stringify(result),/"publishRoot"|caseRoot/u);
 assert.match(result.workspace.publishRootName, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/u);
 assert.doesNotMatch(JSON.stringify(result), /[A-Za-z]:|\\\\/u);
});
test('WB05 legacy workspace import and route writes refuse before opening material selectors',async t=>{
 const f=await fixture(t),legacy=await f.store.create(f.parent,'旧格式'),context=await f.store.importContext(legacy.workspaceId);
 const original=await readFile(join(context.caseRoot,'00_任务配置','current.json'));let selections=0;
 const controller=createWorkspaceController(f.store,async()=>context.caseRoot,async()=>{selections++;return [];});
 const opened=await controller.handle(request('open'));assert.equal(opened.workspace.storageFormat,'legacy-v1');
 for(const action of ['import-files','import-folder','route-material']){
  const result=await controller.handle(request(action,action==='route-material'?{materialId:randomUUID(),mode:'auto',timeoutMs:1000}:{}));
  assert.equal(result.error.code,'WORKSPACE_READ_ONLY');}
 assert.equal(selections,0);assert.deepEqual(await readFile(join(context.caseRoot,'00_任务配置','current.json')),original);
});
test('WB05 production case and release policy refuse legacy work before any business job',async t=>{
 const f=await fixture(t),legacy=await f.store.create(f.parent,'只读'),session=new CaseSessionRegistry();await session.settle(legacy.workspaceId);
 const cases=createCaseController({store:f.store,session,enforceLegacyReadOnly:true});let jobs=0;
 const releases=createReleaseController({store:f.store,session,caseController:cases,installRoot:'.',recoveryRoot:f.root,
  enforceLegacyReadOnly:true,statusJob:async()=>{jobs++;throw Error('must not run');}});
 for(const input of [request('policy.get',{workspaceId:legacy.workspaceId}),request('policy.set',{workspaceId:legacy.workspaceId,
  policy:{policyVersion:'sensitive-policy-v2',enabled:['name']},expectedPolicyDigest:'a'.repeat(64),clientToken:randomUUID()})]){
  const result=await cases.handle(input,()=>true);assert.equal(result.error.code,'WORKSPACE_READ_ONLY');}
 const result=await releases.handle(request('release.status',{workspaceId:legacy.workspaceId}),()=>true);
 assert.equal(result.error.code,'WORKSPACE_READ_ONLY');assert.equal(jobs,0);
});

test('WB05 product routing startup skips legacy and pending migration candidates without modifying them',async t=>{
 const f=await fixture(t),legacy=await f.store.create(f.parent,'保留旧案');f.store.activateProductStoragePolicy();
 const {NativePathBroker}=await import('../../desktop/electron/paths/native-broker.ts');
 const {createV2MigrationCandidate}=await import('../../desktop/electron/workspace/v2-workspace.ts');
 const {RouteRecordStore}=await import('../../desktop/electron/sidecar/route-record-store.ts');
 const parent=join(f.root,'candidate');await mkdir(parent);const broker=new NativePathBroker();let candidate;
 try{candidate=await createV2MigrationCandidate(broker,f.store.internalRoot,parent,'未登记副本','0.1.0',randomUUID(),async()=>{});}finally{await broker.close();}
 const before=await readFile(join(f.store.internalRoot,legacy.workspaceId,'00_任务配置/current.json'));
 await new RouteRecordStore(f.store).recover();
 assert.deepEqual(await readFile(join(f.store.internalRoot,legacy.workspaceId,'00_任务配置/current.json')),before);
 await assert.rejects(f.store.open(candidate.workspaceId));
});
