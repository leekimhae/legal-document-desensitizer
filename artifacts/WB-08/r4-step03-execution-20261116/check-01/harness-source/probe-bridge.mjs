import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';

const workspace=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const work=path.join(workspace,'.task-work/step03-execution-20261116');
const artifact=path.join(workspace,'artifacts/WB-08/r4-step03-execution-20261116/check-01');
const runner=path.join(artifact,'runner');
const session='C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-step03-20261116';
const broker=path.join(session,'Invoke-GuestConnection.ps1');
const guestRoot='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\step03-execution-20261116';
const source=path.join(workspace,'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation/step03-transfer');
const install='C:\\PaddleCandidate-05\\CaseRedactor-Paddle';
const executable='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const flags='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ';
const sha=b=>createHash('sha256').update(b).digest('hex');
const family=label=>{assert.match(label,/^(baseline|positive|negative)(?:-\d{2})?$/u);return label.split('-')[0];};
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const encode=s=>Buffer.from(s,'utf16le').toString('base64');
const writeNew=(file,value)=>fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n',{flag:'wx'});
fs.mkdirSync(runner,{recursive:true});
let sequence=0;
function rpc(action,payload={},timeout=60){
 const token=randomUUID();
 const result=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds',String(timeout)],{encoding:'utf8',timeout:(timeout+8)*1000,windowsHide:true});
 const raw={action,payload,processStatus:result.status,stdout:result.stdout,stderr:result.stderr,error:result.error?.message};
 writeNew(path.join(runner,`${Date.now()}-${++sequence}-${action}-${token}.json`),raw);
 if(result.status!==0)throw Error('RPC_FAILED '+action+' '+JSON.stringify(raw));
 const parsed=JSON.parse(result.stdout.replace(/^\uFEFF/,''));
 if(!parsed.ok || parsed.data?.exitCode && parsed.data.exitCode!==0)throw Error('RPC_RESPONSE '+action+' '+JSON.stringify(parsed));
 return parsed;
}
function guest(script,wait=true){
 const encoded=encode(script);assert.ok(encoded.length<7000,'COMMAND_TOO_LONG');
 return rpc('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encoded],wait});
}
function outbox(file){const target=path.join(session,'outbox',randomUUID()+'-'+path.basename(file));fs.copyFileSync(file,target,fs.constants.COPYFILE_EXCL);return target;}
function stage(file,target){return rpc('stage-file',{hostPath:outbox(file),guestPath:target});}
function fetch(name,alias=name){const target=path.join(session,'inbox',randomUUID()+'-'+path.win32.basename(name));rpc('fetch-file',{guestPath:guestRoot+'\\'+name,hostPath:target});const dest=path.join(runner,alias);fs.copyFileSync(target,dest,fs.constants.COPYFILE_EXCL);return dest;}
function bootstrap(file,hash){return "$ErrorActionPreference='Stop';$b=[IO.File]::ReadAllBytes("+quote(file)+");$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($a-cne"+quote(hash)+"){throw 'HARNESS_SHA256_DIFFERS'};& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b).TrimStart([char]0xfeff)))";}
function buildFixture(label){
 const kind=family(label);
 const fixture=path.join(runner,label);assert.equal(fs.existsSync(fixture),false,'FIXTURE_EXISTS');fs.mkdirSync(fixture);
 const manifest=JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
 assert.equal(manifest.files.length,21);assert.equal(manifest.kind,'WB08_STEP03_TOOL_DEPENDENCIES');
 for(const row of manifest.files){const bytes=fs.readFileSync(path.join(source,row.name));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);if(row.name!=='invoke-checked-step03.ps1')fs.writeFileSync(path.join(fixture,row.name),bytes,{flag:'wx'});}
 const wrapper=fs.readFileSync(kind==='baseline'?path.join(artifact,'original/invoke-checked-step03.ps1'):path.join(workspace,'tools/wb08/r4-step03/invoke-checked-step03.ps1'));
 fs.writeFileSync(path.join(fixture,'invoke-checked-step03.ps1'),wrapper,{flag:'wx'});
 const wrapperRow=manifest.files.find(r=>r.name==='invoke-checked-step03.ps1');wrapperRow.bytes=wrapper.length;wrapperRow.sha256=sha(wrapper);
 const probe=fs.readFileSync(path.join(work,'execution-probe.ps1'));fs.writeFileSync(path.join(fixture,'execution-probe.ps1'),probe,{flag:'wx'});
 manifest.entrypoints.push('execution-probe.ps1');manifest.files.push({name:'execution-probe.ps1',bytes:probe.length,sha256:sha(probe),dependencies:['round-bindings.ps1'],toolOnly:true});
 manifest.toolOnlyExecutionProbe=true;manifest.round14Started=false;manifest.businessStarted=false;
 writeNew(path.join(fixture,'manifest.json'),manifest);
 if(kind==='negative')fs.unlinkSync(path.join(fixture,'round-bindings.ps1'));
 // Files are copied exactly, including BOM/newlines. Check all copied payload bytes again.
 for(const row of manifest.files){if(kind==='negative'&&row.name==='round-bindings.ps1')continue;const bytes=fs.readFileSync(path.join(fixture,row.name));assert.equal(sha(bytes),row.sha256,row.name);assert.equal(bytes.length,row.bytes,row.name);}
 return fixture;
}
function zip(fixture){
 const archive=fixture+'.zip';assert.equal(fs.existsSync(archive),false);
 const code="Add-Type -AssemblyName System.IO.Compression.FileSystem;[IO.Compression.ZipFile]::CreateFromDirectory("+quote(fixture)+','+quote(archive)+')';
 const r=spawnSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',encode(code)],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return archive;
}
function compareContext(result){
 assert.deepEqual(result.before,result.after,'CONTEXT_CHANGED');
 for(const key of ['environmentBefore','environmentAfter']){const e=result[key];assert.equal(e.productProcesses.length,0);assert.equal(e.round14Directories.length,0);assert.ok(e.networkAdapters.length>0);assert.ok(e.networkAdapters.every(a=>a.status==='Disconnected'));}
 const c=result.before;assert.equal(c.identity,'DESKTOP-NTBK127\\小李');assert.equal(c.elevated,false);assert.equal(c.session,1);assert.equal(c.apartmentState,'STA');assert.equal(c.executablePath.toLowerCase(),executable.toLowerCase());
 assert.match(c.commandLine,/-NoProfile\s+-NonInteractive\s+-STA\s+-WindowStyle\s+Hidden\s+-EncodedCommand\s+/iu);assert.doesNotMatch(c.commandLine,/-ExecutionPolicy|Bypass/iu);
}
async function run(label){
 const kind=family(label);
 const fixture=buildFixture(label),archive=zip(fixture),guestFixture=guestRoot+'\\'+label;
 const {checkedBootstrap}=await import(pathToFileURL(path.join(workspace,'tools/wb08/r4-step03/checked-bootstrap.mjs')));
 const pinned=checkedBootstrap({transferRoot:fixture,toolRoot:guestFixture,install,entryFile:'execution-probe.ps1'});
 writeNew(path.join(runner,'bindings-'+label+'.json'),{label,guestRoot,guestFixture,install,entryFile:'execution-probe.ps1',wrapperSha256:pinned.wrapperSha256,manifestSha256:pinned.manifestSha256,archiveSha256:sha(fs.readFileSync(archive)),expectedFiles:22,payloadFiles:kind==='negative'?21:22,businessStarted:false,round14Started:false,execute:executable,flags,principal:{userId:'DESKTOP-NTBK127\\小李',logonType:'Interactive',runLevel:'Limited'}});
 const harnessSource=fs.readFileSync(path.join(work,'guest-harness.ps1'),'utf8');
 const harness='& {\n'+harnessSource+'\n} -GuestRoot '+quote(guestRoot)+' -Label '+quote(label)+' -BootstrapBase64 '+quote(Buffer.from(pinned.script,'utf8').toString('base64'))+'\n';
 const harnessFile=path.join(runner,'harness-'+label+'.ps1');writeNew(harnessFile,harness);
 const guestHarness=guestRoot+'\\harness-'+label+'.ps1';
 const finalBootstrap=bootstrap(guestHarness,sha(Buffer.from(harness,'utf8')));
 assert.ok(encode(finalBootstrap).length<7000,'SCHEDULED_BOOTSTRAP_TOO_LONG');assert.doesNotMatch(finalBootstrap,/-ExecutionPolicy|Bypass/iu);
 const staging="$ErrorActionPreference='Stop';if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'};if([IO.Directory]::Exists("+quote(guestFixture)+")){throw 'FIXTURE_EXISTS_READ_ONLY'};[void][IO.Directory]::CreateDirectory("+quote(guestRoot)+")";
 guest(staging);
 stage(archive,guestRoot+'\\'+label+'.zip');stage(harnessFile,guestHarness);
 const extract="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.IO.Compression.FileSystem;$z="+quote(guestRoot+'\\'+label+'.zip')+";if((Get-FileHash -LiteralPath $z -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+quote(sha(fs.readFileSync(archive)))+"){throw 'ARCHIVE_SHA256_DIFFERS'};$zip=[IO.Compression.ZipFile]::OpenRead($z);try{foreach($e in $zip.Entries){if($e.FullName-cnotmatch'^[a-z][a-z0-9-]*\\.(ps1|json)$'){throw 'UNSAFE_ZIP_MEMBER'}}}finally{$zip.Dispose()};[IO.Compression.ZipFile]::ExtractToDirectory($z,"+quote(guestFixture)+")";
 guest(extract);
 const taskName='WB08-step03-execution-20261116-'+label;
 const receipt=quote(guestRoot+'\\receipt-'+label+'.json');
 const taskXml=quote(guestRoot+'\\task-'+label+'.xml');
 const launch="$ErrorActionPreference='Stop';$n="+quote(taskName)+";if((Test-Path -LiteralPath "+receipt+")-or(Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue)){throw 'ACTION_EXISTS_READ_ONLY'};$a=New-ScheduledTaskAction -Execute "+quote(executable)+' -Argument '+quote(flags+encode(finalBootstrap))+";$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -Action $a -Principal $p;[IO.File]::WriteAllText("+taskXml+",(Export-ScheduledTask -TaskName $n),[Text.UTF8Encoding]::new($false));Start-ScheduledTask -TaskName $n;$s=[Diagnostics.Stopwatch]::StartNew();while($s.Elapsed.TotalSeconds-lt75){if((Test-Path -LiteralPath "+receipt+")-and(Get-ScheduledTask -TaskName $n).State-ne'Running'){Unregister-ScheduledTask -TaskName $n -Confirm:$false;break};Start-Sleep -Milliseconds 300}";
 // The launch command carries a full encoded bootstrap and may exceed the short command limit.
 const launcherFile=path.join(runner,'launcher-'+label+'.ps1');writeNew(launcherFile,launch);
 const guestLauncher=guestRoot+'\\launcher-'+label+'.ps1';stage(launcherFile,guestLauncher);guest(bootstrap(guestLauncher,sha(Buffer.from(launch,'utf8'))),false);
 const until=Date.now()+110000;let ready=false;
 while(Date.now()<until){try{rpc('file-exists',{guestPath:guestRoot+'\\receipt-'+label+'.json'},15);ready=true;break;}catch{await new Promise(r=>setTimeout(r,1000));}}
 assert.ok(ready,'OBSERVE_SAME_TASK_NO_REPLAY');
 const result=JSON.parse(fs.readFileSync(fetch('receipt-'+label+'.json'),'utf8'));fetch('task-'+label+'.xml');fetch('claim-'+label+'.json');
 compareContext(result);
 if(kind==='baseline'){assert.equal(result.success,false);assert.equal(result.entryReachedExists,false);assert.match(JSON.stringify(result.error),/PSSecurityException|SecurityError|UnauthorizedAccess|禁止运行脚本/iu);assert.match(result.error.message,/verify-dependencies\.ps1/u);}
 if(kind==='positive'){assert.equal(result.success,true,JSON.stringify(result.error));assert.equal(result.entryReachedExists,true);assert.equal(result.entryReceipt.status,'TOOL_ONLY_ENTRY_REACHED');assert.equal(result.output.length,1);assert.equal(result.output[0].businessInvocations,0);fetch(label+'\\entry-reached.json','entry-reached-'+label+'.json');}
 if(kind==='negative'){assert.equal(result.success,false);assert.equal(result.entryReachedExists,false);assert.equal(result.error.message,'WB08 dependencies failed; missing=[round-bindings.ps1]; mismatches=[]; parseErrors=[]');assert.doesNotMatch(JSON.stringify(result.error),/PSSecurityException|SecurityError|UnauthorizedAccess|禁止运行脚本/iu);}
 writeNew(path.join(runner,'assertions-'+label+'.json'),{status:'PASS',label,resultSuccess:result.success,entryReached:result.entryReachedExists,contextUnchanged:true,productProcesses:0,networkDisconnected:true,round14Directories:0,wrapperSha256:pinned.wrapperSha256,manifestSha256:pinned.manifestSha256});
 console.log(JSON.stringify({status:'PASS',label,success:result.success,error:result.error?.message,policy:result.before.effectiveExecutionPolicy,identity:result.before.identity,session:result.before.session}));
}
const [mode]=process.argv.slice(2);
try {
 if(mode==='ping'){console.log(JSON.stringify(rpc('ping',{},30)));}
 else if(mode==='state-read'){
  const token=new Date().toISOString().replaceAll(/[^0-9]/gu,'')+'-'+randomUUID();
  const name='state-read-'+token+'.json';
  const status=JSON.parse(fs.readFileSync(path.join(session,'status.json'),'utf8').replace(/^\uFEFF/,''));
  assert.equal(status.state,'READY','BROKER_NOT_READY');
  const ping=rpc('ping',{},30);assert.equal(ping.data.state,'READY');
  writeNew(path.join(runner,'connection-state-'+token+'.json'),{status,ping,inspectionOnly:true,businessStarted:false,round14Started:false});
  const script="$ErrorActionPreference='Stop';$p=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\*'-or$_.Name-in@('Electron.exe','法律文书脱敏助手.exe','CaseRedactor.exe','MineruHost.exe','SidecarHost.exe')}|ForEach-Object{[pscustomobject]@{pid=$_.ProcessId;name=$_.Name;executablePath=$_.ExecutablePath}});$r=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');machine=$env:COMPUTERNAME;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;inspectionOnly=$true;businessStarted=$false;round14Started=$false;networkAdapters=@(Get-NetAdapter|Sort-Object Name|ForEach-Object{[pscustomobject]@{name=$_.Name;status=$_.Status.ToString()}});productProcesses=$p};$b=[Text.UTF8Encoding]::new($false).GetBytes(($r|ConvertTo-Json -Depth 12));$f=[IO.File]::Open("+quote(guestRoot+'\\'+name)+",[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$f.Write($b,0,$b.Length);$f.Flush($true)}finally{$f.Dispose()}";
  guest(script);const result=JSON.parse(fs.readFileSync(fetch(name),'utf8'));console.log(JSON.stringify(result));
 }
 else if(mode==='fixture-audit'){
  const token=new Date().toISOString().replaceAll(/[^0-9]/gu,'')+'-'+randomUUID();
  const name='fixture-audit-'+token+'.json';
  const script="$ErrorActionPreference='Stop';$rows=@();foreach($label in @('positive','negative')){$root=Join-Path "+quote(guestRoot)+" $label;$manifestPath=Join-Path $root 'manifest.json';$m=[IO.File]::ReadAllText($manifestPath)|ConvertFrom-Json;$files=@(foreach($row in $m.files){$p=Join-Path $root $row.name;$exists=[IO.File]::Exists($p);[pscustomobject]@{name=$row.name;exists=$exists;expectedBytes=$row.bytes;actualBytes=$(if($exists){([IO.FileInfo]$p).Length}else{$null});expectedSha256=$row.sha256;actualSha256=$(if($exists){(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null})}});$wrapper=$files|Where-Object name -ceq 'invoke-checked-step03.ps1';$rows+=[pscustomobject]@{label=$label;declaredFiles=@($m.files).Count;presentDeclared=@($files|Where-Object exists).Count;missingDeclared=@($files|Where-Object{-not$_.exists}|ForEach-Object{$_.name});mismatchedDeclared=@($files|Where-Object{$_.exists-and(($_.expectedSha256-cne$_.actualSha256)-or($_.expectedBytes-ne$_.actualBytes))}|ForEach-Object{$_.name});manifestSha256=(Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant();wrapperSha256=$wrapper.actualSha256;entryReached=[IO.File]::Exists((Join-Path $root 'entry-reached.json'));files=$files}};$result=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');inspectionOnly=$true;businessStarted=$false;round14Started=$false;fixtures=$rows};$b=[Text.UTF8Encoding]::new($false).GetBytes(($result|ConvertTo-Json -Depth 16));$f=[IO.File]::Open("+quote(guestRoot+'\\'+name)+",[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$f.Write($b,0,$b.Length);$f.Flush($true)}finally{$f.Dispose()}";
  guest(script);const result=JSON.parse(fs.readFileSync(fetch(name),'utf8'));
  for(const row of result.fixtures){const bindings=JSON.parse(fs.readFileSync(path.join(runner,'bindings-'+row.label+'.json'),'utf8'));assert.equal(row.wrapperSha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');assert.equal(row.wrapperSha256,bindings.wrapperSha256);assert.equal(row.manifestSha256,bindings.manifestSha256);assert.equal(row.declaredFiles,22);assert.equal(row.presentDeclared,row.label==='positive'?22:21);assert.deepEqual(row.missingDeclared,row.label==='positive'?[]:['round-bindings.ps1']);assert.deepEqual(row.mismatchedDeclared,[]);assert.equal(row.entryReached,row.label==='positive');}
  assert.equal(result.fixtures[0].manifestSha256,result.fixtures[1].manifestSha256,'NEGATIVE_MANIFEST_CHANGED');
  writeNew(path.join(runner,'fixture-audit-assertions.json'),{status:'PASS',source:name,inspectionOnly:true,fixtures:result.fixtures.map(({files,...row})=>row)});console.log(JSON.stringify(result.fixtures.map(({files,...row})=>row)));
 }
 else if(/^(baseline|positive|negative)(?:-\d{2})?$/u.test(mode??'')){await run(mode);}
 else if(mode==='verify'){
  const labels=process.argv.slice(3);assert.equal(labels.length,3);
  const records=labels.map(label=>JSON.parse(fs.readFileSync(path.join(runner,'receipt-'+label+'.json'),'utf8')));
  const policyContext=c=>Object.fromEntries(Object.entries(c).filter(([key])=>!['pid','parentPid','commandLine'].includes(key)));
  for(const r of records){compareContext(r);assert.deepEqual(policyContext(r.before),policyContext(records[0].before),'CROSS_RUN_CONTEXT_CHANGED');}
  const result={status:'PASS',labels,samePolicyAndContext:true,ordinaryIdentity:records[0].before.identity,session:records[0].before.session,effectiveExecutionPolicy:records[0].before.effectiveExecutionPolicy,executionPolicyList:records[0].before.executionPolicyList,processExecutionPolicyPreference:records[0].before.processExecutionPolicyPreference,productProcesses:0,networkDisconnected:true,round14Directories:0,businessStarted:false,round14Started:false};
  writeNew(path.join(runner,'cross-context-assertions.json'),result);console.log(JSON.stringify(result));
 }
 else throw Error('MODE');
} catch(error) {
 const failure=path.join(runner,'host-failure-'+(mode??'unknown')+'-'+randomUUID()+'.json');
 writeNew(failure,{mode,utc:new Date().toISOString(),message:error.message,stack:error.stack,businessStarted:false,round14Started:false});
 throw error;
}
