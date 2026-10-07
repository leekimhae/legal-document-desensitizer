import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore, configurationManifestSchema } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected, listImports } from '../../desktop/electron/import/import-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {CaseGenerationStore} from '../../desktop/electron/case/generation-store.ts';
import {buildContainer,containerBytes,bytesDigest} from '../../desktop/electron/case/commit-container.ts';
const api = () => import('../../desktop/electron/workspace/migration-coordinator.ts');
test('WB05 migration completion without successful fence cleanup never becomes product-ready',async t=>{
 const f=await fixture(t),{inspectMigration,migrateLegacyWorkspace}=await api(),view=await inspectMigration(f.store,f.old.workspaceId);
 const input={workspaceId:f.old.workspaceId,clientToken:randomUUID(),sourceDigest:view.sourceDigest},original=NativePathBroker.prototype.deleteHeld;
 let armed=false;const deps={store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery'),checkpoint:async phase=>{if(phase==='migration:reserved')armed=true;}};
 NativePathBroker.prototype.deleteHeld=async function(...args){if(armed)throw Error('synthetic cleanup failure');return original.apply(this,args);};
 try{await assert.rejects(migrateLegacyWorkspace(deps,input,f.targetParent,new AbortController().signal),{code:'MIGRATION_INDETERMINATE'});}
 finally{NativePathBroker.prototype.deleteHeld=original;}
 const intent=JSON.parse(await readFile(join(f.internal,'.migrations',input.clientToken,'intent.json'))),journal=join(f.internal,`.v2-creation-${intent.targetWorkspaceId}`);
 await readFile(join(journal,'migration-complete.json'));
 await assert.rejects(readFile(join(journal,'migration-ready.json')),{code:'ENOENT'});
 await assert.rejects(f.store.open(intent.targetWorkspaceId));
});
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-migration-coordinator-')); t.after(() => rm(root, {recursive:true,force:true}));
  const internal=join(root,'internal'), oldParent=join(root,'old'), targetParent=join(root,'target');
  await mkdir(internal);await mkdir(oldParent);await mkdir(targetParent);
  const store=new WorkspaceStore(internal,'0.1.0'),old=await store.create(oldParent,'合成旧案');
  const file=join(root,'synthetic.txt');await writeFile(file,'fictional evidence');
  await importSelected(store,old.workspaceId,[file]);store.activateProductStoragePolicy();
  return {root,store,old,targetParent,internal};
}
test('WB05 explicit migration registers a new v2 identity, preserves source bytes, and replays one result',async t=>{
  const {inspectMigration,migrateLegacyWorkspace}=await api(),f=await fixture(t),id=f.old.workspaceId;
  const source=join(f.internal,id,'00_任务配置/current.json'),before=await readFile(source);
  const view=await inspectMigration(f.store,id),input={workspaceId:id,clientToken:randomUUID(),sourceDigest:view.sourceDigest};
  const deps={store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery')};
  const result=await migrateLegacyWorkspace(deps,input,f.targetParent,new AbortController().signal).catch(error=>{throw error.cause??error;});
  assert.notEqual(result.workspace.workspaceId,id);assert.equal(result.workspace.storageFormat,'activation-v2');
  assert.equal(result.receipt.mappingAuthenticated,false);assert.equal(result.receipt.requiresNewReview,true);
  assert.equal((await listImports(f.store,result.workspace.workspaceId)).documents.length,1);
  assert.deepEqual(await readFile(source),before);
  assert.deepEqual(await migrateLegacyWorkspace(deps,input,f.targetParent,new AbortController().signal),result);
  const target=join(f.internal,result.workspace.workspaceId),config=JSON.parse(await readFile(join(target,'00_任务配置/versions/00000001.json')));
  assert.equal(configurationManifestSchema.safeParse(config).success,false);
  await assert.rejects(readFile(join(target,'03_实体与映射/mapping.json')),{code:'ENOENT'});
  const history=await inspectMigration(f.store,result.workspace.workspaceId);assert.equal(history.sourceWorkspaceId,id);
  assert.equal(history.requiresNewReview,true);assert.equal((await readdir(f.internal)).filter(name=>/^[a-f0-9-]{36}$/u.test(name)).length,2);
});
test('WB05 interrupted migration keeps operation identity and candidate unregistered without source repair',async t=>{
  const {inspectMigration,migrateLegacyWorkspace}=await api(),f=await fixture(t),id=f.old.workspaceId;
  const view=await inspectMigration(f.store,id),input={workspaceId:id,clientToken:randomUUID(),sourceDigest:view.sourceDigest};
  const deps={store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery'),checkpoint:async phase=>{if(phase==='migration:copied')throw Error('synthetic stop');}};
  let operationId;await assert.rejects(migrateLegacyWorkspace(deps,input,f.targetParent,new AbortController().signal),error=>{
    assert.equal(error.code,'MIGRATION_INDETERMINATE');operationId=error.operationId;return true;});
  assert.match(operationId,/^[a-f0-9-]{36}$/u);
  const ids=(await readdir(f.internal)).filter(name=>/^[a-f0-9-]{36}$/u.test(name)&&name!==id);assert.equal(ids.length,1);
  await assert.rejects(f.store.open(ids[0]));await f.store.recover();await assert.rejects(f.store.open(ids[0]));
 await assert.rejects(migrateLegacyWorkspace(deps,input,f.targetParent,new AbortController().signal),error=>error.operationId===operationId);
 const inspected=await inspectMigration(f.store,id);assert.equal(inspected.sourceDigest,view.sourceDigest);
 assert.deepEqual(inspected.pendingOperations,[{operationId,targetWorkspaceId:ids[0],state:'needs-reconcile'}]);
});
test('WB05 migration detects changed source before creating any candidate or collecting credentials',async t=>{
 const {inspectMigration,migrateLegacyWorkspace}=await api(),f=await fixture(t),id=f.old.workspaceId;
 const view=await inspectMigration(f.store,id),compat=new WorkspaceStore(f.internal,'0.1.0');
 await compat.saveConfiguration(id,1,'来源已更新');let prompted=false;
 await assert.rejects(migrateLegacyWorkspace({store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery'),
  collectSecret:async()=>{prompted=true;throw Error();}}, {workspaceId:id,clientToken:randomUUID(),sourceDigest:view.sourceDigest},f.targetParent,new AbortController().signal),
  {code:'MIGRATION_SOURCE_CHANGED'});
 assert.equal(prompted,false);assert.deepEqual(await readdir(f.targetParent),[]);
});
test('WB05 cancellation at verified checkpoint refuses registration and preserves source digest',async t=>{
 const {inspectMigration,migrateLegacyWorkspace}=await api(),f=await fixture(t),id=f.old.workspaceId,abort=new AbortController();
 const view=await inspectMigration(f.store,id);
 await assert.rejects(migrateLegacyWorkspace({store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery'),
  checkpoint:async phase=>{if(phase==='migration:verified')abort.abort();}},
  {workspaceId:id,clientToken:randomUUID(),sourceDigest:view.sourceDigest},f.targetParent,abort.signal),{code:'MIGRATION_INDETERMINATE'});
 const target=(await readdir(f.internal)).find(name=>/^[a-f0-9-]{36}$/u.test(name)&&name!==id);await assert.rejects(f.store.open(target));
 assert.equal((await inspectMigration(f.store,id)).sourceDigest,view.sourceDigest);
});

for(const mutation of ['deleted-ledger','competing-successor'])test(`WB05 migration final registration refuses ${mutation} after authentication`,async t=>{
 const {inspectMigration,migrateLegacyWorkspace}=await api(),f=await fixture(t),id=f.old.workspaceId,view=await inspectMigration(f.store,id);
 let attempted=false,targetId;
 const promise=migrateLegacyWorkspace({store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery'),checkpoint:async phase=>{
   if(phase!=='migration:verified')return;targetId=(await readdir(f.internal)).find(name=>/^[a-f0-9-]{36}$/u.test(name)&&name!==id);
   const caseRoot=join(f.internal,targetId);attempted=true;
   if(mutation==='deleted-ledger'){await rm(join(caseRoot,'04_审计与恢复/state-v2/.idempotency.v2.jsonl'));return;}
   const manifest=JSON.parse(await readFile(join(caseRoot,'00_任务配置/versions/00000001.json'))),other=new NativePathBroker();
   try{const generations=await CaseGenerationStore.open(other,caseRoot,targetId,manifest.storage.case.rootIdentity,manifest.storage.case.formatSha256);
     const head=await generations.resolveHead('scan'),hash=bytesDigest(Buffer.from('synthetic foreign successor'));
     const bytes=containerBytes(buildContainer({action:'scan.run',operationId:randomUUID(),requestDigest:hash,inputDigest:hash,
       preStateDigest:null,resultPayload:{foreign:true},stableDigest:hash,payload:{foreign:true}}));
     await generations.commitContainerGeneration(head.leaseId,bytes,{tokenDigest:hash});
   }finally{await other.close();}
 }},{workspaceId:id,clientToken:randomUUID(),sourceDigest:view.sourceDigest},f.targetParent,new AbortController().signal);
 await assert.rejects(promise,{code:'MIGRATION_INDETERMINATE'});assert.equal(attempted,true);
 await assert.rejects(f.store.open(targetId));
});
