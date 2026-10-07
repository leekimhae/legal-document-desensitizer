import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { commitReplace, readCommitted, readLedger, withCaseLock, CASE_ARTIFACTS } from '../../desktop/electron/case/commit-store.ts';
import { commitAppendFiles } from '../../desktop/electron/case/append-store.ts';
import { V2CaseCommitStore } from '../../desktop/electron/case/generation-commit-store.ts';
import { CaseGenerationStore } from '../../desktop/electron/case/generation-store.ts';
import { caseFailure, caseResponseSchema, caseTaskRecordSchema } from '../../desktop/shared/case-contract.ts';
import {buildContainer,containerBytes} from '../../desktop/electron/case/commit-container.ts';
const sha=x=>createHash('sha256').update(x).digest('hex');
const api=()=>import('../../desktop/electron/case/case-storage.ts');
const body=(value=1)=>({inputDigest:sha('input'),stableDigest:sha(JSON.stringify({value})),resultPayload:{value},payload:{synthetic:value}});
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'wb05-case-storage-'));
  t.after(async()=>{const part=relative(tmpdir(),root);assert.ok(!isAbsolute(part)&&part.startsWith('wb05-case-storage-')&&!part.includes('..'));await rm(root,{recursive:true,force:true});});
  await mkdir(join(root,'internal'));await mkdir(join(root,'publish'));
  const store=new WorkspaceStore(join(root,'internal'),'0.1.0'),created=await store.createV2(join(root,'publish'),'synthetic');
  return {root,store,context:await store.storageContext(created.workspaceId)};}
const request=(f,action='policy.set',value=1)=>({caseRoot:f.context.caseRoot,workspaceId:f.context.workspaceId,
  action,token:randomUUID(),requestId:randomUUID(),requestDigest:sha(`${action}:${value}`),body:async()=>body(value)});

test('WB05 release dependency identifies all six retained heads even when business values repeat',async t=>{
 const f=await fixture(t),{withRegisteredCaseStorage,registeredCaseStorage}=await api();
 const digest=()=>withRegisteredCaseStorage(f.context,async broker=>registeredCaseStorage(broker,f.context.caseRoot).store.snapshotDependencyDigest());
 const empty=await digest();assert.match(empty,/^[a-f0-9]{64}$/u);
 await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,request(f)));
 const first=await digest();assert.notEqual(first,empty);
 await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,request(f)));
 assert.notEqual(await digest(),first);
});

test('WB05 final publication preflight refuses a valid dependency successor created outside the held business ledger',async t=>{
 const f=await fixture(t),{withRegisteredCaseStorage,registeredCaseStorage}=await api();
 await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,request(f)));
 await withRegisteredCaseStorage(f.context,async broker=>{
  const bound=registeredCaseStorage(broker,f.context.caseRoot).store;await bound.assertSnapshotCurrent();
  const other=new NativePathBroker();try{
   const generations=await CaseGenerationStore.open(other,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
   const head=await generations.resolveHead('policy'),value=body();
   const bytes=containerBytes(buildContainer({action:'policy.set',operationId:randomUUID(),requestDigest:sha('rogue successor'),preStateDigest:sha(head.bytes),...value}));
   await generations.commitContainerGeneration(head.leaseId,bytes,{tokenDigest:sha('rogue token')});
   await assert.rejects(bound.assertSnapshotCurrent(),{code:'STATE_CONFLICT'});
  }finally{await other.close();}
 });
});

test('WB05 indeterminate save preserves its operation identity through the business and IPC contracts',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api(),req=request(f);
  const result=await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,{...req,
    checkpoint:async phase=>{if(phase==='generation:activated')throw Error('synthetic interrupted settlement');}}));
  assert.equal(result.kind,'uncertain');assert.match(result.operationId,/^[0-9a-f-]{36}$/u);
  const response=caseFailure(req.requestId,result.code,undefined,result.operationId);
  assert.equal(caseResponseSchema.parse(response).error.operationId,result.operationId);
  const task=caseTaskRecordSchema.parse({requestId:req.requestId,workspaceId:req.workspaceId,action:req.action,
    state:'unknown',stage:null,percent:0,startedAt:0,endedAt:1,code:result.code,operationId:result.operationId});
  assert.equal(task.operationId,result.operationId);
  assert.equal(caseResponseSchema.safeParse({...response,error:{...response.error,operationId:'not-an-operation'}}).success,false);
});

