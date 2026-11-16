// Transport retains R15's SHA/claim/receipt/token guards. Only reached after canonical preflight.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {encodedCommand,fileBootstrap,assertActionAvailable} from './transport.mjs';
export async function dispatch({root,binding,plan,connect}){
const sess=binding.session,broker=path.join(sess,'Invoke-GuestConnection.ps1');
const run=binding.run,guestRoot=binding.guestRoot,base=path.resolve(root,binding.base);
const {mode,label,token,receiptName,actionName}=plan;
const file=plan.file===undefined?undefined:(mode==='fetch'?plan.file:path.resolve(root,plan.file));
let transportIndex=0;
let collection;
if(plan.fromReceipt){
 const ref=plan.fromReceipt,label=ref.label;
 if(!/^[-a-z0-9]+$/u.test(label))throw Error('COLLECTION_RECEIPT_LABEL');
 const input=JSON.parse(fs.readFileSync(path.join(base,'input-'+label+'.json'),'utf8'));
 const receipt=JSON.parse(fs.readFileSync(path.join(base,'bridge-'+label+'.json'),'utf8'));
 const reports=receipt.output?.filter(item=>item?.status==='COLLECTED')??[];
 if(input.run!==run||input.label!==label||receipt.success!==true||reports.length!==1||reports[0].scope!==run)throw Error('COLLECTION_RECEIPT');
 const report=reports[0];
 if(!/^run-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(report.runId))throw Error('COLLECTION_RUN_ID');
 const expected=path.win32.join(binding.bundle,'回传结果',report.runId,'results.zip');
 if(report.zip?.path!==expected||!Number.isSafeInteger(report.zip.bytes)||report.zip.bytes<=0||!/^[a-f0-9]{64}$/u.test(report.zip.sha256))throw Error('COLLECTION_PATH_OR_DIGEST');
 collection={report,guest:ref.kind==='collection-zip'?expected:path.win32.join(path.win32.dirname(expected),'collection-report.json')};
}
fs.mkdirSync(base,{recursive:true});
if(!['init','upload','fetch'].includes(mode))assertActionAvailable(mode,{receipt:fs.existsSync(path.join(base,receiptName)),input:fs.existsSync(path.join(base,'input-'+label+'.json'))});
const call=connect??((action,payload,timeout=90)=>{
 const r=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds',String(timeout)],{timeout:(timeout+8)*1000,encoding:'utf8',windowsHide:true});
 const j=JSON.parse(r.stdout.replace(/^\uFEFF/,'')); if(!j.ok||j.data?.exitCode!==0)throw Error(action+' '+JSON.stringify(j));return j;
});
const enc=encodedCommand;
const sha=b=>createHash('sha256').update(b).digest('hex');
const direct=(s,wait=true)=>call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',enc(s)],wait});
function stageScript(s){const name=plan.transportNames[transportIndex++];if(!name)throw Error('TRANSPORT_PLAN_EXHAUSTED');const h=path.join(sess,'outbox',token+'-'+name),guest=guestRoot+'\\'+name;const bytes=Buffer.concat([Buffer.from([239,187,191]),Buffer.from(s,'utf8')]);fs.writeFileSync(h,bytes,{flag:'wx'});call('stage-file',{hostPath:h,guestPath:guest});return {guestPath:guest,sha256:sha(bytes),bootstrap:fileBootstrap(guest,sha(bytes))};}
const ps=(s,wait=true)=>direct(stageScript(s).bootstrap,wait);
function fetch(n,g=guestRoot+'\\'+n){
 const h=path.join(sess,'inbox',token+'-'+n);call('fetch-file',{guestPath:g,hostPath:h});
 if(collection){
  const bytes=fs.readFileSync(h);
  if(plan.fromReceipt.kind==='collection-zip'){
   if(bytes.length!==collection.report.zip.bytes||sha(bytes)!==collection.report.zip.sha256)throw Error('COLLECTION_ZIP_SHA256');
  }else if(!isDeepStrictEqual(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,'')),collection.report))throw Error('COLLECTION_REPORT_DIFFERS');
 }
 fs.copyFileSync(h,path.join(base,n),fs.constants.COPYFILE_EXCL);
}
const q=s=>"'"+s.replaceAll("'","''")+"'";
if(mode==='fetch'){fetch(label,collection?.guest??(plan.remoteName?guestRoot+'\\'+plan.remoteName:file));return;}
if(mode==='init'){direct("$ErrorActionPreference='Stop';if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'};[void][IO.Directory]::CreateDirectory("+q(guestRoot)+");[void][IO.Directory]::CreateDirectory("+q(guestRoot+'\\dumps')+")");return;}
const stage=(f,name)=>{const h=path.join(sess,'outbox',token+'-'+name);fs.writeFileSync(h,fs.readFileSync(f),{flag:'wx'});call('stage-file',{hostPath:h,guestPath:guestRoot+'\\'+name});};
if(mode==='upload'){
 const name=label+'.zip';
 const h=path.join(sess,'outbox',token+'-'+name);
 fs.copyFileSync(file,h,fs.constants.COPYFILE_EXCL);
 call('stage-file',{hostPath:h,guestPath:guestRoot+'\\'+name},180);
 return;
}
for(const other of plan.extras)stage(path.resolve(root,other.file),other.name);
const actualActionName=actionName;
stage(file,actualActionName);
const actualInput={hostPath:path.resolve(file),hostSha256:sha(fs.readFileSync(file)),guestPath:guestRoot+'\\'+actualActionName,expectedRemoteSha256:sha(fs.readFileSync(file))};
fs.writeFileSync(path.join(base,'input-'+label+'.json'),JSON.stringify({run,mode,label,actualInput},null,2)+'\n',{flag:'wx'});
const child=[
 "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'",
 '$RunDir='+q(guestRoot),
 '$claimPath='+q(guestRoot+'\\'+label+'.claim.json')+';$receiptPath='+q(guestRoot+'\\'+receiptName)+";if([IO.File]::Exists($claimPath)-or[IO.File]::Exists($receiptPath)){throw 'EXISTS_READ_RESULT_ONLY'};$claimBytes=[Text.UTF8Encoding]::new($false).GetBytes("+q(JSON.stringify({run,label,actualInput,claimedBeforeAction:true}))+');$claim=[IO.File]::Open($claimPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$claim.Write($claimBytes,0,$claimBytes.Length);$claim.Flush($true)}finally{$claim.Dispose()}',
 '$Bundle='+q(binding.bundle)+';$Install='+q(binding.install),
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

}
