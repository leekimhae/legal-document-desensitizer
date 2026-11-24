import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {run,task,guestRoot,outputRoot,steps,intervalMs,requestBudgetMs,timing} from './plan.mjs';
import {prepareDeployment,makeBindings,hostProtection} from './build.mjs';
import {root,sha,json,read} from './assemble.mjs';
import {auditFetchedProtection,assertProtectionAudit} from './protection.mjs';
import {assertScanOrganization,b07Instructions,criteria,evaluateB07,nativePromptInstructions,reviewCaptureLeaf,reviewCaptureStages,
 verifySettledScan,verifyWitness,waitForOperatorEvidence,withinBudget} from './checks.mjs';
import {createTransport,liveBroker,assertAuthorization,plainRootCommand,quote,cleanupCommand} from './local-tools/common.mjs';
import {offlineEvidence} from './local-tools/network.mjs';
import {auditCurrentStep03} from './auditors/audit-current-step03.mjs';
import {auditGroups} from './auditors/audit-step03.mjs';
import {auditRound17Snapshot} from './auditors/snapshot-render-verifier.mjs';
const win=path.win32;
const state=path.join(root,'state/main');
const local=n=>path.join(state,n);
const guest=n=>win.join(guestRoot,n);
const save=(name,b)=>fs.writeFileSync(local(name),b,{flag:'wx'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function checkClose(result,audit){
 assert(result.run===run && result.closes.length>0);
 assertProtectionAudit(result,audit);
 for(const close of result.closes)assert(close.status==='CLOSED'&&close.closeCalls===1&&close.forceUsed===false&&close.normalCloseRequested===true&&close.remainingChecked===true&&close.remaining.length===0&&close.exitProof.checked&&close.exitProof.exited&&close.exitProof.pid>0&&close.exitProof.source==='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'&&Date.parse(close.exitProof.exitUtc)>=Date.parse(close.exitProof.startedUtc));
}
export function readReviewCapture({stage,report,workspaceId,settledBytes,proofBytes,fetchCapture,saveCapture},scope={run,guestRoot,outputRoot}){
 const name=reviewCaptureLeaf(stage,report,scope.guestRoot,workspaceId);
 const captureBytes=fetchCapture(name);
 saveCapture(stage+'.json',captureBytes);
 const input={captureBytes,settledBytes,proofBytes};
 const audit=auditCurrentStep03(input,scope);
 assert.equal(audit.workspaceId,workspaceId);
 return {input,audit};
}
export async function drive(transport,scanFixture){
 const remote=n=>transport.fetch(guest(n));
 const post=(n,v)=>transport.publish(guest(n),json(v));
 // Poll for either a response or the terminal receipt. A failed transport call is never retried.
async function obtain(n,limit){
  const started=performance.now();
  for(let i=0;;i++){
   const ttl=Math.ceil(Math.min(45000,limit-(performance.now()-started))/1000);assert(ttl>0,'R18_RECEIPT_TIMEOUT');
   const flag='lookup-'+n+'-'+i+'.json';
   const script="$ErrorActionPreference='Stop';$until=[Diagnostics.Stopwatch]::StartNew();$found='WAIT';do{if(Test-Path -LiteralPath "+quote(guest(n))+"){$found='READY';break};if(Test-Path -LiteralPath "+quote(guest('result.json'))+"){$found='STOPPED';break};Start-Sleep -Milliseconds 300}while($until.Elapsed.TotalSeconds -lt "+ttl+");[IO.File]::WriteAllText("+quote(guest(flag))+",$found)";
   transport.remote(script);const s=remote(flag).toString();
   if(s==='READY')return remote(n);assert.equal(s,'WAIT','R18_TERMINAL_STOP');await sleep(intervalMs);
  }
 }
 await obtain('ready.json',timing.runnerReadyMs);
 let seq=0,proofBytes,settledBytes,workspaceId,initialResolve,parseReport;
 for(const step of steps){
  const id=step.id;
  const budget=requestBudgetMs(step);
  const r=await withinBudget(id,async remaining=>{
   const body={run,id,seq:++seq};
   post('request-'+seq+'.json',body);
   const raw=await obtain('response-'+seq+'.json',remaining);
   save('response-'+seq+'.json',raw);
   const response=JSON.parse(raw.toString().replace(/^\uFEFF/,''));
   assert(response.run===run&&response.id===id&&response.seq===seq);
   return {report:response.report,ack:decision=>post('ack-'+body.seq+'.json',{...body,decision})};
  },{budgetMs:budget,interval:intervalMs});
  if(id==='verify-import'){proofBytes=remote('step01-materials.json');save('step01-materials.json',proofBytes);workspaceId=JSON.parse(proofBytes).workspace.workspaceId;}
  if(id==='observe-parse')parseReport=r.report;
  if(id==='settled'){
   settledBytes=remote('step02-settled-originals.json');save('step02-settled-originals.json',settledBytes);
   const scan=verifySettledScan(JSON.parse(settledBytes),JSON.parse(proofBytes),parseReport,scanFixture);
   save('step02-material06-ocr-audit.json',json(scan));
  }
  if(reviewCaptureStages.includes(id)){
   const {input,audit}=readReviewCapture({stage:id,report:r.report,workspaceId,settledBytes,proofBytes,fetchCapture:remote,saveCapture:save});
   if(id==='scan'){assert(audit.currentScanProof);post('step03-current-scan-valid.json',audit.currentScanProof);}
   else{
    assert(audit.resources.resolve.kind==='current'&&audit.guardFacts.resolveReceipt);
    if(id==='capture-initial'){initialResolve=audit.resources.resolve.containerSha256;post('initial-resolve-proof.json',{run,workspaceId,sha256:initialResolve});}
    else{
     assert.notEqual(audit.resources.resolve.containerSha256,initialResolve);
     const groups=auditGroups(JSON.parse(input.captureBytes),JSON.parse(proofBytes));
     assert.equal(groups.status,'PASS');
     assertScanOrganization(groups,scanFixture);
     if(id==='capture-split')post('step03-resolve-valid.json',{run,status:'CURRENT_RESOLVE_VALID',workspaceId,scanSha256:audit.resources.scan.containerSha256,resolveSha256:audit.resources.resolve.containerSha256});
     else assert.equal(auditRound17Snapshot(input).completion.valid,true);
    }
   }
  }
  if(id==='postcheck'){const raw=remote('postcheck-final.raw.json');assert.equal(sha(raw),r.report.sha256);save('postcheck-final.raw.json',raw);}
  if(step.witness){
   assert.equal(r.report.workspaceId,workspaceId);
   const dir=path.join(root,'state','operator');
   process.stdout.write(JSON.stringify({run,id,workspaceId,required:criteria[id],operatorBudgetMs:timing.operatorEvidenceMs,
    operatorAction:b07Instructions[id]??nativePromptInstructions[id]})+'\n');
   await waitForOperatorEvidence(()=>fs.existsSync(path.join(dir,id+'.json')));
   save(id+'.json',json(verifyWitness(dir,id,workspaceId)));
   if(id==='b07-server-audit')save('b07-verdict.json',json(evaluateB07(dir,workspaceId)));
  }
  save('completed-'+id+'.json',json({run,id,seq,sha256:sha(fs.readFileSync(local('response-'+seq+'.json')))}));
  await r.ack('advance');
 }
}
export async function action(mode,{broker=liveBroker,factory=createTransport}={}){
 const {manifest,manifestSha256,vmActions}=await prepareDeployment();
 const binding=makeBindings().main;
 if(mode==='preflight')return {run,task,manifestSha256,vmActions,steps:steps.length,timing:manifest.timing,protection:manifest.protection};
 assert(['snapshot-before','stage','verify','run','fetch','cleanup'].includes(mode));
 assertAuthorization(path.join(root,'authorization.json'),manifestSha256);
 const offline=offlineEvidence(manifestSha256);
 if(mode==='snapshot-before'){
  fs.mkdirSync(state);const before=hostProtection();assert.equal(before.sha256,manifest.protection.host.sha256);save('before.json',json(before));return before;
 }
 if(mode!=='fetch')assert.deepEqual(hostProtection(),read(local('before.json')));
 const tr=factory(local('transport'),broker);
 const files=Object.entries(manifest.files).filter(([f])=>f.startsWith('payload/runner/')).map(([f,v])=>({f,n:f.slice(15),v}));
 const ensure=()=>{const rows=files.map(({n,v})=>({path:guest(n),...v}));const token=Buffer.from(JSON.stringify(rows)).toString('base64');
  // Rows are transferred as a checked file instead of embedding an unbounded command.
  const key='member-verification.json';
  const pin=sha(Buffer.from(token,'base64'));
  tr.remote("$ErrorActionPreference='Stop';$p="+quote(guest(key))+";if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant()-cne"+quote(pin)+"){throw 'MEMBER_INDEX'};foreach($r in ([IO.File]::ReadAllText($p)|ConvertFrom-Json)){$i=Get-Item -LiteralPath $r.path -Force;if($i.Attributes -band [IO.FileAttributes]::ReparsePoint -or $i.Length -ne $r.bytes -or (Get-FileHash -LiteralPath $i.FullName).Hash.ToLowerInvariant() -cne $r.sha256){throw 'MEMBER_SHA'}}");};
 if(mode==='stage'){
  save('stage.claim',json({run,manifestSha256}));tr.ping();tr.remote(plainRootCommand(guestRoot,task,outputRoot));
  for(const dir of ['materials','materials/positive','materials/negative'])tr.remote("$ErrorActionPreference='Stop';$null=New-Item -ItemType Directory -Path "+quote(guest(dir)));
  for(const {f,n} of files)tr.stage(guest(n),fs.readFileSync(path.join(root,f)));
  tr.publish(guest('member-verification.json'),Buffer.from(JSON.stringify(files.map(({n,v})=>({path:guest(n),...v})))));
  ensure();save('staged.json',json({manifestSha256,offlineSha:sha(offline.bytes)}));
 }else if(mode==='verify'){
  assert.equal(read(local('staged.json')).manifestSha256,manifestSha256);ensure();save('verified.json',json({manifestSha256}));
 }else if(mode==='run'){
  assert.equal(read(local('verified.json')).manifestSha256,manifestSha256);ensure();save('dispatch.claim',json({run,task,manifestSha256}));tr.remote(binding.script);
  try{await drive(tr,manifest.scanFixture);}catch(e){tr.publish(guest('stop.json'),json({run,reason:'R18_HOST_STOP'}));throw e;}
 }else if(mode==='fetch'){
  assert.equal(read(local('dispatch.claim')).manifestSha256,manifestSha256);
  // Inventory of preserved releases can take many bridge time slices after normal exit.
  const start=performance.now();let found=false;
  for(let i=0;performance.now()-start<1800000;i++){
   const key='terminal-check-'+i+'.txt';
   tr.remote("$ErrorActionPreference='Stop';$p="+quote(guest('result.json'))+";$w=[Diagnostics.Stopwatch]::StartNew();while(!(Test-Path -LiteralPath $p) -and $w.Elapsed.TotalSeconds -lt 45){Start-Sleep -Milliseconds 300};[IO.File]::WriteAllText("+quote(guest(key))+",[string](Test-Path -LiteralPath $p))");
   if(tr.fetch(guest(key)).toString()==='True'){found=true;break;}
  }
  assert(found,'R18_TERMINAL_RECEIPT_TIMEOUT');
  const result=tr.fetch(guest('result.json'));save('result.json',result);
  save('after.json',json(hostProtection()));
  for(const n of ['before','after'])save('guest-'+n+'.json',tr.fetch(guest(n+'.json')));
  save('startup-workspace-recovery.json',tr.fetch(guest('startup-workspace-recovery.json')));
  const terminal=JSON.parse(result);assert.equal(terminal.run,run);
  const protectionAudit=auditFetchedProtection(state);
  save('protection-comparison.json',json(protectionAudit));
  assertProtectionAudit(terminal,protectionAudit);
  if(terminal.status==='COMPLETED'){
   checkClose(terminal,protectionAudit);assert.equal(terminal.closes.length,4);assert.equal(terminal.fault,null);
   let prev=0;for(const step of steps){const proof=read(local('completed-'+step.id+'.json'));assert(proof.run===run&&proof.id===step.id&&proof.seq>prev);prev=proof.seq;
    assert.equal(proof.sha256,sha(fs.readFileSync(local('response-'+proof.seq+'.json'))));}
   assert.equal(prev,terminal.requests);
   const workspaceId=read(local('step01-materials.json')).workspace.workspaceId;
   const b07=evaluateB07(path.join(root,'state','operator'),workspaceId);
   assert.deepEqual(b07,read(local('b07-verdict.json')));
   const acceptance={run,workspaceId,b07,status:b07.status==='PASS'?'PASS':'B07_BACKEND_UNVERIFIED'};
   save('acceptance.json',json(acceptance));
   return {...terminal,acceptance};
  }
  return terminal;
 }else{
  checkClose(read(local('result.json')),auditFetchedProtection(state));save('cleanup.claim',json({run,task}));tr.remote(cleanupCommand(binding));
  const cleanup=tr.fetch(guest('cleanup.json')),xml=tr.fetch(guest('task.xml'));assert.deepEqual(JSON.parse(cleanup),{task,remaining:false,forceUsed:false,xmlSha256:sha(xml)});
  save('task.xml',xml);save('cleanup.json',cleanup);
 }
 return {run,task,mode,vmActions:tr.vmActions};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await action(process.argv[2])));

