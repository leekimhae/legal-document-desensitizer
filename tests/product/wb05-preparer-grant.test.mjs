import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {PathGrantService} from '../../desktop/electron/paths/path-grant-service.ts';
import {recoverPathLease} from '../../desktop/electron/paths/path-recovery.ts';
import {createPrivatePublicationCandidate} from '../../desktop/electron/release/private-publication-candidate.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'wb05-preparer-')),internal=join(root,'internal'),external=join(root,'external');
 await mkdir(internal);await mkdir(external);const workspace=new WorkspaceStore(internal,'0.1.0'),created=await workspace.createV2(external,'合成准备');
 const context=await workspace.businessContext(created.workspaceId),broker=new NativePathBroker(),service=new PathGrantService(workspace,{broker});
 t.after(async()=>{try{await service.close();}finally{try{await broker.close();}finally{await rm(root,{recursive:true,force:true});}}});
 const caseJobId=randomUUID(),packagePath=join(context.caseRoot,'02_解析中间产物',caseJobId,'publish-safe-text');
 await mkdir(join(packagePath,'documents'),{recursive:true});const releaseId=randomUUID(),names=[`documents/${randomUUID()}.md`,'safety-report.json'],files=[];
 for(const name of names){const path=join(packagePath,name);await writeFile(path,'{}');files.push({name,bytes:2,sha256:sha('{}'),identity:(await broker.inspect(path)).identity});}
 const safeText={packagePath,packageIdentity:(await broker.inspect(packagePath)).identity,releaseId,contextDigest:sha('context'),reportDigest:sha('report'),files};
 const binding={workspaceId:created.workspaceId,owner:randomUUID(),jobId:randomUUID()};
 return {root,workspace,context,broker,service,safeText,releaseId,binding};
}
test('WB05 preparer grants only named safe inputs and one private CNEW candidate',async t=>{
 const f=await fixture(t),grant=await f.service.grantPreparer(f.binding,f.releaseId,300000,[],f.safeText),candidate=f.service.preparerContext(grant.id,f.binding);
 assert.equal(grant.role,'preparer');assert.equal(candidate.path,join(f.context.caseRoot,'05_发布暂存','publication-candidates',f.binding.jobId));
 const sid='S-1-15-2-110-210-310-410-510-610-710';await f.service.applyAcl(grant.id,f.binding,sid);
 const lease=JSON.parse(await readFile(join(f.context.caseRoot,'04_审计与恢复/.path-lease.json'),'utf8')).payload;
 assert.equal(lease.schemaVersion,11);assert.equal(lease.candidateIdentity,candidate.identity);
 assert.deepEqual(lease.targets.filter(t=>t.access==='output').map(t=>t.resource.path),[candidate.path]);
 assert.equal(lease.targets.some(t=>t.resource.path.startsWith(f.context.publishRoot)),false);
 await mkdir(join(candidate.path,'documents'));const output=join(candidate.path,'documents',randomUUID()+'.md');await writeFile(output,'safe');
 await f.service.revoke(grant.id,f.binding);await f.broker.checkAclAbsent(output,sid,{identity:(await f.broker.inspect(output)).identity});
 assert.equal((await f.broker.heldStats()).leases,0);
});
test('WB05 preparer stopped-job journal recovers inherited child ACL without deleting candidate',async t=>{
 const f=await fixture(t),grant=await f.service.grantPreparer(f.binding,f.releaseId,300000,[],f.safeText),candidate=f.service.preparerContext(grant.id,f.binding);
 const sid='S-1-15-2-111-211-311-411-511-611-711';await f.service.applyAcl(grant.id,f.binding,sid);
 const journal=join(f.context.caseRoot,'04_审计与恢复/.path-lease.json'),journalBytes=await readFile(journal);
 await f.service.revoke(grant.id,f.binding);
 // Reproduce the durable orphan state after the live lease has ended. This is
 // a recovery fixture, not evidence of an actual process crash.
 await writeFile(journal,journalBytes);
 await f.broker.acl(candidate.path,sid,'output',false,{identity:candidate.identity,anchor:candidate.path,anchorIdentity:candidate.identity});
 const output=join(candidate.path,'safety-report.json');await writeFile(output,'owned');
 await recoverPathLease(f.broker,f.context.caseRoot,f.binding.workspaceId,async()=>({publishRoot:f.context.publishRoot}));
 await f.broker.checkAclAbsent(output,sid,{identity:(await f.broker.inspect(output)).identity});
 assert.equal((await readFile(output,'utf8')),'owned');await f.service.revoke(grant.id,f.binding);
});
test('WB05 preparer refuses occupied job output and legacy external publisher on v2',async t=>{
 const f=await fixture(t);await f.service.grantPreparer(f.binding,f.releaseId,300000,[],f.safeText);
 await assert.rejects(f.service.grantPreparer(f.binding,f.releaseId,300000,[],f.safeText),{code:'PATH_COLLISION'});
 await assert.rejects(f.service.grantPublisher({...f.binding,jobId:randomUUID()},f.releaseId,300000,[],f.safeText));
});

