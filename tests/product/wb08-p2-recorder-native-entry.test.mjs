import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const source=path.join(dir,'native-entry.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const seed=String.raw`
$config=@{install='C:\fixture';account='fixture\user';session=1;pollMs=1;maxCaptureMs=1500;maxCallMs=100}
$f=@{calls=[Collections.Generic.List[string]]::new();failPin=$false;failMetadata=$false;failRelease=$false;failDispose=$false;failDetach=$false;closed=$false;detached=$false;starts=0;disposes=0;releases=0;detaches=0}
$pin=[pscustomobject]@{Pid=[int]90;StartedUtc='2026-11-17T00:00:00.0000000Z'}
$launcher=[pscustomobject]@{mainPid=[int]90;startedUtc=$pin.StartedUtc;parentPid=[int]80;account='fixture\user';session=[int]1;exe=(Join-Path $env:SystemRoot 'System32\cmd.exe');handle=[long]0;visible=$false;role='CMD';argumentKind='START_PORTABLE'}
$gui=[pscustomobject]@{mainPid=[int]72;startedUtc='2026-11-17T00:00:00.0200000Z';parentPid=[int]71;account='fixture\user';session=[int]1;exe='C:\fixture\runtime\electron\electron.exe';handle=[long]444;visible=$true;role='GUI';argumentKind='INSTALL_ROOT'}
$process=[pscustomobject]@{Id=[int]90;State=$f}
$process|Add-Member ScriptMethod Dispose {$this.State.calls.Add('dispose');$this.State.disposes++;if($this.State.failDispose){throw 'PRIVATE_DISPOSE'}}
$provider=@{
 Pin={param($row)$f.calls.Add('pin');if($row.pid-isnot[int]-or$row.pid-ne90){throw 'PRIVATE_ROW'};if($f.failPin){throw 'PRIVATE_PIN'};$pin}.GetNewClosure()
 Metadata={param($held,$row)$f.calls.Add('metadata');if($null-ne$row){throw 'PRIVATE_ROW_METADATA'};if($f.failMetadata){throw 'PRIVATE_METADATA'};$launcher}.GetNewClosure()
 Release={param($held)$f.calls.Add('release');$f.releases++;if($f.failRelease){throw 'PRIVATE_RELEASE'};$f.closed=$true;$true}.GetNewClosure()
 Detach={param($held)$f.calls.Add('detach');$f.detaches++;if($f.failDetach){throw 'PRIVATE_DETACH'};$f.detached=$true;$true}.GetNewClosure()
 Remaining={$f.calls.Add('remaining');[pscustomobject]@{complete=$true;remaining=@(if(!$f.closed-and!$f.detached-and$f.starts-gt0-and!$f.failPin){90});error=$null;errors=@()}}.GetNewClosure()
}
$start={param($install)$f.calls.Add('start');$f.starts++;if($install-cne'C:\fixture'){throw 'PRIVATE_INSTALL'};$process}.GetNewClosure()
$runner=@{entryGate=[Threading.SemaphoreSlim]::new(1,1);callerRecovery=[Collections.Generic.List[object]]::new();accept=$true;handoffs=0;reports=0;permits=0;stops=0;report=[pscustomobject]@{status='READY';stopped=$false;generation='fixture-generation';lastHandoffAccepted=$false;guiCandidate=$null;nodes=@();uiaSamples=0;productStarts=0}}
function Get-P2RecorderRunnerReport($r){$r.reports++;$r.report}
function Request-P2RecorderRunnerPermit($r,$generation){$r.permits++;$r.report.status='CAPTURING';[pscustomobject]@{permit='fixture-permit';report=$r.report}}
function Set-P2RecorderRunnerLauncher($r,$permit,$node,$held){$r.handoffs++;$r.report.lastHandoffAccepted=$r.accept;$r.report.status=$(if($r.accept){'CAPTURED'}else{'BLOCKED'});$r.report.guiCandidate=$gui;$r.report.nodes=@($node,$gui);$r.report}
function Stop-P2RecorderRunner($r){$r.stops++;throw 'PRIVATE_UNREQUESTED_STOP'}
`;
function run(body){
 assert.ok(fs.existsSync(source),'P2_NATIVE_ENTRY_NOT_IMPLEMENTED');
 const files=['recorder.ps1','entry.ps1','native-entry.ps1'].map(f=>q(path.join(dir,f))).join(',');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);foreach($file in @(${files})){. ([scriptblock]::Create([IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true))))};${seed}${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const safe=r=>assert.doesNotMatch(JSON.stringify(r),/PRIVATE|commandLine|registry|windowTitle/iu);
const create='$callbacks=New-P2RecorderNativeEntryCallbacks $config $provider $start;';
const workerFixture=String.raw`
function New-NativeEntryWorkerFixture($Config){
 $script:shared=$Config.Fixture;$script:watch=[Diagnostics.Stopwatch]::StartNew();$script:owned=@{};$script:born=[DateTime]::Parse($Config.Born).ToUniversalTime()
 @{
  Clock={$script:watch.ElapsedMilliseconds};UtcNow={[DateTime]::UtcNow}
  Probe={[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}
  Snapshot={$rows=@([pscustomobject]@{pid=[int]4;parentPid=[int]0;name='System'});if($script:shared.Phase-ge1){$rows+=@([pscustomobject]@{pid=[int]71;parentPid=[int]90;name='electron.exe'},[pscustomobject]@{pid=[int]72;parentPid=[int]71;name='electron.exe'})};[pscustomobject]@{complete=$true;rows=$rows;error=$null;errors=@()}}
  Pin={param($row)$pin=[pscustomobject]@{Pid=$row.pid;StartedUtc=$script:born.AddMilliseconds($(if($row.pid-eq71){10}else{20})).ToString('o')};$script:owned[[string]$row.pid]=$pin;$pin}
  Metadata={param($pin,$row)$role=$(if($pin.Pid-eq71){'BOOTSTRAP'}else{'GUI'});[pscustomobject]@{mainPid=$pin.Pid;startedUtc=$pin.StartedUtc;parentPid=[int]$(if($pin.Pid-eq71){90}else{71});account='fixture\user';session=[int]1;exe='C:\fixture\runtime\electron\electron.exe';role=$role;argumentKind=$(if($pin.Pid-eq71){'PORTABLE_START'}else{'INSTALL_ROOT'});handle=[long]$(if($pin.Pid-eq72){444}else{0});visible=($pin.Pid-eq72)}}
  Exit={param($pin)[pscustomobject]@{checked=$true;exited=$false;exitUtc=$null;checkedUtc=[DateTime]::UtcNow.ToString('o')}}
  Release={param($pin)$script:owned.Remove([string]$pin.Pid);$script:shared.WorkerReleases++;$true}
  Remaining={[pscustomobject]@{complete=$true;remaining=@($script:owned.Values|ForEach-Object{$_.Pid});error=$null;errors=@()}}
 }
}
`;

test('caller starts once pins before metadata and normally disposes the launch wrapper',()=>{
 const r=run(create+`$h=& $callbacks.LaunchAndPin 'fixture-permit';$null=& $callbacks.ReleaseCaller $h.pin;$cleanup=& $callbacks.CleanupCaller;@{calls=@($f.calls.ToArray());starts=$f.starts;disposes=$f.disposes;releases=$f.releases;cleanup=$cleanup}|ConvertTo-Json -Depth 10`);
 assert.deepEqual(r.calls.slice(0,4),['start','pin','metadata','dispose']);assert.equal(r.starts,1);assert.equal(r.disposes,1);assert.equal(r.releases,1);assert.equal(r.cleanup.verified,true);safe(r);
});

test('one callback bundle refuses a second original-entry launch',()=>{
 const r=run(create+`$h=& $callbacks.LaunchAndPin 'fixture-permit';$failed=$false;try{$null=& $callbacks.LaunchAndPin 'fixture-permit'}catch{$failed=$true};$null=& $callbacks.ReleaseCaller $h.pin;@{failed=$failed;starts=$f.starts}|ConvertTo-Json`);
 assert.equal(r.failed,true);assert.equal(r.starts,1);
});

test('accepted handoff detaches caller tracking and caller cleanup never releases the worker pin',()=>{
 const r=run(create+`$h=& $callbacks.LaunchAndPin 'fixture-permit';$null=& $callbacks.AfterAccepted $h.pin;$a=& $callbacks.CleanupCaller;$b=& $callbacks.CleanupCaller;@{a=$a;b=$b;releases=$f.releases;detaches=$f.detaches}|ConvertTo-Json -Depth 10`);
 assert.equal(r.a.verified,true);assert.equal(r.b.verified,true);assert.equal(r.releases,0);assert.equal(r.detaches,1);safe(r);
});

test('function-local loading keeps callback helper dependencies reachable after the loader returns',()=>{
 const localFiles=['recorder.ps1','native-entry.ps1'].map(f=>q(path.join(dir,f))).join(',');
 const r=run(`function Load-FixtureCallbacks {foreach($file in @(${localFiles})){. ([scriptblock]::Create([IO.File]::ReadAllText($file)))};New-P2RecorderNativeEntryCallbacks $config $provider $start};$callbacks=Load-FixtureCallbacks;foreach($name in @('Find-P2NativeEntryResource','Release-P2NativeEntryResource','Detach-P2NativeEntryResource','Close-P2NativeEntryWrapper','Get-P2NativeEntryCallerCleanup','Read-P2RecorderProperty','Get-P2RecorderError')){Remove-Item -LiteralPath ('function:'+$name)};$h=& $callbacks.LaunchAndPin 'fixture-permit';$null=& $callbacks.ReleaseCaller $h.pin;$cleanup=& $callbacks.CleanupCaller;@{cleanup=$cleanup;starts=$f.starts;releases=$f.releases}|ConvertTo-Json -Depth 10`);
 assert.equal(r.cleanup.verified,true);assert.equal(r.starts,1);assert.equal(r.releases,1);safe(r);
});

test('returned ownership without an acknowledgement stays private and unverified',()=>{
 const r=run(create+`$h=& $callbacks.LaunchAndPin 'fixture-permit';$first=& $callbacks.CleanupCaller;$null=& $callbacks.ReleaseCaller $h.pin;$last=& $callbacks.CleanupCaller;@{first=$first;last=$last;releases=$f.releases}|ConvertTo-Json -Depth 10`);
 assert.equal(r.first.verified,false);assert.equal(r.first.remainingCount,1);assert.equal(r.last.verified,true);assert.equal(r.releases,1);safe(r);
});

for(const failRelease of [false,true])test('partial metadata failure '+(failRelease?'retains a refused release for retry':'normally releases its acquired pin'),()=>{
 const r=run(create+`$f.failMetadata=$true;$f.failRelease=$${failRelease};$failed=$false;try{$null=& $callbacks.LaunchAndPin 'fixture-permit'}catch{$failed=$true};$first=& $callbacks.CleanupCaller;$f.failRelease=$false;$last=& $callbacks.CleanupCaller;@{failed=$failed;first=$first;last=$last;disposes=$f.disposes;releases=$f.releases}|ConvertTo-Json -Depth 10`);
 assert.equal(r.failed,true);assert.equal(r.first.verified,!failRelease);assert.equal(r.last.verified,true);assert.equal(r.disposes,1);assert.equal(r.releases,failRelease?3:1);safe(r);
});

test('a wrapper that refuses Dispose stays privately recoverable and blocks cleanup until normal retry',()=>{
 const r=run(create+`$f.failDispose=$true;$failed=$false;try{$null=& $callbacks.LaunchAndPin 'fixture-permit'}catch{$failed=$true};$first=& $callbacks.CleanupCaller;$f.failDispose=$false;$last=& $callbacks.CleanupCaller;@{failed=$failed;first=$first;last=$last;disposes=$f.disposes;releases=$f.releases}|ConvertTo-Json -Depth 10`);
 assert.equal(r.failed,true);assert.equal(r.first.verified,false);assert.equal(r.last.verified,true);assert.equal(r.disposes,3);assert.equal(r.releases,1);safe(r);
});

test('accepted detach failure retries only tracking removal and never closes the accepted pin',()=>{
 const r=run(create+`$h=& $callbacks.LaunchAndPin 'fixture-permit';$f.failDetach=$true;$failed=$false;try{$null=& $callbacks.AfterAccepted $h.pin}catch{$failed=$true};$first=& $callbacks.CleanupCaller;$f.failDetach=$false;$last=& $callbacks.CleanupCaller;@{failed=$failed;first=$first;last=$last;releases=$f.releases;detaches=$f.detaches}|ConvertTo-Json -Depth 10`);
 assert.equal(r.failed,true);assert.equal(r.first.verified,false);assert.equal(r.last.verified,true);assert.equal(r.releases,0);assert.equal(r.detaches,3);safe(r);
});

test('Pin failure still disposes the launch wrapper and checks provider recovery resources',()=>{
 const r=run(create+`$f.failPin=$true;$failed=$false;try{$null=& $callbacks.LaunchAndPin 'fixture-permit'}catch{$failed=$true};$cleanup=& $callbacks.CleanupCaller;@{failed=$failed;cleanup=$cleanup;calls=@($f.calls.ToArray());disposes=$f.disposes;releases=$f.releases}|ConvertTo-Json -Depth 10`);
 assert.equal(r.failed,true);assert.equal(r.disposes,1);assert.equal(r.releases,0);assert.deepEqual(r.calls,['start','pin','dispose','remaining']);assert.equal(r.cleanup.verified,true);safe(r);
});

test('legacy orchestration uses one original launch and returns the captured anchor without stopping or sampling',()=>{
 const r=run(create+`$result=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99' $callbacks;@{result=$result;starts=$f.starts;releases=$f.releases;detaches=$f.detaches;stops=$runner.stops;handoffs=$runner.handoffs}|ConvertTo-Json -Depth 14`);
 assert.ok(r.result.anchor,JSON.stringify(r));assert.equal(r.result.anchor.mainPid,72);assert.equal(r.result.anchor.run,'p2-readiness-diag-20990101-99');assert.equal(r.result.anchor.parameters,'/d /c start-portable.cmd');assert.equal(r.result.callerCleanup.verified,true);assert.equal(r.starts,1);assert.equal(r.handoffs,1);assert.equal(r.releases,0);assert.equal(r.detaches,1);assert.equal(r.stops,0);assert.equal(r.result.report.uiaSamples,0);safe(r);
});

