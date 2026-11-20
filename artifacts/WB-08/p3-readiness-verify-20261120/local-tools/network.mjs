import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {flatEvidencePaths,assertFlatEvidencePins,rootTaskCleanupScript} from './prepare.mjs';
export {flatEvidencePaths};

export const run='p3-readiness-verify-20261120-01';
export const name='p3-verify-network-precheck-20261120-01';
export const task='WB08-P3-VERIFY-NETWORK-20261120-01';
export const hostRoot=path.resolve('artifacts/WB-08/p3-readiness-verify-20261120/network-prerequisite');
export const guestRoot=path.win32.join(String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`,name);
export const sessionRoot=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
const canonicalSource=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const contextSourceSha256='ffa36f1e99ad7f6738445582078220d1820bf04ffeb2aace3075e6af9b7492a6';
const diagnosticGuestRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p3-readiness-verify-20261120-01`;
const diagnosticOutputRoot=String.raw`C:\Users\小李\Desktop\WB08只读验证-P3-20261120-01`;
const sha=b=>createHash('sha256').update(b).digest('hex');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fail=code=>{throw Error(code);};

function localParse(code){
 const check="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$s=[Text.UTF8Encoding]::new($false,$true).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e);[ordered]@{version=$PSVersionTable.PSVersion.ToString();errors=$e.Count;ids=@($e|ForEach-Object{$_.ErrorId})}|ConvertTo-Json -Compress";
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(check,'utf16le').toString('base64')],{input:Buffer.from(code,'utf8').toString('base64'),encoding:'utf8',windowsHide:true,timeout:60000});
 if(r.status!==0)fail('P2_NETWORK_LOCAL_PARSE_FAILED');
 try{return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));}catch{fail('P2_NETWORK_LOCAL_PARSE_FAILED');}
}
// Import is inert. Remote actions require an injected broker or explicit CLI mode.
export function createNetworkPrecheck(options={}){
 const root=options.hostRoot??hostRoot,session=options.sessionRoot??sessionRoot,source=options.canonicalSource??canonicalSource;
 const save=(file,value)=>fs.writeFileSync(path.join(root,file),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
 const text=(file,value)=>fs.writeFileSync(path.join(root,file),value,{flag:'wx'});
 const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
 const parse=(code,label)=>{
  const value=(options.parsePowerShell??localParse)(code,label);save('parser-'+label+'-'+randomUUID()+'.json',value);
  if(typeof value?.version!=='string'||!value.version.startsWith('5.1.')||value.errors!==0)fail('P2_NETWORK_LOCAL_PARSE_FAILED');
  return value;
 };
 const liveBroker=(action,payload)=>{
  const r=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','60'],{encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});
  let value;try{value=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));}catch{value={error:'INVALID_CLIENT_RESPONSE'};}
  return {status:r.status,value,stderr:r.stderr};
 };
 const broker=options.invokeBroker??(options.enableBroker===true?liveBroker:null);
 function requireBroker(){if(!broker)fail('P2_NETWORK_BROKER_DISABLED');}
 function call(action,payload,label){
  requireBroker();const raw=broker(action,payload,label),r=Object.hasOwn(raw,'value')?raw:{status:0,value:raw,stderr:''};
  save('transport-'+label+'-'+randomUUID()+'.json',{action,exitCode:r.status,value:r.value,stderr:r.stderr});
  if(r.status!==0||!r.value?.ok||(r.value.data?.exitCode??0)!==0)fail('P2_NETWORK_TRANSPORT_FAILED '+label);
  return r.value;
 }
 function remote(code,label){parse(code,label);return call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],wait:true},label);}
 function stageFile(file){
  const out=path.join(session,'outbox',name+'-'+randomUUID()+'-'+file);fs.copyFileSync(path.join(root,file),out,fs.constants.COPYFILE_EXCL);
  return call('stage-file',{hostPath:out,guestPath:guestRoot+'\\'+file},'stage-'+file);
 }
 function fetchFile(file){
  const inbox=path.join(session,'inbox',name+'-'+randomUUID()+'-'+file);call('fetch-file',{guestPath:guestRoot+'\\'+file,hostPath:inbox},'fetch-'+file);
  fs.copyFileSync(inbox,path.join(root,file),fs.constants.COPYFILE_EXCL);
 }
 function verifyPins(){
  const manifest=read('manifest.json');
  if(manifest.kind!=='WB08_P3_VERIFY_NETWORK_TOOL_MANIFEST'||manifest.run!==run||!Array.isArray(manifest.files)||manifest.files.length!==2||manifest.files.map(p=>p.name).join(',')!=='probe.ps1,context-source.ps1')fail('P2_NETWORK_HOST_PIN');
  for(const row of manifest.files){const b=fs.readFileSync(path.join(root,row.name));if(b.length!==row.bytes||sha(b)!==row.sha256)fail('P2_NETWORK_HOST_PIN');}
  if(manifest.files[1].sha256!==contextSourceSha256||sha(fs.readFileSync(source))!==contextSourceSha256)fail('P3_NETWORK_CONTEXT_SOURCE_CHANGED');
  return manifest;
 }
 function bootstrap(){
  const manifest=read('manifest.json'),pins=[...manifest.files,{name:'manifest.json',sha256:sha(fs.readFileSync(path.join(root,'manifest.json')))}];
  return "$ErrorActionPreference='Stop';$r="+q(guestRoot)+";foreach($v in @("+pins.map(p=>'@('+q(p.name)+','+q(p.sha256)+')').join(',')+")){if((Get-FileHash -LiteralPath (Join-Path $r $v[0]) -Algorithm SHA256).Hash.ToLowerInvariant()-cne$v[1]){throw 'P3_VERIFY_NETWORK_SHA'}};& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $r 'probe.ps1'),[Text.UTF8Encoding]::new($false,$true))))";
 }
 function argument(){const a='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+Buffer.from(bootstrap(),'utf16le').toString('base64');if(a.length>=7100)fail('P2_NETWORK_ARGUMENT_TOO_LONG');return a;}
 function probeSource(contextSha){
  if(!/^[a-f0-9]{64}$/u.test(contextSha))fail('P3_VERIFY_NETWORK_SOURCE_SHA');
  return `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$Root=${q(guestRoot)};$source=Join-Path $Root 'context-source.ps1'
if((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()-cne'${contextSha}'){throw 'P3_VERIFY_NETWORK_SOURCE_SHA'}
$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'P3_VERIFY_NETWORK_PARSE'}
foreach($name in @('Get-P2Sha','Assert-P2Plain','Get-P2FilePin','Write-P2NewJson','Get-P2SafeError','Get-P2Context','Assert-P2OrdinaryContext','Get-P2CandidateSnapshot','Assert-P2CandidateSnapshot')){$f=@($a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq$name},$true));if($f.Count-ne1){throw 'P3_VERIFY_NETWORK_FUNCTION'};. ([scriptblock]::Create($f[0].Extent.Text))}
function Get-P2SeventeenthFlatEvidencePins { @(foreach($path in @(${flatEvidencePaths.map(q).join(',')})){Get-P2FilePin $path}) }
$r=[ordered]@{kind='WB08_P3_VERIFY_NETWORK_PREREQUISITE';run='${run}';utc=[DateTime]::UtcNow.ToString('o');status='FAIL';computer=$env:COMPUTERNAME;context=$null;network=@();candidateProcesses=$null;productStarts=0;uiaSamples=0;networkChanged=$false;diagnosticGuestRootExists=$null;outputRootExists=$null;flatEvidenceFiles=$null;error=$null}
try{
 $r.context=Get-P2Context;Assert-P2OrdinaryContext $r.context
 $r.network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[ordered]@{name=$_.Name;status=[string]$_.Status}})
 $ethernet=@($r.network|Where-Object {$_.name -ceq 'Ethernet0'})
 if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'-or@($r.network|Where-Object {$_.status -cne 'Disconnected'}).Count){throw 'P3_VERIFY_NETWORK_NOT_DISCONNECTED'}
 $snapshot=Get-P2CandidateSnapshot 'C:\\PaddleCandidate-05\\CaseRedactor-Paddle';Assert-P2CandidateSnapshot $snapshot;$r.candidateProcesses=$snapshot.remaining
 if($r.candidateProcesses.Count){throw 'P3_VERIFY_EXISTING_PRODUCT'}
 $r.diagnosticGuestRootExists=[bool](Test-Path -LiteralPath ${q(diagnosticGuestRoot)})
 $r.outputRootExists=[bool](Test-Path -LiteralPath ${q(diagnosticOutputRoot)})
 if($r.diagnosticGuestRootExists-or$r.outputRootExists){throw 'P3_VERIFY_ROOT_COLLISION'}
 $r.flatEvidenceFiles=@(Get-P2SeventeenthFlatEvidencePins)
 $r.status='P3_VERIFY_OFFLINE_CONTEXT_PASS'
}catch{$r.error=Get-P2SafeError $_ 'NETWORK_PREREQUISITE'}
if($null-ne$r.context){$r.context.Remove('commandLine')}
Write-P2NewJson (Join-Path $Root 'network-result.json') $r
`;
 }
 function prepare(){
  if(sha(fs.readFileSync(source))!==contextSourceSha256)fail('P3_NETWORK_CONTEXT_SOURCE_CHANGED');
  if(fs.existsSync(root))fail('P2_NETWORK_ROOT_COLLISION');fs.mkdirSync(path.dirname(root),{recursive:true});fs.mkdirSync(root);
  fs.copyFileSync(source,path.join(root,'context-source.ps1'),fs.constants.COPYFILE_EXCL);text('.gitattributes','* -text\n');
  text('probe.ps1',probeSource(sha(fs.readFileSync(source))));
  save('manifest.json',{kind:'WB08_P3_VERIFY_NETWORK_TOOL_MANIFEST',run,role:'PREREQUISITE_ONLY_NO_PRODUCT_OR_UIA',sourceCommit:'aeddddbacb7fb0e4a8ff8f6e5bc19cf2d9de46ec',files:['probe.ps1','context-source.ps1'].map(file=>{const b=fs.readFileSync(path.join(root,file));return {name:file,bytes:b.length,sha256:sha(b)};})});
  save('task-binding.json',{task,argumentSha256:sha(Buffer.from(argument(),'utf8')),bootstrap:bootstrap()});
  return {status:'HOST_PREPARED_ONLY',files:3,productStarts:0,uiaSamples:0};
 }
 function audit(){
  const manifest=verifyPins();for(const row of manifest.files)parse(fs.readFileSync(path.join(root,row.name),'utf8'),row.name);
  const probe=fs.readFileSync(path.join(root,'probe.ps1'),'utf8');if(probe.includes('${name}')||!probe.includes('$Root='+q(guestRoot)))fail('P2_NETWORK_CANONICAL_ROOT');parse(bootstrap(),'bootstrap');
  const binding=read('task-binding.json');if(binding.task!==task||binding.argumentSha256!==sha(Buffer.from(argument(),'utf8')))fail('P2_NETWORK_TASK_BINDING');
  return {status:'NETWORK_HOST_AUDIT_PASS',fullPs51Parses:3,actualVmActions:0,productStarts:0,uiaSamples:0};
 }
 function stage(){
  verifyPins();requireBroker();const nonce=randomUUID();save('stage.claim.json',{run,utc:new Date().toISOString(),role:'NETWORK_PREREQUISITE_ONLY',nonce});
  const create="$ErrorActionPreference='Stop';$r="+q(guestRoot)+";if(Test-Path -LiteralPath $r){throw 'P3_VERIFY_NETWORK_ROOT_COLLISION'};$p=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($r));while($p){if($p.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P3_VERIFY_NETWORK_REPARSE'};$p=$p.Parent};$null=New-Item -ItemType Directory -Path $r;$v=[ordered]@{run="+q(run)+";root=$r;nonce="+q(nonce)+";productStarts=0;uiaSamples=0};$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s=[IO.File]::Open((Join-Path $r 'remote-root-proof.json'),[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()}";
  remote(create,'create-root');fetchFile('remote-root-proof.json');const proof=read('remote-root-proof.json');
  if(proof.run!==run||proof.root!==guestRoot||proof.nonce!==nonce||proof.productStarts!==0||proof.uiaSamples!==0)fail('P2_NETWORK_ROOT_PROOF');
  for(const file of ['probe.ps1','context-source.ps1','manifest.json'])stageFile(file);
  save('stage-complete.json',{run,files:3,rootProof:proof,manifestSha256:sha(fs.readFileSync(path.join(root,'manifest.json')))});
  return {status:'NETWORK_FILES_STAGED_NO_PRODUCT',files:3};
 }
 function dispatch(){
  verifyPins();if(!fs.existsSync(path.join(root,'stage-complete.json')))fail('P2_NETWORK_STAGE_REQUIRED');requireBroker();const arg=argument(),binding=read('task-binding.json');
  const staged=read('stage-complete.json');if(staged.run!==run||staged.manifestSha256!==sha(fs.readFileSync(path.join(root,'manifest.json')))||binding.task!==task||binding.argumentSha256!==sha(Buffer.from(arg,'utf8')))fail('P2_NETWORK_TASK_BINDING');
  save('dispatch.claim.json',{run,task,utc:new Date().toISOString(),productStarts:0,uiaSamples:0});
  remote("$ErrorActionPreference='Stop';$n="+q(task)+";if(Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue){throw 'P3_VERIFY_NETWORK_TASK_COLLISION'};$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument "+q(arg)+";$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -Action $a -Principal $p;Start-ScheduledTask -TaskName $n",'start');
  return {status:'NETWORK_READBACK_DISPATCHED',productStarts:0,uiaSamples:0};
 }
 function fetchResult(){
  requireBroker();fetchFile('network-result.json');const r=read('network-result.json');if(r.run!==run||r.productStarts!==0||r.uiaSamples!==0||r.networkChanged!==false)fail('P2_NETWORK_RESULT_BINDING');
  if(r.status==='P3_VERIFY_OFFLINE_CONTEXT_PASS')assertFlatEvidencePins(r.flatEvidenceFiles);
  return {status:r.status,context:r.context&&{identity:r.context.identity,session:r.context.session,elevated:r.context.elevated,psVersion:r.context.psVersion,apartment:r.context.apartment,effectivePolicy:r.context.effectivePolicy,processPolicy:r.context.processPolicy,scopes:r.context.scopes},network:r.network,candidateProcesses:r.candidateProcesses,error:r.error,diagnosticGuestRootExists:r.diagnosticGuestRootExists,outputRootExists:r.outputRootExists,flatEvidenceFiles:Array.isArray(r.flatEvidenceFiles)?r.flatEvidenceFiles.map(({path,bytes,sha256})=>({path,bytes,sha256})):null};
 }
 function cleanup(){
  requireBroker();const result=read('network-result.json'),binding=read('task-binding.json');if(result.run!==run||result.productStarts!==0||result.uiaSamples!==0||binding.task!==task)fail('P2_NETWORK_CLEANUP_BINDING');
  const script=rootTaskCleanupScript(task,binding.argumentSha256,guestRoot)+";$v=[ordered]@{task=$n;remaining=$false;forceUsed=$false;productStarts=0;uiaSamples=0;xmlSha256=$xmlSha};$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s=[IO.File]::Open("+q(guestRoot+'\\cleanup.json')+",[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}";
  text('cleanup.ps1',script);remote(script,'cleanup');fetchFile('cleanup.json');fetchFile('task.xml');const c=read('cleanup.json');
  if(c.task!==task||c.remaining!==false||c.forceUsed!==false||c.productStarts!==0||c.uiaSamples!==0||sha(fs.readFileSync(path.join(root,'task.xml')))!==c.xmlSha256)fail('P2_NETWORK_CLEANUP_FAILED');
  return {status:'NETWORK_TASK_REMOVED',remaining:c.remaining,xmlSha256:c.xmlSha256};
 }
 return Object.freeze({prepare,audit,stage,run:dispatch,fetch:fetchResult,cleanup,bootstrap,probeSource});
}

if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const mode=process.argv[2];if(!['prepare','audit','stage','run','fetch','cleanup'].includes(mode))fail('P2_NETWORK_MODE');
 const tool=createNetworkPrecheck({enableBroker:['stage','run','fetch','cleanup'].includes(mode)});
 console.log(JSON.stringify(tool[mode]()));
}
