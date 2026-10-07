import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {publicationV2Fixture,sha} from './fixtures/publication-v2-fixture.mjs';
import * as engine from '../../desktop/electron/release/release-engine-session.ts';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {NativeHostTransport} from '../../desktop/electron/sidecar/host-transport.ts';
import {createRuntimePrivacy} from './wb05-runtime-privacy.mjs';
import {cleanupPrivatePublicationCandidate} from '../../desktop/electron/release/private-publication-candidate.ts';
test('WB05 actual isolated worker prepares private material; Main validates before one Native activation', {timeout:480000},async t=>{
 assert.equal(typeof engine.runReleasePrepareJob,'function');
 const f=await publicationV2Fixture(t),signal=new AbortController().signal;
 const events=[];createRuntimePrivacy({content:[]}).observeNativeHost(t,NativeHostTransport,{onFrame:frame=>{
  events.push({type:frame?.type,event:frame?.event,code:frame?.code??frame?.error?.code,stage:frame?.stage,exitCode:frame?.exitCode});}});
 t.after(()=>t.diagnostic(JSON.stringify(events)));
 const plan=await engine.runReleasePlanJob(f.deps,f.input,signal);
 const prepared=await engine.runReleasePrepareJob(f.deps,{...f.input,sourcePlanDigest:plan.sourcePlanDigest,
  indexDigest:plan.indexDigest,reportDigest:plan.reportDigest},signal);
 assert.deepEqual(prepared.receipt,plan);assert.equal((await readdir(f.context.publishRoot)).includes('current.json'),false);
 for(const file of prepared.candidate.files)assert.equal((await f.broker.inspect(join(prepared.candidate.path,file.name))).identity,file.identity);
 assert.equal((await readdir(join(f.context.publishRoot,'activation-v2/successors'))).length,0);
 const {verifyPreparedPublication}=await import('../../desktop/electron/release/verify-prepared-publication.ts');
 const manifest=await verifyPreparedPublication(f.broker,f.context.storage,f.input,prepared,plan);
 const storage=await PublicationGenerationStore.open(f.broker,f.context.storage),head=await storage.resolveHead();
 await storage.commit(head.leaseId,{sourceRoot:prepared.candidate.path,manifest,operationId:randomUUID(),tokenDigest:sha('token'),requestDigest:sha('request')});
 const current=await storage.resolveHead();assert.equal(current.manifest.releaseId,f.input.releaseId);
 assert.deepEqual(await storage.read(current.leaseId,f.input.safeText.files[0].name),await readFile(join(f.input.safeText.packagePath,f.input.safeText.files[0].name)));
 await storage.releaseHead(current.leaseId);
 await writeFile(join(prepared.candidate.path,'extra.md'),'unknown');
 await assert.rejects(verifyPreparedPublication(f.broker,f.context.storage,f.input,prepared,plan));
 await assert.rejects(cleanupPrivatePublicationCandidate(f.broker,f.context.storage,prepared.ownership));
 assert.equal(await readFile(join(prepared.candidate.path,'extra.md'),'utf8'),'unknown');
 await rm(join(prepared.candidate.path,'extra.md'));
 await cleanupPrivatePublicationCandidate(f.broker,f.context.storage,prepared.ownership);
 assert.equal((await readdir(join(f.context.caseRoot,'05_发布暂存','publication-candidates'))).length,0);
 assert.equal((await f.broker.heldStats()).leases,0);
});
