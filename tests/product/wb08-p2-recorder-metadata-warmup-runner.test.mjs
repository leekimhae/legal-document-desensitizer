import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const directory=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const setup=String.raw`
function Start-Process {throw 'FORBIDDEN_REAL_START'}
function Get-CimInstance {throw 'FORBIDDEN_REAL_QUERY'}
function Invoke-CimMethod {throw 'FORBIDDEN_REAL_OWNER'}
function New-MetadataWarmupFixture($Config){
 $script:f=$Config.Fixture;$script:owned=@{};$script:epoch=[DateTime]::Parse('2026-11-18T00:00:00Z').ToUniversalTime()
 $p=@{
  Clock={[long]$script:f.Now};UtcNow={$script:epoch.AddMilliseconds($script:f.Now)}
  Probe={$script:f.Probes++;$script:f.Events.Enqueue('probe');[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}
  Snapshot={$script:f.Snapshots++;$script:f.Events.Enqueue('snapshot');$rows=@([pscustomobject]@{pid=[int]4;parentPid=[int]0;name='System'});if($script:f.Active){$rows+=@([pscustomobject]@{pid=[int]71;parentPid=[int]90;name='electron.exe'})};[pscustomobject]@{complete=$true;rows=$rows;error=$null;errors=@()}}
  Pin={param($row)$script:f.Pins++;$pin=[pscustomobject]@{Pid=$row.pid;StartedUtc=$script:epoch.AddMilliseconds(10).ToString('o')};$script:owned[[string]$row.pid]=$pin;$pin}
  Metadata={param($pin,$row)$script:f.Metadata++;$script:f.Now+=$script:f.MetadataDelay;[pscustomobject]@{mainPid=$pin.Pid;startedUtc=$pin.StartedUtc;parentPid=$row.parentPid;account='fixture\user';session=[int]1;exe='C:\fixture\runtime\electron\electron.exe';role='BOOTSTRAP';argumentKind='PORTABLE_START';handle=[long]0;visible=$false}}
  Exit={param($pin)[pscustomobject]@{checked=$true;exited=$false;exitUtc=$null;checkedUtc=$script:epoch.AddMilliseconds($script:f.Now).ToString('o')}}
  Release={param($pin)$script:f.Releases++;$script:owned.Remove([string]$pin.Pid);$true}
  Remaining={
   $script:f.RemainingCalls++;$failed=($script:f.WarmupResources-gt0-and$script:f.FailCleanup)
   if(!$failed){$script:f.WarmupResources=0}
   [pscustomobject]@{complete=(!$failed);remaining=@($script:owned.Values|ForEach-Object{$_.Pid});error=$null;errors=@()}
  }
 }
 if($script:f.Mode-cne'absent'){
  $p.MetadataWarmup={
   $script:f.Warmups++;$script:f.Events.Enqueue('warmup');$script:f.Now+=$script:f.WarmupDelay
   if($script:f.Mode-ceq'throw'){$script:f.WarmupResources=1;throw [UnauthorizedAccessException]::new('PRIVATE_WARMUP_FAILURE')}
   if($script:f.Mode-ceq'write-error'){Write-Error 'PRIVATE_NONTERMINATING_WARMUP'}
   if($script:f.Mode-ceq'false-result'){return $false}
   if($script:f.Mode-ceq'null-result'){return $null}
   if($script:f.Mode-ceq'number-result'){return 1}
   if($script:f.Mode-ceq'object-result'){return [pscustomobject]@{raw='PRIVATE_WARMUP_RESULT'}}
   $true
  }
  if($script:f.Mode-ceq'null'){$p.MetadataWarmup=$null}
  if($script:f.Mode-ceq'number'){$p.MetadataWarmup=1}
  if($script:f.Mode-ceq'object'){$p.MetadataWarmup=[pscustomobject]@{raw='PRIVATE_NON_CALLBACK'}}
 }
 $p
}
`;
function ps(body,{mode='good',warmupDelay=0,metadataDelay=0,failCleanup=false}={}){
 const modules=['recorder.ps1','runner.ps1'].map(n=>q(path.join(directory,n))).join(',');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);foreach($file in @(${modules})){$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'WARMUP_FIXTURE_PARSE'};foreach($f in $a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($f.Extent.Text))}};$fixture=[hashtable]::Synchronized(@{Mode=${q(mode)};Now=[long]0;WarmupDelay=[long]${warmupDelay};MetadataDelay=[long]${metadataDelay};Warmups=0;Probes=0;Snapshots=0;Pins=0;Metadata=0;Releases=0;RemainingCalls=0;WarmupResources=0;FailCleanup=$${failCleanup};Active=$false;Events=[Collections.Concurrent.ConcurrentQueue[string]]::new()});$config=@{install='C:\\fixture';account='fixture\\user';session=[int]1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200;Fixture=$fixture};$runner=Start-P2RecorderRunner -Config $config -ProviderFactory {param($Config)New-MetadataWarmupFixture $Config} -SetupScript ${q(setup)} -ModuleRoot ${q(directory)};$terminal=$null;try{${body}}finally{$fixture.FailCleanup=$false;if(!$runner.disposed){$terminal=Stop-P2RecorderRunner $runner}}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);const value=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));assert.doesNotMatch(JSON.stringify(value),/PRIVATE_|FORBIDDEN_REAL|commandLine|queryHandle|nativeHandle/iu);return value;
}

