import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {verifyClosure,taskCommand,digest,assertDispatchProof,assertCloseProof,planCollection,receivePinned,returnNames,cleanupCommand} from './prepare.mjs';
import {encodedCommand} from './transport.mjs';

// This driver is copied to the frozen P2 tool root; its only external service is
// the existing connection broker. It never reads broker credentials itself.
function main(){
const root=path.dirname(fileURLToPath(import.meta.url)),artifact=path.dirname(root),top=path.dirname(artifact),mode=process.argv[2];
const session=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
const q=value=>"'"+value.replaceAll("'","''")+"'",read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const report=verifyClosure(root),config=read(path.join(root,'config.json')),manifest=read(path.join(root,'manifest.json'));
const task=taskCommand(config,report.manifestSha256,manifest.files.find(row=>row.name==='diagnose.ps1').sha256);
if(mode==='stage'||mode==='run'){
 const netRoot=path.join(top,'network-prerequisite');
 const networkBytes=fs.readFileSync(path.join(netRoot,'network-result.json'));
 assertDispatchProof({
  authorization:read(path.join(top,'authorization.json')),
  deployment:read(path.join(top,'deployment-binding.json')),
  network:JSON.parse(networkBytes),
  networkSha256:digest(networkBytes),
  cleanup:read(path.join(netRoot,'cleanup.json')),
  xmlSha256:digest(fs.readFileSync(path.join(netRoot,'task.xml'))),
  preDispatch:mode==='run'?read(path.join(top,'host-pre-dispatch.json')):null,
  manifest,
 },config,report,task,mode);
}
let sequence=0;
function save(name,value){fs.writeFileSync(path.join(artifact,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
function call(action,payload){
 const result=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','90'],{encoding:'utf8',windowsHide:true,timeout:100000});
 const name='transport-'+mode+'-'+String(++sequence).padStart(2,'0')+'-'+randomUUID()+'.json';
 fs.writeFileSync(path.join(artifact,name),result.stdout||JSON.stringify({exitCode:result.status,errorCode:result.error?.code,stderr:result.stderr}),{flag:'wx'});
 if(result.status!==0)throw Error('P2_TRANSPORT_PROCESS '+name);
 const value=JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
 if(value.ok!==true||(action==='ping'?value.data?.state!=='READY':value.data?.exitCode!==0))throw Error('P2_TRANSPORT_FAILED '+name);
 return value;
}
const direct=script=>call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encodedCommand(script)],wait:true});
function stage(name){const bytes=fs.readFileSync(path.join(root,name)),host=path.join(session,'outbox',randomUUID()+'-p2-'+name);fs.writeFileSync(host,bytes,{flag:'wx'});return call('stage-file',{hostPath:host,guestPath:config.guestRoot+'\\'+name});}
function fetch(name,row){
 const host=path.join(session,'inbox',randomUUID()+'-p2-'+name);const result=call('fetch-file',{guestPath:config.guestRoot+'\\'+name,hostPath:host});
 const received=path.join(artifact,'received');if(row)receivePinned({directory:received,file:host,row});else{fs.mkdirSync(received,{recursive:true});fs.copyFileSync(host,path.join(received,name),fs.constants.COPYFILE_EXCL);}return result;
}
if(mode==='preflight'){console.log(JSON.stringify(report));}
else if(mode==='stage'){
 save('stage.claim.json',{run:config.run,utc:new Date().toISOString(),manifestSha256:report.manifestSha256});call('ping',{});
 direct("$ErrorActionPreference='Stop';$r="+q(config.guestRoot)+";if(Test-Path -LiteralPath $r){throw 'P2_REMOTE_ROOT_COLLISION'};if(Test-Path -LiteralPath "+q(config.outputRoot)+"){throw 'P2_OUTPUT_COLLISION'};if(Get-ScheduledTask -TaskName "+q(task.taskName)+" -ErrorAction SilentlyContinue){throw 'P2_TASK_COLLISION'};$p=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($r));while($p){if($p.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_REMOTE_REPARSE'};$p=$p.Parent};$null=New-Item -ItemType Directory -Path $r;[ordered]@{status='P2_FRESH_REMOTE_ROOT';root=$r;productStarted=$false}|ConvertTo-Json -Compress");
 for(const name of [...manifest.files.map(row=>row.name),'manifest.json'])stage(name);
 const remote=direct("$ErrorActionPreference='Stop';$r="+q(config.guestRoot)+";$mp=Join-Path $r 'manifest.json';if((Get-FileHash -LiteralPath $mp -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(report.manifestSha256)+"){throw 'P2_MANIFEST_SHA'};$m=[IO.File]::ReadAllText($mp,[Text.Encoding]::UTF8)|ConvertFrom-Json;foreach($f in $m.files){$p=Join-Path $r $f.name;$i=Get-Item -LiteralPath $p;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)-or$i.Length-ne$f.bytes-or(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne$f.sha256){throw 'P2_REMOTE_TOOL_PIN'}};[ordered]@{status='P2_REMOTE_CLOSURE_PASS';files=$m.files.Count;manifestSha256="+q(report.manifestSha256)+";productStarted=$false}|ConvertTo-Json -Compress");
 save('stage-complete.json',{run:config.run,report,remote});console.log(JSON.stringify({status:'P2_STAGED_NO_PRODUCT_START',run:config.run}));
}else if(mode==='run'){
 const stagedClaim=read(path.join(artifact,'stage.claim.json'));
 const stageResult=read(path.join(artifact,'stage-complete.json'));
 if(stagedClaim.run!==config.run||stagedClaim.manifestSha256!==report.manifestSha256||stageResult.run!==config.run||stageResult.report?.run!==config.run||stageResult.report?.manifestSha256!==report.manifestSha256||stageResult.remote?.ok!==true||stageResult.remote?.data?.exitCode!==0)throw Error('P2_STAGED_MANIFEST_CHANGED');
 save('run-dispatch.claim.json',{run:config.run,utc:new Date().toISOString(),manifestSha256:report.manifestSha256,task:task.taskName});
 const result=direct(task.script);save('run-dispatch.json',result);console.log(JSON.stringify({status:'P2_SINGLE_TASK_DISPATCHED',task:task.taskName}));
}else if(mode==='status'){
 const result=direct("$ErrorActionPreference='Stop';$n="+q(task.taskName)+";$t=Get-ScheduledTask -TaskName $n;$i=Get-ScheduledTaskInfo -TaskName $n;[ordered]@{task=$n;state=$t.State.ToString();lastResult=$i.LastTaskResult;resultExists=(Test-Path -LiteralPath "+q(config.guestRoot+'\\result.json')+");sampleExists=(Test-Path -LiteralPath "+q(config.guestRoot+'\\sample.json')+")}|ConvertTo-Json -Compress");console.log(JSON.stringify(result));
}else if(mode==='fetch'){
 const inventoryName='return-inventory-'+randomUUID()+'.json';
 direct("$ErrorActionPreference='Stop';$r="+q(config.guestRoot)+";$rows=@(foreach($n in @("+returnNames.map(q).join(',')+")){$p=Join-Path $r $n;if(Test-Path -LiteralPath $p){$i=Get-Item -LiteralPath $p;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'P2_RETURN_NOT_PLAIN'};[ordered]@{name=$n;exists=$true;bytes=$i.Length;sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}}else{[ordered]@{name=$n;exists=$false}}});$v=[ordered]@{kind='WB08_P2_RETURN_INVENTORY';run="+q(config.run)+";role='TRANSPORT_METADATA_ONLY';utc=[DateTime]::UtcNow.ToString('o');files=$rows};$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json -Depth 6));$s=[IO.File]::Open((Join-Path $r "+q(inventoryName)+"),[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()};[ordered]@{status='P2_RETURN_INVENTORY_CREATED'}|ConvertTo-Json -Compress");
 fetch(inventoryName);const inventory=read(path.join(artifact,'received',inventoryName));if(inventory.run!==config.run)throw Error('P2_RETURN_RUN');const plan=planCollection(inventory);
 for(const row of plan.available)fetch(row.name,row);
 const summary={status:'P2_FETCHED_EXISTING_ORIGINALS',run:config.run,files:plan.available.length,missing:plan.missing};save('collection-'+randomUUID()+'.json',summary);console.log(JSON.stringify(summary));
}else if(mode==='cleanup'){
 const result=read(path.join(artifact,'received','result.json'));
 assertCloseProof(result,{recorder:read(path.join(artifact,'received','recorder-report.json')),close:read(path.join(artifact,'received','close-proof.json'))});
 save('task-cleanup.json',direct(cleanupCommand(config,task)));fetch('task.xml');console.log(JSON.stringify({status:'P2_TASK_REMOVED',xmlSha256:digest(fs.readFileSync(path.join(artifact,'received','task.xml')))}));
}else throw Error('P2_MODE');
}

if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url)))main();
