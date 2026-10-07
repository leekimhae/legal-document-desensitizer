import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
const api=()=>import('../../desktop/electron/workspace/v2-workspace.ts');
test('WB05 failed or interrupted migration candidate cannot open or become registered during recovery',async t=>{
 const root=await mkdtemp(join(tmpdir(),'wb05-migration-registration-')),internal=join(root,'internal'),parent=join(root,'parent');
 await mkdir(internal);await mkdir(parent);const broker=new NativePathBroker();t.after(async()=>{await broker.close();await rm(root,{recursive:true,force:true});});
 const module=await api(),operationId=randomUUID(),store=new WorkspaceStore(internal,'0.1.0');
 const manifest=await module.createV2MigrationCandidate(broker,internal,parent,'迁移候选','0.1.0',operationId,async()=>{});
 await assert.rejects(store.open(manifest.workspaceId));await store.recover();await assert.rejects(store.open(manifest.workspaceId));
 const caseRoot=join(internal,manifest.workspaceId),provenance=Buffer.from('{"synthetic":true}\n');
 await broker.mkdir(join(caseRoot,'04_审计与恢复','migration'),{anchor:caseRoot,anchorIdentity:manifest.storage.case.rootIdentity});
 await broker.writeNew(join(caseRoot,'04_审计与恢复','migration','provenance.json'),provenance,{anchor:caseRoot,anchorIdentity:manifest.storage.case.rootIdentity});
 const proof={schemaVersion:1,workspaceId:manifest.workspaceId,operationId,sourceWorkspaceId:randomUUID(),verified:true,
  provenanceSha256:createHash('sha256').update(provenance).digest('hex'),mappingHeadDigest:null,policyHeadDigest:null};
 await assert.rejects(module.completeV2Migration(broker,caseRoot,manifest,{...proof,operationId:randomUUID()}));
 await assert.rejects(store.open(manifest.workspaceId));
 await module.completeV2Migration(broker,caseRoot,manifest,proof);
 assert.equal((await store.open(manifest.workspaceId)).storageFormat,'activation-v2');
});