test('optional warmup runs once before Probe and both baselines and is not repeated by permit or Stop',()=>{
 const r=ps(`$ready=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $ready.generation;$stop=Stop-P2RecorderRunner $runner;@{ready=$ready;grant=$grant;stop=$stop;warmups=$fixture.Warmups;probes=$fixture.Probes;events=@($fixture.Events.ToArray())}|ConvertTo-Json -Depth 20`);
 assert.equal(r.ready.status,'READY');assert.equal(r.warmups,1);assert.equal(r.probes,1);assert.deepEqual(r.events.slice(0,4),['warmup','probe','snapshot','snapshot']);assert.ok(r.grant.permit);assert.equal(r.stop.cleanup.verified,true);assert.equal(r.events.filter(e=>e==='warmup').length,1);
});

test('providers without a warmup field keep the prior startup and permit behavior',()=>{
 const r=ps(`$ready=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $ready.generation;$stop=Stop-P2RecorderRunner $runner;@{ready=$ready.status;permit=$grant.permit;warmups=$fixture.Warmups;probes=$fixture.Probes;events=@($fixture.Events.ToArray());stop=$stop}|ConvertTo-Json -Depth 20`,{mode:'absent'});
 assert.equal(r.ready,'READY');assert.ok(r.permit);assert.equal(r.warmups,0);assert.equal(r.probes,1);assert.deepEqual(r.events.slice(0,3),['probe','snapshot','snapshot']);assert.equal(r.stop.cleanup.verified,true);
});

for(const mode of ['null','number','object'])test('an explicit '+mode+' warmup is rejected before any readiness source call',()=>{
 const r=ps(`$before=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $before.generation;$stop=Stop-P2RecorderRunner $runner;@{before=$before;grant=$grant;stop=$stop;warmups=$fixture.Warmups;probes=$fixture.Probes;snapshots=$fixture.Snapshots}|ConvertTo-Json -Depth 20`,{mode});
 assert.equal(r.before.status,'BLOCKED');assert.ok(['METADATA_WARMUP'].includes(r.before.failure.stage));assert.equal(r.grant.permit,null);assert.equal(r.warmups,0);assert.equal(r.probes,0);assert.equal(r.snapshots,0);assert.equal(r.stop.cleanup.verified,true);assert.deepEqual(r.stop.failure,r.before.failure);
});

for(const mode of ['throw','write-error'])test(mode+' warmup failure blocks READY and the one-shot permit',()=>{
 const r=ps(`$before=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $before.generation;$stop=Stop-P2RecorderRunner $runner;@{before=$before;grant=$grant;stop=$stop;warmups=$fixture.Warmups;probes=$fixture.Probes;snapshots=$fixture.Snapshots;remainingCalls=$fixture.RemainingCalls;warmupResources=$fixture.WarmupResources}|ConvertTo-Json -Depth 20`,{mode});
 assert.equal(r.before.status,'BLOCKED');assert.ok(['METADATA_WARMUP'].includes(r.before.failure.stage));assert.equal(r.grant.permit,null);assert.equal(r.warmups,1);assert.equal(r.probes,0);assert.equal(r.snapshots,0);assert.equal(r.stop.cleanup.verified,true);assert.deepEqual(r.stop.failure,r.before.failure);assert.ok(r.remainingCalls>=1);assert.equal(r.warmupResources,0);
});

for(const mode of ['false-result','null-result','number-result','object-result'])test(mode+' cannot replace the required CLR boolean true warmup acknowledgement',()=>{
 const r=ps(`$before=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $before.generation;$stop=Stop-P2RecorderRunner $runner;@{before=$before;grant=$grant;stop=$stop;warmups=$fixture.Warmups;probes=$fixture.Probes;snapshots=$fixture.Snapshots}|ConvertTo-Json -Depth 20`,{mode});
 assert.equal(r.before.status,'BLOCKED');assert.equal(r.before.failure.stage,'METADATA_WARMUP');assert.equal(r.grant.permit,null);assert.equal(r.warmups,1);assert.equal(r.probes,0);assert.equal(r.snapshots,0);assert.equal(r.stop.cleanup.verified,true);assert.deepEqual(r.stop.failure,r.before.failure);
});

