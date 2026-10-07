import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {recordBytes} from '../../desktop/shared/activation-contract.ts';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
test('WB05 capacity holds 4095 predecessors and 512 maximum-size materials through final native activation', {timeout:360000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'wb05-publication-capacity-')),broker=new NativePathBroker();
 t.after(async()=>{await broker.close();await rm(root,{recursive:true,force:true});});
 const internal=join(root,'internal'),parent=join(root,'publish');await mkdir(internal);await mkdir(parent);
 const workspace=new WorkspaceStore(internal,'0.1.0'),created=await workspace.createV2(parent,'合成容量');
 const c=await workspace.storageContext(created.workspaceId),source=join(c.caseRoot,'05_发布暂存',randomUUID()),oldId=randomUUID();
 await mkdir(source);await mkdir(join(source,'assets'));const old=join(c.publishRoot,'versions',oldId);await mkdir(old);await mkdir(join(old,'assets'));
 const body=Buffer.alloc(1048576,65),digest=sha(body),paths=['safety-report.json','案件材料索引.md',...Array.from({length:510},(_,i)=>`assets/capacity-${String(i).padStart(4,'0')}.png`)];
 for(const path of paths){await writeFile(join(source,path),body);await copyFile(join(source,path),join(old,path));}
 const entries=paths.map(path=>({path,byteSize:body.length,digest})),provenance={sourcePlanDigest:sha('capacity plan'),indexDigest:sha('capacity index'),reportDigest:sha('capacity report')};
 const manifest=buildPublicationManifest({workspaceId:c.workspaceId,epochId:c.publication.epochId,releaseId:oldId,entries,provenance}),bytes=publicationManifestBytes(manifest);
 await writeFile(join(old,'manifest.json'),bytes);
 let headDigest=sha(`WB05-GENESIS\n${sha(await readFile(join(c.publishRoot,'publication-format.v2.json')))}\npublication`);
 const object={kind:'publication',releaseId:oldId,manifestSha256:sha(bytes),contentDigest:manifest.contentDigest,entryCount:512,byteCount:512*1048576,sourcePlanDigest:provenance.sourcePlanDigest};
 // Synthetic valid history seeds resolver capacity. The final successor below
 // is constructed and activated by the real production native operation.
 for(let sequence=1;sequence<=4095;sequence++){const record=recordBytes({schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:c.workspaceId,epochId:c.publication.epochId,resourceKey:'publication',sequence,predecessorDigest:headDigest,operationId:randomUUID(),tokenDigest:sha('history token '+sequence),requestDigest:sha('history request '+sequence),object});
  await writeFile(join(c.publishRoot,'activation-v2/successors',`next-${headDigest}.json`),record);headDigest=sha(record);}
 t.diagnostic('capacity fixture ready: 4095 valid synthetic predecessors, 512 x 1 MiB per release');
 const store=await PublicationGenerationStore.open(broker,c),before=await broker.heldStats(),rssBefore=process.memoryUsage().rss;let peakRss=rssBefore;
 const sampler=setInterval(()=>{peakRss=Math.max(peakRss,process.memoryUsage().rss);},100);t.after(()=>clearInterval(sampler));
 const begin=performance.now(),head=await store.resolveHead(),resolvedAt=performance.now(),held=await broker.heldStats();assert.equal(head.sequence,4095);assert.equal(held.leases,4609);
 const next=buildPublicationManifest({workspaceId:c.workspaceId,epochId:c.publication.epochId,releaseId:randomUUID(),entries,provenance});
 const committed=await store.commit(head.leaseId,{sourceRoot:source,manifest:next,operationId:randomUUID(),tokenDigest:sha('capacity final'),requestDigest:sha('capacity final')});
 assert.equal(committed.sequence,4096);assert.equal(committed.resources.leases,5636);const committedAt=performance.now();
 const last=await store.resolveHead();assert.equal(last.sequence,4096);
 await assert.rejects(store.commit(last.leaseId,{sourceRoot:source,manifest:next,operationId:randomUUID(),tokenDigest:sha('too far'),requestDigest:sha('too far')}),{code:'CHAIN_LIMIT'});
 const after=await broker.heldStats();assert.equal(after.leases,0);clearInterval(sampler);
 const measurement={scope:'synthetic raw-byte protected publication capacity, not semantic material or full product acceptance',
  chainLimit:4096,materialCount:512,materialBytes:1048576,sourceBytes:512*1048576,
  resolveMs:Math.round(resolvedAt-begin),commitAndObserveMs:Math.round(committedAt-resolvedAt),totalMs:Math.round(performance.now()-begin),
  nativeBefore:before,nativeHeldSnapshot:held,nativeAtActivation:committed.resources,nativeAfter:after,mainRssBefore:rssBefore,mainPeakRss:peakRss};
 await writeFile('artifacts/WB-05/publication-capacity-measurement.json',JSON.stringify(measurement,null,2)+'\n');t.diagnostic(JSON.stringify(measurement));
});
