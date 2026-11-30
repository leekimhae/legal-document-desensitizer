import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile,readFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {publicationV2Fixture,sha} from './fixtures/publication-v2-fixture.mjs';
import {withRegisteredCaseStorage} from '../../desktop/electron/case/case-storage.ts';
import {commitReplace} from '../../desktop/electron/case/commit-store.ts';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
import {runReleaseSignJob} from '../../desktop/electron/release/release-sign-job.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {createReleaseSignController} from '../../desktop/electron/release/release-sign-controller.ts';
import {CaseGenerationStore} from '../../desktop/electron/case/generation-store.ts';
import {buildContainer,containerBytes} from '../../desktop/electron/case/commit-container.ts';

async function fixture(t,recognitionVersion='sensitive-rules-v5'){
 const f=await publicationV2Fixture(t),context=f.context.storage,seedToken=randomUUID(),signal=new AbortController().signal;
 const run=body=>withRegisteredCaseStorage(context,body);
 await run(broker=>commitReplace(broker,{caseRoot:context.caseRoot,workspaceId:context.workspaceId,action:'policy.set',
  token:seedToken,requestId:randomUUID(),requestDigest:sha('seed'),body:async()=>({inputDigest:sha('i'),stableDigest:sha('s'),payload:{},resultPayload:{}})}));
 const source=join(context.caseRoot,'05_发布暂存','sign-source');await mkdir(join(source,'documents'),{recursive:true});
 for(const file of f.input.safeText.files)await writeFile(join(source,file.name),await readFile(join(f.input.safeText.packagePath,file.name)));
 await writeFile(join(source,'案件材料索引.md'),'abc');
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:f.input.releaseId,
  entries:[...f.input.safeText.files.map(file=>({path:file.name,byteSize:file.bytes,digest:file.sha256})),{path:'案件材料索引.md',byteSize:3,digest:sha('abc')}],
  provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index'),reportDigest:f.input.safeText.reportDigest}});
 const publication=await PublicationGenerationStore.open(f.broker,context),empty=await publication.resolveHead();
 await publication.commit(empty.leaseId,{sourceRoot:source,manifest,operationId:randomUUID(),tokenDigest:sha('pub'),requestDigest:sha('pub')});
 const head=await publication.resolveHead();await publication.releaseHead(head.leaseId);
 let calls=0,afterCalculation=async()=>{};
 const deps={...f.deps,caseController:{withReleasePointerScope(id,body){return run(broker=>body({broker,workspaceId:id,signal}));},
  async withReleasePlanSnapshot(_input,body,_before,_scope){return body({safeText:f.input.safeText,finalContextDigest:sha('context'),recognitionVersion},signal);}},
  calculationJob:async(_deps,workspaceId,params)=>{calls++;
   const code="import sys,json;sys.path.insert(0,'python-core');from desensitizer_core.sidecar_worker import case_signature;print(json.dumps(case_signature(json.load(sys.stdin))['receipt'],ensure_ascii=False))";
   const result=JSON.parse(execFileSync('.runtime/python/python.exe',['-X','utf8','-B','-c',code],{input:JSON.stringify({params,caseId:workspaceId}),encoding:'utf8',windowsHide:true}));
   await afterCalculation();return result;}};
 const input={protocolVersion:1,action:'release.sign',requestId:randomUUID(),clientToken:randomUUID(),workspaceId:context.workspaceId,
  releaseId:manifest.releaseId,manifestSha256:sha(publicationManifestBytes(manifest)),safetyReportDigest:manifest.provenance.reportDigest,reviewer:'lawyer-001'};
 const ledger=join(context.caseRoot,'04_审计与恢复','release-signatures.jsonl');
 async function activateOther(){const elected=await publication.resolveHead(),other=buildPublicationManifest({workspaceId:manifest.workspaceId,
  epochId:manifest.epochId,releaseId:randomUUID(),entries:manifest.entries,provenance:manifest.provenance});
  return publication.commit(elected.leaseId,{sourceRoot:source,manifest:other,operationId:randomUUID(),tokenDigest:sha('other'),requestDigest:sha('other')});}
 return {...f,context,source,manifest,publication,head,deps,input,ledger,seedToken,signal,calls:()=>calls,
  afterCalculation:body=>afterCalculation=body,activateOther};
}
test('WB05 Main signs protected v2 facts and replays one exact head attestation',async t=>{
 const f=await fixture(t),result=await runReleaseSignJob(f.deps,f.input,f.signal);
 assert.equal(result.manifestSha256,f.input.manifestSha256);
 assert.deepEqual(await runReleaseSignJob(f.deps,{...f.input,requestId:randomUUID()},f.signal),result);assert.equal(f.calls(),1);
 const record=JSON.parse(await readFile(f.ledger,'utf8'));assert.equal(record.recordVersion,'release-signature-v2');
 assert.equal(record.headDigest,f.head.headDigest);assert.equal(record.epochId,f.context.publication.epochId);
 assert.equal(record.sourcePlanDigest,f.manifest.provenance.sourcePlanDigest);
 await assert.rejects(access(join(f.context.publishRoot,'current.json')));
});
test('WB05 a new activated head during calculation refuses before signature append',async t=>{
 const f=await fixture(t);
 f.afterCalculation(f.activateOther);
 await assert.rejects(runReleaseSignJob(f.deps,f.input,f.signal),error=>error.code==='PATH_CHANGED');
 await assert.rejects(access(f.ledger));assert.equal(f.calls(),1);
});

