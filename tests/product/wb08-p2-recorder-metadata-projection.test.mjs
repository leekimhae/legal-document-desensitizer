import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const fixtureSource=fs.readFileSync('tests/product/wb08-p2-recorder-provider.test.mjs','utf8');
const fakeText=fixtureSource.match(/const fake=`([\s\S]*?)`;/u)?.[1];assert.ok(fakeText);
const fake=Function('return `'+fakeText+'`;')()+`
public sealed class ProjectionWindowFake : Wb08.P2Recorder.IWindowMetadataApi {
 public int Calls;public bool Fail;public long[] Handles(){Calls++;if(Fail)throw new System.InvalidOperationException("PRIVATE_WINDOW_MESSAGE");return new long[0];}
 public int OwnerPid(long h){throw new System.Exception("PRIVATE_OWNER_CALL");}public bool Visible(long h){throw new System.Exception("PRIVATE_VISIBLE_CALL");}public string ClassName(long h){throw new System.Exception("PRIVATE_CLASS_CALL");}
}
public sealed class ProjectionPoisonException : System.InvalidOperationException {
 public int MessageReads,DataReads;private readonly System.Collections.IDictionary note=new System.Collections.Hashtable();
 public ProjectionPoisonException(){note["P2.metadataSubstage"]="SOURCE_OWNER";note["P2.reasonCode"]="P2_PROVIDER_OWNER_UNAVAILABLE";note["P2.fieldCode"]="OWNER_STATUS";note["P2.observedClrType"]="System.UInt32";note["P2.cachedPinStartedUtc"]="2026-11-17T00:00:00.0000000Z";}
 public override string Message{get{MessageReads++;return "PRIVATE_MESSAGE_GETTER";}}
 public override System.Collections.IDictionary Data{get{DataReads++;return note;}}
}`;
const q=s=>"'"+s.replaceAll("'","''")+"'";
function run(mode,tail=''){
 const setup=String.raw`
$mode=MODE;$query=[ProviderQueryFake]::new();$snapshot=[ProviderSnapshotFake]::new();$window=[ProjectionWindowFake]::new()
$t0=[DateTime]::Parse('2026-11-17T00:00:00Z').ToUniversalTime();$track=@{ms=[long]100;clocks=0;query=0;owner=0;privateReads=0;phase=0;reads=0};$sharedFault=[InvalidOperationException]::new('PRIVATE_REUSED_FAILURE')
$native=[pscustomobject]@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;CreationDate=$t0;SessionId=[uint32]1;ExecutablePath='C:\fixture\runtime\electron\electron.exe';CommandLine='"C:\fixture\runtime\electron\electron.exe" "C:\fixture\tools\portable-start.mjs"'}
foreach($key in @('Title','Value','MainWindowTitle')){$native|Add-Member ScriptProperty $key {$track.privateReads++;throw 'PRIVATE_GETTER'}}
$nativeDeps=@{Query={param($id,$properties)$track.query++;if($mode-ceq'query-zero'){return};if($mode-ceq'query-throw'){throw [InvalidOperationException]::new('PRIVATE_QUERY_MESSAGE')};if($mode-ceq'reuse'-and$track.reads-gt1){throw $sharedFault};,$native}.GetNewClosure();Owner={param($c)$track.owner++;if($mode-ceq'reuse'){throw $sharedFault};$owner=[pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'};if($mode-ceq'owner'){$owner.ReturnValue=[uint32]5;$owner.PSObject.Properties.Remove('Domain');$owner|Add-Member ScriptProperty Domain {$track.privateReads++;throw 'PRIVATE_OWNER_GETTER'}};$owner}.GetNewClosure();WindowApi=$window}
if($mode-ceq'type'){$native.ProcessId='PRIVATE_INVALID_PID'}
if($mode-ceq'birth'){$native.CreationDate=$t0.AddSeconds(1)}
if($mode-ceq'row'){$native.ParentProcessId=[uint32]91}
if($mode-ceq'role'){$native.CommandLine='PRIVATE_ARGUMENT_TEXT'}
if($mode-ceq'window'){$window.Fail=$true}
$readNative=(Get-Command Read-P2NativeMetadata).ScriptBlock
$projection=@{TypeOf=(Get-Command Get-P2MetadataClrType).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure).ScriptBlock;Store=@{}}
$deps=@{QueryApi=$query;SnapshotApi=$snapshot;CurrentPid=[int]71;Clock={$track.clocks++;$track.ms}.GetNewClosure();UtcNow={$t0.AddMilliseconds($track.ms)}.GetNewClosure();ReadMetadata={param($id)$track.reads++;& $readNative $id $nativeDeps $projection}.GetNewClosure();MetadataProjection=$projection}
$config=@{install='C:\fixture';account='fixture\user';session=1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
$p=New-P2NativeProvider $config $deps
$p.Snapshot={ $rows=@([pscustomobject]@{pid=[int]4;parentPid=[int]0;name='System'});if($track.phase){$rows+=@([pscustomobject]@{pid=[int]90;parentPid=[int]80;name='cmd.exe'},[pscustomobject]@{pid=[int]71;parentPid=[int]90;name='electron.exe'})};[pscustomobject]@{complete=$true;rows=$rows;error=$null;errors=@()} }.GetNewClosure()
$state=New-P2RecorderState $config;Initialize-P2Recorder $state $p
if($state.status-cne'READY'){throw 'PROJECTION_FIXTURE_READY'}
$readyClocks=$track.clocks
$permit=Request-P2RecorderPermit $state $p $state.generation;$query.ActualPid=90;$launcherPin=& $p.Pin ([pscustomobject]@{pid=[int]90})
$launcher=[pscustomobject]@{mainPid=[int]90;startedUtc=$launcherPin.StartedUtc;parentPid=[int]80;account='fixture\user';session=[int]1;exe=(Join-Path $env:SystemRoot 'System32\cmd.exe');role='CMD';argumentKind='START_PORTABLE';handle=[long]0;visible=$false}
Set-P2RecorderLauncher $state $permit $launcher $launcherPin;$query.ActualPid=71
if($state.status-cne'CAPTURING'){throw 'PROJECTION_FIXTURE_LAUNCHER'}
if($mode-in@('slow','node')){$p.Metadata={param($pin,$row)if($mode-ceq'slow'){$track.ms+=101};[pscustomobject]@{mainPid=$(if($mode-ceq'node'){'PRIVATE_NODE_PID'}else{[int]71});startedUtc=$t0.ToString('o');parentPid=[int]90;account='fixture\user';session=[int]1;exe='C:\fixture\runtime\electron\electron.exe';role='BOOTSTRAP';argumentKind='PORTABLE_START';handle=[long]0;visible=$false}}.GetNewClosure()}
$track.phase=1;Invoke-P2RecorderTick $state $p
$first=Get-P2RecorderReport $state
if($mode-ceq'node'){$query.CloseOk=$false;Stop-P2Recorder $state $p;$failedCleanup=Get-P2RecorderReport $state;$query.CloseOk=$true}
Stop-P2Recorder $state $p
$report=Get-P2RecorderReport $state
TAIL
@{report=$report;first=$first;failedCleanup=$failedCleanup;extra=$extra;queryCalls=$track.query;ownerCalls=$track.owner;windowCalls=$window.Calls;readyClocks=$readyClocks;clocks=$track.clocks;closes=$query.Closes;privateReads=$track.privateReads}|ConvertTo-Json -Depth 16
`.replace('MODE',q(mode)).replace('TAIL',tail);
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$src=(@(${['query-pin.cs','process-snapshot.cs','window-metadata.cs'].map(f=>q(path.join(dir,f))).join(',')})|ForEach-Object{[IO.File]::ReadAllText($_)})-join[Environment]::NewLine;$imports=([regex]::Matches($src,'(?m)^using [^;]+;')|ForEach-Object{$_.Value}|Select-Object -Unique)-join[Environment]::NewLine;Add-Type -TypeDefinition ($imports+[Environment]::NewLine+[regex]::Replace($src,'(?m)^using [^;]+;','')+${q(fake)});foreach($file in @('recorder.ps1','provider.ps1')){. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path ${q(dir)} $file))))};${setup}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:25000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);const out=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_|CommandLine|MainWindowTitle|"Value"|InnerException|P2\.metadata/iu);
 assert.equal(out.privateReads,0);assert.equal(out.report.status,'BLOCKED');assert.equal(out.report.guiCandidate,null);assert.equal(out.report.cleanup.verified,true);assert.deepEqual(out.report.cleanup.remaining,[]);return out;
}
function projection(r,substage,reason,field,type){
 const f=r.report.failure;assert.equal(f.metadataSubstage,substage);assert.equal(f.reasonCode,reason);assert.equal(f.fieldCode,field);assert.equal(f.observedClrType,type);assert.equal(f.cachedSnapshotPid,71);assert.equal(f.cachedSnapshotParentPid,90);assert.equal(f.cachedSnapshotName,'electron.exe');
}
test('query zero rows and private source exceptions retain distinct fixed source diagnostics without a second query',()=>{
 for(const mode of ['query-zero','query-throw']){const r=run(mode);projection(r,'SOURCE_QUERY',mode==='query-zero'?'P2_PROVIDER_METADATA_UNAVAILABLE':'SOURCE_EXCEPTION','QUERY_ROWS',mode==='query-zero'?'System.Object[]':null);assert.equal(r.queryCalls,1);assert.equal(r.ownerCalls,0);assert.equal(r.windowCalls,0);assert.equal(r.closes,3);}
});
test('owner denial projects only the already-read status type and never reads owner private getters',()=>{
 const r=run('owner');projection(r,'SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE','OWNER_STATUS','System.UInt32');assert.equal(r.queryCalls,1);assert.equal(r.ownerCalls,1);assert.equal(r.windowCalls,0);assert.equal(r.closes,3);
});
test('schema birth and row rejections identify their existing failed field without exposing values or weakening guards',()=>{
 for(const [mode,substage,reason,field,type] of [['type','SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','PID','System.String'],['birth','IDENTITY_BIND','P2_PROVIDER_BIRTH_RACED','BIRTH_UTC','System.String'],['row','IDENTITY_BIND','P2_PROVIDER_ROW_RACED','ROW_BINDING',null]]){const r=run(mode);projection(r,substage,reason,field,type);assert.equal(r.queryCalls,1);assert.equal(r.closes,3);}
});
test('window source failure keeps its own substage and omits unavailable type without another window call',()=>{
 const r=run('window');projection(r,'SOURCE_WINDOW','SOURCE_EXCEPTION','WINDOW_API',null);assert.equal(r.windowCalls,1);assert.equal(r.closes,3);
});
test('unapproved role keeps a fixed reason while raw argument and nested exception sentinels stay private',()=>{
 const r=run('role');projection(r,'ARGUMENT_ROLE','P2_PROVIDER_ROLE_UNAPPROVED','ARGUMENT_TEXT','System.String');assert.equal(r.report.failure.cachedPinStartedUtc,'2026-11-17T00:00:00.0000000Z');assert.equal(r.queryCalls,1);assert.equal(r.windowCalls,1);assert.equal(r.closes,3);
});
test('a slow metadata return reports the unchanged call budget check instead of stale provider field context',()=>{
 const r=run('slow');projection(r,'CALL_POSTCHECK','P2_RECORDER_CALL_LAGGED','CALL_DURATION','System.Int64');assert.equal(r.queryCalls,0);assert.equal(r.readyClocks,13);assert.equal(r.clocks-r.readyClocks,14);assert.equal(r.closes,3);
});
test('node validation is distinct and its first failure survives failed cleanup then normal pin recovery',()=>{
 const r=run('node');projection(r,'NODE_VALIDATE','P2_RECORDER_IDENTITY_INVALID','PID','System.String');assert.deepEqual(r.first.failure,r.failedCleanup.failure);assert.deepEqual(r.first.failure,r.report.failure);assert.equal(r.failedCleanup.cleanup.verified,false);assert.equal(r.closes,5);assert.equal(r.queryCalls,0);
});
test('diagnostic projection never invokes exception Message or Data getters and ignores forged source notes',()=>{
 const r=run('node',String.raw`$poison=[ProjectionPoisonException]::new();$context=@{metadataSubstage='PROVIDER_CALL';reasonCode='SOURCE_EXCEPTION';fieldCode='PROVIDER';observedClrType=$null;cachedSnapshotPid=[int]72;cachedSnapshotParentPid=[int]71;cachedSnapshotName='electron.exe'};$projected=Get-P2RecorderError $poison 'CAPTURE_UNPROVEN' 'METADATA' 72 $context;$extra=@{projected=$projected;messageReads=$poison.MessageReads;dataReads=$poison.DataReads}`);
 assert.equal(r.extra.messageReads,0);assert.equal(r.extra.dataReads,0);assert.equal(r.extra.projected.metadataSubstage,'PROVIDER_CALL');assert.equal(r.extra.projected.reasonCode,'SOURCE_EXCEPTION');assert.equal(r.extra.projected.cachedSnapshotPid,72);assert.equal(r.extra.projected.cachedPinStartedUtc,null);
});
test('current postcheck and node validation context cannot be replaced by reused exception source fields',()=>{
 const r=run('node',String.raw`$poison=[ProjectionPoisonException]::new();$extra=@{cases=@(foreach($phase in @('CALL_POSTCHECK','NODE_VALIDATE')){$ctx=@{metadataSubstage=$phase;reasonCode=$(if($phase-ceq'NODE_VALIDATE'){'P2_RECORDER_IDENTITY_INVALID'}else{'P2_RECORDER_CALL_LAGGED'});fieldCode='PID';observedClrType='System.String';cachedSnapshotPid=[int]72;cachedSnapshotParentPid=[int]71;cachedSnapshotName='electron.exe'};Get-P2RecorderError $poison 'CAPTURE_UNPROVEN' 'METADATA' 72 $ctx})}`);
 assert.deepEqual(r.extra.cases.map(c=>c.metadataSubstage),['CALL_POSTCHECK','NODE_VALIDATE']);assert.deepEqual(r.extra.cases.map(c=>c.reasonCode),['P2_RECORDER_CALL_LAGGED','P2_RECORDER_IDENTITY_INVALID']);for(const f of r.extra.cases)assert.equal(f.cachedPinStartedUtc,null);
});
test('precheck distinguishes an existing budget refusal from an invalid metadata callback using no extra clock reads',()=>{
 const r=run('node',String.raw`$extra=@{cases=@(foreach($kind in @('budget','callback')){$s=New-P2RecorderState $config;$counter=@{calls=0};$testProvider=@{Clock={$counter.calls++;if($kind-ceq'budget'){[long]1601}else{[long]0}}.GetNewClosure();Metadata='PRIVATE_INVALID_CALLBACK'};if($kind-ceq'budget'){$s.captureStart=[long]0};try{$null=Invoke-P2RecorderProvider $s $testProvider 'Metadata'}catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_};[pscustomobject]@{failure=$s.failure;clocks=$counter.calls}})}`);
 const [budget,callback]=r.extra.cases;assert.equal(budget.failure.metadataSubstage,'CALL_PRECHECK');assert.equal(budget.failure.fieldCode,'CAPTURE_BUDGET');assert.equal(budget.failure.reasonCode,'P2_RECORDER_CAPTURE_DEADLINE');assert.equal(callback.failure.fieldCode,'PROVIDER');assert.equal(callback.failure.reasonCode,'P2_RECORDER_PROVIDER_CONTRACT');assert.equal(callback.failure.observedClrType,'System.String');assert.equal(budget.clocks,1);assert.equal(callback.clocks,1);
});
test('caller bridge forwards only a private lookup note while preserving the original launch failure and no ownership transfer',()=>{
 const r=run('node',String.raw`
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path 'tools\wb08\p2-recorder' 'entry.ps1'))))
function Get-P2RecorderRunnerReport($r){[pscustomobject]@{status='READY';stopped=$false;generation='fixture'}}
function Request-P2RecorderRunnerPermit($r,$g){[pscustomobject]@{permit='fixture-permit';report=[pscustomobject]@{status='CAPTURING';lastHandoffAccepted=$false}}}
$runner=@{entryGate=[Threading.SemaphoreSlim]::new(1,1);callerRecovery=[Collections.Generic.List[object]]::new()};$fault=[InvalidOperationException]::new('PRIVATE_LAUNCH_FAILURE');$store=@{}
Add-P2MetadataFailure $fault @{metadataSubstage='SOURCE_QUERY';reasonCode='SOURCE_EXCEPTION';fieldCode='QUERY_ROWS';observedClrType=$null} $store
$readNote=(Get-Command Get-P2MetadataFailure).ScriptBlock;$lookup={param($e)& $readNote $e $store}.GetNewClosure();$launch={param($permit)throw $fault}.GetNewClosure();$release={param($pin)throw 'PRIVATE_RELEASE_MUST_NOT_RUN'}
try{$bridge=Invoke-P2RecorderEntryBridge $runner $launch $release $null $lookup;$extra=@{bridge=$bridge;remaining=$runner.callerRecovery.Count}}finally{$runner.entryGate.Dispose()}
`);
 assert.equal(r.extra.bridge.launchInvoked,true);assert.equal(r.extra.bridge.failure.code,'ENTRY_UNPROVEN');assert.equal(r.extra.bridge.failure.metadataSubstage,'SOURCE_QUERY');assert.equal(r.extra.bridge.failure.reasonCode,'SOURCE_EXCEPTION');assert.equal(r.extra.remaining,0);
});
test('an optional metadata lookup does not execute a provider ETS getter or replace the source exception',()=>{
 const r=run('node',String.raw`$s=New-P2RecorderState $config;$counter=@{reads=0};$untrusted=@{Clock={[long]0};Metadata={throw [UnauthorizedAccessException]::new('PRIVATE_SOURCE_EXPECTED')}};$untrusted|Add-Member ScriptProperty MetadataFailureLookup {$counter.reads++;throw 'PRIVATE_LOOKUP_GETTER'};try{$null=Invoke-P2RecorderProvider $s $untrusted 'Metadata'}catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_};$extra=@{lookupReads=$counter.reads;failure=$s.failure}`);
 assert.equal(r.extra.lookupReads,0);assert.equal(r.extra.failure.errorType,'System.UnauthorizedAccessException');
});
test('a reused exception across two PIDs cannot retain the previous call source note or birth cache',()=>{
 const r=run('reuse',String.raw`$query.ActualPid=72;$pin=& $p.Pin ([pscustomobject]@{pid=[int]72});try{$null=& $p.Metadata $pin ([pscustomobject]@{pid=[int]72;parentPid=[int]71;name='electron.exe'})}catch{$note=Get-P2MetadataFailure $_ $projection.Store;$ctx=@{metadataSubstage='PROVIDER_CALL';reasonCode='SOURCE_EXCEPTION';fieldCode='PROVIDER';observedClrType=$null;cachedSnapshotPid=[int]72;cachedSnapshotParentPid=[int]71;cachedSnapshotName='electron.exe'};$fresh=Get-P2RecorderError $_ 'CAPTURE_UNPROVEN' 'METADATA' 72 $ctx $note};$null=& $p.Release $pin;$extra=@{fresh=$fresh}`);
 assert.equal(r.first.failure.metadataSubstage,'SOURCE_OWNER');assert.equal(r.first.failure.cachedSnapshotPid,71);assert.equal(r.extra.fresh.metadataSubstage,'SOURCE_QUERY');assert.equal(r.extra.fresh.reasonCode,'SOURCE_EXCEPTION');assert.equal(r.extra.fresh.fieldCode,'QUERY_ROWS');assert.equal(r.extra.fresh.cachedSnapshotPid,72);assert.equal(r.extra.fresh.cachedPinStartedUtc,null);assert.equal(r.queryCalls,2);assert.equal(r.ownerCalls,1);assert.equal(r.closes,4);
});
test('malformed optional projection hints are ignored without invoking their getters or replacing the source rejection',()=>{
 const r=run('node',String.raw`$counter=@{reads=0};$evil=[pscustomobject]@{};$evil|Add-Member ScriptProperty TypeOf {$counter.reads++;throw 'PRIVATE_OPTIONAL_GETTER'};$extra=@{cases=@(foreach($hint in @($null,'PRIVATE_OPTIONAL',$evil,@{TypeOf=$projection.TypeOf;Annotate=$projection.Annotate;Lookup=$projection.Lookup;Store='PRIVATE_BAD_STORE'})){$d=$deps.Clone();$d.MetadataProjection=$hint;$d.ReadMetadata={param($id)throw [UnauthorizedAccessException]::new('PRIVATE_ORIGINAL_SOURCE')};$owned=$null;try{$candidate=New-P2NativeProvider $config $d;$query.ActualPid=71;$owned=& $candidate.Pin ([pscustomobject]@{pid=[int]71});$null=& $candidate.Metadata $owned $null}catch{$failure=Get-P2RecorderError $_ 'CAPTURE_UNPROVEN' 'METADATA'}finally{if($null-ne$owned){$null=& $candidate.Release $owned}};$failure});reads=$counter.reads}`);
 assert.equal(r.extra.reads,0);assert.equal(r.extra.cases.length,4);for(const f of r.extra.cases)assert.equal(f.errorType,'System.UnauthorizedAccessException');assert.equal(r.closes,9);
});
test('a failed optional lookup keeps the original source exception rather than its own diagnostic error',()=>{
 const r=run('node',String.raw`$s=New-P2RecorderState $config;$untrusted=@{Clock={[long]0};Metadata={throw [UnauthorizedAccessException]::new('PRIVATE_SOURCE_EXPECTED')};MetadataFailureLookup={throw [InvalidOperationException]::new('PRIVATE_LOOKUP_ERROR')}};try{$null=Invoke-P2RecorderProvider $s $untrusted 'Metadata'}catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_};$extra=@{failure=$s.failure}`);
 assert.equal(r.extra.failure.errorType,'System.UnauthorizedAccessException');assert.equal(r.extra.failure.metadataSubstage,'PROVIDER_CALL');assert.equal(r.extra.failure.reasonCode,'SOURCE_EXCEPTION');
});