test('WB05 trusted business broker routes every container action and retained body reads without legacy files',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage,readCaseLedger}=await api();let runs=0;
  for(const [i,action] of Object.keys(CASE_ARTIFACTS).entries()){
    const req=request(f,action,i+1);
    const result=await withRegisteredCaseStorage(f.context,async broker=>commitReplace(broker,{...req,body:async()=>{
      runs++;const current=await readCommitted(broker,f.context.caseRoot,action);
      assert.equal(current.kind,action==='resolve.decide'?'ok':'none');
      if(action!=='policy.set')assert.equal((await readCommitted(broker,f.context.caseRoot,'policy.set')).container.resultPayload.value,1);
      return body(i+1);
    }}));
    assert.deepEqual(result,{kind:'committed',payload:{value:i+1},replay:false});
    await withCaseLock(f.context.caseRoot,async broker=>{
      assert.equal((await readCommitted(broker,f.context.caseRoot,action)).container.resultPayload.value,i+1);
      const ledger=await readCaseLedger(broker,f.context.caseRoot);assert.equal(ledger.ok,true);assert.equal(ledger.rows.length,(i+1)*2);
    },f.context);
    await assert.rejects(readFile(join(f.context.caseRoot,CASE_ARTIFACTS[action])),{code:'ENOENT'});
  }
  assert.equal(runs,7);
});

test('WB05 a business read session holds its elected content until scope closes',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api();await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,request(f)));
  const broker=new NativePathBroker();let head;
  try{const generations=await CaseGenerationStore.open(broker,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
    head=await generations.resolveHead('policy');await generations.releaseHead(head.leaseId);}finally{await broker.close();}
  const path=join(f.context.caseRoot,'04_审计与恢复/state-v2/policy/objects',head.object.generationId,'container.json'),raw=await readFile(path);
  await withRegisteredCaseStorage(f.context,async bound=>{
    assert.equal((await readCommitted(bound,f.context.caseRoot,'policy.set')).kind,'ok');
    await assert.rejects(writeFile(path,raw),error=>['EPERM','EACCES','EBUSY'].includes(error.code));
  });
  await writeFile(path,raw);
});

test('WB05 a container save protects the append token ledger throughout its body',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api();
  const path=join(f.context.caseRoot,'04_审计与恢复/state-v2/.idempotency.append.v2.jsonl');
  const result=await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,{...request(f),body:async()=>{
    assert.deepEqual(await readFile(path),Buffer.alloc(0));
    await assert.rejects(writeFile(path,''),error=>['EPERM','EACCES','EBUSY'].includes(error.code));return body();
  }}));assert.equal(result.kind,'committed');
});

test('WB05 a readonly append ledger snapshot stays held without changing its bytes',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api(),append=await appendRequest(f);
  await commitAppendFiles(append.request);const path=join(f.context.caseRoot,'04_审计与恢复/state-v2/.idempotency.append.v2.jsonl'),raw=await readFile(path);
  await withRegisteredCaseStorage(f.context,async broker=>{
    assert.equal((await readLedger(broker,f.context.caseRoot)).rows.length,2);
    await assert.rejects(writeFile(path,raw),error=>['EPERM','EACCES','EBUSY'].includes(error.code));
  });assert.deepEqual(await readFile(path),raw);await writeFile(path,raw);
});

