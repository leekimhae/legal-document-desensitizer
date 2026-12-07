import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { NativePathBroker, PathError } from '../../desktop/electron/paths/native-broker.ts';
import { CaseGenerationStore } from '../../desktop/electron/case/generation-store.ts';
import { commitReplace, readCommitted } from '../../desktop/electron/case/commit-store.ts';
import { buildContainer, containerBytes } from '../../desktop/electron/case/commit-container.ts';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const moduleUrl=pathToFileURL(join(process.cwd(),'desktop/electron/case/generation-commit-store.ts')).href;
const api=()=>import(moduleUrl), ledgerApi=()=>import('../../desktop/electron/case/generation-ledger.ts');
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'wb05-generation-commit-')),cleanups=[];
  t.after(async()=>{for(const cleanup of cleanups.reverse())await cleanup();const part=relative(tmpdir(),root);assert.ok(!isAbsolute(part)&&part.startsWith('wb05-generation-commit-')&&!part.includes('..'));await rm(root,{recursive:true,force:true});});
  const internal=join(root,'internal'),parent=join(root,'publish');await mkdir(internal);await mkdir(parent);
  const workspaces=new WorkspaceStore(internal,'0.1.0'),created=await workspaces.createV2(parent,'synthetic');
  const context=await workspaces.storageContext(created.workspaceId);
  return {root,context,workspaces,cleanups,ledger:join(context.caseRoot,'04_审计与恢复/state-v2/.idempotency.v2.jsonl')};}
const readings={inputDigest:sha('input'),stableDigest:sha('stable'),resultPayload:{revision:1},payload:{text:'synthetic-only'}};
const request=(body=async()=>readings)=>({action:'policy.set',token:randomUUID(),requestId:randomUUID(),requestDigest:sha('request'),body});
async function session(_t,f,limits){const {V2CaseCommitStore}=await api(),store=await V2CaseCommitStore.open(f.context,limits);f.cleanups.push(()=>store.close());return store;}

test('WB05 v2 business commit replays the original result after restart and later advancement without repeating body',async t=>{
  const f=await fixture(t),store=await session(t,f);let runs=0;
  const a=request(async snapshot=>{runs++;assert.equal(snapshot.container,null);return readings;});
  assert.deepEqual(await store.commit(a),{kind:'committed',payload:{revision:1},replay:false});
  assert.equal((await store.read('policy.set')).payload.text,'synthetic-only');
  const b=request(async snapshot=>{assert.equal(snapshot.container.resultPayload.revision,1);return {...readings,resultPayload:{revision:2}};});
  assert.equal((await store.commit(b)).kind,'committed');await store.close();
  const fresh=await session(t,f);
  assert.deepEqual(await fresh.commit(a),{kind:'committed',payload:{revision:1},replay:true});assert.equal(runs,1);
  assert.equal((await fresh.read('policy.set')).resultPayload.revision,2);
  const {parseGenerationLedger}=await ledgerApi();assert.equal(parseGenerationLedger(await readFile(f.ledger)).length,4);
});

test('v2 large scan receipts survive native persistence, recovery and historical replay',async t=>{
  const f=await fixture(t),store=await session(t,f);
  const largeText='合成案卷'.repeat(140_000);
  const resultPayload={largeText},large={...readings,resultPayload,payload:resultPayload};
  let runs=0;
  const first={...request(async()=>{runs++;return large;}),action:'scan.run'};
  await store.commit(request());
  const uncertain=await store.commit({...first,checkpoint:async name=>{
    if(name==='generation:activated')throw Error('stop after activation');
  }});
  assert.equal(uncertain.kind,'uncertain');
  await store.close();
  const fresh=await session(t,f);
  assert.deepEqual(await fresh.commit(first),{kind:'committed',payload:resultPayload,replay:true});
  assert.equal(runs,1);
  assert.equal((await fresh.read('scan.run')).payload.largeText,largeText);
  const another={...request(async()=>({...large,resultPayload:{largeText,revision:2}})),action:'scan.run'};
  assert.equal((await fresh.commit(another)).kind,'committed');
  assert.deepEqual(await fresh.commit(first),{kind:'committed',payload:resultPayload,replay:true});
  const {parseGenerationLedger}=await ledgerApi(),bytes=await readFile(f.ledger);
  const rows=parseGenerationLedger(bytes);
  assert.deepEqual(rows[1].resultPayload,{revision:1});
  assert.ok(rows[3].artifactBytes>3*1024*1024);
  assert.ok(bytes.length<64*1024);
});