test('a startup warmup failure remains the first error when normal cleanup initially refuses',()=>{
 const r=ps(`$before=Get-P2RecorderRunnerReport $runner;$failedStop=Stop-P2RecorderRunner $runner;$fixture.FailCleanup=$false;$last=Stop-P2RecorderRunner $runner;@{before=$before;failedStop=$failedStop;last=$last;warmups=$fixture.Warmups;remainingCalls=$fixture.RemainingCalls;resources=$fixture.WarmupResources}|ConvertTo-Json -Depth 20`,{mode:'throw',failCleanup:true});
 assert.equal(r.before.status,'BLOCKED');assert.ok(['METADATA_WARMUP'].includes(r.before.failure.stage));assert.equal(r.failedStop.cleanup.verified,false);assert.equal(r.last.cleanup.verified,true);assert.deepEqual(r.failedStop.failure,r.before.failure);assert.deepEqual(r.last.failure,r.before.failure);assert.equal(r.resources,0);assert.equal(r.warmups,1);
});

test('cold work before initialization can advance the clock without changing active100ms and1500ms budgets',()=>{
 const r=ps(`$ready=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $ready.generation;$stop=Stop-P2RecorderRunner $runner;@{ready=$ready;permit=$grant.permit;now=$fixture.Now;warmups=$fixture.Warmups;stop=$stop;config=@{maxCallMs=$config.maxCallMs;maxGapMs=$config.maxGapMs;maxCaptureMs=$config.maxCaptureMs}}|ConvertTo-Json -Depth 20`,{warmupDelay:4000});
 assert.equal(r.ready.status,'READY');assert.equal(r.warmups,1);assert.equal(r.now,4000);assert.ok(r.permit);assert.deepEqual(r.config,{maxCallMs:100,maxGapMs:100,maxCaptureMs:1500});assert.equal(r.stop.cleanup.verified,true);
});

test('warmup success cannot excuse a later101ms metadata call and its owned pin still closes once',()=>{
 const r=ps(`$ready=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $ready.generation;$fixture.Active=$true;$wait=[Diagnostics.Stopwatch]::StartNew();do{$blocked=Get-P2RecorderRunnerReport $runner;if($blocked.status-ceq'BLOCKED'){break};Start-Sleep -Milliseconds 5}while($wait.ElapsedMilliseconds-lt2000);$last=Stop-P2RecorderRunner $runner;@{ready=$ready.status;permit=$grant.permit;blocked=$blocked;last=$last;warmups=$fixture.Warmups;pins=$fixture.Pins;metadata=$fixture.Metadata;releases=$fixture.Releases}|ConvertTo-Json -Depth 20`,{warmupDelay:4000,metadataDelay:101});
 assert.equal(r.ready,'READY');assert.ok(r.permit);assert.equal(r.blocked.status,'BLOCKED');assert.equal(r.blocked.failure.code,'CAPTURE_UNPROVEN');assert.equal(r.blocked.failure.stage,'METADATA');assert.equal(r.blocked.guiCandidate,null);assert.equal(r.warmups,1);assert.equal(r.pins,1);assert.equal(r.metadata,1);assert.equal(r.releases,1);assert.equal(r.last.cleanup.verified,true);assert.deepEqual(r.last.failure,r.blocked.failure);
});

for(const [label,advance] of [['poll gap',101],['capture deadline',1500]])test('warmup success cannot reopen a '+label+' budget after permit',()=>{
 const r=ps(`$ready=Get-P2RecorderRunnerReport $runner;$grant=Request-P2RecorderRunnerPermit $runner $ready.generation;$fixture.Now+=[long]${advance};$wait=[Diagnostics.Stopwatch]::StartNew();do{$blocked=Get-P2RecorderRunnerReport $runner;if($blocked.status-ceq'BLOCKED'){break};Start-Sleep -Milliseconds 5}while($wait.ElapsedMilliseconds-lt2000);$last=Stop-P2RecorderRunner $runner;@{ready=$ready.status;permit=$grant.permit;blocked=$blocked;last=$last;warmups=$fixture.Warmups;pins=$fixture.Pins;metadata=$fixture.Metadata}|ConvertTo-Json -Depth 20`,{warmupDelay:4000});
 assert.equal(r.ready,'READY');assert.ok(r.permit);assert.equal(r.blocked.status,'BLOCKED');assert.equal(r.blocked.failure.code,'CAPTURE_UNPROVEN');assert.equal(r.blocked.guiCandidate,null);assert.equal(r.warmups,1);assert.equal(r.pins,0);assert.equal(r.metadata,0);assert.equal(r.last.cleanup.verified,true);
});