test('WB05 business storage does not adopt an unbound broker or changed registration identity',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api();
  await withCaseLock(f.context.caseRoot,async broker=>assert.equal((await readCommitted(broker,f.context.caseRoot,'policy.set')).kind,'refused'));
  await assert.rejects(withRegisteredCaseStorage({...f.context,case:{...f.context.case,rootIdentity:'00000000:0000000000000000'}},()=>{throw Error('must not run');}));
  const req=request(f);await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,req));
  await withRegisteredCaseStorage(f.context,async broker=>assert.deepEqual(await commitReplace(broker,{...req,workspaceId:randomUUID(),body:()=>{throw Error('must not run');}}),{kind:'refused',code:'FORBIDDEN'}));
});

test('WB05 read-only ledger inspection never settles an activated pending intent',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage,readCaseLedger}=await api(),store=await V2CaseCommitStore.open(f.context);
  const req=request(f);let outcome;try{outcome=await store.commit({...req,checkpoint:async phase=>{if(phase==='generation:activated')throw Error('stop');}});}finally{await store.close();}
  assert.equal(outcome.kind,'uncertain');const path=join(f.context.caseRoot,'04_审计与恢复/state-v2/.idempotency.v2.jsonl'),before=await readFile(path);
  await withRegisteredCaseStorage(f.context,async broker=>{
    assert.equal((await readCommitted(broker,f.context.caseRoot,'policy.set')).kind,'ok');
    const ledger=await readCaseLedger(broker,f.context.caseRoot);assert.equal(ledger.ok,true);assert.equal(ledger.rows.length,1);assert.equal(ledger.rows[0].state,'pending');
  });
  assert.deepEqual(await readFile(path),before);
  assert.deepEqual(await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,{...req,body:()=>{throw Error('must not run');}})),{kind:'committed',payload:{value:1},replay:true});
});

async function appendRequest(f,token=randomUUID()){
  const directory='04_审计与恢复/test-trail';await mkdir(join(f.context.caseRoot,directory),{recursive:true});let writer,runs=0;
  const files=[{name:'decision-1.json',text:'synthetic\n'}],resultPayload={records:1};
  return {runs:()=>runs,request:{caseRoot:f.context.caseRoot,storageContext:f.context,workspaceId:f.context.workspaceId,action:'review.decide',
    token,requestId:randomUUID(),requestDigest:sha('append'),trail:{directory,prefixes:['decision-']},completableFromPartial:false,
    trailProblemCode:'SENSITIVE_DECISION_JOURNAL_TAMPERED',body:async broker=>{writer=broker;runs++;return {files,resultPayload,inputDigest:sha('trail'),stableDigest:sha(JSON.stringify(resultPayload))};},
    writeTrail:async()=>{const root=await writer.inspect(f.context.caseRoot);for(const file of files)await writer.writeNew(join(f.context.caseRoot,directory,file.name),Buffer.from(file.text),{anchor:f.context.caseRoot,anchorIdentity:root.identity});}}};
}
test('WB05 append and container ledgers stay separate and tokens cannot cross protocols',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage,readCaseLedger}=await api(),container=request(f);
  assert.equal((await withRegisteredCaseStorage(f.context,b=>commitReplace(b,container))).kind,'committed');
  const append=await appendRequest(f);assert.deepEqual(await commitAppendFiles(append.request),{kind:'committed',payload:{records:1},replay:false});
  assert.equal((await commitAppendFiles(append.request)).replay,true);assert.equal(append.runs(),1);
  await withRegisteredCaseStorage(f.context,async broker=>{
    assert.equal((await readLedger(broker,f.context.caseRoot)).rows.length,2);
    assert.equal((await readCaseLedger(broker,f.context.caseRoot)).rows.length,4);
    assert.deepEqual(await commitReplace(broker,{...request(f,'scan.run'),token:append.request.token,body:()=>{throw Error('must not run');}}),{kind:'refused',code:'IDEMPOTENCY_TOKEN_REUSED'});
  });
  const foreign=await appendRequest(f,container.token);assert.deepEqual(await commitAppendFiles(foreign.request),{kind:'refused',code:'IDEMPOTENCY_TOKEN_REUSED'});assert.equal(foreign.runs(),0);
  const state=join(f.context.caseRoot,'04_审计与恢复/state-v2');assert.ok((await readdir(state)).includes('.idempotency.append.v2.jsonl'));
  await assert.rejects(readFile(join(f.context.caseRoot,'04_审计与恢复/.idempotency.jsonl')),{code:'ENOENT'});
});

