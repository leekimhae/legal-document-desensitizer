import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {activatedPublicationV2Fixture} from './fixtures/activated-publication-v2-fixture.mjs';
import {pathAclHarness} from './fixtures/path-acl-harness.mjs';
import {createControlledMaterialLease} from '../../desktop/electron/paths/controlled-material-lease.ts';
test('WB05 real zero-capability SID reads only its leaf and loses access after reclaim',async t=>{
 const f=await activatedPublicationV2Fixture(t,{rootPrefix:resolve('.t02.3-smoke-')}),head=await f.publication.resolveHead();
 f.addCleanup(()=>f.publication.releaseHead(head.leaseId));const worker=pathAclHarness();f.addCleanup(()=>worker.end());
 const sid=(await worker.request({op:'create'})).sid,path=join(f.versionPath,f.documentPath);
 const entry=f.manifest.entries.find(row=>row.path===f.documentPath),lease=await createControlledMaterialLease(
  {context:f.context,broker:f.broker,publication:f.publication,head},
  {workspaceId:f.context.workspaceId,owner:randomUUID(),jobId:randomUUID()},
  {filePath:path,fileIdentity:(await f.broker.inspect(path)).identity,relativePath:f.documentPath,
   sourceSha256:entry.digest,sourceBytes:entry.byteSize,releaseId:f.releaseId});f.addCleanup(()=>lease.revoke());
 const privateFile=join(f.context.caseRoot,'03_实体与映射','private.txt');await writeFile(privateFile,'synthetic private');
 const output=join(f.context.caseRoot,'02_解析中间产物');await writeFile(join(output,'module.txt'),'synthetic private');
 const unactivated=join(f.context.publishRoot,'versions',randomUUID(),'documents',randomUUID()+'.md');
 await mkdir(join(unactivated,'..'),{recursive:true});await writeFile(unactivated,'synthetic unactivated');
 const activation=join(f.context.publishRoot,'activation-v2','successors',`next-${f.publication.activationHistory(head.leaseId)[0].predecessorDigest}.json`),config=join(f.context.publishRoot,'publication-format.v2.json');
 await access(activation);
 const probe=async publication=>(await worker.request({op:'probe',mode:'wb05-agent',paths:[privateFile,output,publication,activation,unactivated,config]})).result;
 const before=await probe(path);assert.ok(Object.values(before).every(value=>value===false));
 await lease.apply(sid);const positive=await probe(path);
 for(const [key,value]of Object.entries(positive))assert.equal(value,key==='publicationRead',key);
 const late=join(f.versionPath,'documents',randomUUID()+'.md');await writeFile(late,'synthetic late');
 assert.ok(Object.values(await probe(late)).every(value=>value===false));
 await lease.revoke();assert.ok(Object.values(await probe(path)).every(value=>value===false));
 await assert.rejects(access(join(f.context.caseRoot,'04_审计与恢复','.path-lease.json')));
});