test('WB05 v2 token reuse and concurrent same-session requests cannot rerun business work',async t=>{
  const f=await fixture(t),store=await session(t,f),a=request();await store.commit(a);
  assert.equal((await store.commit({...a,requestDigest:sha('different'),body:()=>{throw Error('must not execute');}})).code,'IDEMPOTENCY_TOKEN_REUSED');
  let release;const gate=new Promise(resolve=>{release=resolve;});let reached;const started=new Promise(resolve=>{reached=resolve;});
  const b=request(async()=>{reached();await gate;return readings;});const pending=store.commit(b);await started;
  assert.equal((await store.commit(b)).code,'DUPLICATE_IN_FLIGHT');release();assert.equal((await pending).kind,'committed');
});

test('WB05 committed activation with failed terminal append returns operation identity and reconciles once',async t=>{
  const f=await fixture(t),store=await session(t,f),append=NativePathBroker.prototype.append;let fail=true,runs=0;
  NativePathBroker.prototype.append=async function(path,bytes,check){if(fail&&path===f.ledger&&JSON.parse(bytes).state==='committed'){fail=false;throw new PathError('PATH_IO');}return append.call(this,path,bytes,check);};
  t.after(()=>{NativePathBroker.prototype.append=append;});
  const a=request(async()=>{runs++;return readings;});const uncertain=await store.commit(a);
  assert.equal(uncertain.kind,'uncertain');assert.match(uncertain.operationId,/^[0-9a-f-]{36}$/);assert.equal((await store.read('policy.set')).operationId,uncertain.operationId);
  assert.deepEqual(await store.commit(a),{kind:'committed',payload:{revision:1},replay:true});assert.equal(runs,1);
});

test('WB05 deleted truncated and rebound ledger cannot erase activation history or authorize a repeated body',async t=>{
  const f=await fixture(t),store=await session(t,f),a=request();await store.commit(a);const original=await readFile(f.ledger);
  for(const bytes of [null,original.subarray(0,original.length-1)]){if(bytes===null)await rm(f.ledger);else await writeFile(f.ledger,bytes);
    assert.equal((await store.commit({...a,body:()=>{throw Error('must not execute');}})).code,'IDEMPOTENCY_LEDGER_INVALID');
    assert.equal((await store.commit({...request(),action:'scan.run',body:()=>{throw Error('must not execute');}})).code,'IDEMPOTENCY_LEDGER_INVALID');await writeFile(f.ledger,original);}
  const {parseGenerationLedger,buildGenerationRow,serializeGenerationRow}=await ledgerApi(),rows=parseGenerationLedger(original);
  rows[1]=buildGenerationRow({...rows[1],resultPayload:{revision:999}});await writeFile(f.ledger,rows.map(serializeGenerationRow).join(''));
  assert.equal((await store.commit(a)).code,'IDEMPOTENCY_LEDGER_INVALID');
  await writeFile(f.ledger,original);
  const row=JSON.parse(original.toString().split('\n')[0]);row.schemaVersion=99;
  assert.throws(()=>parseGenerationLedger(Buffer.from(JSON.stringify(row)+'\n')));
  row.schemaVersion=3;row.binding.generationId=randomUUID();row.rowSha256=sha('wrong');
  assert.throws(()=>parseGenerationLedger(Buffer.from(JSON.stringify(row)+'\n')));
});

