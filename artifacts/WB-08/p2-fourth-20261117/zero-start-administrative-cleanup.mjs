import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {taskCommand,digest} from '../../../tools/wb08/p2-fourth/prepare.mjs';
const own=path.resolve('artifacts/WB-08/p2-fourth-20261117');
const artifact=path.join(own,'p2-readiness-diag-20261117-04');
const session=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
const q=s=>"'"+s.replaceAll("'","''")+"'";
const sha=b=>createHash('sha256').update(b).digest('hex');
const save=(name,value)=>fs.writeFileSync(path.join(own,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const manifest=JSON.parse(fs.readFileSync(path.join(artifact,'tools/manifest.json'),'utf8'));
const config=JSON.parse(fs.readFileSync(path.join(artifact,'tools/config.json'),'utf8'));
const resultBytes=fs.readFileSync(path.join(artifact,'received/result.json'));
const resultSha=sha(resultBytes),manifestSha=digest(fs.readFileSync(path.join(artifact,'tools/manifest.json')));
const helper=fs.readFileSync('tools/wb08/p2-fourth/zero-start-cleanup.ps1','utf8');
const task=taskCommand(config,manifestSha,manifest.files.find(r=>r.name==='diagnose.ps1').sha256);
if(resultSha!=='a9f9540568cd9fd3b6b634a4181f2b15b68ea5eea0a2fd8aec30231a08ec7434'||manifestSha!=='c3f37f1079d6775d811b894cd61946bec0437bf438446412cdad9ab5e2c03cc6'||sha(Buffer.from(helper))!=='6ba83402768b62861ee9da297b8e51bf9c117a873cd625a4686f4f4497f16c2f')throw Error('ZERO_START_SOURCE_PIN');
const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
${helper}
$root=${q(config.guestRoot)}
foreach($pin in @(@('result.json','${resultSha}'),@('manifest.json','${manifestSha}'))){$file=Join-Path $root $pin[0];$item=Get-Item -LiteralPath $file -ErrorAction Stop;if($item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint)-or(Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$pin[1]){throw 'P2_ZERO_START_OUTER_PIN'}}
$result=[IO.File]::ReadAllText((Join-Path $root 'result.json'),[Text.UTF8Encoding]::new($false,$true))|ConvertFrom-Json
$deps=@{
 GetTask={param($n)$rows=@(Get-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop);if($rows.Count-ne1){throw 'TASK_COUNT'};$rows[0]}
 GetTaskInfo={param($n)Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\' -ErrorAction Stop}
 ExportTask={param($n)Export-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop}
 WriteXml={param($xml,$expected)$p=Join-Path $root 'task.xml';$bytes=[Text.UTF8Encoding]::new($false).GetBytes($xml);$f=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()};[bool]((Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-ceq$expected)}
 Unregister={param($n)Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false -ErrorAction Stop;$true}
 RemainingTasks={param($n)$rows=@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object{$_.TaskName-ceq$n});return ,$rows}
}
$receipt=Invoke-P2FourthZeroStartTaskCleanup $result '${sha(Buffer.from(task.argument,'utf8'))}' $deps
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($receipt|ConvertTo-Json -Depth 6));$f=[IO.File]::Open((Join-Path $root 'zero-start-task-cleanup.json'),[IO.FileMode]::CreateNew);try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
`;
const encoded=Buffer.from(script,'utf16le').toString('base64');
if(encoded.length>=26000)throw Error('ZERO_START_COMMAND_TOO_LONG');
const shortName='zero-start-admin-'+sha(Buffer.from(script)).slice(0,16)+'.ps1';
const shortPath=config.guestRoot+'\\'+shortName;
const shortScript="$ErrorActionPreference='Stop';$p="+q(shortPath)+";$i=Get-Item -LiteralPath $p -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)-or(Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne'"+sha(Buffer.from(script))+"'){throw 'P2_ZERO_START_FILE_PIN'};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.UTF8Encoding]::new($false,$true))))";
function call(action,payload,label){
 const r=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','60'],{encoding:'utf8',windowsHide:true,timeout:65000});
 const v=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));save('zero-start-transport-'+label+'-'+randomUUID()+'.json',{exitCode:r.status,value:v});if(r.status!==0||!v.ok||(v.data?.exitCode??0)!==0)throw Error('ZERO_START_TRANSPORT_FAILED');return v;
}
const mode=process.argv[2];
if(mode==='prepare'){
 fs.writeFileSync(path.join(own,'zero-start-task-cleanup.ps1'),script,{flag:'wx'});
 const parser="$ErrorActionPreference='Stop';$s=[Text.UTF8Encoding]::new($false,$true).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e);@{errors=$e.Count;forbidden=@($a.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]-and$n.GetCommandName()-in@('Start-Process','Get-Process','Get-CimInstance','Register-ScheduledTask','Start-ScheduledTask','Stop-Process','Set-NetAdapter','Disable-NetAdapter','Set-ExecutionPolicy','Read-R17InitialSample')},$true)).Count}|ConvertTo-Json -Compress";
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(parser,'utf16le').toString('base64')],{input:Buffer.from(script,'utf8').toString('base64'),encoding:'utf8',windowsHide:true,timeout:20000});if(r.status!==0)throw Error('ZERO_START_LOCAL_PARSE');const parsed=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));if(parsed.errors||parsed.forbidden)throw Error('ZERO_START_LOCAL_PARSE');save('zero-start-cleanup-binding.json',{resultSha,manifestSha,helperSha:sha(Buffer.from(helper)),task:task.taskName,argumentSha256:sha(Buffer.from(task.argument,'utf8')),encodedLength:encoded.length,parsed,role:'ADMINISTRATIVE_TASK_METADATA_ONLY_NO_MEASUREMENT'});console.log(JSON.stringify({status:'ZERO_START_CLEANUP_LOCAL_AUDIT_PASS',encodedLength:encoded.length,parsed}));
}else if(mode==='run'){
 const pinned=fs.readFileSync(path.join(own,'zero-start-task-cleanup.ps1'),'utf8');if(pinned!==script)throw Error('ZERO_START_PREPARED_SCRIPT_CHANGED');save('zero-start-cleanup-dispatch.claim.json',{run:config.run,task:task.taskName,role:'ADMINISTRATIVE_TASK_METADATA_ONLY',utc:new Date().toISOString()});call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encoded],wait:true},'run');console.log(JSON.stringify({status:'ZERO_START_ADMINISTRATIVE_EPILOGUE_DISPATCHED'}));
}else if(mode==='stage-short'){
 const pinned=fs.readFileSync(path.join(own,'zero-start-task-cleanup.ps1'),'utf8');if(pinned!==script)throw Error('ZERO_START_PREPARED_SCRIPT_CHANGED');
 const check=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action','file-exists','-PayloadJson',JSON.stringify({guestPath:shortPath}),'-TimeoutSeconds','30'],{encoding:'utf8',windowsHide:true,timeout:35000});const presence=JSON.parse(check.stdout.replace(/^\uFEFF/u,''));save('zero-start-short-source-presence.json',presence);if(check.status!==0||presence.ok!==false||presence.data?.exitCode!==-1||presence.data?.output!=='The file does not exist.')throw Error('ZERO_START_SHORT_SOURCE_COLLISION_OR_UNKNOWN');
 save('zero-start-short-stage.claim.json',{guestPath:shortPath,scriptSha256:sha(Buffer.from(script)),role:'SAME_BYTE_ADMINISTRATIVE_EPILOGUE_ONLY'});const host=path.join(session,'outbox',randomUUID()+'-'+shortName);fs.copyFileSync(path.join(own,'zero-start-task-cleanup.ps1'),host,fs.constants.COPYFILE_EXCL);call('stage-file',{hostPath:host,guestPath:shortPath},'short-stage');fs.writeFileSync(path.join(own,'zero-start-short-bootstrap.ps1'),shortScript,{flag:'wx'});console.log(JSON.stringify({status:'ZERO_START_SAME_BYTE_FILE_STAGED',scriptSha256:sha(Buffer.from(script)),encodedBootstrapLength:Buffer.from(shortScript,'utf16le').toString('base64').length}));
}else if(mode==='run-short'){
 if(fs.readFileSync(path.join(own,'zero-start-short-bootstrap.ps1'),'utf8')!==shortScript)throw Error('ZERO_START_SHORT_BOOTSTRAP_CHANGED');save('zero-start-short-dispatch.claim.json',{task:task.taskName,scriptSha256:sha(Buffer.from(script)),role:'SAME_ADMINISTRATIVE_EPILOGUE_NOT_P2_RETRY',exclusiveXmlGate:true,utc:new Date().toISOString()});call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(shortScript,'utf16le').toString('base64')],wait:true},'short-run');console.log(JSON.stringify({status:'ZERO_START_SHORT_ADMINISTRATIVE_EPILOGUE_FINISHED'}));
}else if(mode==='fetch'){
 for(const name of ['zero-start-task-cleanup.json','task.xml']){const host=path.join(session,'inbox',randomUUID()+'-zero-start-'+name);call('fetch-file',{guestPath:config.guestRoot+'\\'+name,hostPath:host},'fetch-'+name);fs.copyFileSync(host,path.join(artifact,'received',name),fs.constants.COPYFILE_EXCL);}
 const receipt=JSON.parse(fs.readFileSync(path.join(artifact,'received/zero-start-task-cleanup.json'),'utf8'));if(receipt.remaining!==false||receipt.productStarts!==0||receipt.uiaSamples!==0||receipt.xmlSha256!==sha(fs.readFileSync(path.join(artifact,'received/task.xml'))))throw Error('ZERO_START_CLEANUP_PROOF');console.log(JSON.stringify(receipt));
}else throw Error('ZERO_START_MODE');
