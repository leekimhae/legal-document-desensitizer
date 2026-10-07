import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {activatedPublicationV2Fixture} from './fixtures/activated-publication-v2-fixture.mjs';
import {recoverPathLease} from '../../desktop/electron/paths/path-recovery.ts';
import {PathGrantService} from '../../desktop/electron/paths/path-grant-service.ts';
const api=()=>import('../../desktop/electron/paths/controlled-material-lease.ts');
async function fixture(t){const f=await activatedPublicationV2Fixture(t),module=await api(),head=await f.publication.resolveHead();
 f.addCleanup(()=>f.publication.releaseHead(head.leaseId));
 const path=join(f.versionPath,f.documentPath),entry=f.manifest.entries.find(row=>row.path===f.documentPath);
 const reference={filePath:path,fileIdentity:(await f.broker.inspect(path)).identity,relativePath:f.documentPath,
  sourceSha256:entry.digest,sourceBytes:entry.byteSize,releaseId:f.releaseId};
 const lease=await module.createControlledMaterialLease({context:f.context,broker:f.broker,publication:f.publication,head},
  {workspaceId:f.context.workspaceId,owner:randomUUID(),jobId:randomUUID()},reference);
 const sid='S-1-15-2-'+Array.from({length:7},()=>Math.floor(Math.random()*0xffffffff)).join('-');
 f.addCleanup(()=>lease.revoke());return {...f,module,head,reference,lease,sid,journal:join(f.context.caseRoot,'04_审计与恢复','.path-lease.json')};}
test('WB05 controlled worker ACL reaches only its bound file and traversal anchors',async t=>{
 const f=await fixture(t);await f.lease.apply(f.sid);
 const raw=JSON.parse(await readFile(f.journal,'utf8'));assert.equal(raw.payload.schemaVersion,13);
 await assert.rejects(f.broker.checkAclAbsent(f.reference.filePath,f.sid,{identity:f.reference.fileIdentity}));
 const extra=join(f.versionPath,'extra.txt');await writeFile(extra,'keep');
 for(const path of [extra,join(f.versionPath,'manifest.json'),f.context.caseRoot,
  join(f.context.publishRoot,'publication-format.v2.json')]){
  await f.broker.checkAclAbsent(path,f.sid,{identity:(await f.broker.inspect(path)).identity});}
 await f.lease.revoke();await f.broker.checkAclAbsent(f.reference.filePath,f.sid,{identity:f.reference.fileIdentity});
 await assert.rejects(access(f.journal));assert.equal(await readFile(extra,'utf8'),'keep');
});
test('WB05 interrupted controlled worker journal reclaims only derived registered-v2 targets',async t=>{
 const f=await fixture(t);await f.lease.apply(f.sid);const journal=await readFile(f.journal);await f.lease.revoke();
 await writeFile(f.journal,journal);await f.broker.acl(f.reference.filePath,f.sid,'read',false,{identity:f.reference.fileIdentity});
 await assert.rejects(recoverPathLease(f.broker,f.context.caseRoot,f.context.workspaceId,async()=>({publishRoot:f.context.publishRoot})),{code:'WORKSPACE_RECOVERY'});
 assert.equal(await recoverPathLease(f.broker,f.context.caseRoot,f.context.workspaceId,async()=>({publishRoot:f.context.publishRoot,storage:f.context})),1);
 await f.broker.checkAclAbsent(f.reference.filePath,f.sid,{identity:f.reference.fileIdentity});await assert.rejects(access(f.journal));
});
test('WB05 direct filesystem Agent grants continue to refuse v2 roots',async t=>{
 const f=await activatedPublicationV2Fixture(t),grants=new PathGrantService(f.store);f.addCleanup(()=>grants.close());
 await assert.rejects(grants.grantAgent({workspaceId:f.context.workspaceId,owner:randomUUID()},60000),{code:'WORKSPACE_VERSION'});
});