test('WB05 a valid competing successor is never adopted as the pending token or removed during reconciliation',async t=>{
  const f=await fixture(t),store=await session(t,f),a=request();
  const first=await store.commit({...a,checkpoint:async phase=>{if(phase==='commit:pending')throw Error('stop before object');}});
  assert.equal(first.kind,'uncertain');const original=await readFile(f.ledger);
  const {parseGenerationLedger,buildGenerationRow,serializeGenerationRow}=await ledgerApi(),row=parseGenerationLedger(original)[0];
  const broker=new NativePathBroker();f.cleanups.push(()=>broker.close());
  const generations=await CaseGenerationStore.open(broker,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
  const head=await generations.resolveHead('policy'),operationId=randomUUID(),generationId=randomUUID(),token=randomUUID(),requestDigest=sha('competitor');
  const bytes=containerBytes(buildContainer({...readings,action:'policy.set',operationId,requestDigest,preStateDigest:null,resultPayload:{winner:true}}));
  const other=buildGenerationRow({...row,seq:2,token,operationId,requestId:randomUUID(),requestDigest,intendedWriteBytes:bytes.length,intendedWriteDigest:sha(bytes),
    binding:{...row.binding,operationId,generationId,tokenDigest:sha(token),requestDigest,objectSha256:sha(bytes),objectBytes:bytes.length}});
  await broker.append(f.ledger,Buffer.from(serializeGenerationRow(other)),{anchor:f.context.caseRoot,anchorIdentity:f.context.case.rootIdentity,
    identity:(await broker.inspect(f.ledger)).identity,expectedBytes:original.length,expectedDigest:sha(original)});
  const winner=await generations.commitContainerGeneration(head.leaseId,bytes,{tokenDigest:sha(token),generationId});
  await broker.close();
  const result=await store.commit({...a,body:async snapshot=>{assert.equal(snapshot.container.operationId,operationId);return readings;}});
  assert.equal(result.kind,'committed');assert.deepEqual(await readFile(winner.objectPath),bytes);
  const final=parseGenerationLedger(await readFile(f.ledger));assert.equal(final.find(r=>r.operationId===first.operationId&&r.state!=='pending').state,'abandoned');
  assert.equal(final.find(r=>r.operationId===operationId&&r.state!=='pending').state,'committed');
});

test('WB05 body snapshot remains protected until activation and close waits for the running commit',async t=>{
  const f=await fixture(t),store=await session(t,f);await store.commit(request());
  const dirs=await readdir(join(f.context.caseRoot,'04_审计与恢复/state-v2/policy/objects'));
  const current=join(f.context.caseRoot,'04_审计与恢复/state-v2/policy/objects',dirs[0],'container.json');
  let release,reached;const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{reached=resolve;});
  const pending=store.commit(request(async()=>{await assert.rejects(writeFile(current,'changed'));await assert.rejects(writeFile(f.ledger,'changed'));reached();await gate;return readings;}));
  await started;let closed=false;const closing=store.close().then(()=>{closed=true;});await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,false);
  release();assert.equal((await pending).kind,'committed');await closing;assert.equal(closed,true);
});

for(const terminalFailure of [false,true])test(`WB05 release failure preserves operation identity and closes all leases (terminal failure ${terminalFailure})`,async t=>{
  const f=await fixture(t),store=await session(t,f),releaseHeld=NativePathBroker.prototype.releaseHeld,append=NativePathBroker.prototype.append;
  let armed=false,failed=false,attempts=0,runs=0;
  NativePathBroker.prototype.releaseHeld=async function(id){if(armed){attempts++;if(!failed){failed=true;throw new PathError('PATH_IO');}}return releaseHeld.call(this,id);};
  NativePathBroker.prototype.append=async function(path,bytes,check){if(terminalFailure&&path===f.ledger&&JSON.parse(bytes).state==='committed'){armed=true;throw new PathError('PATH_IO');}return append.call(this,path,bytes,check);};
  const a=request(async()=>{runs++;return readings;});let outcome;
  try{outcome=await store.commit({...a,checkpoint:async phase=>{if(phase==='commit:settled')armed=true;}});}
  finally{NativePathBroker.prototype.releaseHeld=releaseHeld;NativePathBroker.prototype.append=append;}
  assert.equal(outcome.kind,'uncertain');assert.match(outcome.operationId,/^[0-9a-f-]{36}$/);assert.ok(attempts>1,'remaining leases were attempted');
  assert.notEqual(store.broker.child.exitCode,null,'native session exited before returning');
  assert.equal((await store.commit(a)).kind,'refused');await store.close();
  const fresh=await session(t,f);assert.deepEqual(await fresh.commit(a),{kind:'committed',payload:{revision:1},replay:true});assert.equal(runs,1);
});

