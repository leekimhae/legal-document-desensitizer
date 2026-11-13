// Fixed broker launch port. Importing/preparing it sends nothing. Root must use
// it only as consumeAndSubmit's post-seal submission callback after new approval.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { HOST, assertPhysicalHost, readPhysicalHostFacts, ensurePlainDescendants } from './host-adapter.mjs';
import { sha256, parseJsonDocument, validateRunManifest, HELPERS, OWN_FILES } from './policy.mjs';
const SESSION='C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113';
const CLIENT=join(SESSION,'Invoke-GuestConnection.ps1'), CLIENT_SHA='e203c5a7078b4c2315aa8870531d2c6a497bdf7ff8ce4dfebbb4dee5f11087a2';
const PWSH='C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.v26-1112-611-0_26.1112.611.0_x64__3k8sg7r9htsxt\\dependencies\\native\\powershell\\pwsh.exe';
const GUEST='C:\\Users\\Public\\Documents\\WB08-Acceptance';
export function fixedGuestPaths(manifest){
  const runId=manifest.runId;assert.match(runId??'',/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
  const guestRun=win32.join(GUEST,'tools','business-r4',runId),guestReceipt=win32.join(GUEST,'results','host-budget-'+runId+'.json');
  assert.equal(manifest.hostBudgetReceiptPath,guestReceipt,'FIXED_REVIEWED_RECEIPT_PATH');return{guestRun,guestReceipt};
}
function durable(path,bytes){const fd=openSync(path,'wx');try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
export function parseBrokerResponse({exitCode,stdout,stderr}){
  assert.equal(exitCode,0,'BROKER_TRANSPORT_UNKNOWN');assert.equal(stderr.length,0,'BROKER_STDERR');
  const reply=parseJsonDocument(stdout);assert.match(reply.requestId??'',/^[a-f0-9]{32}$/u);assert.equal(typeof reply.ok,'boolean');return reply;
}
export function assertBrokerSuccess(reply){assert.equal(reply.ok,true,'BROKER_REQUEST_REJECTED');assert.equal(reply.data?.exitCode,0,'VMWARE_COMMAND_REJECTED');}
function validateDispatchBinding(ack,{runId,manifestSha256,launchSha256,receiptSha256}){
  assert.equal(ack?.schemaVersion,1);assert.equal(ack.task,'WB08-VM-BUSINESS-GUI-SCHEDULER-R4-20261113');assert.equal(ack.scope,'r4-business-gui');
  for(const [key,value]of Object.entries({runId,runManifestSha256:manifestSha256,launchManifestSha256:launchSha256,hostBudgetReceiptSha256:receiptSha256,
    taskName:'WB08-VM-BusinessGui-R4-'+runId}))assert.equal(ack[key],value,'ACK_BINDING_'+key);
  assert.equal(ack.businessPassed,false);assert.equal(ack.ocrPassed,false);
}
export function validateDispatchAck(ack,expected){
  validateDispatchBinding(ack,expected);
  assert.equal(ack.dispatchAccepted,true);assert.ok(['TASK_DISPATCH_ACCEPTED','COMPLETE','PENDING'].includes(ack.status),'ACK_STATUS');
  return true;
}
function pendingDispatchAck(ack,expected){
  if(ack?.status!=='SCHEDULING')return false;
  validateDispatchBinding(ack,expected);
  assert.deepEqual(Object.keys(ack).sort(),['schemaVersion','task','scope','status','runId','runManifestSha256',
    'launchManifestSha256','hostBudgetReceiptSha256','taskName','cleanup','processSucceeded','dispatchAccepted','businessPassed','ocrPassed'].sort(),'SCHEDULING_SHAPE');
  assert.equal(ack.dispatchAccepted,false);assert.equal(ack.cleanup,false);assert.equal(ack.processSucceeded,false);return true;
}
/** Deterministic protocol fixture seam, never a launcher implementation override. */
export async function submitSequence({runId,manifestSha256,launchSha256,receiptSha256,stageReceipt,launchOnce,readAck,ackMs=60000,pollMs=1000}){
  assert.ok(Number.isSafeInteger(ackMs)&&ackMs>0&&ackMs<=60000);
  await stageReceipt();await launchOnce();const started=performance.now();
  while(performance.now()-started<ackMs){const ack=await readAck(ackMs-(performance.now()-started));if(ack&&!pendingDispatchAck(ack,{runId,manifestSha256,launchSha256,receiptSha256})){validateDispatchAck(ack,{runId,manifestSha256,launchSha256,receiptSha256});
    return{accepted:true,acceptance:'TASK_DISPATCH_ONLY',runId,taskName:ack.taskName,ack};}await delay(Math.min(pollMs,Math.max(0,ackMs-(performance.now()-started))));}
  throw Error('DISPATCH_ACK_UNKNOWN_BUDGET_REMAINS_CONSUMED');
}
export function createFixedBrokerSubmit({manifestBytes,manifestSha256,launchManifestBytes,launchManifestSha256}){
  const raw=Buffer.from(manifestBytes),launchRaw=Buffer.from(launchManifestBytes);
  assert.equal(sha256(raw),manifestSha256);assert.equal(sha256(launchRaw),launchManifestSha256);
  const manifest=validateRunManifest(parseJsonDocument(raw)),launch=parseJsonDocument(launchRaw),runId=manifest.runId;
  assert.equal(launch.schemaVersion,1);assert.equal(launch.task,'WB08-VM-BUSINESS-GUI-SCHEDULER-R4-20261113');assert.equal(launch.runId,runId);
  assert.equal(launch.runManifestSha256,manifestSha256);
  const sourceRoot=fileURLToPath(new URL('../../../',import.meta.url));
  const paths=OWN_FILES.map(name=>'tools/wb08/vm-full-batch/'+name).concat(Object.keys(HELPERS).map(name=>'tools/portable/journey/'+name.split('/').at(-1)));
  assert.deepEqual(Object.keys(launch.files).sort(),paths.sort(),'EXACT_LAUNCH_FILE_CLOSURE');
  for(const path of paths)assert.equal(sha256(readFileSync(join(sourceRoot,path))),launch.files[path],'HOST_DRIVER_SOURCE_CHANGED');
  for(const name of OWN_FILES)assert.equal(launch.files['tools/wb08/vm-full-batch/'+name],manifest.driverFiles[name]);
  assert.equal(sha256(readFileSync(new URL('./run-limited-gui.ps1',import.meta.url))),launch.wrapperSha256,'HOST_WRAPPER_SOURCE_CHANGED');
  assert.equal(sha256(readFileSync(CLIENT)),CLIENT_SHA,'BROKER_CLIENT_SOURCE_CHANGED');
  const {guestRun}=fixedGuestPaths(manifest),guestManifest=win32.join(guestRun,'run-manifest.json');
  const guestLaunch=win32.join(guestRun,'launch-manifest.json'),guestWrapper=win32.join(guestRun,'tools','wb08','vm-full-batch','run-limited-gui.ps1');
  const guestAck=win32.join(GUEST,'results','business-gui-r4-'+runId+'.wrapper.json');
  let invoked=false;
  return async state=>{
    assert.equal(invoked,false,'NO_SUBMISSION_RETRY');invoked=true;
    assertPhysicalHost(readPhysicalHostFacts());assert.equal(state.consumed,true);assert.match(state.sealedCommit??'',/^[a-f0-9]{40}$/u);
    assert.equal(state.runId,runId);assert.equal(state.manifestSha256,manifestSha256);assert.equal(state.receiptSha256,manifest.hostBudgetReceiptSha256);
    assert.equal(state.receiptPath,join(HOST.ledgerRoot,'host-budget-'+runId+'.json'));
    const receipt=readFileSync(state.receiptPath);assert.equal(sha256(receipt),state.receiptSha256);
    durable(join(HOST.ledgerRoot,'submission-'+runId+'.once.json'),Buffer.from(JSON.stringify({runId,manifestSha256,launchManifestSha256,
      receiptSha256:state.receiptSha256,sealedCommit:state.sealedCommit})+'\n'));
    const archive=ensurePlainDescendants(sourceRoot,'artifacts/WB-08/r4-full-candidate-20261113/business-run/'+runId+'/transport');
    ensurePlainDescendants(SESSION,'outbox');ensurePlainDescendants(SESSION,'inbox');
    const outbox=join(SESSION,'outbox','host-budget-'+runId+'.json');durable(outbox,receipt);
    let index=0;
    const broker=(action,payload,timeout=10)=>{
      assert.equal(sha256(readFileSync(CLIENT)),CLIENT_SHA,'BROKER_CLIENT_SOURCE_CHANGED');
      let stdout=Buffer.alloc(0),stderr=Buffer.alloc(0),exitCode=null,error=null;
      const result=spawnSync(PWSH,['-NoProfile','-File',CLIENT,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds',String(timeout)],
        {windowsHide:true,timeout:(timeout+2)*1000,maxBuffer:1048576});
      stdout=result.stdout??stdout;stderr=result.stderr??stderr;exitCode=result.status;error=result.error?.message??result.signal??null;
      const prefix=join(archive,String(++index).padStart(3,'0')+'-'+action);
      durable(prefix+'.stdout.bin',stdout);durable(prefix+'.stderr.bin',stderr);
      durable(prefix+'.json',Buffer.from(JSON.stringify({action,exitCode,error,stdoutSha256:sha256(stdout),stderrSha256:sha256(stderr)})+'\n'));
      const reply=parseBrokerResponse({exitCode,stdout,stderr});
      // The pinned client independently matches this ID to its unique response filename.
      return reply;
    };
    const accepted=assertBrokerSuccess;
    const quote=value=>"'"+value.replaceAll("'","''")+"'";
    const bootstrap=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';if((Get-FileHash -LiteralPath ${quote(guestWrapper)} -Algorithm SHA256).Hash.ToLowerInvariant()-cne '${launch.wrapperSha256}'){throw 'WRAPPER_SHA'};$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseFile(${quote(guestWrapper)},[ref]$t,[ref]$e);if($e.Count){throw 'WRAPPER_PARSE'};& $a.GetScriptBlock() -RunManifestPath ${quote(guestManifest)} -RunManifestSha256 '${manifestSha256}' -LaunchManifestPath ${quote(guestLaunch)} -LaunchManifestSha256 '${launchManifestSha256}'`;
    const arguments_=['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(bootstrap,'utf16le').toString('base64')];
    assert.ok(arguments_.join(' ').length<8000,'BOUNDED_VIX_BOOTSTRAP');
    return submitSequence({runId,manifestSha256,launchSha256:launchManifestSha256,receiptSha256:state.receiptSha256,
      stageReceipt:async()=>accepted(broker('stage-file',{hostPath:outbox,guestPath:manifest.hostBudgetReceiptPath},30)),
      launchOnce:async()=>accepted(broker('run-guest',{arguments:arguments_,wait:false},30)),
      readAck:async remainingMs=>{
        if(remainingMs<3000)return null;
        const snapshot=join(SESSION,'inbox','business-dispatch-'+runId+'-'+randomUUID()+'.json');
        const reply=broker('fetch-file',{guestPath:guestAck,hostPath:snapshot},Math.max(1,Math.min(5,Math.floor(remainingMs/1000)-2)));
        if(reply.ok!==true||reply.data?.exitCode!==0)return null;
        const bytes=readFileSync(snapshot);assert.ok(bytes.length<=1048576,'ACK_SIZE');return parseJsonDocument(bytes);
      }});
  };
}