test('the actual runspace runner integrates with native caller callbacks and legacy projection using only fake sources',()=>{
 const r=run(`. ([scriptblock]::Create([IO.File]::ReadAllText(${q(path.join(dir,'runner.ps1'))})));$shared=[hashtable]::Synchronized(@{Phase=0;WorkerReleases=0});$born=[DateTime]::UtcNow.AddSeconds(-1);$config.maxGapMs=1000;$config.maxCallMs=1000;$config.maxCaptureMs=10000;$config.maxFrames=1500;$config.maxPins=32;$config.maxRecords=2000;$config.pollMs=10;$config.Fixture=$shared;$config.Born=$born.ToString('o');$pin.StartedUtc=$born.ToString('o');$launcher.startedUtc=$pin.StartedUtc;$provider.Metadata={param($held,$row)$f.calls.Add('metadata');$shared.Phase=1;$launcher}.GetNewClosure();$callbacks=New-P2RecorderNativeEntryCallbacks $config $provider $start;$real=Start-P2RecorderRunner -Config $config -ProviderFactory {param($c)New-NativeEntryWorkerFixture $c} -SetupScript ${q(workerFixture)} -ModuleRoot ${q(dir)};$result=$null;$stopped=$null;try{$result=Invoke-P2RecorderLegacyEntry $real $config 'p2-readiness-diag-20990101-99' $callbacks}finally{$stopped=Stop-P2RecorderRunner $real};@{result=$result;stopped=$stopped;runnerType=$real.GetType().FullName;starts=$f.starts;disposes=$f.disposes;callerReleases=$f.releases;workerReleases=$shared.WorkerReleases}|ConvertTo-Json -Depth 20`);
 assert.equal(r.runnerType,'System.Management.Automation.PSCustomObject');assert.ok(r.result.anchor,JSON.stringify(r));assert.equal(r.result.anchor.mainPid,72);assert.equal(r.result.callerCleanup.verified,true);assert.equal(r.starts,1);assert.equal(r.disposes,1);assert.equal(r.callerReleases,0);assert.equal(r.workerReleases,3);assert.equal(r.stopped.cleanup.verified,true);safe(r);
});

