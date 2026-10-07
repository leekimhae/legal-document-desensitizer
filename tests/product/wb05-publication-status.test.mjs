import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {publicationV2Fixture,sha} from './fixtures/publication-v2-fixture.mjs';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
const api=()=>import('../../desktop/electron/release/publication-status-v2.ts');
test('WB05 status reads the actual activated chain and reports unclaimed directories without changing them',async t=>{
 const {readPublicationStatusV2}=await api(),f=await publicationV2Fixture(t),context=f.context.storage;
 const empty=await readPublicationStatusV2(f.broker,context);assert.deepEqual(empty,{current:null,signing:null,versions:[],unclaimed:[],issues:[]});
 const source=join(context.caseRoot,'05_发布暂存','status-source');await mkdir(source);
 const bodies={'safety-report.json':'{}','案件材料索引.md':'abc'};for(const [name,body]of Object.entries(bodies))await writeFile(join(source,name),body);
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:randomUUID(),
  entries:Object.entries(bodies).map(([path,body])=>({path,byteSize:Buffer.byteLength(body),digest:sha(body)})),
  provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index'),reportDigest:sha('report')}});
 const storage=await PublicationGenerationStore.open(f.broker,context),head=await storage.resolveHead();
 await storage.commit(head.leaseId,{sourceRoot:source,manifest,operationId:randomUUID(),tokenDigest:sha('t'),requestDigest:sha('r')});
 const unclaimed=randomUUID();await mkdir(join(context.publishRoot,'versions',unclaimed));await writeFile(join(context.publishRoot,'versions',unclaimed,'unknown'),'preserve');
 const before=await readdir(join(context.publishRoot,'activation-v2/operations'));
 const reading=await readPublicationStatusV2(f.broker,context);
 assert.deepEqual(reading.current,{releaseId:manifest.releaseId,manifestSha256:sha(publicationManifestBytes(manifest))});
 assert.deepEqual(reading.unclaimed,[unclaimed]);assert.deepEqual(new Set(reading.versions),new Set([manifest.releaseId,unclaimed]));
 assert.equal(reading.signing.safetyReportDigest,manifest.provenance.reportDigest);
 assert.deepEqual(await readdir(join(context.publishRoot,'activation-v2/operations')),before);
 assert.equal((await readdir(context.publishRoot)).includes('current.json'),false);
 const extra=join(context.publishRoot,'versions',manifest.releaseId,'extra');await writeFile(extra,'drift');
 await assert.rejects(readPublicationStatusV2(f.broker,context),{code:'OBJECT_INCOMPLETE'});await rm(extra);
 assert.equal((await f.broker.heldStats()).leases,0);
});