test('WB05 either damaged protocol ledger refuses new business before body execution',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api(),append=await appendRequest(f);
  await withRegisteredCaseStorage(f.context,b=>commitReplace(b,request(f)));await commitAppendFiles(append.request);
  for(const name of ['.idempotency.append.v2.jsonl','.idempotency.v2.jsonl']){
    const path=join(f.context.caseRoot,'04_审计与恢复/state-v2',name),original=await readFile(path);await writeFile(path,original.subarray(0,-1));
    let ran=false;
    try{const result=await withRegisteredCaseStorage(f.context,b=>commitReplace(b,{...request(f,'scan.run'),body:async()=>{ran=true;return body();}}));assert.equal(result.kind,'refused');}
    catch(error){assert.match(error.code??error.message,/IDEMPOTENCY|ACTIVATION/);}
    assert.equal(ran,false);await writeFile(path,original);
  }
});

test('WB05 deleted append ledger cannot erase token ownership or regain trust with identical replacement bytes',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage,readCaseLedger}=await api(),append=await appendRequest(f);
  assert.equal((await commitAppendFiles(append.request)).kind,'committed');
  const path=join(f.context.caseRoot,'04_审计与恢复/state-v2/.idempotency.append.v2.jsonl'),original=await readFile(path);
  await rm(path);let ran=false;
  const ledger=await withRegisteredCaseStorage(f.context,broker=>readCaseLedger(broker,f.context.caseRoot))
    .catch(()=>({ok:false}));
  assert.equal(ledger.ok,false,'missing append evidence must not be read as an empty first-use ledger');
  const result=await withRegisteredCaseStorage(f.context,broker=>commitReplace(broker,
    {...request(f),token:append.request.token,body:async()=>{ran=true;return body();}})).catch(()=>({kind:'refused'}));
  assert.equal(result.kind,'refused');
  assert.equal(ran,false);await assert.rejects(readFile(path),{code:'ENOENT'});
  await writeFile(path,original);
  await assert.rejects(withRegisteredCaseStorage(f.context,async()=>undefined));
});

test('WB05 a registered scope cannot be used for another root and v1 remains isolated',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api(),outside=join(f.root,'legacy');await mkdir(outside);
  await withRegisteredCaseStorage(f.context,async broker=>assert.equal((await readCommitted(broker,outside,'policy.set')).kind,'refused'));
  await withCaseLock(outside,async broker=>assert.equal((await readCommitted(broker,outside,'policy.set')).kind,'none'));
  const broker=new NativePathBroker();try{assert.equal((await readCommitted(broker,f.context.caseRoot,'policy.set')).kind,'refused');}finally{await broker.close();}
});
test('WB05 append never recreates a registered ledger deleted after releasing its read handle',async t=>{
  const f=await fixture(t),{withRegisteredCaseStorage}=await api(),{appendLine}=await import('../../desktop/electron/case/commit-store.ts');
  const path=join(f.context.caseRoot,'04_审计与恢复/state-v2/.idempotency.append.v2.jsonl');
  await withRegisteredCaseStorage(f.context,async broker=>{const original=broker.inspect.bind(broker);let removed=false;
    broker.inspect=async function(target,...args){if(target===f.context.caseRoot&&!removed){removed=true;await rm(path);}return original(target,...args);};
    await assert.rejects(appendLine(broker,f.context.caseRoot,'{}\n'),{code:'WORKSPACE_RECOVERY'});assert.equal(removed,true);
  });await assert.rejects(readFile(path),{code:'ENOENT'});
});