test('rejected worker handoff releases the caller pin and never supplies a legacy anchor',()=>{
 const r=run(create+`$runner.accept=$false;$result=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99' $callbacks;@{result=$result;releases=$f.releases;detaches=$f.detaches}|ConvertTo-Json -Depth 14`);
 assert.equal(r.result.anchor,null);assert.equal(r.result.callerCleanup.verified,true);assert.equal(r.releases,1);assert.equal(r.detaches,0);safe(r);
});

test('unexpected adapter failure retains callback recovery privately and returns only safe failure fields',()=>{
 const r=run(create+`function Invoke-P2RecorderLegacyAdapter($r,$c,$b,$launch,$release,$accepted){$null=& $launch 'fixture-permit';throw 'PRIVATE_ADAPTER'};$result=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99' $callbacks;@{result=$result;retained=$runner.Contains('nativeEntryCallbacks');releases=$f.releases}|ConvertTo-Json -Depth 14`);
 assert.equal(r.result.anchor,null);assert.equal(r.result.failure.code,'LEGACY_ENTRY_UNPROVEN');assert.equal(r.result.callerCleanup.verified,false);assert.equal(r.retained,true);assert.equal(r.releases,0);safe(r);
});

test('a second legacy binding cannot relabel the already captured launch',()=>{
 const r=run(create+`$null=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99' $callbacks;$failed=$false;try{$null=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-98' $callbacks}catch{$failed=$true};@{failed=$failed;starts=$f.starts;permits=$runner.permits}|ConvertTo-Json`);
 assert.equal(r.failed,true);assert.equal(r.starts,1);assert.equal(r.permits,1);
});

