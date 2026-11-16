import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createHash} from 'node:crypto';
import {encodedCommand,fileBootstrap,assertActionAvailable} from './bridge-transport.mjs';
const sess='C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113';
const broker=path.join(sess,'Invoke-GuestConnection.ps1');
const run='r15-preflight-context-20261116', guestRoot='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\'+run;
const base='artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/preflight-connection';
const [mode,label,file,...extras]=process.argv.slice(2);
const labelRule=mode==='fetch' ? /^[a-z0-9-]+(?:\.(?:png|json|zip|wer|xml|dmp))?$/ : /^[a-z0-9-]+$/;
if(!labelRule.test(label))throw Error('LABEL');
const actionName='action-'+label+'.ps1';
const receiptName='bridge-'+label+'.json';
if(!['fetch','init','upload'].includes(mode)){
 const seen=new Set([actionName.toLowerCase()]);
 for(const other of extras){const n=path.basename(other).toLowerCase();if(seen.has(n))throw Error('STAGED_NAME_COLLISION '+n);seen.add(n);}
}
fs.mkdirSync(base,{recursive:true});
if(!['init','upload','fetch'].includes(mode))assertActionAvailable(mode,{receipt:fs.existsSync(path.join(base,receiptName)),input:fs.existsSync(path.join(base,'input-'+label+'.json'))});
const token=randomUUID();
const call=(action,payload,timeout=90)=>{
 const r=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds',String(timeout)],{timeout:(timeout+8)*1000,encoding:'utf8'});
 const j=JSON.parse(r.stdout.replace(/^\uFEFF/,'')); if(!j.ok||j.data?.exitCode!==0)throw Error(action+' '+JSON.stringify(j));return j;
};
const enc=encodedCommand;
const sha=b=>createHash('sha256').update(b).digest('hex');
const direct=(s,wait=true)=>call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',enc(s)],wait});
function stageScript(s){const name='transport-'+randomUUID()+'.ps1',h=path.join(sess,'outbox',token+'-'+name),guest=guestRoot+'\\'+name;const bytes=Buffer.concat([Buffer.from([239,187,191]),Buffer.from(s,'utf8')]);fs.writeFileSync(h,bytes,{flag:'wx'});call('stage-file',{hostPath:h,guestPath:guest});return {guestPath:guest,sha256:sha(bytes),bootstrap:fileBootstrap(guest,sha(bytes))};}
const ps=(s,wait=true)=>direct(stageScript(s).bootstrap,wait);
function fetch(n,g=guestRoot+'\\'+n){ const h=path.join(sess,'inbox',token+'-'+n);call('fetch-file',{guestPath:g,hostPath:h});fs.copyFileSync(h,path.join(base,n),fs.constants.COPYFILE_EXCL); }
const q=s=>"'"+s.replaceAll("'","''")+"'";
if(mode==='fetch'){fetch(label,file);process.exit();}
if(mode==='init'){direct("$ErrorActionPreference='Stop';if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'};[void][IO.Directory]::CreateDirectory("+q(guestRoot)+");[void][IO.Directory]::CreateDirectory("+q(guestRoot+'\\dumps')+")");process.exit();}
const stage=(f,name)=>{const h=path.join(sess,'outbox',token+'-'+name);fs.writeFileSync(h,fs.readFileSync(f),{flag:'wx'});call('stage-file',{hostPath:h,guestPath:guestRoot+'\\'+name});};
if(mode==='upload'){
 const name=label+'.zip';
 const h=path.join(sess,'outbox',token+'-'+name);
 fs.copyFileSync(file,h,fs.constants.COPYFILE_EXCL);
 call('stage-file',{hostPath:h,guestPath:guestRoot+'\\'+name},180);
 process.exit();
}
for(const other of extras)stage(other,path.basename(other));
const actualActionName='action-'+label+'-'+token+'.ps1';
stage(file,actualActionName);
const actualInput={hostPath:path.resolve(file),hostSha256:sha(fs.readFileSync(file)),guestPath:guestRoot+'\\'+actualActionName,expectedRemoteSha256:sha(fs.readFileSync(file))};
fs.writeFileSync(path.join(base,'input-'+label+'.json'),JSON.stringify({run,mode,label,actualInput},null,2)+'\n',{flag:'wx'});
const child=[
 "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'",
 '$RunDir='+q(guestRoot),
 '$claimPath='+q(guestRoot+'\\'+label+'.claim.json')+';$receiptPath='+q(guestRoot+'\\'+receiptName)+";if([IO.File]::Exists($claimPath)-or[IO.File]::Exists($receiptPath)){throw 'EXISTS_READ_RESULT_ONLY'};$claimBytes=[Text.UTF8Encoding]::new($false).GetBytes("+q(JSON.stringify({run,label,actualInput,claimedBeforeAction:true}))+');$claim=[IO.File]::Open($claimPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$claim.Write($claimBytes,0,$claimBytes.Length);$claim.Flush($true)}finally{$claim.Dispose()}',
 "$Bundle='C:\\WB08独立验收-R4-20261113\\WB08终测-20261112';$Install='C:\\PaddleCandidate-05\\CaseRedactor-Paddle'",
 "$record=[ordered]@{started=[DateTime]::UtcNow.ToString('o');identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);session=(Get-Process -Id $PID).SessionId;success=$false;actualInput="+q(actualInput.hostPath)+";expectedRemoteSha256="+q(actualInput.expectedRemoteSha256)+";remoteSha256=(Get-FileHash -LiteralPath "+q(actualInput.guestPath)+" -Algorithm SHA256).Hash.ToLowerInvariant()}",
 "try{if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'};"+(mode==='ui'?"if($record.elevated-or$record.session-eq 0){throw 'TOKEN'};":"")+"if($record.remoteSha256-cne$record.expectedRemoteSha256){throw 'ACTUAL_INPUT_SHA256_DIFFERS'};$record.output=@(& ([scriptblock]::Create([IO.File]::ReadAllText("+q(actualInput.guestPath)+"))));$record.success=$true}catch{$record.error=$_.Exception.Message;$record.position=$_.InvocationInfo.PositionMessage;$record.stack=$_.ScriptStackTrace}",
 "$record.finished=[DateTime]::UtcNow.ToString('o');$resultBytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 24));$resultStream=[IO.File]::Open("+q(guestRoot+'\\'+receiptName)+",[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$resultStream.Write($resultBytes,0,$resultBytes.Length);$resultStream.Flush($true)}finally{$resultStream.Dispose()}"
].join(';');
const stagedChild=stageScript(child);
if(mode==='admin'){direct(stagedChild.bootstrap);}
else if(mode==='ui'){
 const name='WB08-'+run+'-'+label;
 const out=q(guestRoot+'\\'+receiptName);
 const launch="$ErrorActionPreference='Stop';$n="+q(name)+";if((Test-Path -LiteralPath "+out+") -or (Test-Path -LiteralPath "+q(guestRoot+'\\'+label+'.claim.json')+") -or (Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue)){throw 'ACTION_EXISTS_READ_RESULT_ONLY'};$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument "+q('-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+enc(stagedChild.bootstrap))+";$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -Action $a -Principal $p;Start-ScheduledTask -TaskName $n;$s=[Diagnostics.Stopwatch]::StartNew();while($s.Elapsed.TotalSeconds-lt75){if((Test-Path -LiteralPath "+out+") -and (Get-ScheduledTask -TaskName $n).State-ne'Running'){Unregister-ScheduledTask -TaskName $n -Confirm:$false;break};Start-Sleep -Milliseconds 300}";
 ps(launch,false);
 const until=Date.now()+110000;let ready=false;
 while(Date.now()<until){try{call('file-exists',{guestPath:guestRoot+'\\'+receiptName},15);ready=true;break;}catch{await new Promise(r=>setTimeout(r,1400));}}
 if(!ready)throw Error('OBSERVE_SAME_TASK_NO_REPLAY '+label);
}else throw Error('MODE');
fetch(receiptName);const result=JSON.parse(fs.readFileSync(path.join(base,receiptName),'utf8'));console.log(JSON.stringify({label,receiptName,started:result.started,finished:result.finished,success:result.success,error:result.error,position:result.position,outputs:result.output?.map(o=>({status:o.status,keys:Object.keys(o),capture:o.capture,errors:o.errors}))}));if(!result.success)process.exitCode=1;
