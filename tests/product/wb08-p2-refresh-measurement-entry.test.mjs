import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-refresh-measurement/probe.ps1');
const frozen=path.resolve('artifacts/WB-08/p2-seventh-20261118/p2-readiness-diag-20261118-07/tools');
const members=['probe.ps1','observation.ps1','recorder.ps1','runner.ps1','provider.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'];
const q=s=>"'"+s.replaceAll("'","''")+"'";
const sha=b=>createHash('sha256').update(b).digest('hex');
function temporary(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-refresh-entry-'));t.after(()=>{const real=fs.realpathSync(dir);assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(real).startsWith('wb08-refresh-entry-'));fs.rmSync(real,{recursive:true,force:true});});return dir;}
function ps(body,payload=null){
 assert.ok(fs.existsSync(source),'P2_REFRESH_ENTRY_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'REFRESH_ENTRY_PARSE'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};$inputText=[Console]::In.ReadToEnd();$payload=$(if($inputText){$inputText|ConvertFrom-Json}else{$null});${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:payload===null?'':JSON.stringify(payload),encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
function inputFixture(t){
 const dir=temporary(t);
 for(const name of members)fs.writeFileSync(path.join(dir,name),['probe.ps1','observation.ps1'].includes(name)?'fixture '+name:fs.readFileSync(path.join(frozen,name)));
 const manifest={schemaVersion:1,kind:'WB08_P2_REFRESH_MEASUREMENT_MANIFEST',run:'p2-refresh-measurement-20261118-01',files:members.map(name=>{const b=fs.readFileSync(path.join(dir,name));return {name,bytes:b.length,sha256:sha(b)};})};
 const bytes=Buffer.from(JSON.stringify(manifest));fs.writeFileSync(path.join(dir,'manifest.json'),bytes);fs.writeFileSync(path.join(dir,'remote-root-proof.json'),'{}');
 return {dir,manifest,hash:sha(bytes)};
}

test('refresh owning source parses on PS5.1 and cannot start products acquire permits query processes or use UIA',()=>{
 const r=ps(`$cmd=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{version=$PSVersionTable.PSVersion.ToString();forbidden=@($cmd|Where-Object{$_-match'^(Start-Process|Stop-Process|Start-P2RecorderRunner|Request-P2RecorderPermit|Invoke-CimMethod|Get-CimInstance|Set-ExecutionPolicy|Register-CimIndicationEvent|Get-WinEvent|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter)$'});force=@($methods|Where-Object{$_-in@('Kill','Terminate','CloseMainWindow','Start')});types=@($cmd|Where-Object{$_-ceq'Add-Type'}).Count;owner=($text-match'ReuseThread'-and$text-match"ApartmentState='STA'")}|ConvertTo-Json -Depth 5`);
 assert.match(r.version,/^5\.1\./u);assert.deepEqual(r.forbidden,[]);assert.deepEqual(r.force,[]);assert.equal(r.types,1);assert.equal(r.owner,true);
});

test('eight ordered pinned members accept only manifest and the fixed transport proof and reject byte drift',t=>{
 const f=inputFixture(t);
 const r=ps(`$first=Read-P2RefreshPinnedInputs ${q(f.dir)} ${q(f.hash)};[IO.File]::AppendAllText(${q(path.join(f.dir,'provider.ps1'))},'drift');$bad=$false;try{$null=Read-P2RefreshPinnedInputs ${q(f.dir)} ${q(f.hash)}}catch{$bad=$true};@{members=$first.sources.Count;bad=$bad}|ConvertTo-Json`);
 assert.deepEqual(r,{members:8,bad:true});
});

test('a rehashed changed native source is rejected against frozen07 pins',t=>{
 const f=inputFixture(t);fs.appendFileSync(path.join(f.dir,'runner.ps1'),'\n# PRIVATE changed source');
 const b=fs.readFileSync(path.join(f.dir,'runner.ps1')),row=f.manifest.files.find(p=>p.name==='runner.ps1');row.bytes=b.length;row.sha256=sha(b);
 const bytes=Buffer.from(JSON.stringify(f.manifest));fs.writeFileSync(path.join(f.dir,'manifest.json'),bytes);
 const r=ps(`$bad=$false;try{$null=Read-P2RefreshPinnedInputs ${q(f.dir)} ${q(sha(bytes))}}catch{$bad=$true};@{bad=$bad}|ConvertTo-Json`);assert.equal(r.bad,true);
});

test('manifest order duplicate labels unexpected files and old run are rejected without writing claims',t=>{
 for(const kind of ['order','duplicate','old-run','extra']){
  const f=inputFixture(t);
  if(kind==='order')f.manifest.files.reverse();else if(kind==='duplicate')f.manifest.files[1]={...f.manifest.files[0]};else if(kind==='old-run')f.manifest.run='p2-metadata-timing-20261118-01';else fs.writeFileSync(path.join(f.dir,'extra.json'),'{}');
  const bytes=Buffer.from(JSON.stringify(f.manifest));fs.writeFileSync(path.join(f.dir,'manifest.json'),bytes);
  const r=ps(`$bad=$false;try{$null=Read-P2RefreshPinnedInputs ${q(f.dir)} ${q(sha(bytes))}}catch{$bad=$true};@{bad=$bad}|ConvertTo-Json`);assert.equal(r.bad,true,kind);assert.equal(fs.existsSync(path.join(f.dir,'measurement.claim.json')),false);
 }
});

test('ordinary context and original Ethernet0 disconnected echo reject drift without source warmup',()=>{
 const r=ps(String.raw`$c=[pscustomobject]@{identity='DESKTOP-NTBK127\小李';session=[int]1;elevated=$false;psVersion='5.1.fixture';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{[pscustomobject]@{scope=$_;policy='Undefined'}});commandFlags=@{noProfile=$true;nonInteractive=$true;sta=$true;hidden=$true;encodedCommand=$true;noBypass=$true}};Assert-P2RefreshContext $c;Assert-P2RefreshNetwork @([pscustomobject]@{name='Ethernet0';status='Disconnected'});$bad=0;foreach($key in @('identity','session','elevated','effectivePolicy','processPolicy')){$copy=$c|ConvertTo-Json -Depth 7|ConvertFrom-Json;if($key-ceq'session'){$copy.$key=2}elseif($key-ceq'elevated'){$copy.$key=$true}else{$copy.$key='bad'};try{Assert-P2RefreshContext $copy}catch{$bad++}};try{Assert-P2RefreshNetwork @([pscustomobject]@{name='Ethernet0';status='Up'})}catch{$bad++};@{bad=$bad}|ConvertTo-Json`);
 assert.equal(r.bad,6);
});

const fakeCycle=String.raw`
$script:events=[Collections.Generic.List[string]]::new();$script:warmupOk=$true;$script:reportThrows=$false;$script:candidate=$false;$script:refreshFails=$false;$script:cleanupOk=$true
function New-P2RefreshMeasurementState {@{}}
function Get-P2RefreshMeasurementReport {param($observation)[pscustomobject]@{schemaVersion=1;frameCount=3;frames=@()}}
function New-P2RecorderState {param($config)@{status='NEW';failure=$null;frameCount=0;stopped=$false;cleanup=@{verified=$false;checked=$false;remaining=@();errors=@()}}}
function New-P2NativeProvider {param($Config,$Dependencies,$ModuleRoot)$script:events.Add('FACTORY');@{MetadataWarmup={$script:events.Add('WARMUP');$script:warmupOk};Pin={throw 'PRIVATE_REAL_PIN'}}}
function Initialize-P2Recorder {param($State,$Provider)$script:events.Add('INITIALIZE');if($script:candidate){$null=&$Provider.Pin @{};throw 'PRIVATE_AFTER_PIN'};$State.status='READY';$State.frameCount=2}
function Get-P2RecorderReport {param($State)$script:events.Add('REPORT');if($script:reportThrows){throw 'PRIVATE_REPORT_ERROR'};[pscustomobject]@{status=$State.status;failure=$State.failure;frameCount=$State.frameCount;stopped=$State.stopped;cleanup=$State.cleanup;private='PRIVATE_REPORT'}}
function Update-P2RecorderRunnerReady {param($State,$Provider)$script:events.Add('REFRESH');$State.frameCount=3;if($script:refreshFails){$State.status='BLOCKED';$State.failure=[pscustomobject]@{code='READINESS_UNPROVEN';stage='SNAPSHOT';pid=$null;errorType=$null;hresult=$null;nativeErrorCode=$null}}}
function Stop-P2Recorder {param($State,$Provider)$script:events.Add('STOP');$State.stopped=$true;if($State.status-ne'BLOCKED'){$State.status='STOPPED'};$State.cleanup=@{verified=$script:cleanupOk;checked=$true;remaining=@();errors=@()}}
function Set-P2RecorderFailure {param($State,$Code,$Stage,$Record)if($null-eq$State.failure){$State.failure=[pscustomobject]@{code=$Code;stage=$Stage;pid=$null;errorType='System.InvalidOperationException';hresult=$null;nativeErrorCode=$null}};$State.status='BLOCKED'}
`;
test('the owned cycle calls only the original warmup initialize startup report refresh and normal stop once',()=>{
 const r=ps(fakeCycle+String.raw`$result=Invoke-P2RefreshCycle 'C:\fixture';@{result=$result;events=@($script:events.ToArray())}|ConvertTo-Json -Depth 15`);
 assert.deepEqual(r.events,['FACTORY','WARMUP','INITIALIZE','REPORT','REFRESH','STOP']);assert.equal(r.result.startup.status,'READY');assert.equal(r.result.startup.frameCount,2);assert.equal(r.result.refreshed.frameCount,3);assert.equal(r.result.stopped.cleanup.verified,true);assert.equal(r.result.status,'OBSERVED');assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:|"handle"\s*:/iu);
});
for(const mode of ['warmup','report','candidate','refresh','cleanup'])test('owned cycle blocks safely and still stops on '+mode,()=>{
 const setup={warmup:'$script:warmupOk=$false;',report:'$script:reportThrows=$true;',candidate:'$script:candidate=$true;',refresh:'$script:refreshFails=$true;',cleanup:'$script:cleanupOk=$false;'}[mode];
 const r=ps(fakeCycle+setup+String.raw`$result=Invoke-P2RefreshCycle 'C:\fixture';@{result=$result;events=@($script:events.ToArray())}|ConvertTo-Json -Depth 15`);
 assert.equal(r.events.filter(v=>v==='STOP').length,1);assert.equal(r.result.status,mode==='cleanup'?'CLEANUP_ERROR':'BLOCKED');
 if(mode==='warmup')assert.deepEqual(r.events,['FACTORY','WARMUP','STOP']);if(['report','candidate'].includes(mode))assert.equal(r.events.includes('REFRESH'),false);
 assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:/iu);
});

const fakeOwner=String.raw`
function New-P2RefreshMeasurementState {$script:events=[Collections.Generic.List[string]]::new();$script:warmupOk=$true;$script:reportThrows=$false;$script:candidate=$false;$script:refreshFails=$false;$script:cleanupOk=$true;@{}}
function Get-P2RefreshMeasurementReport {param($observation)[pscustomobject]@{schemaVersion=1;frameCount=3;frames=@();events=@($script:events.ToArray());apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString()}}
function New-P2RefreshMeasurementRecorderSource {param($Source)$Source}
$sources=@{}
foreach($part in @(@('recorder.ps1',@('New-P2RecorderState','Initialize-P2Recorder','Get-P2RecorderReport','Stop-P2Recorder','Set-P2RecorderFailure')),@('provider.ps1',@('New-P2NativeProvider')),@('runner.ps1',@('Update-P2RecorderRunnerReady')),@('observation.ps1',@('New-P2RefreshMeasurementState','Get-P2RefreshMeasurementReport','New-P2RefreshMeasurementRecorderSource')))){$sources[$part[0]]=@(foreach($name in $part[1]){'function '+$name+' {'+(Get-Command $name -CommandType Function).Definition+'}'})-join[Environment]::NewLine}
$sources['query-pin.cs']='public sealed class P2RefreshOwnerFakeA {}';$sources['process-snapshot.cs']='public sealed class P2RefreshOwnerFakeB {}';$sources['window-metadata.cs']='public sealed class P2RefreshOwnerFakeC {}'
`;
test('an actual independent STA ReuseThread owner uses only Fake definitions and normally closes its pipeline and runspace',()=>{
 const r=ps(fakeCycle+fakeOwner+String.raw`Invoke-P2RefreshOwnerRunspace $sources 'C:\fixture'|ConvertTo-Json -Depth 15`);
 assert.equal(r.owner.apartment,'STA');assert.equal(r.owner.threadOptions,'ReuseThread');assert.equal(r.owner.completed,true,JSON.stringify(r));assert.equal(r.cycle.status,'OBSERVED',JSON.stringify(r));assert.equal(r.cycle.observation.apartment,'STA');assert.deepEqual(r.cycle.observation.events,['FACTORY','WARMUP','INITIALIZE','REPORT','REFRESH','STOP']);assert.equal(r.cleanup.verified,true);assert.equal(r.cleanup.pipelineDisposed,true);assert.equal(r.cleanup.runspaceClosed,true);assert.equal(r.cleanup.runspaceDisposed,true);assert.equal(r.error,null);
});

test('startup safety projection happens after the original refresh and Stop rather than inside their measured gap',()=>{
 const r=ps(fakeCycle+String.raw`function Get-P2RecorderReport {param($State)$script:events.Add('REPORT');$report=[pscustomobject]@{failure=$null;frameCount=2;stopped=$false;cleanup=$State.cleanup};$report|Add-Member ScriptProperty status {$script:events.Add('PROJECT');'READY'};$report};$result=Invoke-P2RefreshCycle 'C:\fixture';@{status=$result.status;events=@($script:events.ToArray())}|ConvertTo-Json`);
 assert.equal(r.status,'OBSERVED');assert.ok(r.events.indexOf('PROJECT')>r.events.indexOf('STOP'),JSON.stringify(r));
});

test('unverified original Stop keeps private owner recovery and cannot become verified merely by disposing a runspace',()=>{
 const r=ps(fakeCycle+fakeOwner+String.raw`$sources['observation.ps1']=$sources['observation.ps1'].Replace('$script:cleanupOk=$true','$script:cleanupOk=$false');$result=Invoke-P2RefreshOwnerRunspace $sources 'C:\fixture';$safe=$result|ConvertTo-Json -Depth 15;foreach($entry in @($script:P2RefreshRecovery)){if($null-ne$entry.pipeline){$entry.pipeline.Dispose()};if($null-ne$entry.runspace){$entry.runspace.Close();$entry.runspace.Dispose()}};$safe`);
 assert.equal(r.cycle.status,'CLEANUP_ERROR');assert.equal(r.cleanup.recorderVerified,false);assert.equal(r.cleanup.verified,false);assert.equal(r.cleanup.runspaceDisposed,false);assert.equal(r.owner.recoveryRetained,true);
});

test('one create-new claim and result permit exactly one owned measurement and preserve the successful ordinary context',t=>{
 const dir=temporary(t);
 const r=ps(fakeCycle+fakeOwner+`$operations=@{Observe=(Get-Command Invoke-P2RefreshOwnerRunspace -CommandType Function).ScriptBlock;Sources=$sources;Context=[pscustomobject]@{identity='fixture';session=1};Network=@([pscustomobject]@{name='Ethernet0';status='Disconnected'})};$result=Invoke-P2RefreshOwnedSequence ${q(dir)} $operations;$bytes=[IO.File]::ReadAllBytes(${q(path.join(dir,'measurement.claim.json'))});$rejected=$false;try{$null=Invoke-P2RefreshOwnedSequence ${q(dir)} $operations}catch{$rejected=$true};@{result=$result;rejected=$rejected;unchanged=([Convert]::ToBase64String($bytes)-ceq[Convert]::ToBase64String([IO.File]::ReadAllBytes(${q(path.join(dir,'measurement.claim.json'))})));files=@([IO.Directory]::GetFiles(${q(dir)})|ForEach-Object{[IO.Path]::GetFileName($_)})}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.status,'OBSERVED',JSON.stringify(r));assert.equal(r.result.measurements,1);assert.equal(r.result.maxMeasurements,1);assert.equal(r.result.branch,'NO_QUEUE_PERIODIC_TAIL');assert.equal(r.result.original07Branch,'UNKNOWN');assert.equal(r.result.context.identity,'fixture');assert.deepEqual(r.result.network,[{name:'Ethernet0',status:'Disconnected'}]);assert.equal(r.result.productStarts,0);assert.equal(r.result.uiaSamples,0);assert.equal(r.result.permits,0);assert.equal(r.result.cleanup.verified,true);assert.equal(r.rejected,true);assert.equal(r.unchanged,true);assert.deepEqual(r.files.sort(),['measurement.claim.json','result.json']);assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:|"handle"\s*:/iu);
});

test('the frozen original provider and recorder run all three observed frames inside the real owner against only Fake native sources',()=>{
 const fixture=fs.readFileSync(path.resolve('tests/product/wb08-p2-recorder-metadata-warmup-native.test.mjs'),'utf8');
 const between=(start,end)=>{const at=fixture.indexOf(start);assert.ok(at>=0);const to=fixture.indexOf(end,at+start.length);assert.ok(to>=0);return fixture.slice(at+start.length,to);};
 const nativeFake=between('const fake=String.raw`','`;');
 let setup=between('const setup=String.raw`','`;').replace("$global:PSModuleAutoLoadingPreference='None'",'').replace(" $requested=[int]$Matches[1];"," [P2WarmupDefaultControl]::SelfPid=[int]$PID;$requested=[int]$Matches[1];").replace("Domain='fixture';User='user'","Domain='DESKTOP-NTBK127';User='小李'");
 assert.ok(setup.includes('[P2WarmupDefaultControl]::SelfPid=[int]$PID;'));
 const sources=Object.fromEntries(['recorder.ps1','runner.ps1','provider.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'].map(name=>[name,fs.readFileSync(path.join(frozen,name),'utf8')]));
 sources['provider.ps1']=sources['provider.ps1'].replace('$watch=[Diagnostics.Stopwatch]::StartNew()','$watch=[P2WarmupDefaultClock]::new()')+'\n'+setup;
 for(const [name,type] of [['query-pin.cs','NativeQueryApi'],['process-snapshot.cs','NativeProcessSnapshotApi'],['window-metadata.cs','NativeWindowMetadataApi']])sources[name]=sources[name].replaceAll(type,'UnusedProduction'+type);
 sources['window-metadata.cs']+='\n'+nativeFake;sources['observation.ps1']=fs.readFileSync(path.resolve('tools/wb08/p2-refresh-measurement/observation.ps1'),'utf8');
 const r=ps(String.raw`$map=@{};foreach($property in $payload.PSObject.Properties){$map[$property.Name]=$property.Value};$result=Invoke-P2RefreshOwnerRunspace $map 'C:\fixture';@{result=$result;query=[P2WarmupDefaultControl]::QueryCalls;owner=[P2WarmupDefaultControl]::OwnerCalls;window=[P2WarmupDefaultControl]::WindowCalls;probe=[P2WarmupDefaultControl]::Opened;closed=[P2WarmupDefaultControl]::Closed;snapshots=[P2WarmupDefaultControl]::SnapshotCreated;snapClosed=[P2WarmupDefaultControl]::SnapshotClosed;remaining=[P2WarmupDefaultControl]::QueryRemaining;doubleClose=[P2WarmupDefaultControl]::DuplicateClose}|ConvertTo-Json -Depth 22`,sources);
 assert.equal(r.result.owner.completed,true,JSON.stringify(r));assert.equal(r.result.cycle.status,'OBSERVED',JSON.stringify(r));assert.equal(r.result.cleanup.verified,true);assert.deepEqual([r.query,r.owner,r.window],[1,1,1]);assert.equal(r.probe,1);assert.equal(r.closed,1);assert.equal(r.snapshots,3);assert.equal(r.snapClosed,3);assert.equal(r.remaining,0);assert.equal(r.doubleClose,0);
 assert.equal(r.result.cycle.observation.frameCount,3);assert.equal(r.result.cycle.observation.frames.length,3);assert.deepEqual(r.result.cycle.calls,{warmup:1,initialize:1,startupReport:1,refresh:1,stop:1});assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:|"handle"\s*:/iu);
});