test('WB05 stopped preparer recovers its exact Main-created partial outputs using registered roots',async t=>{
 const f=await fixture(t),grant=await f.service.grantPreparer(f.binding,f.releaseId,300000,[],f.safeText),candidate=f.service.preparerContext(grant.id,f.binding);
 const owned=await createPrivatePublicationCandidate(f.broker,f.context.storage,f.binding.jobId,candidate,{workspaceId:f.binding.workspaceId,releaseId:f.releaseId,safeText:f.safeText,safePages:[]});
 f.service.bindPreparerOwnership(grant.id,f.binding,owned.ownership);
 const sid='S-1-15-2-112-212-312-412-512-612-712';await f.service.applyAcl(grant.id,f.binding,sid);
 const journal=join(f.context.caseRoot,'04_审计与恢复/.path-lease.json'),bytes=await readFile(journal);
 assert.equal(JSON.parse(bytes).payload.schemaVersion,12);
 await f.service.revoke(grant.id,f.binding);await writeFile(journal,bytes);
 await f.broker.acl(candidate.path,sid,'output',false,{identity:candidate.identity,anchor:candidate.path,anchorIdentity:candidate.identity});
 await writeFile(join(candidate.path,'safety-report.json'),'partial');
 await assert.rejects(recoverPathLease(f.broker,f.context.caseRoot,f.binding.workspaceId,async()=>({publishRoot:f.context.publishRoot})),{code:'WORKSPACE_RECOVERY'});
 const foreign=join(candidate.path,'unknown');await writeFile(foreign,'preserve');
 await assert.rejects(recoverPathLease(f.broker,f.context.caseRoot,f.binding.workspaceId,async()=>({publishRoot:f.context.publishRoot,storage:f.context.storage})),{code:'WORKSPACE_RECOVERY'});
 await f.broker.checkAclAbsent(foreign,sid,{identity:(await f.broker.inspect(foreign)).identity});assert.equal(await readFile(foreign,'utf8'),'preserve');
 assert.equal(await readFile(join(candidate.path,'safety-report.json'),'utf8'),'partial');await rm(foreign);
 await recoverPathLease(f.broker,f.context.caseRoot,f.binding.workspaceId,async()=>({publishRoot:f.context.publishRoot,storage:f.context.storage}));
 await assert.rejects(readFile(join(candidate.path,'safety-report.json')),{code:'ENOENT'});
 // A second crash after root removal but before lease-journal removal is also
 // replayable: the immutable ownership receipt remains, with all IDs bound.
 await writeFile(journal,bytes);
 await recoverPathLease(f.broker,f.context.caseRoot,f.binding.workspaceId,async()=>({publishRoot:f.context.publishRoot,storage:f.context.storage}));
 await f.service.revoke(grant.id,f.binding);
});