test('malformed provider recovery output cannot escape the caller cleanup projection',()=>{
 const r=run(`$provider.Remaining={[pscustomobject]@{complete=$false;remaining=@();error=$null;errors=@([pscustomobject]@{PRIVATE='PRIVATE_PAYLOAD'})}};`+create+`$cleanup=& $callbacks.CleanupCaller;$cleanup|ConvertTo-Json -Depth 10`);
 assert.equal(r.verified,false);assert.equal(r.providerRemaining.complete,false);assert.equal(r.errors.length,1);safe(r);
});

for(const binding of ['', 'fixture-binding', 'p2-readiness-diag-20261117-1'])test('invalid binding '+JSON.stringify(binding)+' cannot reach a launch callback',()=>{
 const r=run(create+`$failed=$false;try{$null=Invoke-P2RecorderLegacyEntry $runner $config ${q(binding)} $callbacks}catch{$failed=$true};@{failed=$failed;starts=$f.starts;permits=$runner.permits}|ConvertTo-Json`);
 assert.equal(r.failed,true);assert.equal(r.starts,0);assert.equal(r.permits,0);
});

test('default callbacks retain the exact original hidden cmd command through injected PowerShell command seams',()=>{
 const r=run(String.raw`$script:fixtureProvider=$provider;$script:fixtureProcess=$process;function New-P2NativeProvider($c,$dependencies,[string]$ModuleRoot){$f.moduleRoot=$ModuleRoot;$script:fixtureProvider};function Start-Process($FilePath,$WorkingDirectory,$ArgumentList,$WindowStyle,[switch]$PassThru){$f.launch=@{file=$FilePath;working=$WorkingDirectory;arguments=$ArgumentList;style=$WindowStyle;passThru=[bool]$PassThru};$f.starts++;$script:fixtureProcess};$callbacks=New-P2RecorderNativeEntryCallbacks $config $null $null 'C:\fixture-tools';$h=& $callbacks.LaunchAndPin 'fixture-permit';$null=& $callbacks.ReleaseCaller $h.pin;@{launch=$f.launch;disposes=$f.disposes;moduleRoot=$f.moduleRoot}|ConvertTo-Json -Depth 8`);
 assert.equal(r.launch.arguments,'/d /c start-portable.cmd');assert.equal(r.launch.working,'C:\\fixture');assert.equal(r.launch.style,'Hidden');assert.equal(r.launch.passThru,true);assert.ok(r.launch.file.toLowerCase().endsWith('\\system32\\cmd.exe'));assert.equal(r.disposes,1);assert.equal(r.moduleRoot,'C:\\fixture-tools');
});

