import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-baseline-measurement/probe.ps1');
const frozen=path.resolve('artifacts/WB-08/p2-eighth-20261118/p2-readiness-diag-20261118-08/tools');
const members=['probe.ps1','baseline-observation.ps1','observation.ps1','recorder.ps1','provider.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'];
const q=s=>"'"+s.replaceAll("'","''")+"'";
const sha=b=>createHash('sha256').update(b).digest('hex');
function temporary(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-baseline-entry-'));t.after(()=>{const real=fs.realpathSync(dir);assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(real).startsWith('wb08-baseline-entry-'));fs.rmSync(real,{recursive:true,force:true});});return dir;}
function ps(body,payload=null){
 assert.ok(fs.existsSync(source),'P2_BASELINE_ENTRY_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'REFRESH_ENTRY_PARSE'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};$inputText=[Console]::In.ReadToEnd();$payload=$(if($inputText){$inputText|ConvertFrom-Json}else{$null});${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:payload===null?'':JSON.stringify(payload),encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
function inputFixture(t){
 const dir=temporary(t);
 for(const name of members)fs.writeFileSync(path.join(dir,name),['probe.ps1','baseline-observation.ps1'].includes(name)?'fixture '+name:fs.readFileSync(name==='observation.ps1'?path.resolve('artifacts/WB-08/p2-refresh-measurement-20261118-01/tools/observation.ps1'):path.join(frozen,name)));
 const manifest={schemaVersion:1,kind:'WB08_P2_BASELINE_MEASUREMENT_MANIFEST',run:'p2-baseline-measurement-20261118-01',files:members.map(name=>{const b=fs.readFileSync(path.join(dir,name));return {name,bytes:b.length,sha256:sha(b)};})};
 const bytes=Buffer.from(JSON.stringify(manifest));fs.writeFileSync(path.join(dir,'manifest.json'),bytes);fs.writeFileSync(path.join(dir,'remote-root-proof.json'),'{}');
 return {dir,manifest,hash:sha(bytes)};
}

test('baseline owning source parses on PS5.1 and cannot start products acquire permits query processes or use UIA',()=>{
 const r=ps(`$cmd=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{version=$PSVersionTable.PSVersion.ToString();forbidden=@($cmd|Where-Object{$_-match'^(Start-Process|Stop-Process|Start-P2RecorderRunner|Request-P2RecorderPermit|Get-P2RecorderReport|Update-P2RecorderRunnerReady|Invoke-CimMethod|Get-CimInstance|Set-ExecutionPolicy|Register-CimIndicationEvent|Get-WinEvent|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter)$'});force=@($methods|Where-Object{$_-in@('Kill','Terminate','CloseMainWindow','Start')});types=@($cmd|Where-Object{$_-ceq'Add-Type'}).Count;owner=($text-match'ReuseThread'-and$text-match"ApartmentState='STA'")}|ConvertTo-Json -Depth 5`);
 assert.match(r.version,/^5\.1\./u);assert.deepEqual(r.forbidden,[]);assert.deepEqual(r.force,[]);assert.equal(r.types,1);assert.equal(r.owner,true);
});

test('eight ordered pinned members accept only manifest and the fixed transport proof and reject byte drift',t=>{
 const f=inputFixture(t);
 const r=ps(`$first=Read-P2BaselinePinnedInputs ${q(f.dir)} ${q(f.hash)};[IO.File]::AppendAllText(${q(path.join(f.dir,'provider.ps1'))},'drift');$bad=$false;try{$null=Read-P2BaselinePinnedInputs ${q(f.dir)} ${q(f.hash)}}catch{$bad=$true};@{members=$first.sources.Count;bad=$bad}|ConvertTo-Json`);
 assert.deepEqual(r,{members:8,bad:true});
});

test('a rehashed changed native source is rejected against frozen08 pins',t=>{
 const f=inputFixture(t);fs.appendFileSync(path.join(f.dir,'provider.ps1'),'\n# PRIVATE changed source');
 const b=fs.readFileSync(path.join(f.dir,'provider.ps1')),row=f.manifest.files.find(p=>p.name==='provider.ps1');row.bytes=b.length;row.sha256=sha(b);
 const bytes=Buffer.from(JSON.stringify(f.manifest));fs.writeFileSync(path.join(f.dir,'manifest.json'),bytes);
 const r=ps(`$bad=$false;try{$null=Read-P2BaselinePinnedInputs ${q(f.dir)} ${q(sha(bytes))}}catch{$bad=$true};@{bad=$bad}|ConvertTo-Json`);assert.equal(r.bad,true);
});

test('manifest order duplicate labels unexpected files and old run are rejected without writing claims',t=>{
 for(const kind of ['order','duplicate','old-run','extra']){
  const f=inputFixture(t);
  if(kind==='order')f.manifest.files.reverse();else if(kind==='duplicate')f.manifest.files[1]={...f.manifest.files[0]};else if(kind==='old-run')f.manifest.run='p2-metadata-timing-20261118-01';else fs.writeFileSync(path.join(f.dir,'extra.json'),'{}');
  const bytes=Buffer.from(JSON.stringify(f.manifest));fs.writeFileSync(path.join(f.dir,'manifest.json'),bytes);
  const r=ps(`$bad=$false;try{$null=Read-P2BaselinePinnedInputs ${q(f.dir)} ${q(sha(bytes))}}catch{$bad=$true};@{bad=$bad}|ConvertTo-Json`);assert.equal(r.bad,true,kind);assert.equal(fs.existsSync(path.join(f.dir,'measurement.claim.json')),false);
 }
});

test('ordinary context and original Ethernet0 disconnected echo reject drift without source warmup',()=>{
 const r=ps(String.raw`$c=[pscustomobject]@{identity='DESKTOP-NTBK127\小李';session=[int]1;elevated=$false;psVersion='5.1.fixture';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{[pscustomobject]@{scope=$_;policy='Undefined'}});commandFlags=@{noProfile=$true;nonInteractive=$true;sta=$true;hidden=$true;encodedCommand=$true;noBypass=$true}};Assert-P2BaselineContext $c;Assert-P2BaselineNetwork @([pscustomobject]@{name='Ethernet0';status='Disconnected'});$bad=0;foreach($key in @('identity','session','elevated','effectivePolicy','processPolicy')){$copy=$c|ConvertTo-Json -Depth 7|ConvertFrom-Json;if($key-ceq'session'){$copy.$key=2}elseif($key-ceq'elevated'){$copy.$key=$true}else{$copy.$key='bad'};try{Assert-P2BaselineContext $copy}catch{$bad++}};try{Assert-P2BaselineNetwork @([pscustomobject]@{name='Ethernet0';status='Up'})}catch{$bad++};@{bad=$bad}|ConvertTo-Json`);
 assert.equal(r.bad,6);
});

const fakeCycle=String.raw`
$script:events=[Collections.Generic.List[string]]::new();$script:warmupOk=$true;$script:initializeFails=$false;$script:cleanupOk=$true
function New-P2BaselineObservationState {@{}}
function Get-P2BaselineObservationReport {param($observation)[pscustomobject]@{schemaVersion=1;firstRowAudit=@{started=$true;passed=$true;validatedRows=1;totalRows=1};secondEntry=@{entered=$true;snapshotEntered=$true};firstFailureCode=$null}}
function New-P2RecorderState {param($config)@{status='NEW';failure=$null;frameCount=0;readyMs=$null;stopped=$false;cleanup=@{verified=$false;checked=$false;remaining=@();errors=@()}}}
function New-P2NativeProvider {param($Config,$Dependencies,$ModuleRoot)$script:events.Add('FACTORY');@{MetadataWarmup={$script:events.Add('WARMUP');$script:warmupOk};Pin={throw 'PRIVATE_REAL_PIN'}}}
function Initialize-P2Recorder {param($State,$Provider)$script:events.Add('INITIALIZE');if($script:initializeFails){$State.status='BLOCKED';$State.failure=@{code='READINESS_UNPROVEN';stage='SNAPSHOT';pid=$null;errorType=$null;hresult=$null;nativeErrorCode=$null};$State.frameCount=1;return};$State.status='READY';$State.frameCount=2;$State.readyMs=[long]10}
function Get-P2RecorderReport {throw 'PRIVATE_FORBIDDEN_REPORT'}
function Update-P2RecorderRunnerReady {throw 'PRIVATE_FORBIDDEN_REFRESH'}
function Stop-P2Recorder {param($State,$Provider)$script:events.Add('STOP');$State.stopped=$true;if($State.status-ne'BLOCKED'){$State.status='STOPPED'};$State.cleanup=@{verified=$script:cleanupOk;checked=$true;remaining=@();errors=@()}}
function Set-P2RecorderFailure {param($State,$Code,$Stage,$Record)if($null-eq$State.failure){$State.failure=@{code=$Code;stage=$Stage;pid=$null;errorType='System.InvalidOperationException';hresult=$null;nativeErrorCode=$null}};$State.status='BLOCKED'}
`;
test('owned dual baseline cycle performs warmup initialize and normal Stop once with no report or refresh',()=>{
 const r=ps(fakeCycle+String.raw`$result=Invoke-P2BaselineCycle 'C:\fixture';@{result=$result;events=@($script:events.ToArray())}|ConvertTo-Json -Depth 15`);
 assert.deepEqual(r.events,['FACTORY','WARMUP','INITIALIZE','STOP']);assert.equal(r.result.status,'OBSERVED');assert.equal(r.result.initialized.status,'READY');assert.equal(r.result.initialized.frameCount,2);assert.equal(r.result.stopped.cleanup.verified,true);assert.deepEqual(r.result.calls,{warmup:1,initialize:1,stop:1});assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:|"handle"\s*:/iu);
});
test('warmup initialization and cleanup failures keep first failure and block the narrowed cycle without extra calls',()=>{
 for(const mode of ['warmup','initialize','cleanup']){
  const setup={warmup:'$script:warmupOk=$false;',initialize:'$script:initializeFails=$true;',cleanup:'$script:cleanupOk=$false;'}[mode];
  const r=ps(fakeCycle+setup+String.raw`$result=Invoke-P2BaselineCycle 'C:\fixture';@{result=$result;events=@($script:events.ToArray())}|ConvertTo-Json -Depth 15`);
  assert.equal(r.events.filter(v=>v==='STOP').length,1);assert.equal(r.result.status,mode==='cleanup'?'CLEANUP_ERROR':'BLOCKED');if(mode==='warmup')assert.deepEqual(r.events,['FACTORY','WARMUP','STOP']);if(mode==='initialize')assert.equal(r.result.stopped.failure.code,'READINESS_UNPROVEN');if(mode==='cleanup')assert.equal(r.result.recoveryRetained,true);assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:/iu);
 }
});


test('the frozen original provider and recorder run only the two original baselines inside the real owner against only Fake native sources',()=>{
 const fixture=fs.readFileSync(path.resolve('tests/product/wb08-p2-recorder-metadata-warmup-native.test.mjs'),'utf8');
 const between=(start,end)=>{const at=fixture.indexOf(start);assert.ok(at>=0);const to=fixture.indexOf(end,at+start.length);assert.ok(to>=0);return fixture.slice(at+start.length,to);};
 const nativeFake=between('const fake=String.raw`','`;');
 let setup=between('const setup=String.raw`','`;').replace("$global:PSModuleAutoLoadingPreference='None'",'').replace(" $requested=[int]$Matches[1];"," [P2WarmupDefaultControl]::SelfPid=[int]$PID;$requested=[int]$Matches[1];").replace("Domain='fixture';User='user'","Domain='DESKTOP-NTBK127';User='小李'");
 assert.ok(setup.includes('[P2WarmupDefaultControl]::SelfPid=[int]$PID;'));
 const sources=Object.fromEntries(['recorder.ps1','provider.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'].map(name=>[name,fs.readFileSync(path.join(frozen,name),'utf8')]));
 sources['provider.ps1']=sources['provider.ps1'].replace('$watch=[Diagnostics.Stopwatch]::StartNew()','$watch=[P2WarmupDefaultClock]::new()')+'\n'+setup;
 for(const [name,type] of [['query-pin.cs','NativeQueryApi'],['process-snapshot.cs','NativeProcessSnapshotApi'],['window-metadata.cs','NativeWindowMetadataApi']])sources[name]=sources[name].replaceAll(type,'UnusedProduction'+type);
 sources['window-metadata.cs']+='\n'+nativeFake;sources['observation.ps1']=fs.readFileSync(path.resolve('artifacts/WB-08/p2-refresh-measurement-20261118-01/tools/observation.ps1'),'utf8');sources['baseline-observation.ps1']=fs.readFileSync(path.resolve('tools/wb08/p2-baseline-measurement/baseline-observation.ps1'),'utf8');
 const r=ps(String.raw`$map=@{};foreach($property in $payload.PSObject.Properties){$map[$property.Name]=$property.Value};$result=Invoke-P2BaselineOwnerRunspace $map 'C:\fixture';@{result=$result;query=[P2WarmupDefaultControl]::QueryCalls;owner=[P2WarmupDefaultControl]::OwnerCalls;window=[P2WarmupDefaultControl]::WindowCalls;probe=[P2WarmupDefaultControl]::Opened;closed=[P2WarmupDefaultControl]::Closed;snapshots=[P2WarmupDefaultControl]::SnapshotCreated;snapClosed=[P2WarmupDefaultControl]::SnapshotClosed;remaining=[P2WarmupDefaultControl]::QueryRemaining;doubleClose=[P2WarmupDefaultControl]::DuplicateClose}|ConvertTo-Json -Depth 22`,sources);
 assert.equal(r.result.owner.completed,true,JSON.stringify(r));assert.equal(r.result.cycle.status,'OBSERVED',JSON.stringify(r));assert.equal(r.result.cleanup.verified,true);assert.deepEqual([r.query,r.owner,r.window],[1,1,1]);assert.equal(r.probe,1);assert.equal(r.closed,1);assert.equal(r.snapshots,2);assert.equal(r.snapClosed,2);assert.equal(r.remaining,0);assert.equal(r.doubleClose,0);
 assert.equal(r.result.cycle.observation.firstRowAudit.started,true);assert.equal(r.result.cycle.observation.firstRowAudit.passed,true);assert.equal(r.result.cycle.observation.firstRowAudit.validatedRows,1);assert.equal(r.result.cycle.observation.secondEntry.entered,true);assert.equal(r.result.cycle.observation.secondEntry.snapshotEntered,true);assert.deepEqual(r.result.cycle.calls,{warmup:1,initialize:1,stop:1});assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|commandLine|"Value"\s*:|"handle"\s*:/iu);
});
