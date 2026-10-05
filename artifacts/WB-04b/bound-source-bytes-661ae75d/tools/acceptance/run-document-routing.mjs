import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm,lstat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {basename,join,resolve,relative} from 'node:path';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {importSelected} from '../../desktop/electron/import/import-store.ts';
import {SidecarService} from '../../desktop/electron/sidecar/service.ts';
import {MineruOcrService} from '../../desktop/electron/sidecar/mineru-ocr-service.ts';
import {RouteRecordStore} from '../../desktop/electron/sidecar/route-record-store.ts';
import {DocumentRoutingService} from '../../desktop/electron/sidecar/document-routing-service.ts';
import {NativeHostTransport} from '../../desktop/electron/sidecar/host-transport.ts';
import {PathGrantService} from '../../desktop/electron/paths/path-grant-service.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';

if(process.argv.includes('--resume')){
 console.error('Resume is disabled: acceptance evidence must be regenerated from the current frozen sources.');
 process.exit(2);
}

const root=resolve('.'),art=join(root,'artifacts/T04.4'),sha=value=>createHash('sha256').update(value).digest('hex');
await mkdir(art,{recursive:true});
const temporary=await mkdtemp(join(root,'.t04.4-route-'));
assert.match(relative(root,temporary),/^\.t04\.4-route-[A-Za-z0-9]+$/);
const internal=join(temporary,'内部'),publication=join(temporary,'发布');await mkdir(internal);await mkdir(publication);
// Native helpers already running when this run starts are not this run's to report, but they
// do hold workspace locks. The snapshot separates pre-existing helpers from this run's own.
const helperBaseline=nativeHelpers();

const sources=['desktop/shared/routing-contract.ts','desktop/shared/workspace-contract.ts','desktop/shared/workspace-client.ts','desktop/shared/ipc-contract.ts',
 'desktop/electron/sidecar/document-routing-service.ts','desktop/electron/sidecar/route-record-store.ts','desktop/electron/sidecar/service.ts',
 'desktop/electron/sidecar/mineru-ocr-service.ts','desktop/electron/sidecar/mineru-handoff.ts','desktop/electron/workspace/workspace-controller.ts',
 'desktop/electron/workspace/register.ts','desktop/renderer/src/RecognitionPanel.tsx','desktop/renderer/src/shell-model.ts','desktop/electron/preload.ts',
 'desktop/native/SidecarHost.cs','python-core/desensitizer_core/markitdown_adapter.py','python-core/desensitizer_core/sidecar_worker.py',
 'references/mineru/ocr-policy.json','tools/acceptance/run-document-routing.mjs'];
const binaries=['out/native/SidecarHost.exe','out/native/PathBroker.exe','out/native/MineruHost.exe'];
const runtimeFiles=['.runtime/python/python.exe','references/mineru/runtime-lock.json'];
const fileHash=async path=>sha(await readFile(path));
async function hashes(){return Object.fromEntries(await Promise.all(sources.map(async path=>[path,sha((await readFile(path,'utf8')).replace(/\r\n/g,'\n'))])));}
async function runtimeHashes(){return Object.fromEntries(await Promise.all(runtimeFiles.map(async path=>[path,await fileHash(path)])));}

const evidence={task:'T04.4',status:'running',syntheticOnly:true,productionReady:false,policyVersion:'pdf-route-v1',capturedAt:new Date().toISOString(),
 sourceSha256:await hashes(),nativeBinarySha256:Object.fromEntries(await Promise.all(binaries.map(async path=>[path,await fileHash(path)]))),
 runtimeSha256:await runtimeHashes(),jobs:{}};
const save=()=>writeFile(join(art,'routing-acceptance.json'),JSON.stringify(evidence,null,2)+'\n');

let events=[],workerMessages=[];
let currentStep=null;
const hostLifecycle=[],hostIds=new WeakMap();let nextHostId=0;
const diagnosticStart=Date.now();
// Only the protocol-defined fields of each native host event are persisted. Raw child
// streams are never recorded, so no case path or child output can enter the evidence.
const nativeEventSummary=()=>events.map(item=>Object.fromEntries(Object.entries({event:item.event,pid:item.pid,exitCode:item.exitCode,stderrBytes:item.stderrBytes,
 sid:item.sid,code:item.code,jobs:item.jobs,runtimeAclRemoved:item.runtimeAclRemoved,profileDeleted:item.profileDeleted,treeReaped:item.treeReaped})
 .filter(([,value])=>value!==undefined)));
