import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const extension=path.resolve('tools/wb08/p2-baseline-measurement/baseline-observation.ps1');
const frozen=path.resolve('artifacts/WB-08/p2-eighth-20261118/p2-readiness-diag-20261118-08/tools');
const refreshRoot=path.resolve('artifacts/WB-08/p2-refresh-measurement-20261118-01/tools');
const q=value=>"'"+value.replaceAll("'","''")+"'";
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function measure({mode='normal',rowMs=0,secondMs=10,badClockAt=0,badClock='throw'}={}) {
  assert.ok(fs.existsSync(extension),'P2_BASELINE_OBSERVATION_NOT_IMPLEMENTED');
  for(const [directory,name] of [[frozen,'recorder.ps1'],[refreshRoot,'observation.ps1']]) {
    const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
    assert.equal(sha(fs.readFileSync(path.join(directory,name))),manifest.files.find(row=>row.name===name).sha256);
  }
  const specification=JSON.stringify({mode,rowMs,secondMs,badClockAt,badClock});
  const code=String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$spec=${q(specification)}|ConvertFrom-Json
foreach($file in @(${q(path.join(refreshRoot,'observation.ps1'))},${q(extension)})){
 $text=[IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true));$tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
 if($errors.Count-or@($ast.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'BASELINE_DEFINITIONS_REQUIRED'}
 . ([scriptblock]::Create($text))
}
$original=[IO.File]::ReadAllText(${q(path.join(frozen,'recorder.ps1'))},[Text.UTF8Encoding]::new($false,$true))
$instrumented=New-P2BaselineRecorderSource -Source $original
. ([scriptblock]::Create($instrumented))
$fixture=@{Spec=$spec;Ms=[long]0;Clocks=0;Probes=0;Snapshots=0;Pins=0;Metadata=0;Remaining=0;NameReads=0}
$global:P2BaselineFakeFixture=$fixture
$provider=@{
 Clock={
  $fixture.Clocks++
  if($fixture.Clocks-eq$fixture.Spec.badClockAt){
   if($fixture.Spec.badClock-ceq'throw'){throw [InvalidOperationException]::new('PRIVATE_CLOCK_MESSAGE')}
   if($fixture.Spec.badClock-ceq'noninteger'){return [double]1.5}
   return [long]0
  }
  return [long]$fixture.Ms
 }.GetNewClosure()
 Probe={$fixture.Probes++;[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}.GetNewClosure()
 Snapshot={
  $fixture.Snapshots++;$index=$fixture.Snapshots
  $fixture.Ms+=$(if($index-eq2){[long]$fixture.Spec.secondMs}else{[long]10})
  if($index-eq2-and$fixture.Spec.mode-ceq'second-source-error'){throw [InvalidOperationException]::new('PRIVATE_SNAPSHOT_MESSAGE')}
  $row=[pscustomobject]@{pid=[int]4;parentPid=[int]0;name='System'}
  if($index-eq1){
   $row.PSObject.Properties.Remove('name')
   $row|Add-Member ScriptProperty name {
    $global:P2BaselineFakeFixture.NameReads++
    $global:P2BaselineFakeFixture.Ms+=[long]$global:P2BaselineFakeFixture.Spec.rowMs
    if($global:P2BaselineFakeFixture.Spec.mode-ceq'row-getter-error'){throw [InvalidOperationException]::new('PRIVATE_ROW_GETTER')}
    if($global:P2BaselineFakeFixture.Spec.mode-ceq'candidate'){return 'cmd.exe'}
    return 'System'
   }
   if($fixture.Spec.mode-ceq'row-invalid'){$row.pid='PRIVATE_BAD_PID'}
  }
  [pscustomobject]@{complete=$true;rows=@($row);error=$null;errors=@()}
 }.GetNewClosure()
 Pin={$fixture.Pins++;throw 'FORBIDDEN_PIN'}.GetNewClosure()
 Metadata={$fixture.Metadata++;throw 'FORBIDDEN_METADATA'}.GetNewClosure()
 Release={throw 'FORBIDDEN_RELEASE'}
 Remaining={$fixture.Remaining++;[pscustomobject]@{complete=$true;remaining=@();error=$null;errors=@()}}.GetNewClosure()
}
$config=@{install='C:\fixture';account='fixture\user';session=[int]1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
$state=New-P2RecorderState $config;$measurement=New-P2BaselineObservationState;$state.refreshMeasurement=$measurement
Initialize-P2Recorder $state $provider
$initial=Get-P2RecorderReport $state;$coreClocks=$fixture.Clocks
Stop-P2Recorder $state $provider
$report=Get-P2BaselineObservationReport $measurement
[ordered]@{report=$report;refresh=(Get-P2RefreshMeasurementReport $measurement);initial=$initial;stopped=(Get-P2RecorderReport $state);coreClocks=$coreClocks;finalClocks=$fixture.Clocks;probeCalls=$fixture.Probes;snapshotCalls=$fixture.Snapshots;pinCalls=$fixture.Pins;metadataCalls=$fixture.Metadata;remainingCalls=$fixture.Remaining;nameReads=$fixture.NameReads}|ConvertTo-Json -Depth 20
`;
  const bootstrap="$ErrorActionPreference='Stop';$code=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));& ([scriptblock]::Create($code))";
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(bootstrap,'utf16le').toString('base64')],{
    input:Buffer.from(code).toString('base64'),encoding:'utf8',windowsHide:true,timeout:20000,
  });
  assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
  const value=JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
  assert.doesNotMatch(JSON.stringify(value),/PRIVATE_|FORBIDDEN_|commandLine|InnerException|nativeHandle|rawFrame/iu);
  assert.equal(value.pinCalls,0);assert.equal(value.metadataCalls,0);assert.equal(value.probeCalls,1);
  assert.equal(value.remainingCalls,1);assert.equal(value.nameReads,1);
  assert.equal(value.stopped.cleanup.verified,true);assert.deepEqual(value.stopped.failure,value.initial.failure);
  return value;
}

function audit(result,passed) {
  const row=result.report.firstRowAudit;
  assert.equal(row.started,true);assert.equal(row.passed,passed);assert.equal(row.totalRows,1);
  assert.equal(row.validatedRows,passed?1:null);
  assert.ok(Number.isSafeInteger(row.elapsedTicks)&&row.elapsedTicks>=0);
  assert.ok(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);
  return row;
}

test('the independent baseline observation extension exists',()=>{
  assert.ok(fs.existsSync(extension),'P2_BASELINE_OBSERVATION_NOT_IMPLEMENTED');
});

test('frozen08 and frozen refresh observation complete both baselines with nine original clocks',()=>{
  const result=measure();const row=audit(result,true),entry=result.report.secondEntry;
  assert.equal(result.initial.status,'READY');assert.equal(row.failureCode,null);assert.equal(result.report.firstFailureCode,null);
  assert.equal(result.coreClocks,9);assert.equal(result.finalClocks,11);assert.equal(result.snapshotCalls,2);
  assert.equal(entry.entered,true);assert.equal(entry.entryMs,10);assert.equal(entry.previousLastFrameMs,10);
  assert.equal(entry.entryGapMs,0);assert.equal(entry.reasonCode,null);assert.equal(entry.snapshotEntered,true);
});

test('first-frame invalid identity is recorded after SNAPSHOT accounting and before any second source',()=>{
  const result=measure({mode:'row-invalid'});const row=audit(result,false);
  assert.equal(row.failureCode,'P2_RECORDER_ROW_INVALID');assert.equal(result.report.firstFailureCode,'P2_RECORDER_ROW_INVALID');
  assert.equal(result.initial.frameCount,1);assert.equal(result.initial.records.filter(row=>row.kind==='SNAPSHOT').length,1);
  assert.equal(result.report.secondEntry.entered,false);assert.equal(result.snapshotCalls,1);
  assert.equal(result.coreClocks,5);assert.equal(result.finalClocks,7);
});

test('a first-row getter failure remains a safe audit failure without rereading the getter',()=>{
  const result=measure({mode:'row-getter-error'});const row=audit(result,false);
  assert.equal(row.failureCode,'P2_BASELINE_ROW_AUDIT_FAILED');assert.equal(result.report.secondEntry.entered,false);
  assert.equal(result.snapshotCalls,1);assert.equal(result.coreClocks,5);assert.equal(result.finalClocks,7);
});

test('a valid candidate row finishes its audit but stops at the existing cap before Pin or Metadata',()=>{
  const result=measure({mode:'candidate'});audit(result,true);
  assert.equal(result.report.firstFailureCode,'P2_REFRESH_BASELINE_CANDIDATE');
  assert.equal(result.report.secondEntry.entered,false);assert.equal(result.snapshotCalls,1);
  assert.equal(result.coreClocks,5);assert.equal(result.finalClocks,7);
});

test('audit work reaching second-entry gap101ms leaves the second source unentered',()=>{
  const result=measure({rowMs:101});audit(result,true);const entry=result.report.secondEntry;
  assert.equal(entry.entered,true);assert.equal(entry.entryMs,111);assert.equal(entry.previousLastFrameMs,10);
  assert.equal(entry.entryGapMs,101);assert.equal(entry.reasonCode,'P2_RECORDER_POLL_LAGGED_ENTRY');
  assert.equal(entry.snapshotEntered,false);assert.equal(result.snapshotCalls,1);assert.equal(result.initial.frameCount,1);
  assert.equal(result.coreClocks,6);assert.equal(result.finalClocks,8);
});

test('exactly100ms entry and completed gaps remain allowed without adding clocks',()=>{
  const result=measure({rowMs:100,secondMs:0});audit(result,true);
  assert.equal(result.initial.status,'READY');assert.equal(result.report.secondEntry.entryGapMs,100);
  assert.equal(result.report.secondEntry.snapshotEntered,true);assert.equal(result.coreClocks,9);assert.equal(result.finalClocks,11);
});

for(const badClock of ['throw','backwards','noninteger'])test('second-entry '+badClock+' clock cannot enter another snapshot',()=>{
  const result=measure({badClockAt:6,badClock});audit(result,true);const entry=result.report.secondEntry;
  assert.equal(entry.entered,true);assert.equal(entry.entryMs,null);assert.equal(entry.entryGapMs,null);
  assert.equal(entry.snapshotEntered,false);assert.equal(result.snapshotCalls,1);assert.equal(result.coreClocks,6);assert.equal(result.finalClocks,8);
  assert.equal(entry.reasonCode,badClock==='throw'?'P2_REFRESH_CLOCK_SOURCE_ERROR':'P2_RECORDER_CLOCK_INVALID');
});

test('second provider preclock failure is distinct from frame entry and does not enter the source',()=>{
  const result=measure({badClockAt:7});audit(result,true);const entry=result.report.secondEntry;
  assert.equal(entry.entryMs,10);assert.equal(entry.entryGapMs,0);assert.equal(entry.snapshotEntered,false);
  assert.equal(result.snapshotCalls,1);assert.equal(result.coreClocks,7);assert.equal(result.finalClocks,9);
});

test('a second source exception records entry without inventing its postclock',()=>{
  const result=measure({mode:'second-source-error'});audit(result,true);const entry=result.report.secondEntry;
  assert.equal(entry.entered,true);assert.equal(entry.snapshotEntered,true);
  assert.equal(result.report.firstFailureCode,'P2_REFRESH_SNAPSHOT_SOURCE_ERROR');
  assert.equal(result.snapshotCalls,2);assert.equal(result.coreClocks,7);assert.equal(result.finalClocks,9);
});
