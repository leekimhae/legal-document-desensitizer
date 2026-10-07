import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,readdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { workspaceRequestSchema,workspaceResponseSchema,matchesWorkspaceResponse } from '../../desktop/shared/workspace-contract.ts';
const req=(action,fields={})=>({protocolVersion:1,requestId:randomUUID(),action,...fields});
test('WB05 legacy history export uses only active identity and native target choice, with strict path-free responses',async t=>{
 const f=await fixture(t),input=req('history.export',{workspaceId:f.old.workspaceId,sourceDigest:'a'.repeat(64),releaseId:randomUUID()});
 for(const raw of [{...input,path:f.target},{...input,secret:'synthetic'},{...input,confirmed:true}])assert.equal(workspaceRequestSchema.safeParse(raw).success,false);
 assert.equal((await f.controller.handle({...input,requestId:randomUUID(),workspaceId:randomUUID()})).error.code,'WORKSPACE_CONFLICT');assert.equal(f.selections,0);
 f.cancel();const answer=await f.controller.handle(input);assert.equal(answer.cancelled,true);assert.equal(matchesWorkspaceResponse(input,answer),true);
 const status=req('status');assert.equal(matchesWorkspaceResponse(status,{...answer,requestId:status.requestId,historyExport:{sourceWorkspaceId:f.old.workspaceId,
   releaseId:input.releaseId,manifestSha256:'a'.repeat(64),files:1,bytes:1,verified:true}}),false);
});
async function fixture(t,checkpoint){
 const root=await mkdtemp(join(tmpdir(),'wb05-migration-ipc-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const internal=join(root,'internal'),oldParent=join(root,'old'),target=join(root,'target');await mkdir(internal);await mkdir(oldParent);await mkdir(target);
 const store=new WorkspaceStore(internal,'0.1.0'),old=await store.create(oldParent,'IPC 旧案');store.activateProductStoragePolicy();
 let selections=0,cancel=false;
 const controller=createWorkspaceController(store,async kind=>{if(kind==='open')return join(internal,old.workspaceId);selections++;return cancel?undefined:target;},undefined,undefined,
  {installRoot:process.cwd(),recoveryRoot:join(root,'recovery'),checkpoint});
 await controller.handle(req('open'));return {store,old,target,controller,get selections(){return selections;},cancel:()=>{cancel=true;}};
}
test('WB05 migration IPC rejects missing consent, password fields and mismatched active identity before selecting target',async t=>{
 const f=await fixture(t),input=req('migration.run',{workspaceId:f.old.workspaceId,clientToken:randomUUID(),sourceDigest:'a'.repeat(64),confirmed:true});
 for(const raw of [{...input,confirmed:false},{...input,secret:'synthetic'},{...input,path:f.target}])assert.equal(workspaceRequestSchema.safeParse(raw).success,false);
 const result=await f.controller.handle({...input,workspaceId:randomUUID()});assert.equal(result.error.code,'WORKSPACE_CONFLICT');assert.equal(f.selections,0);
});
test('WB05 migration inspection is path-free and cancelled target choice preserves the active source',async t=>{
 const f=await fixture(t),inspection=req('migration.inspect'),view=await f.controller.handle(inspection);
 assert.equal(matchesWorkspaceResponse(inspection,view),true);assert.doesNotMatch(JSON.stringify(view),/caseRoot|publishRoot|sourcePath|saltHex|ciphertext/);
 f.cancel();const input=req('migration.run',{workspaceId:f.old.workspaceId,clientToken:randomUUID(),sourceDigest:view.migrationView.sourceDigest,confirmed:true});
 const result=await f.controller.handle(input);assert.equal(result.ok,true);assert.equal(result.cancelled,true);assert.equal(result.workspace.workspaceId,f.old.workspaceId);
 assert.equal(matchesWorkspaceResponse(input,result),true);
});
test('WB05 migration lost final reply carries durable operation identity and one explicit replay switches to verified target',async t=>{
 let lost=true;const f=await fixture(t,async phase=>{if(phase==='migration:registered'&&lost){lost=false;throw Error('synthetic lost reply');}});
 const view=await f.controller.handle(req('migration.inspect'));
 const input=req('migration.run',{workspaceId:f.old.workspaceId,clientToken:randomUUID(),sourceDigest:view.migrationView.sourceDigest,confirmed:true});
 const unknown=await f.controller.handle(input);assert.equal(unknown.error.code,'MIGRATION_INDETERMINATE');assert.match(unknown.operationId,/^[a-f0-9-]{36}$/u);
 assert.equal(workspaceResponseSchema.safeParse(unknown).success,true);
 assert.equal((await f.controller.handle(req('status'))).workspace.workspaceId,f.old.workspaceId);
 const retry={...input,requestId:randomUUID()},answer=await f.controller.handle(retry);
 assert.equal(answer.ok,true);assert.equal(answer.migrationReceipt.operationId,unknown.operationId);assert.equal(answer.workspace.storageFormat,'activation-v2');
 assert.equal(matchesWorkspaceResponse(retry,answer),true);assert.notEqual(answer.workspace.workspaceId,f.old.workspaceId);
 assert.equal((await readdir(f.store.internalRoot)).filter(name=>/^[a-f0-9-]{36}$/u.test(name)).length,2);
});
