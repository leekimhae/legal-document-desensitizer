import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile,access,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {publicationV2Fixture,sha} from './fixtures/publication-v2-fixture.mjs';
import {withRegisteredCaseStorage} from '../../desktop/electron/case/case-storage.ts';
import {commitReplace,readLedger} from '../../desktop/electron/case/commit-store.ts';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
import {openPublicationIntentV2} from '../../desktop/electron/release/publication-intent-v2.ts';
import {createReleaseAdoptionController} from '../../desktop/electron/release/release-adoption-controller.ts';
import {createReleaseDiscardController} from '../../desktop/electron/release/release-discard-controller.ts';
async function fixture(t){
 const f=await publicationV2Fixture(t),context=f.context.storage,run=body=>withRegisteredCaseStorage(context,body);
 await run(broker=>commitReplace(broker,{caseRoot:context.caseRoot,workspaceId:context.workspaceId,action:'policy.set',token:randomUUID(),requestId:randomUUID(),requestDigest:sha('seed'),
  body:async()=>({inputDigest:sha('i'),stableDigest:sha('s'),payload:{},resultPayload:{}})}));
 const source=join(context.caseRoot,'05_发布暂存','recover-source');await mkdir(join(source,'documents'),{recursive:true});await mkdir(join(source,'assets'));
 for(const file of f.input.safeText.files)await writeFile(join(source,file.name),await readFile(join(f.input.safeText.packagePath,file.name)));
 for(const page of f.input.safePages)await writeFile(join(source,'assets',page.sha256+'.png'),await readFile(join(context.caseRoot,'05_发布暂存','regions','pages',page.sha256+'.png')));
 await writeFile(join(source,'案件材料索引.md'),'abc');
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:f.input.releaseId,
  entries:[...f.input.safeText.files.map(file=>({path:file.name,byteSize:file.bytes,digest:file.sha256})),...f.input.safePages.map(page=>({path:`assets/${page.sha256}.png`,byteSize:page.bytes,digest:page.sha256})),
   {path:'案件材料索引.md',byteSize:3,digest:sha('abc')}],provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index'),reportDigest:f.input.safeText.reportDigest}});
 const planned={releaseId:manifest.releaseId,...manifest.provenance,candidateContentDigest:manifest.contentDigest,manifestDigest:sha(publicationManifestBytes(manifest)),
  materialByteSizes:[...f.input.safeText.files.slice(0,-1).map(file=>file.bytes),...f.input.safePages.map(page=>page.bytes)],reportBytes:f.input.safeText.files.at(-1).bytes,indexBytes:3};
 const storage=await PublicationGenerationStore.open(f.broker,context),loser=await storage.resolveHead(),winner=await storage.resolveHead();let metadata;
 const publish={protocolVersion:1,requestId:randomUUID(),action:'release.publish',workspaceId:context.workspaceId,releaseId:manifest.releaseId,clientToken:randomUUID(),planDigest:sha('credential'),expectedPreviewDigest:sha('preview')};
 await run(async broker=>{const intent=await openPublicationIntentV2(broker,context,storage,loser,publish);metadata=intent.metadata;
  await intent.begin(storage.candidateBinding(loser.leaseId,manifest,metadata),{current:{releaseId:manifest.releaseId,manifestSha256:planned.manifestDigest},reached:[]},f.input.safeText.contextDigest);});
 const winnerManifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:manifest.epochId,releaseId:randomUUID(),entries:manifest.entries,provenance:manifest.provenance});
 await storage.commit(winner.leaseId,{sourceRoot:source,manifest:winnerManifest,operationId:randomUUID(),tokenDigest:sha('winner'),requestDigest:sha('winner')});
 await assert.rejects(storage.commit(loser.leaseId,{sourceRoot:source,manifest,...metadata}));
 const signal=new AbortController().signal,caseController={withReleasePointerScope(id,body){return run(broker=>body({broker,workspaceId:id,signal}));},
  async withReleasePlanSnapshot(_input,body,before,scope){if(before)await before(scope.broker);return body({safeText:f.input.safeText,safePages:f.input.safePages,readiness:{previewDigest:sha('preview')}},signal);}};
 const noLegacy=async()=>{throw Error('legacy recovery must not run');};
 return {...f,context,manifest,planned,winnerManifest,run,caseController,noLegacy,signal,publish};
}
function controller(f,planJob){return createReleaseAdoptionController({store:f.store,caseController:f.caseController,planJob,
 readFacts:f.noLegacy,readPointer:f.noLegacy,recoverJob:f.noLegacy});}