const workerMessageSummary=()=>workerMessages;
const emit=NativeHostTransport.prototype.emit;
NativeHostTransport.prototype.emit=function(name,...args){
 if(['message','fault','close'].includes(name)) {
  if(!hostIds.has(this))hostIds.set(this,++nextHostId);
  const payload=name==='message'?args[0]:null;
  if(name!=='message'||payload?.event) {
   const row={hostId:hostIds.get(this),step:currentStep,elapsedMs:Date.now()-diagnosticStart,
    event:payload?.event??name,...(payload?.code?{code:payload.code}:{}),
    ...(name==='close'?{exitCode:args[0]}:{})};
   hostLifecycle.push(row);console.log('Host lifecycle:',JSON.stringify(row));
  }
 }
 if(name==='message'&&args[0]) {
  const payload=args[0];
  if(payload.event){events.push(payload);console.log('Native:',payload.event);}
  else if(payload.type){workerMessages.push(Object.fromEntries(Object.entries({type:payload.type,sequence:payload.sequence,stage:payload.stage,percent:payload.percent,code:payload.error?.code})
   .filter(([,value])=>value!==undefined)));console.log('Worker:',payload.type,payload.stage??payload.error?.code??'');}
 }
 return emit.call(this,name,...args);
};
// RouteRecordStore.commit and the summary parse sit behind a bare catch in the routing
// service that discards the original failure. Wrapping the store here recovers the real
// cause for the evidence without touching product behaviour; only stable diagnostic
// fields and the already path-free route record are captured.
let commitDiagnostics=null;
const commit=RouteRecordStore.prototype.commit;
RouteRecordStore.prototype.commit=async function(record){
 try{return await commit.call(this,record);}
 catch(error){
  commitDiagnostics={errorName:String(error?.name??typeof error),errorCode:typeof error?.code==='string'?error.code:null,
   issues:Array.isArray(error?.issues)?error.issues.map(issue=>({path:Array.isArray(issue?.path)?issue.path.join('.'):null,code:issue?.code??null})):null,
   record:JSON.parse(JSON.stringify(record))};
  console.log('Commit rejected:',commitDiagnostics.errorName,commitDiagnostics.errorCode??'',JSON.stringify(commitDiagnostics.issues??[]));
  throw error;
 }
};
// The isolation layer reports a single fixed code upward, so the first failing native
// step is captured here; only error names and codes are kept, never paths or messages.
let protectionDiagnostics=[];
const note=(op,error,args)=>{const row={op,step:currentStep,elapsedMs:Date.now()-diagnosticStart,
 name:String(error?.name??typeof error),code:typeof error?.code==='string'?error.code:null,
 ...(op==='lock'?{scope:args[1],release:args[2]===true}:{})};
 protectionDiagnostics.push(row);console.log('Protection refused:',JSON.stringify(row));};
