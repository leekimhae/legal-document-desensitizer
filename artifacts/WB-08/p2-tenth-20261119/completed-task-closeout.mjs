import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {run,guestRoot,taskCommand,rootTaskCleanupScript,digest,verifyClosure} from './local-tools/prepare.mjs';
import {fileBootstrap,encodedCommand} from './local-tools/transport.mjs';

const fail=()=>{throw Error('P2_ADMIN_CLOSEOUT');};
const empty=value=>Array.isArray(value)&&value.length===0;
const pinned=Object.freeze({
 resultSha:'a612ad9d33f820c9727026c6d75cbc1f9d524c585ab372016dca469bffdf0857',
 closeSha:'d65e73a659f6d651ecf0afed093aca5fa14081cec1d3d58cf4337cae3654b163',
 recorderSha:'6e7b80ffe3df0686e4cb627df31c677ac4ba8612087fe34384481048dfae4aaf',
 manifestSha:'3cf6c6ca970b7026e86235157e97216da7eb0d861641930f91dff598775c7713',
 argumentSha:'5bec50865b925b35ac93feb737307c1eac11793142f0cbc7051e08f78be20aa5',
});
export function assertAdministrativeCloseout(result,confirmation){
 if(confirmation?.run!==run||confirmation.source!=='USER_MESSAGE_THIS_TURN'||typeof confirmation.userStatement!=='string'||!confirmation.userStatement.trim()||confirmation.normalClosed!==true||confirmation.originalCloseStatus!=='UNKNOWN'||confirmation.samePidStartExitVerified!==false||typeof confirmation.recordedUtc!=='string'||!(Date.parse(confirmation.recordedUtc)>Date.parse(result?.utc)))fail();
 if(result?.schemaVersion!==1||result.kind!=='WB08_P2_READINESS_DIAGNOSTIC_RESULT'||result.run!==run||result.status!=='FAIL'||result.starts!==1||result.samples!==0||result.error?.stage!=='WINDOW'||result.error.code!=='P2_RECORDER_ENTRY_UNPROVEN'||result.anchor!==null)fail();
 for(const key of ['forceUsed','caseCreated','businessReplayed','fullR4PassClaimed','nextRoundAllowed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady'])if(result[key]!==false)fail();
 const close=result.close,recorder=result.recorder,caller=result.callerCleanup;
 if(close?.status!=='UNKNOWN'||close.normalCloseRequested!==false||close.closeCalls!==0||close.forceUsed!==false||close.anchor!==null||close.exitProof!==null||close.remainingChecked!==true||close.error?.code!=='P2_CLOSE_GUI_ANCHOR_REQUIRED'||close.remainingError!==null)fail();
 if(!isDeepStrictEqual(close.remaining,[{ProcessId:11064,ParentProcessId:3216,ExecutablePath:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe`,Name:'electron.exe'}]))fail();
 if(!isDeepStrictEqual(close.errors,[close.error])||!isDeepStrictEqual(result.laterErrors,[close.error]))fail();
 const failure=recorder?.failure;
 if(recorder?.status!=='BLOCKED'||failure?.code!=='CAPTURE_UNPROVEN'||failure.stage!=='SNAPSHOT'||failure.pid!==null||failure.errorType!=='System.Management.Automation.RuntimeException'||failure.hresult!==-2146233087||failure.nativeErrorCode!==null)fail();
 if(recorder?.stopped!==true||recorder.cleanup?.verified!==true||recorder.cleanup.checked!==true||!empty(recorder.cleanup.remaining)||!empty(recorder.cleanup.errors)||caller?.verified!==true||caller.wrapperRemainingCount!==0||!empty(caller.errors))fail();
 for(const part of ['entry','callbacks'])if(caller[part]?.verified!==true||caller[part].remainingCount!==0||!empty(caller[part].errors))fail();
 if(caller.gui?.complete!==true||!empty(caller.gui.remaining)||!empty(caller.gui.errors)||caller.gui.error!==null)fail();
}
export function buildAdministrativeScript({result,confirmation,resultSha,closeSha,manifestSha,argumentSha}){
 assertAdministrativeCloseout(result,confirmation);
 if(resultSha!==pinned.resultSha||closeSha!==pinned.closeSha||manifestSha!==pinned.manifestSha||argumentSha!==pinned.argumentSha)fail();
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 return `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$root=${q(guestRoot)}
$item=Get-Item -LiteralPath $root -ErrorAction Stop;while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_ADMIN_REPARSE'};$item=$item.Parent}
foreach($pin in @(@('result.json','${resultSha}'),@('close-proof.json','${closeSha}'),@('recorder-report.json','${pinned.recorderSha}'),@('manifest.json','${manifestSha}'))){$p=Join-Path $root $pin[0];$i=Get-Item -LiteralPath $p -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)-or(Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$pin[1]){throw 'P2_ADMIN_SOURCE_PIN'}}
${rootTaskCleanupScript('WB08-'+run.toUpperCase(),argumentSha,guestRoot)}
$receipt=[ordered]@{status='COMPLETED_TASK_REMOVED';run='${run}';task=$n;remaining=$false;forceUsed=$false;originalResultSha256='${resultSha}';originalCloseSha256='${closeSha}';originalManifestSha256='${manifestSha}';taskArgumentSha256='${argumentSha}';originalStatus='FAIL';originalCloseStatus='UNKNOWN';productCloseSource='USER_REPORTED_NORMAL_CLOSE';processExitVerified=$false;productStartsAdded=0;uiaSamplesAdded=0;xmlSha256=$xmlSha;role='ADMINISTRATIVE_TASK_METADATA_ONLY';utc=[DateTime]::UtcNow.ToString('o')}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($receipt|ConvertTo-Json -Depth 6));$s=[IO.File]::Open((Join-Path $root 'completed-task-cleanup.json'),[IO.FileMode]::CreateNew);try{$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
`;
}

if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const own=path.dirname(fileURLToPath(import.meta.url)),artifact=path.join(own,run),tools=path.join(artifact,'tools'),received=path.join(artifact,'received');
 const session=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
 const read=file=>JSON.parse(fs.readFileSync(file,'utf8')),save=(name,value)=>fs.writeFileSync(path.join(own,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
 const resultBytes=fs.readFileSync(path.join(received,'result.json')),manifestBytes=fs.readFileSync(path.join(tools,'manifest.json'));
 const closeBytes=fs.readFileSync(path.join(received,'close-proof.json')),recorderBytes=fs.readFileSync(path.join(received,'recorder-report.json'));
 const result=JSON.parse(resultBytes),manifest=JSON.parse(manifestBytes),config=read(path.join(tools,'config.json')),confirmation=read(path.join(own,'manual-close-confirmation.json'));
 const resultSha=digest(resultBytes),manifestSha=digest(manifestBytes),closeSha=digest(closeBytes);
 if(resultSha!==pinned.resultSha||manifestSha!==pinned.manifestSha||closeSha!==pinned.closeSha||digest(recorderBytes)!==pinned.recorderSha||verifyClosure(tools).manifestSha256!==manifestSha)fail();
 if(!isDeepStrictEqual(result.recorder,JSON.parse(recorderBytes))||!isDeepStrictEqual(result.close,JSON.parse(closeBytes)))fail();
 const task=taskCommand(config,manifestSha,manifest.files.find(row=>row.name==='diagnose.ps1').sha256);
 const argumentSha=digest(Buffer.from(task.argument)),script=buildAdministrativeScript({result,confirmation,resultSha,closeSha,manifestSha,argumentSha});
 const name='completed-admin-'+digest(Buffer.from(script)).slice(0,16)+'.ps1',remote=guestRoot+'\\'+name;
 const bootstrap=fileBootstrap(remote,digest(Buffer.from(script))),mode=process.argv[2];
 const call=(action,payload,label)=>{
  const response=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','60'],{encoding:'utf8',windowsHide:true,timeout:65000});
  let value;try{value=JSON.parse(response.stdout.replace(/^\uFEFF/u,''));}catch{value={ok:false,error:'INVALID_CLIENT_RESPONSE'};}
  save('completed-task-transport-'+label+'-'+randomUUID()+'.json',{exitCode:response.status,value});if(response.status!==0||!value.ok||(action==='run-guest'?value.data?.exitCode!==0:(value.data?.exitCode??0)!==0))throw Error('P2_ADMIN_TRANSPORT');return value;
 };
 if(mode==='prepare'){
  fs.writeFileSync(path.join(own,'completed-task-cleanup.ps1'),script,{flag:'wx'});
  save('completed-task-binding.json',{resultSha,manifestSha,closeSha,argumentSha,scriptSha256:digest(Buffer.from(script)),task:task.taskName,role:'ADMINISTRATIVE_TASK_METADATA_ONLY',originalClosePreserved:'UNKNOWN',userReportedNormalClose:true,processExitVerified:false});
  console.log('COMPLETED_TASK_LOCAL_PREPARED');
 }else if(mode==='stage'){
  if(fs.readFileSync(path.join(own,'completed-task-cleanup.ps1'),'utf8')!==script)fail();
  save('completed-task-stage.claim.json',{run,remote,scriptSha256:digest(Buffer.from(script)),role:'ADMINISTRATIVE_TASK_METADATA_ONLY'});
  const host=path.join(session,'outbox',randomUUID()+'-'+name);fs.copyFileSync(path.join(own,'completed-task-cleanup.ps1'),host,fs.constants.COPYFILE_EXCL);
  const staged=call('stage-file',{hostPath:host,guestPath:remote},'stage');save('completed-task-stage.json',{run,remote,staged});console.log('COMPLETED_TASK_ADMIN_FILE_STAGED');
 }else if(mode==='run'){
  if(fs.readFileSync(path.join(own,'completed-task-cleanup.ps1'),'utf8')!==script)fail();
  const claim=read(path.join(own,'completed-task-stage.claim.json')),stage=read(path.join(own,'completed-task-stage.json'));
  if(claim.run!==run||claim.remote!==remote||claim.scriptSha256!==digest(Buffer.from(script))||stage.run!==run||stage.remote!==remote||stage.staged?.ok!==true||(stage.staged.data?.exitCode??0)!==0)fail();
  save('completed-task-dispatch.claim.json',{run,task:task.taskName,role:'ADMINISTRATIVE_TASK_METADATA_ONLY',productStartsAdded:0,uiaSamplesAdded:0});
  call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encodedCommand(bootstrap)],wait:true},'run');console.log('COMPLETED_TASK_ADMIN_EPILOGUE_FINISHED');
 }else if(mode==='fetch'){
  for(const name of ['completed-task-cleanup.json','task.xml']){const host=path.join(session,'inbox',randomUUID()+'-'+name);call('fetch-file',{guestPath:guestRoot+'\\'+name,hostPath:host},'fetch-'+name);fs.copyFileSync(host,path.join(received,name),fs.constants.COPYFILE_EXCL);}
  const receipt=read(path.join(received,'completed-task-cleanup.json'));if(receipt.status!=='COMPLETED_TASK_REMOVED'||receipt.run!==run||receipt.task!==task.taskName||receipt.forceUsed!==false||receipt.role!=='ADMINISTRATIVE_TASK_METADATA_ONLY'||receipt.remaining!==false||receipt.originalResultSha256!==resultSha||receipt.originalCloseSha256!==closeSha||receipt.originalManifestSha256!==manifestSha||receipt.taskArgumentSha256!==argumentSha||receipt.originalStatus!=='FAIL'||receipt.originalCloseStatus!=='UNKNOWN'||receipt.productCloseSource!=='USER_REPORTED_NORMAL_CLOSE'||receipt.processExitVerified!==false||receipt.productStartsAdded!==0||receipt.uiaSamplesAdded!==0||receipt.xmlSha256!==digest(fs.readFileSync(path.join(received,'task.xml'))))fail();console.log(JSON.stringify(receipt));
 }else fail();
}
