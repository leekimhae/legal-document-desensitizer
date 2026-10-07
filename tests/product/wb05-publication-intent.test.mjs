import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFile,mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {publicationV2Fixture,sha} from './fixtures/publication-v2-fixture.mjs';
import {withRegisteredCaseStorage} from '../../desktop/electron/case/case-storage.ts';
import {commitReplace} from '../../desktop/electron/case/commit-store.ts';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
import {releaseFailure,releaseResponseSchema} from '../../desktop/shared/release-contract.ts';
import {createReleaseRollbackController} from '../../desktop/electron/release/release-rollback-controller.ts';
const api=()=>import('../../desktop/electron/release/publication-intent-v2.ts');
async function fixture(t){
 const f=await publicationV2Fixture(t),context=f.context.storage;
 await withRegisteredCaseStorage(context,broker=>commitReplace(broker,{caseRoot:context.caseRoot,workspaceId:context.workspaceId,
  action:'policy.set',token:randomUUID(),requestId:randomUUID(),requestDigest:sha('seed'),body:async()=>({inputDigest:sha('i'),stableDigest:sha('s'),payload:{},resultPayload:{}})}));
 const source=join(context.caseRoot,'05_发布暂存','intent-source');await mkdir(source);
 const bodies={'safety-report.json':'{}','案件材料索引.md':'abc'};for(const [name,body]of Object.entries(bodies))await writeFile(join(source,name),body);
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:randomUUID(),
  entries:Object.entries(bodies).map(([path,body])=>({path,byteSize:Buffer.byteLength(body),digest:sha(body)})),
  provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index'),reportDigest:sha('report')}});
 const request={protocolVersion:1,requestId:randomUUID(),action:'release.publish',workspaceId:context.workspaceId,releaseId:manifest.releaseId,
  planDigest:sha('credential'),expectedPreviewDigest:sha('preview'),clientToken:randomUUID()};
 const result={current:{releaseId:manifest.releaseId,manifestSha256:sha(publicationManifestBytes(manifest))},reached:[]};
 async function run(body){return withRegisteredCaseStorage(context,async broker=>{
   const storage=await PublicationGenerationStore.open(broker,context),head=await storage.resolveHead();
   try{return await body({broker,storage,head});}finally{await storage.releaseHead(head.leaseId);}});}
 return {...f,context,source,manifest,request,result,run};
}
test('WB05 durable publication intent replays only a proven activated generation',async t=>{
 const {openPublicationIntentV2}=await api(),f=await fixture(t);
 await f.run(async scope=>{const intent=await openPublicationIntentV2(scope.broker,f.context,scope.storage,scope.head,f.request);
  const binding=scope.storage.candidateBinding(scope.head.leaseId,f.manifest,intent.metadata);
  await intent.begin(binding,f.result,sha('case-context'));
  await scope.storage.commit(scope.head.leaseId,{sourceRoot:f.source,manifest:f.manifest,...intent.metadata});
  await intent.complete(f.result);});
 await f.run(async scope=>assert.deepEqual((await openPublicationIntentV2(scope.broker,f.context,scope.storage,scope.head,{...f.request,requestId:randomUUID()})).replay,f.result));
});
test('WB05 retry reconciles an activated publication before starting another preparer',async t=>{
 const {openPublicationIntentV2}=await api(),f=await fixture(t);
 await f.run(async scope=>{const intent=await openPublicationIntentV2(scope.broker,f.context,scope.storage,scope.head,f.request);
  await intent.begin(scope.storage.candidateBinding(scope.head.leaseId,f.manifest,intent.metadata),f.result,sha('case-context'));
  await scope.storage.commit(scope.head.leaseId,{sourceRoot:f.source,manifest:f.manifest,...intent.metadata});});
 await f.run(async scope=>{const intent=await openPublicationIntentV2(scope.broker,f.context,scope.storage,scope.head,f.request);
  assert.deepEqual(intent.replay,f.result);assert.equal(scope.head.sequence,1);});
});
test('WB05 unfinished intent with unknown candidate preserves files and remains indeterminate',async t=>{
 const {openPublicationIntentV2}=await api(),f=await fixture(t);
 await f.run(async scope=>{const intent=await openPublicationIntentV2(scope.broker,f.context,scope.storage,scope.head,f.request);
  await intent.begin(scope.storage.candidateBinding(scope.head.leaseId,f.manifest,intent.metadata),f.result,sha('case-context'));});
 const target=join(f.context.publishRoot,'versions',f.manifest.releaseId);await mkdir(target);await writeFile(join(target,'foreign'),'keep');
 await assert.rejects(f.run(scope=>openPublicationIntentV2(scope.broker,f.context,scope.storage,scope.head,f.request)),{code:'IDEMPOTENCY_INDETERMINATE'});
 assert.equal(await readFile(join(target,'foreign'),'utf8'),'keep');
});
test('WB05 publication uncertainty retains a durable operation number in release IPC',()=>{
 const operationId=randomUUID(),response=releaseFailure(randomUUID(),'IDEMPOTENCY_INDETERMINATE',undefined,operationId);
 assert.equal(releaseResponseSchema.parse(response).error.operationId,operationId);
 assert.equal(releaseResponseSchema.safeParse({...response,error:{...response.error,operationId:'invalid'}}).success,false);
});

test('WB05 v2 rollback controller creates one successor and reconciles a lost reply without a legacy worker',async t=>{
 const f=await fixture(t),first=f.manifest;
 await f.run(scope=>scope.storage.commit(scope.head.leaseId,{sourceRoot:f.source,manifest:first,operationId:randomUUID(),tokenDigest:sha('a'),requestDigest:sha('a')}));
 const second=buildPublicationManifest({workspaceId:first.workspaceId,epochId:first.epochId,releaseId:randomUUID(),entries:first.entries,provenance:first.provenance});
 await f.run(scope=>scope.storage.commit(scope.head.leaseId,{sourceRoot:f.source,manifest:second,operationId:randomUUID(),tokenDigest:sha('b'),requestDigest:sha('b')}));
 const controller=createReleaseRollbackController({store:f.store,rollbackJob:async()=>{throw Error('legacy worker must not run');}});
 const request={protocolVersion:1,requestId:randomUUID(),action:'release.rollback',workspaceId:f.context.workspaceId,releaseId:first.releaseId,clientToken:randomUUID()};
 const original=PublicationGenerationStore.prototype.rollback;
 PublicationGenerationStore.prototype.rollback=async function(...args){await original.apply(this,args);throw Error('lost answer');};
 let uncertain;try{uncertain=await controller.rollback(request,new AbortController().signal);}finally{PublicationGenerationStore.prototype.rollback=original;}
 assert.equal(uncertain.error.code,'IDEMPOTENCY_INDETERMINATE');assert.match(uncertain.error.operationId,/^[a-f0-9-]{36}$/);
 const replay=await controller.rollback({...request,requestId:randomUUID()},new AbortController().signal);
 assert.equal(replay.ok,true);assert.equal(replay.result.current.releaseId,first.releaseId);assert.equal(replay.result.previousReleaseId,second.releaseId);
 await f.run(async scope=>assert.equal(scope.head.sequence,3));
 assert.equal(releaseResponseSchema.safeParse(replay).success,true);
});
