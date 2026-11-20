import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const runner=path.resolve('tools/wb08/p2-recorder/runner.ps1');
const entry=path.resolve('tools/wb08/p2-recorder/entry.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fixture=String.raw`
function New-RunnerFixtureProvider($Fixture){
 $script:fixture=$Fixture;$script:owned=@{};$script:nextPin=0;$script:clock=[Diagnostics.Stopwatch]::StartNew();$script:t0=[DateTime]::UtcNow.AddSeconds(-1)
 function script:Fixture-Node([int]$Id){
  $role=@{90='CMD';71='BOOTSTRAP';72='GUI'}[$Id];$parent=@{90=80;71=90;72=71}[$Id]
  [pscustomobject]@{mainPid=$Id;startedUtc=$script:t0.AddMilliseconds($Id).ToString('o');parentPid=$parent;account='fixture\user';session=1;exe=$(if($Id-eq90){Join-Path $env:SystemRoot 'System32\cmd.exe'}else{'C:\fixture\runtime\electron\electron.exe'});role=$role;argumentKind=@{CMD='START_PORTABLE';BOOTSTRAP='PORTABLE_START';GUI='INSTALL_ROOT'}[$role];handle=[long]$(if($Id-eq72){123}else{0});visible=($Id-eq72)}
 }
 # Time order follows the actual parent chain, independently of PID values.
 $script:born=@{90=$script:t0.ToString('o');71=$script:t0.AddMilliseconds(10).ToString('o');72=$script:t0.AddMilliseconds(20).ToString('o')}
 $script:fixture.CmdBorn=$script:born[90]
 @{
  Clock={$script:clock.ElapsedMilliseconds};UtcNow={[DateTime]::UtcNow}
  Probe={if($script:fixture.Mode-ceq'probe-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_PROBE_FAILURE')};[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}
  Snapshot={
   if($script:fixture.PauseSnapshot){$script:fixture.SnapshotEntered=$true;$null=$script:fixture.SnapshotResume.WaitOne(3000);$script:fixture.PauseSnapshot=$false}
   $script:fixture.Snapshots++;$rows=@([pscustomobject]@{pid=4;parentPid=0;name='System'})
   if($script:fixture.Phase-ge1){$rows+=@([pscustomobject]@{pid=90;parentPid=80;name='cmd.exe'})}
   if($script:fixture.Phase-ge2){$rows+=@([pscustomobject]@{pid=71;parentPid=90;name='electron.exe'},[pscustomobject]@{pid=72;parentPid=71;name='electron.exe'})}
   [pscustomobject]@{complete=$true;rows=$rows;error=$null;errors=@()}
  }
  Pin={param($Row)$script:nextPin++;$p=[pscustomobject]@{Pid=$Row.pid;StartedUtc=$script:born[$Row.pid];PrivateTag=('worker'+$script:nextPin)};$script:owned[$p.PrivateTag]=$p;$script:fixture.WorkerPins++;$p}
  Metadata={param($Pin,$Row)$n=Fixture-Node $Row.pid;$n.startedUtc=$script:born[$Row.pid];$n}
  Exit={param($Pin)[pscustomobject]@{checked=$true;exited=$false;exitUtc=$null;checkedUtc=[DateTime]::UtcNow.ToString('o')}}
  Release={param($Pin)$script:fixture.ReleaseCalls++;if($script:fixture.FailRelease){throw [InvalidOperationException]::new('PRIVATE_RELEASE_FAILURE')};$script:owned.Remove($Pin.PrivateTag);if($Pin.PrivateTag-ceq'caller'){$script:fixture.CallerWorkerReleases++};$true}
  Remaining={[pscustomobject]@{complete=$true;remaining=@($script:owned.Values|ForEach-Object{$_.Pid});error=$null;errors=@()}}
 }
}
`;
const seed=String.raw`
$f=[hashtable]::Synchronized(@{Mode='good';Phase=0;Snapshots=0;WorkerPins=0;ReleaseCalls=0;CallerWorkerReleases=0;CallerReleases=0;Launches=0;FailRelease=$false;CmdBorn=$null})
$config=@{install='C:\fixture';account='fixture\user';session=1;pollMs=10;maxGapMs=1000;maxCallMs=1000;maxCaptureMs=10000;maxFrames=1500;maxPins=32;maxRecords=2000;Fixture=$f}
function Wait-Fixture($Condition){$w=[Diagnostics.Stopwatch]::StartNew();while(!(& $Condition)){if($w.ElapsedMilliseconds-gt3000){throw 'FIXTURE_WAIT_TIMED_OUT'};Start-Sleep -Milliseconds 5}}
function Start-Fixture{Start-P2RecorderRunner -Config $config -ProviderFactory {param($Config) New-RunnerFixtureProvider $Config.Fixture} -SetupScript $setup}
function Caller-Node{[pscustomobject]@{mainPid=90;startedUtc=$f.CmdBorn;parentPid=80;account='fixture\user';session=1;exe=(Join-Path $env:SystemRoot 'System32\cmd.exe');role='CMD';argumentKind='START_PORTABLE';handle=[long]0;visible=$false}}
function Caller-Pin{[pscustomobject]@{Pid=90;StartedUtc=$f.CmdBorn;PrivateTag='caller'}}
$release={param($Pin)$f.CallerReleases++;$true}
`;
function ps(body){
 assert.ok(fs.existsSync(runner),'P2_RECORDER_RUNNER_NOT_IMPLEMENTED');
 assert.ok(fs.existsSync(entry),'P2_RECORDER_ENTRY_BRIDGE_NOT_IMPLEMENTED');
 const load=[path.resolve('tools/wb08/p2-recorder/recorder.ps1'),runner,entry].map(file=>`$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${q(file)},[Text.UTF8Encoding]::new($false,$true)),[ref]$tokens,[ref]$errors);if($errors.Count){throw 'FIXTURE_MODULE_PARSE'};foreach($fun in $ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($fun.Extent.Text))};`).join('');
 const script=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);${load}$setup=${q(fixture)};${seed}\n${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const safe=r=>assert.doesNotMatch(JSON.stringify(r),/PRIVATE_|PrivateTag|CommandLine|nativeHandle|queryHandle|"appName"/u);

test('capture wait uses the remaining poll budget without blocking at zero or consuming future wakes',()=>{
 const r=ps(`