test('WB05 reserves terminal ledger bytes before activation and still replays when capacity is exhausted',async t=>{
  const f=await fixture(t),store=await session(t,f,{ledgerBytes:1048576,ledgerLineBytes:1048576}),large=request(async()=>({...readings,resultPayload:{text:'x'.repeat(600000)}}));
  assert.equal((await store.commit(large)).kind,'committed');const original=await readFile(f.ledger),first=await store.read('policy.set');
  assert.deepEqual(await store.commit(request(async()=>({...readings,resultPayload:{text:'y'.repeat(600000)}}))),{kind:'refused',code:'IDEMPOTENCY_LIMIT'});
  assert.deepEqual(await readFile(f.ledger),original);assert.equal((await store.read('policy.set')).operationId,first.operationId);
  assert.equal((await store.commit(large)).replay,true);
  // Reach the byte boundary with a second result, then refuse even a small result.
  const remaining=1048576-original.length-5000;
  assert.equal((await store.commit(request(async()=>({...readings,resultPayload:{text:'z'.repeat(remaining)}})))).kind,'committed');
  const nearLimit=await readFile(f.ledger),head=await store.read('policy.set');assert.ok(1048576-nearLimit.length<3000);
  assert.deepEqual(await store.commit(request()),{kind:'refused',code:'IDEMPOTENCY_LIMIT'});
  assert.deepEqual(await readFile(f.ledger),nearLimit);assert.equal((await store.read('policy.set')).operationId,head.operationId);
  assert.equal((await store.commit(large)).replay,true);
});

test('WB05 oversized container refuses before any pending row or generation is created',async t=>{
  const f=await fixture(t),store=await session(t,f,{containerBytes:1048576});
  const stateRoot=join(f.context.caseRoot,'04_审计与恢复/state-v2');
  const beforeLedger=await readFile(f.ledger),beforeEntries=(await readdir(stateRoot,{recursive:true})).sort();
  assert.equal((await ledgerApi()).parseGenerationLedger(beforeLedger).length,0);
  assert.deepEqual(await store.commit(request(async()=>({...readings,payload:{text:'x'.repeat(1048576)}}))),{kind:'refused',code:'IDEMPOTENCY_LIMIT'});
  assert.deepEqual(await readFile(f.ledger),beforeLedger,'refusal must leave the provisioned empty ledger unchanged');
  assert.deepEqual((await readdir(stateRoot,{recursive:true})).sort(),beforeEntries,'refusal must create no pending row or generation');
  assert.equal(await store.read('policy.set'),null);
});

test('WB05 close waits for accepted reads and concurrent close callers share completion',async t=>{
  const f=await fixture(t),store=await session(t,f);await store.commit(request());
  const readHeld=NativePathBroker.prototype.tryReadHeldFile;let release,reached,blocked=false;
  const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{reached=resolve;});
  NativePathBroker.prototype.tryReadHeldFile=async function(...args){const result=await readHeld.apply(this,args);if(!blocked&&String(args[0]).endsWith('container.json')){blocked=true;reached();await gate;}return result;};
  const reading=store.read('policy.set');await started;let firstClosed=false,secondClosed=false;
  const first=store.close().then(()=>{firstClosed=true;}),second=store.close().then(()=>{secondClosed=true;});
  try{await new Promise(resolve=>setImmediate(resolve));assert.equal(firstClosed,false);assert.equal(secondClosed,false);}
  finally{release();NativePathBroker.prototype.tryReadHeldFile=readHeld;}
  assert.equal((await reading).resultPayload.revision,1);await Promise.all([first,second]);assert.ok(firstClosed&&secondClosed);
});