test('the caller warms its default provider once before requesting a permit',()=>{
 const r=run(String.raw`
$provider.MetadataWarmup={$f.calls.Add('warmup');$true}.GetNewClosure()
$script:fixtureProvider=$provider
function New-P2NativeProvider($c,$dependencies,[string]$ModuleRoot){$script:fixtureProvider}
$callbacks=New-P2RecorderNativeEntryCallbacks $config $null $start
$before=@{calls=@($f.calls.ToArray());permits=$runner.permits;starts=$f.starts}
$null=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99' $callbacks
@{before=$before;permits=$runner.permits;starts=$f.starts;warmups=@($f.calls|Where-Object{$_-ceq'warmup'}).Count}|ConvertTo-Json -Depth 6
`);
 assert.deepEqual(r,{before:{calls:['warmup'],permits:0,starts:0},permits:1,starts:1,warmups:1});
});

test('a rejected default caller warmup refuses entry and checks provider recovery',()=>{
 const r=run(String.raw`
$provider.MetadataWarmup={$f.calls.Add('warmup');$false}.GetNewClosure()
$script:fixtureProvider=$provider
function New-P2NativeProvider($c,$dependencies,[string]$ModuleRoot){$script:fixtureProvider}
$reason=$null
try{$null=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99'}catch{$reason=$_.Exception.Message}
@{reason=$reason;calls=@($f.calls.ToArray());permits=$runner.permits;starts=$f.starts}|ConvertTo-Json -Depth 6
`);
 assert.deepEqual(r,{reason:'P2_NATIVE_ENTRY_WARMUP_UNPROVEN',calls:['warmup','remaining'],permits:0,starts:0});
});

