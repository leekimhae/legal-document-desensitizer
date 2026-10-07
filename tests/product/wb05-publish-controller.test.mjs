import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {publicationV2Fixture,sha} from './fixtures/publication-v2-fixture.mjs';
import {withRegisteredCaseStorage,registeredCaseStorage} from '../../desktop/electron/case/case-storage.ts';
import {commitReplace} from '../../desktop/electron/case/commit-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
import {createReleasePublishController} from '../../desktop/electron/release/release-publish-controller.ts';
import {createPrivatePublicationCandidate} from '../../desktop/electron/release/private-publication-candidate.ts';
import {CaseGenerationStore} from '../../desktop/electron/case/generation-store.ts';
import {buildContainer,containerBytes} from '../../desktop/electron/case/commit-container.ts';
import {CASE_RESOURCE_KEYS} from '../../desktop/shared/activation-contract.ts';
async function fixture(t,{stale=false}={}){
 const f=await publicationV2Fixture(t),context=f.context.storage;
 await withRegisteredCaseStorage(context,b=>commitReplace(b,{caseRoot:context.caseRoot,workspaceId:context.workspaceId,action:'policy.set',
  token:randomUUID(),requestId:randomUUID(),requestDigest:sha('policy'),body:async()=>({inputDigest:sha('i'),stableDigest:sha('s'),payload:{},resultPayload:{}})}));
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:f.input.releaseId,
  entries:[...f.input.safeText.files.map(file=>({path:file.name,byteSize:file.bytes,digest:file.sha256})),
   ...f.input.safePages.map(page=>({path:`assets/${page.sha256}.png`,byteSize:page.bytes,digest:page.sha256})),
   {path:'案件材料索引.md',byteSize:3,digest:sha('abc')}],
  provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index'),reportDigest:f.input.safeText.reportDigest}});
 const planReceipt={releaseId:f.input.releaseId,...manifest.provenance,candidateContentDigest:manifest.contentDigest,
  manifestDigest:sha(publicationManifestBytes(manifest)),materialByteSizes:[...f.input.safeText.files.slice(0,-1).map(file=>file.bytes),...f.input.safePages.map(page=>page.bytes)],
  reportBytes:f.input.safeText.files.at(-1).bytes,indexBytes:3};
 let prepares=0,consumed=0;const signal=new AbortController().signal;
 const caseController={async withReleasePointerScope(id,body){return withRegisteredCaseStorage(context,broker=>body({broker,workspaceId:id,signal}));},
  async withPublicationLock(_input,publish,observe,preflight,scope){
   const snapshot={...f.input,readiness:{ready:true,contextDigest:sha('case'),previewDigest:sha('preview'),renderDigest:sha('render'),blockers:[]},
    renderDigest:sha('render'),caseHeadsDigest:registeredCaseStorage(scope.broker,context.caseRoot).store.snapshotDependencyDigest()};
   await preflight(snapshot,signal);
   try{const value=await publish(snapshot,signal);return {state:'complete',value,observedPointer:await observe(scope.broker)};}
   catch(error){return {state:'indeterminate',callback:{kind:'threw',error},observedPointer:await observe(scope.broker)};}}};
 const controller=createReleasePublishController({store:f.store,caseController,plan:{peekFinalContextDigest:()=>f.input.safeText.contextDigest,
  consumeInLock(_credential,recomputed){consumed++;assert.ok(recomputed.publication);assert.match(recomputed.caseHeadsDigest,/^[a-f0-9]{64}$/);
   if(stale)throw Object.assign(Error('stale'),{code:'SENSITIVE_RELEASE_PLAN_STALE'});}},planJob:async()=>planReceipt,
  publishJob:async()=>{throw Error('old publisher must not run');},prepareJob:async input=>{
   prepares++;const jobId=randomUUID(),path=join(context.caseRoot,'05_发布暂存','publication-candidates',jobId);await mkdir(path,{recursive:true});
   const owned=await createPrivatePublicationCandidate(f.broker,context,jobId,{path,identity:(await f.broker.inspect(path)).identity},input);
   for(const file of input.safeText.files)await writeFile(join(path,file.name),await readFile(join(input.safeText.packagePath,file.name)));
   for(const page of input.safePages)await writeFile(join(path,'assets',page.sha256+'.png'),await readFile(join(context.caseRoot,'05_发布暂存','regions','pages',page.sha256+'.png')));
   await writeFile(join(path,'案件材料索引.md'),'abc');return {jobId,...owned,receipt:planReceipt};}});
 const request={protocolVersion:1,requestId:randomUUID(),action:'release.publish',workspaceId:context.workspaceId,
  releaseId:f.input.releaseId,planDigest:sha('credential'),expectedPreviewDigest:sha('preview'),clientToken:randomUUID()};
 return {...f,context,controller,request,prepares:()=>prepares,consumed:()=>consumed};
}
test('WB05 v2 publish controller uses prepared bytes and independent head observation; retry runs no worker',async t=>{
 const f=await fixture(t),signal=new AbortController().signal,result=await f.controller.publish(f.request,signal);
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(f.prepares(),1);assert.equal(f.consumed(),1);
 assert.equal((await readdir(f.context.publishRoot)).includes('current.json'),false);
 assert.deepEqual((await f.controller.publish({...f.request,requestId:randomUUID()},signal)).result,result.result);
 assert.equal(f.prepares(),1);
});
test('WB05 v2 plan drift refuses before private preparation and Native activation',async t=>{
 const f=await fixture(t,{stale:true});await assert.rejects(f.controller.publish(f.request,new AbortController().signal),{code:'SENSITIVE_RELEASE_PLAN_STALE'});
 assert.equal(f.prepares(),0);assert.equal((await readdir(join(f.context.publishRoot,'activation-v2/successors'))).length,0);
});
for(const phase of ['before-native','after-native'])test(`WB05 actual cancellation ${phase} respects the publication linearization`,async t=>{
 const f=await fixture(t),abort=new AbortController(),originalCreate=NativePathBroker.prototype.createHeldFile,
   originalCommit=NativePathBroker.prototype.commitPublicationHeld;let signalled=false,committed=false;
 NativePathBroker.prototype.createHeldFile=async function(path,bytes,...args){const result=await originalCreate.call(this,path,bytes,...args);
   let row;try{row=JSON.parse(bytes.toString('utf8'));}catch{return result;}if(phase==='before-native'&&row.protocol==='wb05-case-head-reservation-v1'&&row.resourceKey===CASE_RESOURCE_KEYS.at(-1)){
     signalled=true;abort.abort();}return result;};
 NativePathBroker.prototype.commitPublicationHeld=async function(...args){const result=await originalCommit.apply(this,args);committed=true;
   if(phase==='after-native'){signalled=true;abort.abort();}return result;};
 let result;try{result=await f.controller.publish(f.request,abort.signal);}finally{NativePathBroker.prototype.createHeldFile=originalCreate;NativePathBroker.prototype.commitPublicationHeld=originalCommit;}
 assert.equal(signalled,true);assert.equal(committed,phase==='after-native');
 assert.equal((await readdir(join(f.context.publishRoot,'activation-v2/successors'))).length,phase==='after-native'?1:0);
 if(phase==='after-native'){assert.equal(result.ok,true,JSON.stringify(result));assert.equal(await readFile(join(f.context.publishRoot,'versions',f.request.releaseId,'案件材料索引.md'),'utf8'),'abc');}
});