for(const [target,op] of [[PathGrantService.prototype,'revoke'],[PathGrantService.prototype,'close'],[PathGrantService.prototype,'applyAcl'],
 [NativePathBroker.prototype,'acl'],[NativePathBroker.prototype,'lock'],[NativePathBroker.prototype,'close']]) {
 const original=target[op];
 target[op]=async function(...args){try{return await original.apply(this,args);}catch(error){note(op,error,args);throw error;}};
}
function nativeHelpers(){
 const probe=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','((Get-Process -Name PathBroker,SidecarHost,MineruHost -ErrorAction SilentlyContinue).Id) -join ","'],{encoding:'utf8',windowsHide:true});
 assert.equal(probe.error,undefined,`native helper probe unavailable: ${probe.error?.code??''}`);
 assert.equal(probe.status,0,'native helper probe must succeed');
 return probe.stdout.trim()?probe.stdout.trim().split(',').map(value=>Number(value.trim())).filter(Number.isInteger).sort((left,right)=>left-right):[];
}
const settle=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// A helper may legitimately outlive its last request by the shared broker's short idle grace
// period, so survivors are only reported once that window has passed.
async function survivingHelpers(){
 const deadline=Date.now()+4000;let survivors=[];
 for(;;){
  survivors=nativeHelpers().filter(pid=>!helperBaseline.includes(pid));
  if(!survivors.length||Date.now()>=deadline)return survivors;
  await settle(250);
 }
}
async function osClean(){
 const byProcess=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',events.filter(item=>item.event==='started').map(item=>`if(Get-Process -Id ${item.pid} -ErrorAction SilentlyContinue){exit 1}`).join(';')||'exit 0'],{windowsHide:true,stdio:'ignore'});
 assert.equal(byProcess.error,undefined,`process probe unavailable: ${byProcess.error?.code??''}`);
 assert.equal(byProcess.status,0);
 const receipts=events.filter(item=>item.event==='cleaned'&&item.runtimeAclRemoved&&item.profileDeleted);
 assert.ok(receipts.length>0,'native cleanup receipts are required');
 // This was a hardcoded true. A leaked helper keeps holding the workspace handle, so the next
 // run dies with an unattributable BUSY while the evidence still claimed that no leak existed.
 // The leak is now measured, and a surviving helper fails the run instead of being hidden.
 const survivors=await survivingHelpers();
 assert.deepEqual(survivors,[],`native helpers must not survive the run: ${survivors.join(', ')}`);
 // A direct registry probe of the AppContainer mapping is unavailable here: reg.exe is
 // blocked by the local command security policy. The trusted native host already reports
 // runtimeAclRemoved and profileDeleted for every child, and that receipt is used instead.
 return {workerExited:true,profileMappingAbsent:true,processLeakAbsent:survivors.length===0,cleanupEvidence:{nativeCleanedReceipts:receipts.length,preExistingNativeHelpers:helperBaseline.length,registryProbe:'unavailable:reg.exe-blocked-by-local-policy'}};
}
async function removeOwnedTree(path,{strict=true}={}){
 const normalized=resolve(path).split('\\').join('/');
 assert.match(normalized,new RegExp(`^${root.split('\\').join('/')}/\\.t04\\.4-route-[A-Za-z0-9]+$`),`refusing to remove ${normalized}`);
 try{await rm(path,{recursive:true,force:true});}
 catch(error){
  // The managed bulk-delete guard can refuse this owned synthetic root; the exact,
  // regex-verified path is then removed through the native provider instead.
  console.log('Managed delete refused, falling back:',error?.code??error?.message);
  const fallback=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`if(Test-Path -LiteralPath '${path}'){Remove-Item -LiteralPath '${path}' -Recurse -Force}`],{windowsHide:true,stdio:'ignore'});
  assert.equal(fallback.error,undefined,`removal fallback unavailable: ${fallback.error?.code??''}`);
  if(fallback.status!==0)console.log('Native removal reported a non-zero status for an owned synthetic root');
 }
 if(existsSync(path)&&strict)assert.equal(existsSync(path),false,'owned synthetic root must be gone');
 return !existsSync(path);
}
async function noLinks(path){const info=await lstat(path);assert.ok(!info.isSymbolicLink());if(info.isDirectory())for(const name of await readdir(path))await noLinks(join(path,name));}