test('explicitly supplied caller providers retain caller-managed warmup',()=>{
 const r=run(String.raw`
$provider.MetadataWarmup={throw 'PRIVATE_NOT_DEFAULT'}
$callbacks=New-P2RecorderNativeEntryCallbacks $config $provider $start
@{launch=($callbacks.LaunchAndPin-is[scriptblock]);calls=@($f.calls.ToArray())}|ConvertTo-Json -Depth 6
`);
 assert.deepEqual(r,{launch:true,calls:[]});
});

test('the native entry module has definitions only and no claims samples writes or force-stop APIs',()=>{
 assert.ok(fs.existsSync(source),'P2_NATIVE_ENTRY_NOT_IMPLEMENTED');
 const text=fs.readFileSync(source,'utf8');
 assert.doesNotMatch(text,/Invoke-P2SingleSample|Read-R17InitialSample|Write-P2NewJson|CreateDirectory|New-Item|Out-File|Set-Content|Stop-Process|\.Kill\(|\.CloseMainWindow\(/u);
 const r=run(`$t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${q(source)}),[ref]$t,[ref]$e);@{parseErrors=$e.Count;actions=@($ast.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count}|ConvertTo-Json`);
 assert.equal(r.parseErrors,0);assert.equal(r.actions,0);
});