test('WB05 signature append prevents a competing case successor in its final write window',async t=>{
 const f=await fixture(t),original=NativePathBroker.prototype.writeNew;let attempted=false,blocked=false;
 const store=await CaseGenerationStore.open(f.broker,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
 const before=await store.resolveHead('policy');await store.releaseHead(before.leaseId);
 t.after(()=>{NativePathBroker.prototype.writeNew=original;});
 NativePathBroker.prototype.writeNew=async function(path,...args){
  if(path===f.ledger){attempted=true;const other=new NativePathBroker();
   try{const generations=await CaseGenerationStore.open(other,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
    const head=await generations.resolveHead('policy'),hash=sha('foreign signature-window successor');
    await generations.commitContainerGeneration(head.leaseId,containerBytes(buildContainer({action:'policy.set',operationId:randomUUID(),requestDigest:hash,
     preStateDigest:sha(head.bytes),inputDigest:hash,stableDigest:hash,payload:{changed:true},resultPayload:{changed:true}})),{tokenDigest:hash});
   }catch(error){blocked=true;assert.ok(['PATH_BUSY','PATH_COLLISION','PATH_CHANGED','ACTIVATION_INVALID'].includes(error.code),String(error));}
   finally{await other.close();}
  }
  return original.call(this,path,...args);
 };
 await runReleaseSignJob(f.deps,f.input,f.signal);
 assert.equal(attempted,true);assert.equal(blocked,true,'case heads must stay fixed through the signature append');
 const after=await store.resolveHead('policy');try{assert.equal(after.headDigest,before.headDigest);}finally{await store.releaseHead(after.leaseId);}
 assert.equal((await readFile(f.ledger,'utf8')).trim().split('\n').length,1);
});
test('WB05 rollback to identical material requires a fresh head signature and token',async t=>{
 const f=await fixture(t);await runReleaseSignJob(f.deps,f.input,f.signal);
 await f.activateOther();
 const head=await f.publication.resolveHead();await f.publication.rollback(head.leaseId,f.head.headDigest,
  {operationId:randomUUID(),tokenDigest:sha('rollback'),requestDigest:sha('rollback')});
 await assert.rejects(runReleaseSignJob(f.deps,f.input,f.signal),error=>error.code==='IDEMPOTENCY_TOKEN_REUSED');
 await runReleaseSignJob(f.deps,{...f.input,requestId:randomUUID(),clientToken:randomUUID()},f.signal);
 const records=(await readFile(f.ledger,'utf8')).trim().split('\n').map(JSON.parse);assert.equal(records.length,2);
 assert.equal(records[0].manifestDigest,records[1].manifestDigest);assert.notEqual(records[0].headDigest,records[1].headDigest);
});
test('WB05 signature append excludes a token already used by a case generation',async t=>{
 const f=await fixture(t);await assert.rejects(runReleaseSignJob(f.deps,{...f.input,clientToken:f.seedToken},f.signal),{code:'IDEMPOTENCY_TOKEN_REUSED'});
 assert.equal(f.calls(),0);await assert.rejects(access(f.ledger));
});
test('WB05 lost signature append reply retains operationId and retry observes the exact line',async t=>{
 const f=await fixture(t),original=NativePathBroker.prototype.writeNew;
 const controller=createReleaseSignController({signJob:(input,signal)=>runReleaseSignJob(f.deps,input,signal)});
 NativePathBroker.prototype.writeNew=async function(path,...args){const result=await original.call(this,path,...args);
  if(path===f.ledger)throw Error('lost signature reply');return result;};
 let uncertain;try{uncertain=await controller.sign(f.input,()=>true,f.signal);}finally{NativePathBroker.prototype.writeNew=original;}
 assert.equal(uncertain.error.code,'IDEMPOTENCY_INDETERMINATE');assert.match(uncertain.error.operationId,/^[a-f0-9-]{36}$/);
 const replay=await controller.sign({...f.input,requestId:randomUUID()},()=>true,f.signal);assert.equal(replay.ok,true);assert.equal(f.calls(),1);
 assert.equal((await readFile(f.ledger,'utf8')).trim().split('\n').length,1);
});
test('WB05 lost pending-intent acknowledgement returns its operationId before any signature append',async t=>{
 const f=await fixture(t),original=NativePathBroker.prototype.append;
 const controller=createReleaseSignController({signJob:(input,signal)=>runReleaseSignJob(f.deps,input,signal)});
 let injected=false;
 NativePathBroker.prototype.append=async function(path,bytes,...args){const result=await original.call(this,path,bytes,...args);
  if(!injected&&path.replaceAll('\\','/').endsWith('/state-v2/.idempotency.append.v2.jsonl')&&bytes.toString().includes('"state":"pending"')){
   injected=true;throw Error('lost pending intent acknowledgement');}return result;};
 let uncertain;try{uncertain=await controller.sign(f.input,()=>true,f.signal);}finally{NativePathBroker.prototype.append=original;}
 assert.equal(injected,true);assert.equal(uncertain.error.code,'IDEMPOTENCY_INDETERMINATE');assert.match(uncertain.error.operationId,/^[a-f0-9-]{36}$/);
 await assert.rejects(access(f.ledger));
 const retry=await controller.sign({...f.input,requestId:randomUUID()},()=>true,f.signal);assert.equal(retry.ok,true);
 assert.equal((await readFile(f.ledger,'utf8')).trim().split('\n').length,1);
});
test('WB05 Main commits an actual isolated v2 calculation and replays without another host',async t=>{
 const f=await fixture(t),stages=[];delete f.deps.calculationJob;f.deps.onStage=stage=>stages.push(stage);
 const result=await runReleaseSignJob(f.deps,f.input,f.signal),stageCount=stages.length;
 assert.equal(result.releaseId,f.input.releaseId);assert.equal(JSON.parse(await readFile(f.ledger,'utf8')).recordVersion,'release-signature-v2');
 assert.equal(stages.includes('prepared'),true);assert.equal(stages.includes('started'),true);assert.equal(stages.includes('cleaned'),true);
 assert.deepEqual(await runReleaseSignJob(f.deps,{...f.input,requestId:randomUUID()},f.signal),result);assert.equal(stages.length,stageCount);
});
test('WB05 first-sign legacy source records v4; a valid wrong-generation calculation refuses',async t=>{
 const f=await fixture(t,'sensitive-rules-v4');
 await runReleaseSignJob(f.deps,f.input,f.signal);
 assert.equal(JSON.parse(await readFile(f.ledger,'utf8')).ruleSetVersion,'sensitive-rules-v4');
 const other=await fixture(t,'sensitive-rules-v4'),calculate=other.deps.calculationJob;
 other.deps.calculationJob=(deps,id,{recognitionVersion:_omitted,...params},signal)=>calculate(deps,id,params,signal);
 await assert.rejects(runReleaseSignJob(other.deps,other.input,other.signal),error=>error.code==='INVALID_RESPONSE');
 await assert.rejects(access(other.ledger));
});