const request=f=>({protocolVersion:1,requestId:randomUUID(),action:'release.recover',workspaceId:f.context.workspaceId,adopt:true,releaseId:f.manifest.releaseId,expectedPreviewDigest:sha('preview'),clientToken:randomUUID()});
test('WB05 explicit adoption rejects current-plan drift before touching a known unactivated candidate',async t=>{
 const f=await fixture(t),control=controller(f,async()=>({...f.planned,sourcePlanDigest:sha('drift')}));
 await assert.rejects(control.adopt(request(f),f.signal),{code:'SENSITIVE_RELEASE_PLAN_STALE'});
 await access(join(f.context.publishRoot,'versions',f.manifest.releaseId,'manifest.json'));
 await f.run(async broker=>{const rows=await readLedger(broker,f.context.caseRoot);assert.equal(rows.ok,true);assert.equal(rows.rows.filter(row=>row.action==='release.recover').length,0);});
});
test('WB05 explicit adoption is a new operation; lost reply reconciles it and abandons the original publish',async t=>{
 const f=await fixture(t),control=controller(f,async()=>f.planned),input=request(f),original=PublicationGenerationStore.prototype.adopt;
 PublicationGenerationStore.prototype.adopt=async function(...args){await original.apply(this,args);throw Error('lost reply');};
 let result;try{result=await control.adopt(input,f.signal);}finally{PublicationGenerationStore.prototype.adopt=original;}
 assert.equal(result.error.code,'IDEMPOTENCY_INDETERMINATE');assert.match(result.error.operationId,/^[a-f0-9-]{36}$/);
 const replay=await control.adopt({...input,requestId:randomUUID()},f.signal);assert.equal(replay.ok,true);assert.equal(replay.result.current.releaseId,f.manifest.releaseId);
 await f.run(async broker=>{const ledger=await readLedger(broker,f.context.caseRoot);assert.equal(ledger.ok,true);
  assert.equal(ledger.rows.some(row=>row.action==='release.publish'&&row.state==='abandoned'),true);
  assert.equal(ledger.rows.filter(row=>row.action==='release.recover'&&row.state==='committed').length,1);});
});
test('WB05 explicit discard removes only known unactivated output and preserves the activated winner and unknown version',async t=>{
 const f=await fixture(t),unknown=randomUUID();await mkdir(join(f.context.publishRoot,'versions',unknown));await writeFile(join(f.context.publishRoot,'versions',unknown,'unknown'),'keep');
 const control=createReleaseDiscardController({store:f.store,statusJob:f.noLegacy,readPointer:f.noLegacy,recoverJob:f.noLegacy});
 const result=await control.discard({protocolVersion:1,requestId:randomUUID(),action:'release.recover',workspaceId:f.context.workspaceId,adopt:false,expectedPreviewDigest:null,clientToken:randomUUID()},f.signal);
 assert.equal(result.ok,true);assert.equal(result.result.pointerRepaired,false);assert.equal(result.result.current.releaseId,f.winnerManifest.releaseId);
 assert.equal(result.result.unreferenced.includes(unknown),true);assert.equal(await readFile(join(f.context.publishRoot,'versions',unknown,'unknown'),'utf8'),'keep');
 await assert.rejects(access(join(f.context.publishRoot,'versions',f.manifest.releaseId)),{code:'ENOENT'});
});