$state=@{status='READY';config=@{pollMs=20};lastFrame=[long]0;lastClock=[long]77}
$ready=Get-P2RecorderRunnerWaitMs $state
$state.status='CAPTURING';$state.lastFrame=$null;$unbooked=Get-P2RecorderRunnerWaitMs $state
$state.lastFrame=[long]0;$state.lastClock=$null;$noClock=Get-P2RecorderRunnerWaitMs $state
$state.lastClock=[long]0;$sameClock=Get-P2RecorderRunnerWaitMs $state
$state.lastClock=[long]7;$partial=Get-P2RecorderRunnerWaitMs $state
$state.lastClock=[long]20;$edge=Get-P2RecorderRunnerWaitMs $state
$state.lastClock=[long]77;$over=Get-P2RecorderRunnerWaitMs $state
$wake=[Threading.AutoResetEvent]::new($false)
try{$notSignaled=$wake.WaitOne($over);$null=$wake.Set();$signaled=$wake.WaitOne($over);$reset=$wake.WaitOne($over)}finally{$wake.Dispose()}
@{ready=$ready;unbooked=$unbooked;noClock=$noClock;sameClock=$sameClock;partial=$partial;edge=$edge;over=$over;notSignaled=$notSignaled;signaled=$signaled;reset=$reset}|ConvertTo-Json
`);
 assert.deepEqual(r,{ready:20,unbooked:20,noClock:20,sameClock:20,partial:13,edge:0,over:0,
  notSignaled:false,signaled:true,reset:false});
});

test('worker refreshes READY independently of caller report requests and loading is inert',()=>{
 const r=ps(`$r=Start-Fixture;$before=$f.Snapshots;Wait-Fixture {$f.Snapshots-ge($before+3)};$report=Get-P2RecorderRunnerReport $r;$stop=Stop-P2RecorderRunner $r;@{before=$before;after=$f.Snapshots;report=$report;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.ok(r.after>=r.before+3);assert.equal(r.report.status,'READY');assert.equal(r.stop.cleanup.verified,true);safe(r);
});
test('the worker publishes detached reports, permit and handoff replies without a second serialization',()=>{
 const result=ps(String.raw`
$setup+=@'
function ConvertTo-Json {
 [CmdletBinding()]param([Parameter(ValueFromPipeline=$true)]$InputObject,[int]$Depth)
 process {
  if($Depth-eq20){$script:fixture.ReplySerializations++}
  Microsoft.PowerShell.Utility\ConvertTo-Json -InputObject $InputObject -Depth $Depth
 }
}
'@
$f.ReplySerializations=0
$r=Start-Fixture
try{
 $report=Get-P2RecorderRunnerReport $r
 $permit=Request-P2RecorderRunnerPermit $r $report.generation
 $handoff=Set-P2RecorderRunnerLauncher $r $permit.permit (Caller-Node) (Caller-Pin)
 $facts=@{status=$report.status;permit=[bool]$permit.permit;accepted=$handoff.lastHandoffAccepted;roundTrips=$f.ReplySerializations}
}finally{$null=Stop-P2RecorderRunner $r}
$facts|ConvertTo-Json
`);
 assert.deepEqual(result,{status:'READY',permit:true,accepted:true,roundTrips:0});
});
test('startup probe failure cannot invoke the entry launch callback',()=>{
 const r=ps(`$f.Mode='probe-denied';$r=Start-Fixture;$result=Invoke-P2RecorderEntryBridge $r { $f.Launches++;throw 'PRIVATE_NEVER' } $release;$stop=Stop-P2RecorderRunner $r;@{result=$result;launches=$f.Launches;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.launches,0);assert.equal(r.result.report.status,'BLOCKED');assert.equal(r.stop.cleanup.verified,true);safe(r);
});
test('one fresh permit invokes one original-entry callback and accepted pin belongs to worker',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Launches++;@{launcher=(Caller-Node);pin=(Caller-Pin)}};$a=Invoke-P2RecorderEntryBridge $r $launch $release;$b=Invoke-P2RecorderEntryBridge $r $launch $release;$stop=Stop-P2RecorderRunner $r;@{a=$a;b=$b;launches=$f.Launches;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.launches,1);assert.equal(r.a.report.lastHandoffAccepted,true);assert.equal(r.callerReleases,0);assert.equal(r.workerReleases,1);assert.equal(r.stop.cleanup.verified,true);safe(r);
});
test('capture proceeds before handoff and reconciles exactly matching independently pinned CMD',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Launches++;$f.Phase=2;Wait-Fixture {$f.WorkerPins-ge3};@{launcher=(Caller-Node);pin=(Caller-Pin)}};$result=Invoke-P2RecorderEntryBridge $r $launch $release;Wait-Fixture {(Get-P2RecorderRunnerReport $r).status-cne'CAPTURING'};$report=Get-P2RecorderRunnerReport $r;$stop=Stop-P2RecorderRunner $r;@{result=$result;report=$report;workerPins=$f.WorkerPins;releases=$f.ReleaseCalls;callerReleases=$f.CallerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.report.lastHandoffAccepted,true);assert.equal(r.report.status,'CAPTURED',JSON.stringify(r.report.failure));assert.equal(r.report.guiCandidate.mainPid,72);assert.equal(r.workerPins,3);assert.equal(r.releases,4);assert.equal(r.callerReleases,0);safe(r);
});
test('duplicate CMD adoption retains both kinds of existing proof for the same process instance',()=>{
 const r=ps(String.raw`
$f.CmdBorn='2026-11-17T00:00:00.0000000Z'
$checked='2026-11-17T00:00:00.0200000Z';$exit='2026-11-17T00:00:00.0100000Z'
$provider=@{Clock={[long]9};Release={param($pin)$f.ReleaseCalls++;$true}}
$rows=@(foreach($kind in @('not-checked','live','exited')){
 $state=New-P2RecorderState $config
 $state.status='CAPTURING';$state.captureStart=[long]0;$state.lastFrame=[long]7;$state.permit='fixture-permit'
 $workerPin=Caller-Pin;$workerPin.PrivateTag='worker'
 $old=ConvertTo-P2RecorderNode $state (Caller-Node) $workerPin $null
 if($kind-cne'not-checked'){
  $old.exitSource='RETAINED_QUERY_PIN_EXIT_CONTRACT';$old.exitCheckedUtc=$checked
  $old.exited=$kind-ceq'exited';if($old.exited){$old.exitUtc=$exit}
 }
 $state.nodes.Add($old);$state.pins['90']=@{pin=$workerPin;node=$old;released=$false}
 $callerPin=Caller-Pin
 Set-P2RecorderRunnerOwnedLauncher $state $provider 'fixture-permit' (Caller-Node) $callerPin
 $node=$state.launcher
 @{accepted=$state.lastHandoffAccepted;count=$state.nodes.Count;workerReleased=!$old.pinRetained;
   callerOwned=[object]::ReferenceEquals($state.pins['90'].pin,$callerPin);proof=@($node.exited,$node.exitUtc,$node.exitCheckedUtc,$node.exitSource)}
})
@{rows=$rows;releases=$f.ReleaseCalls}|ConvertTo-Json -Depth 8
`);
 const proofs=[[null,null,null,'NOT_CHECKED'],[false,null,'2026-11-17T00:00:00.0200000Z','RETAINED_QUERY_PIN_EXIT_CONTRACT'],
  [true,'2026-11-17T00:00:00.0100000Z','2026-11-17T00:00:00.0200000Z','RETAINED_QUERY_PIN_EXIT_CONTRACT']];
 assert.deepEqual(r.rows,proofs.map(proof=>({accepted:true,count:1,workerReleased:true,callerOwned:true,proof})));
 assert.equal(r.releases,3);
});
test('duplicate CMD release failure rejects caller pin and retains resources for a normal Stop retry',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Launches++;$f.Phase=1;Wait-Fixture {$f.WorkerPins-ge1};$f.FailRelease=$true;@{launcher=(Caller-Node);pin=(Caller-Pin)}};$result=Invoke-P2RecorderEntryBridge $r $launch $release;$failed=Stop-P2RecorderRunner $r;$f.FailRelease=$false;$stopped=Stop-P2RecorderRunner $r;$again=Stop-P2RecorderRunner $r;$restartRejected=$false;try{$null=Request-P2RecorderRunnerPermit $r $result.report.generation}catch{$restartRejected=$true};@{result=$result;failed=$failed;stopped=$stopped;again=$again;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;restartRejected=$restartRejected}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.report.lastHandoffAccepted,false);assert.equal(r.result.report.status,'BLOCKED');assert.equal(r.callerReleases,1);assert.equal(r.workerReleases,0);assert.equal(r.failed.cleanup.verified,false);assert.equal(r.stopped.cleanup.verified,true);assert.equal(r.again.cleanup.verified,true);assert.equal(r.restartRejected,true);safe(r);
});
test('identity mismatch refuses duplicate adoption and caller releases its own pin',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Launches++;$f.Phase=1;Wait-Fixture {$f.WorkerPins-ge1};$n=Caller-Node;$n.parentPid=81;@{launcher=$n;pin=(Caller-Pin)}};$result=Invoke-P2RecorderEntryBridge $r $launch $release;$stop=Stop-P2RecorderRunner $r;@{result=$result;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.report.lastHandoffAccepted,false);assert.equal(r.callerReleases,1);assert.equal(r.workerReleases,0);assert.equal(r.stop.cleanup.verified,true);safe(r);
});
test('legacy anchor projects only validated identity with an explicit future binding',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Phase=2;Wait-Fixture {$f.WorkerPins-ge3};@{launcher=(Caller-Node);pin=(Caller-Pin)}};$null=Invoke-P2RecorderEntryBridge $r $launch $release;Wait-Fixture {(Get-P2RecorderRunnerReport $r).status-cne'CAPTURING'};$report=Get-P2RecorderRunnerReport $r;$anchor=ConvertTo-P2RecorderLegacyAnchor $report $config 'fixture-binding';$stop=Stop-P2RecorderRunner $r;@{anchor=$anchor;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.anchor.mainPid,72);assert.equal(r.anchor.run,'fixture-binding');assert.equal(r.anchor.launcherPid,90);assert.equal(r.anchor.parameters,'/d /c start-portable.cmd');assert.equal(r.anchor.bindingStage,'WINDOW');assert.equal(r.anchor.appName,undefined);safe(r);
});
test('caller pin acquired before a malformed launcher return is released normally',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)@{pin=(Caller-Pin)}};$result=Invoke-P2RecorderEntryBridge $r $launch $release;$stop=Stop-P2RecorderRunner $r;@{result=$result;callerReleases=$f.CallerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.callerReleases,1);assert.equal(r.result.callerReleaseVerified,true);safe(r);
});
test('failed caller release remains privately recoverable and normal entry cleanup retries it',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)@{pin=(Caller-Pin)}};$releaseFailure={param($Pin)$f.CallerReleases++;if($f.FailRelease){throw 'PRIVATE_CALLER_RELEASE_FAILURE'};$true};$f.FailRelease=$true;$result=Invoke-P2RecorderEntryBridge $r $launch $releaseFailure;$failed=Retry-P2RecorderEntryCleanup $r;$f.FailRelease=$false;$retried=Retry-P2RecorderEntryCleanup $r;$stop=Stop-P2RecorderRunner $r;@{result=$result;failed=$failed;retried=$retried;callerReleases=$f.CallerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.callerReleaseVerified,false);assert.equal(r.failed.verified,false);assert.equal(r.failed.remainingCount,1);assert.equal(r.retried.verified,true);assert.equal(r.callerReleases,3);safe(r);
});
test('accepted caller pin stays worker-owned if recorder validation subsequently blocks',()=>{
 const r=ps(String.raw`$r=Start-Fixture;$launch={param($Permit)$n=Caller-Node;$n.PSObject.Properties.Remove('account');$n|Add-Member NoteProperty AccountReads 0;$n|Add-Member ScriptProperty account {$this.AccountReads++;if($this.AccountReads-eq1){'fixture\user'}else{'other\user'}};@{launcher=$n;pin=(Caller-Pin)}};$result=Invoke-P2RecorderEntryBridge $r $launch $release;$stop=Stop-P2RecorderRunner $r;@{result=$result;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.report.lastHandoffAccepted,true);assert.equal(r.result.report.status,'BLOCKED');assert.equal(r.callerReleases,0);assert.equal(r.workerReleases,1);safe(r);
});
test('legacy adapter orchestrates the callable future bridge and bounded capture without sampling',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Launches++;$f.Phase=2;Wait-Fixture {$f.WorkerPins-ge3};@{launcher=(Caller-Node);pin=(Caller-Pin)}};$result=Invoke-P2RecorderLegacyAdapter $r $config 'fixture-adapter-binding' $launch $release;$stop=Stop-P2RecorderRunner $r;@{result=$result;launches=$f.Launches;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.anchor.mainPid,72);assert.equal(r.result.anchor.run,'fixture-adapter-binding');assert.equal(r.launches,1);assert.equal(r.result.report.uiaSamples,0);safe(r);
});
test('original-entry Process wrapper is normally disposed even when immediate pin acquisition fails',()=>{
 const r=ps(String.raw`$script:disposed=0;$script:started=0;function Start-Process {param($FilePath,$WorkingDirectory,$ArgumentList,$WindowStyle,[switch]$PassThru)$script:started++;$p=[pscustomobject]@{Id=90};$p|Add-Member ScriptMethod Dispose {$script:disposed++};$p};$caught=$false;try{$null=Invoke-P2RecorderOriginalEntry 'C:\fixture' {param($Process)throw 'PRIVATE_ACQUIRE_FAILURE'}}catch{$caught=$true};@{disposed=$script:disposed;started=$script:started;caught=$caught}|ConvertTo-Json`);
 assert.equal(r.started,1);assert.equal(r.caught,true);assert.equal(r.disposed,1);
});
test('delayed handoff acknowledgement uses its own reply and detaches accepted caller ownership',()=>{
 const r=ps(`$f.Detached=0;function Set-P2RecorderRunnerLauncher($Runner,$Permit,$Launcher,$Pin,$Receipt){$null=Invoke-P2RecorderRunnerCommand $Runner 'HANDOFF' @{permit=$Permit;launcher=$Launcher;pin=$Pin} $Receipt;throw 'PRIVATE_ACK_INTERRUPTED'};$r=Start-Fixture;$launch={param($Permit)@{launcher=(Caller-Node);pin=(Caller-Pin)}};$after={param($Pin)$f.Detached++};$result=Invoke-P2RecorderEntryBridge $r $launch $release $after;$null=Invoke-P2RecorderRunnerCommand $r 'HANDOFF' @{permit='foreign';launcher=(Caller-Node);pin=(Caller-Pin)};$retried=Retry-P2RecorderEntryCleanup $r;$stop=Stop-P2RecorderRunner $r;@{result=$result;retried=$retried;detached=$f.Detached;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.entryCleanup.verified,false);assert.equal(r.retried.verified,true);assert.equal(r.detached,1);assert.equal(r.callerReleases,0);assert.equal(r.workerReleases,1);safe(r);
});
test('accepted detach failure remains retryable and never reverts to caller ownership',()=>{
 const r=ps(`$f.Detached=0;$f.FailDetach=$true;$r=Start-Fixture;$launch={param($Permit)@{launcher=(Caller-Node);pin=(Caller-Pin)}};$after={param($Pin)$f.Detached++;if($f.FailDetach){throw 'PRIVATE_DETACH_FAILURE'}};$result=Invoke-P2RecorderEntryBridge $r $launch $release $after;$f.FailDetach=$false;$retried=Retry-P2RecorderEntryCleanup $r;$stop=Stop-P2RecorderRunner $r;@{result=$result;retried=$retried;detached=$f.Detached;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.entryCleanup.verified,false);assert.equal(r.retried.verified,true);assert.equal(r.detached,2);assert.equal(r.callerReleases,0);assert.equal(r.workerReleases,1);safe(r);
});
test('reentrant bridge invocation is rejected before another callback or permit',()=>{
 const r=ps(`$f.ConcurrentRejected=$false;$r=Start-Fixture;$launch={param($Permit)try{$null=Invoke-P2RecorderEntryBridge $r {throw 'PRIVATE_SECOND_LAUNCH'} $release}catch{$f.ConcurrentRejected=($_.Exception.Message-ceq'P2_ENTRY_CONCURRENT_INVOCATION')};@{launcher=(Caller-Node);pin=(Caller-Pin)}};$result=Invoke-P2RecorderEntryBridge $r $launch $release;$stop=Stop-P2RecorderRunner $r;@{result=$result;rejected=$f.ConcurrentRejected;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.rejected,true);assert.equal(r.result.report.lastHandoffAccepted,true);safe(r);
});
test('legacy adapter rejects a late fake report with its own monotonic wait bound',()=>{
 const r=ps(`$script:fakeReports=0;function Get-P2RecorderRunnerReport($Runner){$script:fakeReports++;[pscustomobject]@{status=$(if($script:fakeReports-ge100){'BLOCKED'}else{'CAPTURING'});lastHandoffAccepted=$true}};function Invoke-P2RecorderEntryBridge($Runner,$Launch,$Release,$After){[pscustomobject]@{scope='LOCAL_REFERENCE_ONLY';report=(Get-P2RecorderRunnerReport $Runner);failure=$null}};$config.maxCaptureMs=20;$config.maxCallMs=20;$watch=[Diagnostics.Stopwatch]::StartNew();$result=Invoke-P2RecorderLegacyAdapter $null $config 'fixture-bound' {} {};$watch.Stop();@{result=$result;elapsed=$watch.ElapsedMilliseconds}|ConvertTo-Json -Depth 20`);
 assert.equal(r.result.failure.code,'LEGACY_WAIT_DEADLINE');assert.equal(r.result.anchor,null);assert.ok(r.elapsed<500);safe(r);
});
test('pre-provider startup source failure exposes only a safe error and no source factory call',()=>{
 const r=ps(String.raw`$caught=$null;try{$null=Start-P2RecorderRunner -Config $config -ModuleRoot 'C:\fixture-missing-p2-runner' -ProviderFactory {$f.Launches++;throw 'PRIVATE_FACTORY_SHOULD_NOT_RUN'}}catch{$caught=$_.Exception.Message};@{code=$caught;factoryCalls=$f.Launches}|ConvertTo-Json`);
 assert.equal(r.code,'P2_RUNNER_STARTUP_UNACKNOWLEDGED');assert.equal(r.factoryCalls,0);safe(r);
});
test('reports and successful Stop replies are detached from owner state and terminal cache',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Phase=2;Wait-Fixture {$f.WorkerPins-ge3};@{launcher=(Caller-Node);pin=(Caller-Pin)}};$a=Invoke-P2RecorderLegacyAdapter $r $config 'fixture-detach' $launch $release;$a.report.guiCandidate.mainPid=999;$a.report.nodes[0].mainPid=999;$fresh=Get-P2RecorderRunnerReport $r;$first=Stop-P2RecorderRunner $r;$first.cleanup.remaining=@(999);$second=Stop-P2RecorderRunner $r;@{fresh=$fresh;second=$second}|ConvertTo-Json -Depth 20`);
 assert.equal(r.fresh.guiCandidate.mainPid,72);assert.ok(r.fresh.nodes.every(n=>n.mainPid!==999));assert.deepEqual(r.second.cleanup.remaining,[]);safe(r);
});
test('legacy anchor rejects a different supplied installation context',()=>{
 const r=ps(`$r=Start-Fixture;$launch={param($Permit)$f.Phase=2;Wait-Fixture {$f.WorkerPins-ge3};@{launcher=(Caller-Node);pin=(Caller-Pin)}};$a=Invoke-P2RecorderLegacyAdapter $r $config 'fixture-context' $launch $release;$config.install='C:\\foreign';$rejected=$false;try{$null=ConvertTo-P2RecorderLegacyAnchor $a.report $config 'fixture-wrong-context'}catch{$rejected=$true};$null=Stop-P2RecorderRunner $r;@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(r.rejected,true);
});
test('terminal Stop acknowledges a concurrently queued caller handoff as rejected without adopting its pin',()=>{
 const r=ps(`$r=Start-Fixture;$g=Get-P2RecorderRunnerReport $r;$permit=Request-P2RecorderRunnerPermit $r $g.generation;$f.SnapshotResume=[Threading.ManualResetEvent]::new($false);$f.SnapshotEntered=$false;$f.PauseSnapshot=$true;Wait-Fixture {$f.SnapshotEntered};$stopReply=New-P2RecorderRunnerReply;$handoffReply=New-P2RecorderRunnerReply;$r.queue.Enqueue([pscustomobject]@{kind='STOP';payload=$null;reply=$stopReply});$r.queue.Enqueue([pscustomobject]@{kind='HANDOFF';payload=@{permit=$permit.permit;launcher=(Caller-Node);pin=(Caller-Pin)};reply=$handoffReply});$null=$r.wake.Set();$null=$f.SnapshotResume.Set();$acknowledged=($stopReply.done.WaitOne(1000)-and$handoffReply.done.WaitOne(1000));$stop=Stop-P2RecorderRunner $r;$handoff=$handoffReply.result;if($acknowledged-and!$handoff.lastHandoffAccepted){$null=& $release (Caller-Pin)};$stopReply.done.Dispose();$handoffReply.done.Dispose();$f.SnapshotResume.Dispose();@{acknowledged=$acknowledged;handoff=$handoff;callerReleases=$f.CallerReleases;workerReleases=$f.CallerWorkerReleases;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.equal(r.acknowledged,true);assert.equal(r.handoff.lastHandoffAccepted,false);assert.equal(r.callerReleases,1);assert.equal(r.workerReleases,0);assert.equal(r.stop.cleanup.verified,true);safe(r);
});