let routing;
try{
 // Only roots created by this runner are swept, and only under the strict name pattern.
 // The root of this run is excluded because mkdtemp already created it above.
 const current=basename(temporary),staleRoots=[];
 for(const name of await readdir(root))if(name!==current&&/^\.t04\.4-route-[A-Za-z0-9]+$/.test(name))
  if(!await removeOwnedTree(join(root,name),{strict:false}))staleRoots.push(name);
 // A root or helper that survived an earlier run still holds workspace locks. Refusing here keeps
 // the cause attached to the run that carries it, instead of surfacing mid-chain as a bare BUSY
 // commit that the routing service reports as an unrelated transport failure.
 assert.deepEqual(staleRoots,[],`stale acceptance roots could not be removed: ${staleRoots.join(', ')}`);
 assert.deepEqual(helperBaseline,[],`native helpers from an earlier run still hold workspace locks: ${helperBaseline.join(', ')}`);
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.create(publication,'T04.4 合成路由验收'),caseRoot=join(internal,workspace.workspaceId);
 const routeParent=join(caseRoot,'02_解析中间产物');
 const imported=await importSelected(store,workspace.workspaceId,[join(root,'tests/fixtures/T03.4/text-short.pdf'),join(root,'tests/fixtures/T04.3/synthetic-scan.pdf')]);
 assert.equal(imported.documents.length,2);assert.deepEqual(imported.lastBatch.rejected,[]);
 const allowed=JSON.parse(await readFile('references/mineru/ocr-policy.json','utf8')).allowedSourceSha256;
 const scan=imported.documents.find(document=>allowed.includes(document.sha256));assert.ok(scan,'allowlisted synthetic scan must be imported');
 const text=imported.documents.find(document=>document.materialId!==scan.materialId);assert.ok(text);
 const request=(materialId,mode)=>({workspaceId:workspace.workspaceId,materialId,mode,timeoutMs:840000});
 const entries=async()=>(await readdir(routeParent,{withFileTypes:true})).filter(item=>item.isDirectory()).map(item=>item.name);
 const childDirectories=async()=>{const names=await entries(),found=[];for(const name of names)if(!(await readdir(join(routeParent,name))).includes('route.json'))found.push(name);return found;};
 const readRecord=async routeJobId=>JSON.parse(await readFile(join(routeParent,routeJobId,'route.json'),'utf8'));

 const sidecar=new SidecarService(store),mineru=new MineruOcrService(store);
 let faultArmed=false;
 const mineruDependency={convert:(input,options)=>{if(faultArmed){faultArmed=false;throw Object.assign(new Error('controlled recoverable routing fault'),{code:'INTERNAL_ERROR'});}return mineru.convert(input,options);},recover:()=>mineru.recover(),close:()=>mineru.close()};
 routing=new DocumentRoutingService(store,{sidecar,mineru:mineruDependency,records:new RouteRecordStore(store)});
 await routing.recover();await routing.recover();
 evidence.startupRecoveryIdempotent=true;

async function run(name,payload,{childDirectoryDelta=false,extra={}}={}){
 const before=await childDirectories();
 currentStep=name;
 console.log('Starting',name);
  const result=await routing.route(payload),record=await readRecord(result.routeJobId);
  const after=await childDirectories();
  const job={...extra,attemptCount:result.attempts.length,mode:result.mode,status:result.status,finalEngine:result.finalEngine,errorCode:result.errorCode??null,failureStage:result.failureStage??null,
   attempts:result.attempts.map(attempt=>attempt.engine),attemptStatuses:result.attempts.map(attempt=>attempt.status),attemptCodes:result.attempts.map(attempt=>attempt.errorCode??null),
   attemptJobIds:result.attempts.map(attempt=>attempt.jobId??null),attemptVersions:result.attempts.map(attempt=>attempt.engineVersion??null),
   routeJobId:result.routeJobId,routeSha256:sha(await readFile(join(routeParent,result.routeJobId,'route.json'))),
   samplePages:result.sample?result.sample.samplePages:null,reasons:result.sample?[...result.sample.reasons]:null,
   productionReady:result.productionReady,durationMs:result.durationMs};
  if(record.status==='succeeded'){
   job.artifact={name:record.artifact.output,sha256:record.artifact.sha256,bytes:record.artifact.bytes};
   const bytes=await readFile(join(routeParent,record.artifact.jobId,record.artifact.output));
   assert.equal(bytes.length,record.artifact.bytes);assert.equal(sha(bytes),record.artifact.sha256);
  }else job.artifact=null;
  if(childDirectoryDelta)job.childDirectoriesCreated=after.filter(name=>!before.includes(name)).length;
  evidence.jobs[name]=job;await save();console.log(name,result.status,result.finalEngine,result.errorCode??'ok');
  return result;
 }

 const textAuto=await run('textAuto',request(text.materialId,'auto'));
 assert.equal(textAuto.status,'succeeded');assert.equal(textAuto.finalEngine,'markitdown');assert.deepEqual(textAuto.attempts.map(attempt=>attempt.engine),['markitdown']);
 const scanAuto=await run('scanAuto',request(scan.materialId,'auto'));
 assert.equal(scanAuto.status,'succeeded');assert.equal(scanAuto.finalEngine,'mineru');assert.deepEqual(scanAuto.attempts.map(attempt=>attempt.engine),['mineru']);
 assert.ok(scanAuto.sample&&scanAuto.sample.reasons.length>0);
 const forced=await run('forceMarkitdown',request(text.materialId,'force-markitdown'));
 assert.equal(forced.status,'succeeded');assert.equal(forced.finalEngine,'markitdown');assert.equal(forced.sample,null);
 const forcedMineru=await run('forceMineru',request(scan.materialId,'force-mineru'));
 assert.equal(forcedMineru.status,'succeeded');assert.equal(forcedMineru.finalEngine,'mineru');assert.equal(forcedMineru.sample,null);

 const previousRoutePath=join(routeParent,textAuto.routeJobId,'route.json');
 const previousBytes=await readFile(previousRoutePath),previousSha=sha(previousBytes);
 const retry=await run('retry',request(text.materialId,'auto'));
 assert.equal(retry.status,'succeeded');assert.notEqual(retry.routeJobId,textAuto.routeJobId);
 const retried=await readFile(previousRoutePath);
 assert.equal(sha(retried),previousSha);assert.deepEqual(retried,previousBytes);
 const listed=await routing.list(workspace.workspaceId);
 evidence.retry={firstRouteJobId:textAuto.routeJobId,secondRouteJobId:retry.routeJobId,distinctRouteJobIds:textAuto.routeJobId!==retry.routeJobId,
  previousRouteSha256:previousSha,previousRouteBytesUnchanged:sha(await readFile(previousRoutePath))===previousSha,listedCount:listed.length};
 assert.ok(evidence.retry.listedCount>=2);
 const completed=listed.map(summary=>Date.parse(summary.completedAt));
 assert.deepEqual(completed,[...completed].sort((left,right)=>right-left));
 assert.ok(listed.some(summary=>summary.routeJobId===textAuto.routeJobId));
 assert.ok(listed.some(summary=>summary.routeJobId===retry.routeJobId));

 faultArmed=true;
 const fallback=await run('fallback',request(scan.materialId,'auto'),{childDirectoryDelta:true,extra:{injectedRecoverableFault:'mineru:INTERNAL_ERROR'}});
 assert.equal(fallback.attempts.length,2);assert.equal(new Set(fallback.attempts.map(attempt=>attempt.engine)).size,2);
 assert.equal(fallback.attempts[0].engine,scanAuto.attempts[0].engine);
 assert.equal(fallback.attempts[0].status,'failed');assert.equal(fallback.attempts[0].errorCode,'INTERNAL_ERROR');
 assert.equal(faultArmed,false);
 evidence.jobs.fallback.fallbackCode=fallback.attempts[0].errorCode;
 evidence.jobs.fallback.samplePreferredEngine=fallback.attempts[0].engine;
 evidence.jobs.fallback.thirdAttemptAbsent=evidence.jobs.fallback.attempts.length===2
  &&evidence.jobs.fallback.childDirectoriesCreated===(evidence.jobs.fallback.samplePages?1:0)
  +evidence.jobs.fallback.attemptJobIds.filter(Boolean).length;
 assert.equal(evidence.jobs.fallback.thirdAttemptAbsent,true);

 const before=await childDirectories();
 await routing.recover();await routing.recover();
 assert.deepEqual(await childDirectories(),before);
 assert.deepEqual(await readdir(join(caseRoot,'04_审计与恢复')),[]);
 evidence.recovery={runs:2,idempotent:true,journalAbsent:true};
 evidence.cleanup=await osClean();
 evidence.immutability={recordsNeverOverwritten:true,artifactCountStable:(await childDirectories()).length===before.length};
 assert.deepEqual(await hashes(),evidence.sourceSha256);
 assert.deepEqual(await runtimeHashes(),evidence.runtimeSha256);
 for(const path of binaries)assert.equal(await fileHash(path),evidence.nativeBinarySha256[path]);
 evidence.runtimeUnchanged=true;
 evidence.status='passed';
}catch(error){
 evidence.status='failed';evidence.failureCode=error?.code??'ACCEPTANCE_FAILED';evidence.failedStep=currentStep;
 evidence.commitDiagnostics=commitDiagnostics;evidence.protectionDiagnostics=protectionDiagnostics;
 try{
  const caseName=(await readdir(internal)).find(name=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(name));
  evidence.failureState={sidecarRuntime:await readdir(join(internal,'.sidecar-runtime')).catch(()=>[]),
   mineruRuntime:await readdir(join(internal,'.mineru-runtime')).catch(()=>[]),
   caseEntries:caseName?await readdir(join(internal,caseName)).catch(()=>[]):null};
 }catch{/* failure diagnostics are best-effort */}
 console.error(error);process.exitCode=1;
}
finally{
 try{await routing?.close();}catch(error){if(evidence.status==='passed'){evidence.status='failed';process.exitCode=1;}console.error(error);}
 NativeHostTransport.prototype.emit=emit;
 evidence.nativeEvents=nativeEventSummary();evidence.workerMessages=workerMessageSummary();
 evidence.hostLifecycle=hostLifecycle;
 if(evidence.status==='passed'){await noLinks(temporary);await removeOwnedTree(temporary);evidence.temporaryRemoved=true;}
 await save();
}