test('WB05 publication prevents a competing case successor after Main preflight and before Native activation',async t=>{
 const f=await fixture(t),original=NativePathBroker.prototype.commitPublicationHeld;let attempted=false,blocked=false;
 t.after(()=>{NativePathBroker.prototype.commitPublicationHeld=original;});
 NativePathBroker.prototype.commitPublicationHeld=async function(...args){
   attempted=true;const other=new NativePathBroker();
   try{const generations=await CaseGenerationStore.open(other,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
     const head=await generations.resolveHead('policy'),hash=sha('foreign final-window successor');
     await generations.commitContainerGeneration(head.leaseId,containerBytes(buildContainer({action:'policy.set',operationId:randomUUID(),requestDigest:hash,
       preStateDigest:sha(head.bytes),inputDigest:hash,stableDigest:hash,payload:{changed:true},resultPayload:{changed:true}})),{tokenDigest:hash});
   }catch(error){blocked=true;assert.ok(['PATH_BUSY','PATH_COLLISION','PATH_CHANGED','ACTIVATION_INVALID'].includes(error.code),String(error));}
   finally{await other.close();}
   return original.apply(this,args);
 };
 const result=await f.controller.publish(f.request,new AbortController().signal);
 assert.equal(attempted,true);assert.equal(blocked,true,'a foreign successor cannot change the case while the old plan is activated');
 assert.equal(result.ok,true,JSON.stringify(result));
});
test('WB05 lost activation answer preserves operation identity and retries the proven generation',async t=>{
 const f=await fixture(t),original=NativePathBroker.prototype.commitPublicationHeld;
 NativePathBroker.prototype.commitPublicationHeld=async function(...args){await original.apply(this,args);throw Error('synthetic lost answer');};
 t.after(()=>{NativePathBroker.prototype.commitPublicationHeld=original;});
 const result=await f.controller.publish(f.request,new AbortController().signal);NativePathBroker.prototype.commitPublicationHeld=original;
 assert.equal(result.ok,false);assert.equal(result.error.code,'IDEMPOTENCY_INDETERMINATE');assert.match(result.error.operationId,/^[a-f0-9-]{36}$/);
 const retry=await f.controller.publish({...f.request,requestId:randomUUID()},new AbortController().signal);
 assert.equal(retry.ok,true,JSON.stringify(retry));assert.equal(f.prepares(),1);
});