test('WB05 every close caller waits for the running commit and native lock exit',async t=>{
  const f=await fixture(t),store=await session(t,f);let release,reached;
  const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{reached=resolve;});
  const saving=store.commit(request(async()=>{reached();await gate;return readings;}));await started;
  let closed=0;const a=store.close().then(()=>{closed++;}),b=store.close().then(()=>{closed++;});
  try{await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,0);}finally{release();}
  assert.equal((await saving).kind,'committed');await Promise.all([a,b]);assert.equal(closed,2);assert.notEqual(store.broker.child.exitCode,null);
});

test('WB05 legacy fixed-path readers and commits refuse registered v2 without writing old products',async t=>{
  const f=await fixture(t),broker=new NativePathBroker();f.cleanups.push(()=>broker.close());
  const a=request();assert.equal((await commitReplace(broker,{...a,caseRoot:f.context.caseRoot,workspaceId:f.context.workspaceId})).kind,'refused');
  assert.equal((await readCommitted(broker,f.context.caseRoot,'policy.set')).kind,'refused');
  assert.deepEqual(await readdir(join(f.context.caseRoot,'00_任务配置')),['current.json','publication-root.json','versions']);
  assert.equal((await readdir(join(f.context.caseRoot,'04_审计与恢复'))).includes('.idempotency.jsonl'),false);
});

for(const [point,expectedRuns,expectedKind='committed'] of [['commit:pending',1],['generation:ownership',1],['generation:activated',0],['commit:settled',0],['generation:object',0,'uncertain']]){
  test(`WB05 v2 real process stop recovers by original token: ${point}`,{timeout:30000},async t=>{
    const f=await fixture(t),a=request();const input={...a};delete input.body;
    const code=`import {V2CaseCommitStore} from ${JSON.stringify(moduleUrl)};const s=await V2CaseCommitStore.open(${JSON.stringify(f.context)});await s.commit({...${JSON.stringify(input)},body:async()=>(${JSON.stringify(readings)}),checkpoint:async point=>{if(point===${JSON.stringify(point)}){process.send({point});await new Promise(()=>{});}}});await s.close();`;
    const child=spawn(process.execPath,['--input-type=module','-e',code],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});const exited=once(child,'exit');let stderr='';child.stderr.on('data',b=>{stderr+=b;});
    f.cleanups.push(async()=>{if(child.exitCode===null&&!child.killed){child.kill();await exited;}});
    const reached=await Promise.race([once(child,'message'),exited.then(()=>{throw Error(stderr);})]);assert.equal(reached[0].point,point);child.kill();await exited;
    const resume=`import {V2CaseCommitStore} from ${JSON.stringify(moduleUrl)};let runs=0;const s=await V2CaseCommitStore.open(${JSON.stringify(f.context)});const a={...${JSON.stringify(input)},body:async()=>{runs++;return ${JSON.stringify(readings)};}};const first=await s.commit(a),second=await s.commit(a);await s.close();console.log(JSON.stringify({first,second,runs}));`;
    const result=spawnSync(process.execPath,['--input-type=module','-e',resume],{windowsHide:true,encoding:'utf8',timeout:25000});assert.equal(result.status,0,result.stdout+result.stderr);
    const recovered=JSON.parse(result.stdout);assert.equal(recovered.first.kind,expectedKind);assert.equal(recovered.runs,expectedRuns);
    if(expectedKind==='committed')assert.equal(recovered.second.replay,true);
    else{assert.equal(recovered.second.kind,'uncertain');assert.equal(recovered.second.operationId,recovered.first.operationId);
      assert.equal((await ledgerApi()).parseGenerationLedger(await readFile(f.ledger)).length,1,'unknown ownership cannot be abandoned');}
    assert.equal((await readdir(join(f.context.caseRoot,'04_审计与恢复/state-v2/policy/objects'))).length,1);
  });
}
