import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const workspace=process.cwd();
const host=path.join(workspace,'artifacts/WB-08/r4-full-candidate-20261113/full14-20261116-01/preflight-connection');
fs.mkdirSync(host,{recursive:true});
const session='C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-step03-20261116';
const broker=path.join(session,'Invoke-GuestConnection.ps1');
const guestRoot='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\step03-execution-20261116';
const token=randomUUID(),taskName='WB08-r14-readonly-preflight-'+token;
const q=s=>"'"+s.replaceAll("'","''")+"'";
const enc=s=>Buffer.from(s,'utf16le').toString('base64');
const sha=b=>createHash('sha256').update(b).digest('hex');
const write=(name,v)=>fs.writeFileSync(path.join(host,name),Buffer.isBuffer(v)?v:typeof v==='string'?v:JSON.stringify(v,null,2)+'\n',{flag:'wx'});
let n=0;
const rpc=(action,payload={},seconds=60)=>{
 const r=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds',String(seconds)],{encoding:'utf8',timeout:(seconds+8)*1000,windowsHide:true});
 write(`rpc-${++n}-${action}.json`,{action,payload,exitCode:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message});
 assert.equal(r.status,0,r.stdout+r.stderr);const j=JSON.parse(r.stdout.replace(/^\uFEFF/,''));assert.equal(j.ok,true,JSON.stringify(j));if(j.data?.exitCode!==undefined)assert.equal(j.data.exitCode,0,JSON.stringify(j));return j;
};
const direct=(script,wait=true)=>{assert.ok(enc(script).length<7000);return rpc('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',enc(script)],wait});};
const stage=(name)=>{const from=path.join(host,name),out=path.join(session,'outbox',token+'-'+name);fs.copyFileSync(from,out,fs.constants.COPYFILE_EXCL);rpc('stage-file',{hostPath:out,guestPath:guestRoot+'\\'+token+'-'+name});return guestRoot+'\\'+token+'-'+name;};
const fetch=(guest,name)=>{const into=path.join(session,'inbox',token+'-'+name);rpc('fetch-file',{guestPath:guest,hostPath:into});write(name,fs.readFileSync(into));};
const load=(file,digest)=>"$ErrorActionPreference='Stop';$b=[IO.File]::ReadAllBytes("+q(file)+");$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($a-cne"+q(digest)+"){throw 'PREFLIGHT_SOURCE_SHA256_DIFFERS'};& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b).TrimStart([char]0xfeff)))";
try{
 const status=JSON.parse(fs.readFileSync(path.join(session,'status.json'),'utf8').replace(/^\uFEFF/,''));write('connection-status.json',status);assert.equal(status.state,'READY');const ping=rpc('ping',{},30);assert.equal(ping.data.state,'READY');
 const reference=JSON.parse(fs.readFileSync(path.join(workspace,'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/preflight-binding.json'),'utf8'));
 const pins={run:reference.run,packageSha256:reference.packageSha256,criticalPins:reference.criticalPins};assert.equal(pins.run,'full13-20261115-01');assert.equal(pins.criticalPins.length,5);write('r13-reference-pins.json',pins);
 const source=fs.readFileSync(path.join(workspace,'.task-work/r4-full14/connection-context.ps1'),'utf8');
 const evidence=guestRoot+'\\'+token+'-r14-readonly-context.json';
 const script='& {\n'+source+'\n} -EvidencePath '+q(evidence)+' -PinsBase64 '+q(Buffer.from(JSON.stringify(pins),'utf8').toString('base64'))+'\n';write('capture-ordinary.ps1',script);
 const guestScript=stage('capture-ordinary.ps1'),startup=load(guestScript,sha(Buffer.from(script,'utf8')));
 const xml=guestRoot+'\\'+token+'-task-context.xml';
 const actionArgs='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+enc(startup);
 const launch="$ErrorActionPreference='Stop';$n="+q(taskName)+";if(Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue){throw 'PREFLIGHT_TASK_EXISTS'};$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument "+q(actionArgs)+";$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -Action $a -Principal $p;$s=[IO.File]::Open("+q(xml)+",[IO.FileMode]::CreateNew,[IO.FileAccess]::Write);try{$b=[Text.UTF8Encoding]::new($false).GetBytes((Export-ScheduledTask -TaskName $n));$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()};Start-ScheduledTask -TaskName $n;$w=[Diagnostics.Stopwatch]::StartNew();while($w.Elapsed.TotalSeconds-lt75){if((Test-Path -LiteralPath "+q(evidence)+")-and(Get-ScheduledTask -TaskName $n).State-ne'Running'){Unregister-ScheduledTask -TaskName $n -Confirm:$false;break};Start-Sleep -Milliseconds 300}";
 write('launch-ordinary.ps1',launch);const guestLauncher=stage('launch-ordinary.ps1');direct(load(guestLauncher,sha(Buffer.from(launch,'utf8'))),false);
 const until=Date.now()+110000;let exists=false;while(Date.now()<until){try{rpc('file-exists',{guestPath:evidence},15);exists=true;break;}catch{await new Promise(r=>setTimeout(r,1000));}}assert.ok(exists,'OBSERVE_SAME_PREFLIGHT_TASK_NO_REPLAY');
 fetch(evidence,'ordinary-context.json');fetch(xml,'task-context.xml');
 const r=JSON.parse(fs.readFileSync(path.join(host,'ordinary-context.json'),'utf8'));assert.equal(r.success,true,JSON.stringify(r.error));
 assert.equal(r.context.identity,'DESKTOP-NTBK127\\小李');assert.equal(r.context.elevated,false);assert.equal(r.context.session,1);assert.equal(r.context.apartment,'STA');assert.match(r.context.commandLine,/-NoProfile\s+-NonInteractive\s+-STA\s+-WindowStyle\s+Hidden\s+-EncodedCommand\s+/iu);assert.doesNotMatch(r.context.commandLine,/-ExecutionPolicy|Bypass/iu);
 for(const env of [r.environmentBefore,r.environmentAfter]){assert.equal(env.processes.length,0);assert.ok(env.adapters.length>0);assert.ok(env.adapters.every(a=>a.status==='Disconnected'));}
 assert.equal(r.newOutput.exists,false);assert.equal(r.businessRun.exists,false);assert.equal(r.criticalPins.length,5);assert.ok(r.criticalPins.every(p=>p.matches));
 const summary={status:'READ_ONLY_CONTEXT_PASS_NO_PRODUCT_START',expiresAt:status.details.expiresAt,identity:r.context.identity,elevated:r.context.elevated,session:r.context.session,adapters:r.environmentAfter.adapters,productNativeProcesses:0,desktop:r.desktop.path,newOutput:r.newOutput,caseParent:r.caseParent.path,existingCases:r.existingCases.length,existingPublishDirectories:r.existingPublishDirectories.length,criticalPinsMatched:5,businessRunCreated:false,outputCreated:false,businessCalls:0};write('assertions.json',summary);console.log(JSON.stringify(summary));
}catch(error){write('host-failure.json',{message:error.message,stack:error.stack});throw error;}
