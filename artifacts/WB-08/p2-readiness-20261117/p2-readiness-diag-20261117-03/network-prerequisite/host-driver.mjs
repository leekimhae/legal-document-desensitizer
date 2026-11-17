import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const run='p2-readiness-diag-20261117-03';
const name='p2-third-network-precheck-20261117-03';
const root=path.resolve('artifacts/WB-08/p2-readiness-20261117',name);
const guest=path.win32.join(String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`,name);
const session=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
const task='WB08-P2-THIRD-NETWORK-20261117-03';
const source=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const sha=b=>createHash('sha256').update(b).digest('hex');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const refresh=process.argv[2]==='refresh-host-only';
const save=(file,data)=>fs.writeFileSync(path.join(root,file),JSON.stringify(data,null,2)+'\n',{flag:refresh?'w':'wx'});
const text=(file,data)=>fs.writeFileSync(path.join(root,file),data,{flag:refresh?'w':'wx'});
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
function call(action,payload,label){
 const r=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','90'],{encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});
 let value;try{value=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));}catch{value={error:'INVALID_CLIENT_RESPONSE'};}
 save('transport-'+label+'-'+randomUUID()+'.json',{action,exitCode:r.status,value,stderr:r.stderr});
 if(r.status!==0||!value.ok||(value.data?.exitCode??0)!==0)throw Error('P2_NETWORK_TRANSPORT_FAILED '+label);
 return value;
}
function parse(code,label){
 const check="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$s=[Text.UTF8Encoding]::new($false,$true).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e);[ordered]@{version=$PSVersionTable.PSVersion.ToString();errors=$e.Count;ids=@($e|ForEach-Object{$_.ErrorId})}|ConvertTo-Json -Compress";
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(check,'utf16le').toString('base64')],{input:Buffer.from(code,'utf8').toString('base64'),encoding:'utf8',windowsHide:true});
 if(r.status!==0)throw Error('P2_NETWORK_LOCAL_PARSE_FAILED');const value=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));save('parser-'+label+'-'+randomUUID()+'.json',value);if(!value.version.startsWith('5.1.')||value.errors)throw Error('P2_NETWORK_LOCAL_PARSE_FAILED');
}
function remote(code,label){parse(code,label);return call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],wait:true},label);}
function stage(file){
 const out=path.join(session,'outbox',name+'-'+randomUUID()+'-'+file);
 fs.copyFileSync(path.join(root,file),out,fs.constants.COPYFILE_EXCL);
 return call('stage-file',{hostPath:out,guestPath:guest+'\\'+file},'stage-'+file);
}
function fetch(file){
 const inbox=path.join(session,'inbox',name+'-'+randomUUID()+'-'+file);
 call('fetch-file',{guestPath:guest+'\\'+file,hostPath:inbox},'fetch-'+file);
 fs.copyFileSync(inbox,path.join(root,file),fs.constants.COPYFILE_EXCL);
}
function bootstrap(){
 const manifest=read('manifest.json');
 const pins=[...manifest.files,{name:'manifest.json',sha256:sha(fs.readFileSync(path.join(root,'manifest.json')))}];
 return "$ErrorActionPreference='Stop';$r="+q(guest)+";foreach($v in @("+pins.map(p=>"@("+q(p.name)+","+q(p.sha256)+")").join(',')+")){if((Get-FileHash -LiteralPath (Join-Path $r $v[0]) -Algorithm SHA256).Hash.ToLowerInvariant()-cne$v[1]){throw 'P2_THIRD_NETWORK_SHA'}};& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $r 'probe.ps1'),[Text.UTF8Encoding]::new($false,$true))))";
}
const mode=process.argv[2];
if(mode==='prepare'||refresh){
 if(refresh){
  if(fs.existsSync(path.join(root,'stage.claim.json'))||fs.existsSync(path.join(root,'dispatch.claim.json')))throw Error('P2_DEPLOYED_PREPARATION_IMMUTABLE');
  const rejected=path.join(root,'host-preparation-rejected-01');fs.mkdirSync(rejected,{recursive:false});
  for(const file of ['probe.ps1','manifest.json','task-binding.json'])fs.copyFileSync(path.join(root,file),path.join(rejected,file),fs.constants.COPYFILE_EXCL);
  if(sha(fs.readFileSync(source))!==sha(fs.readFileSync(path.join(root,'context-source.ps1'))))throw Error('P2_SOURCE_CHANGED');
 }else{fs.mkdirSync(root,{recursive:false});fs.copyFileSync(source,path.join(root,'context-source.ps1'),fs.constants.COPYFILE_EXCL);}
 text('.gitattributes','* -text\n');
 const probe=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$Root=${q(guest)};$source=Join-Path $Root 'context-source.ps1'
if((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()-cne'${sha(fs.readFileSync(source))}'){throw 'P2_THIRD_NETWORK_SOURCE_SHA'}
$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'P2_THIRD_NETWORK_PARSE'}
foreach($name in @('Assert-P2Plain','Write-P2NewJson','Get-P2SafeError','Get-P2Context','Assert-P2OrdinaryContext','Get-P2CandidateSnapshot','Assert-P2CandidateSnapshot')){$f=@($a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq$name},$true));if($f.Count-ne1){throw 'P2_THIRD_NETWORK_FUNCTION'};. ([scriptblock]::Create($f[0].Extent.Text))}
$r=[ordered]@{kind='WB08_P2_THIRD_NETWORK_PREREQUISITE';run='${run}';utc=[DateTime]::UtcNow.ToString('o');status='FAIL';computer=$env:COMPUTERNAME;context=$null;network=@();candidateProcesses=$null;productStarts=0;uiaSamples=0;networkChanged=$false;diagnosticGuestRootExists=$null;outputRootExists=$null;error=$null}
try{
 $r.context=Get-P2Context;Assert-P2OrdinaryContext $r.context
 $r.network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[ordered]@{name=$_.Name;status=[string]$_.Status}})
 $ethernet=@($r.network|Where-Object {$_.name -ceq 'Ethernet0'})
 if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'-or@($r.network|Where-Object {$_.status -cne 'Disconnected'}).Count){throw 'P2_THIRD_NETWORK_NOT_DISCONNECTED'}
 $snapshot=Get-P2CandidateSnapshot 'C:\\PaddleCandidate-05\\CaseRedactor-Paddle';Assert-P2CandidateSnapshot $snapshot;$r.candidateProcesses=$snapshot.remaining
 if($r.candidateProcesses.Count){throw 'P2_THIRD_EXISTING_PRODUCT'}
 $r.diagnosticGuestRootExists=[bool](Test-Path -LiteralPath 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\${run}')
 $r.outputRootExists=[bool](Test-Path -LiteralPath 'C:\\Users\\小李\\Desktop\\WB08只读诊断-P2-20261117-03')
 if($r.diagnosticGuestRootExists-or$r.outputRootExists){throw 'P2_THIRD_ROOT_COLLISION'}
 $r.status='P2_THIRD_OFFLINE_CONTEXT_PASS'
}catch{$r.error=Get-P2SafeError $_ 'NETWORK_PREREQUISITE'}
Write-P2NewJson (Join-Path $Root 'network-result.json') $r
`;
 text('probe.ps1',probe);
 save('manifest.json',{kind:'WB08_P2_THIRD_NETWORK_TOOL_MANIFEST',run,role:'PREREQUISITE_ONLY_NO_PRODUCT_OR_UIA',sourceCommit:'aeddddbacb7fb0e4a8ff8f6e5bc19cf2d9de46ec',files:['probe.ps1','context-source.ps1'].map(name=>{const b=fs.readFileSync(path.join(root,name));return {name,bytes:b.length,sha256:sha(b)};})});
 const script=bootstrap(),argument='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+Buffer.from(script,'utf16le').toString('base64');
 if(argument.length>=7100)throw Error('P2_NETWORK_ARGUMENT_TOO_LONG');save('task-binding.json',{task,argumentSha256:sha(Buffer.from(argument,'utf8')),bootstrap:script});
 console.log(JSON.stringify({status:'HOST_PREPARED_ONLY',files:3,productStarts:0,uiaSamples:0}));
}else if(mode==='audit'){
 const manifest=read('manifest.json');for(const row of manifest.files){const b=fs.readFileSync(path.join(root,row.name));if(b.length!==row.bytes||sha(b)!==row.sha256)throw Error('P2_NETWORK_HOST_PIN');parse(b.toString('utf8'),row.name);}
 const probe=fs.readFileSync(path.join(root,'probe.ps1'),'utf8');if(probe.includes('${name}')||!probe.includes("$Root="+q(guest)))throw Error('P2_NETWORK_CANONICAL_ROOT');parse(bootstrap(),'bootstrap');
 console.log(JSON.stringify({status:'NETWORK_HOST_AUDIT_PASS',fullPs51Parses:3,actualVmActions:0,productStarts:0,uiaSamples:0}));
}else if(mode==='stage'||mode==='stage-resume-01'){
 const nonce=randomUUID();
 if(mode==='stage-resume-01'&&(!fs.existsSync(path.join(root,'stage.claim.json'))||fs.existsSync(path.join(root,'dispatch.claim.json'))))throw Error('P2_NETWORK_STAGE_RESUME_CONTEXT');
 save(mode==='stage'?'stage.claim.json':'stage-resume-01.claim.json',{run,utc:new Date().toISOString(),role:'NETWORK_PREREQUISITE_ONLY',nonce});
 const create="$ErrorActionPreference='Stop';$r="+q(guest)+";if(Test-Path -LiteralPath $r){throw 'P2_THIRD_NETWORK_ROOT_COLLISION'};$p=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($r));while($p){if($p.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_THIRD_NETWORK_REPARSE'};$p=$p.Parent};$null=New-Item -ItemType Directory -Path $r;$v=[ordered]@{run="+q(run)+";root=$r;nonce="+q(nonce)+";productStarts=0;uiaSamples=0};$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s=[IO.File]::Open((Join-Path $r 'remote-root-proof.json'),[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()}";
 remote(create,'create-root');fetch('remote-root-proof.json');const proof=read('remote-root-proof.json');if(proof.run!==run||proof.root!==guest||proof.nonce!==nonce||proof.productStarts!==0||proof.uiaSamples!==0)throw Error('P2_NETWORK_ROOT_PROOF');
 for(const f of ['probe.ps1','context-source.ps1','manifest.json'])stage(f);
 save('stage-complete.json',{run,files:3,rootProof:proof,manifestSha256:sha(fs.readFileSync(path.join(root,'manifest.json')))});
 console.log(JSON.stringify({status:'NETWORK_FILES_STAGED_NO_PRODUCT',files:3}));
}else if(mode==='run'){
 const script=bootstrap(),argument='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+Buffer.from(script,'utf16le').toString('base64');
 save('dispatch.claim.json',{run,task,utc:new Date().toISOString(),productStarts:0,uiaSamples:0});
 remote("$ErrorActionPreference='Stop';$n="+q(task)+";if(Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue){throw 'P2_THIRD_NETWORK_TASK_COLLISION'};$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument "+q(argument)+";$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -Action $a -Principal $p;Start-ScheduledTask -TaskName $n",'start');
 console.log(JSON.stringify({status:'NETWORK_READBACK_DISPATCHED',productStarts:0,uiaSamples:0}));
}else if(mode==='fetch'){
 fetch('network-result.json');const r=read('network-result.json');console.log(JSON.stringify({status:r.status,context:r.context&&{identity:r.context.identity,session:r.context.session,elevated:r.context.elevated,psVersion:r.context.psVersion,apartment:r.context.apartment,effectivePolicy:r.context.effectivePolicy,processPolicy:r.context.processPolicy,scopes:r.context.scopes},network:r.network,candidateProcesses:r.candidateProcesses,error:r.error,diagnosticGuestRootExists:r.diagnosticGuestRootExists,outputRootExists:r.outputRootExists}));
}else if(mode==='cleanup'){
 const result=read('network-result.json'),binding=read('task-binding.json');if(result.run!==run||result.productStarts!==0||result.uiaSamples!==0)throw Error('P2_NETWORK_CLEANUP_BINDING');
 const script="$ErrorActionPreference='Stop';$n="+q(task)+";$t=Get-ScheduledTask -TaskName $n;$i=Get-ScheduledTaskInfo -TaskName $n;$h=[Security.Cryptography.SHA256]::Create();try{$sha=([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments)))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($t.State-ne'Ready'-or$i.LastTaskResult-ne0-or$t.Principal.RunLevel-ne'Limited'-or$t.Principal.LogonType-ne'Interactive'-or$t.Principal.UserId-notin@('DESKTOP-NTBK127\\小李','小李','S-1-5-21-2495684262-3924623351-999977332-1001')-or$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'-or$sha-cne"+q(binding.argumentSha256)+"){throw 'P2_THIRD_NETWORK_CLEANUP_BINDING'};$xml=Export-ScheduledTask -TaskName $n;$p="+q(guest+'\\task.xml')+";$b=[Text.UTF8Encoding]::new($false).GetBytes($xml);$s=[IO.File]::Open($p,[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()};Unregister-ScheduledTask -TaskName $n -Confirm:$false;$v=[ordered]@{task=$n;remaining=[bool](Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue);forceUsed=$false;productStarts=0;uiaSamples=0;xmlSha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()};$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s=[IO.File]::Open("+q(guest+'\\cleanup.json')+",[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()}";
 text('cleanup.ps1',script);remote(script,'cleanup');fetch('cleanup.json');fetch('task.xml');const c=read('cleanup.json');if(c.remaining!==false||sha(fs.readFileSync(path.join(root,'task.xml')))!==c.xmlSha256)throw Error('P2_NETWORK_CLEANUP_FAILED');console.log(JSON.stringify({status:'NETWORK_TASK_REMOVED',remaining:c.remaining,xmlSha256:c.xmlSha256}));
}else throw Error('P2_NETWORK_MODE');
