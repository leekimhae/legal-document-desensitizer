import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const observation = path.resolve('tools/wb08/p2-refresh-measurement/observation.ps1');
const frozen = path.resolve('artifacts/WB-08/p2-seventh-20261118/p2-readiness-diag-20261118-07/tools');
const q = value => "'" + value.replaceAll("'", "''") + "'";
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function measure({mode='normal', beforeRefresh=40, thirdMs=10, badClockAt=0, badClock='backwards'}={}) {
  assert.ok(fs.existsSync(observation), 'P2_REFRESH_OBSERVATION_NOT_IMPLEMENTED');
  const manifest=JSON.parse(fs.readFileSync(path.join(frozen,'manifest.json'),'utf8'));
  for(const name of ['recorder.ps1','runner.ps1']) {
    assert.equal(sha(fs.readFileSync(path.join(frozen,name))),manifest.files.find(row=>row.name===name).sha256);
  }
  const spec=JSON.stringify({mode,beforeRefresh,thirdMs,badClockAt,badClock});
  const code=String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$spec=${q(spec)}|ConvertFrom-Json
$tokens=$null;$errors=$null
$observationText=[IO.File]::ReadAllText(${q(observation)},[Text.UTF8Encoding]::new($false,$true))
$observationAst=[Management.Automation.Language.Parser]::ParseInput($observationText,[ref]$tokens,[ref]$errors)
if($errors.Count-or@($observationAst.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'OBSERVATION_DEFINITIONS_REQUIRED'}
. ([scriptblock]::Create($observationText))
$original=[IO.File]::ReadAllText(${q(path.join(frozen,'recorder.ps1'))},[Text.UTF8Encoding]::new($false,$true))
$instrumented=New-P2RefreshMeasurementRecorderSource -Source $original
. ([scriptblock]::Create($instrumented))
$runnerText=[IO.File]::ReadAllText(${q(path.join(frozen,'runner.ps1'))},[Text.UTF8Encoding]::new($false,$true))
$runnerAst=[Management.Automation.Language.Parser]::ParseInput($runnerText,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'FROZEN_RUNNER_PARSE'}
foreach($function in @($runnerAst.FindAll({param($node)$node-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($function.Extent.Text))}
$fixture=@{Ms=[long]0;ClockCalls=0;Snapshots=0;Probes=0;Pins=0;Metadata=0;Remaining=0;GetterReads=0;Spec=$spec}
$global:P2RefreshFakeFixture=$fixture
$provider=@{
 Clock={
  $fixture.ClockCalls++
  if($fixture.ClockCalls-eq$fixture.Spec.badClockAt){
   if($fixture.Spec.badClock-ceq'throw'){throw [InvalidOperationException]::new('PRIVATE_CLOCK_MESSAGE')}
   if($fixture.Spec.badClock-ceq'noninteger'){return [double]1.5}
   return [long]0
  }
  return [long]$fixture.Ms
 }.GetNewClosure()
 Probe={$fixture.Probes++;[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}.GetNewClosure()
 Snapshot={
  $fixture.Snapshots++
  $index=$fixture.Snapshots
  $fixture.Ms+=$(if($index-eq3){[long]$fixture.Spec.thirdMs}else{[long]10})
  if($index-eq3-and$fixture.Spec.mode-ceq'source-error'){throw [InvalidOperationException]::new('PRIVATE_SOURCE_MESSAGE')}
  $row=[pscustomobject]@{pid=[int]4;parentPid=[int]0;name='System'}
  $result=[pscustomobject]@{complete=$true;rows=@($row);error=$null;errors=@()}
  if($index-eq3){switch -CaseSensitive ($fixture.Spec.mode){
   'incomplete' {$result.complete=$false}
   'empty-rows' {$result.rows=@()}
   'nonarray-rows' {$result.rows='PRIVATE_ROWS'}
   'source-error-field' {$result.error=[pscustomobject]@{raw='PRIVATE_ERROR_VALUE'}}
   'errors-present' {$result.errors=@('PRIVATE_ERRORS_VALUE')}
   'invalid-row' {$result.rows=@([pscustomobject]@{pid='PRIVATE_PID';parentPid=[int]0;name='System'})}
   'candidate' {$result.rows=@([pscustomobject]@{pid=[int]777;parentPid=[int]1;name='cmd.exe'})}
   'poison-complete' {$result.PSObject.Properties.Remove('complete');$result|Add-Member ScriptProperty complete {$global:P2RefreshFakeFixture.GetterReads++;throw [InvalidOperationException]::new('PRIVATE_COMPLETE_GETTER')}}
  }}
  return $result
 }.GetNewClosure()
 Pin={$fixture.Pins++;throw 'FORBIDDEN_PIN'}.GetNewClosure()
 Metadata={$fixture.Metadata++;throw 'FORBIDDEN_METADATA'}.GetNewClosure()
 Release={throw 'FORBIDDEN_RELEASE'}
 Remaining={$fixture.Remaining++;[pscustomobject]@{complete=$true;remaining=@();error=$null;errors=@()}}.GetNewClosure()
}
$config=@{install='C:\fixture';account='fixture\user';session=[int]1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
$state=New-P2RecorderState $config
$measurement=New-P2RefreshMeasurementState
$state.refreshMeasurement=$measurement
Initialize-P2Recorder $state $provider
$issued=Get-P2RecorderReport $state
$fixture.Ms=[long]$spec.beforeRefresh
Update-P2RecorderRunnerReady $state $provider
$refreshStatus=$state.status;$firstFailure=$state.failure;$clockCore=$fixture.ClockCalls
Stop-P2Recorder $state $provider
$report=Get-P2RefreshMeasurementReport -Measurement $measurement
[ordered]@{report=$report;initialStatus=$issued.status;refreshStatus=$refreshStatus;frameCount=$state.frameCount;clockCore=$clockCore;clockFinal=$fixture.ClockCalls;probeCalls=$fixture.Probes;snapshotCalls=$fixture.Snapshots;pinCalls=$fixture.Pins;metadataCalls=$fixture.Metadata;remainingCalls=$fixture.Remaining;getterReads=$fixture.GetterReads;firstFailure=$firstFailure;stop=(Get-P2RecorderReport $state)}|ConvertTo-Json -Depth 20
`;
  const bootstrap="$ErrorActionPreference='Stop';$source=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));& ([scriptblock]::Create($source))";
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(bootstrap,'utf16le').toString('base64')],{
    input:Buffer.from(code).toString('base64'),encoding:'utf8',windowsHide:true,timeout:20000,
  });
  assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
  const value=JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
  assert.doesNotMatch(JSON.stringify(value),/PRIVATE_|FORBIDDEN_|commandLine|InnerException|nativeHandle|rawFrame/iu);
  assert.equal(value.pinCalls,0);
  assert.equal(value.metadataCalls,0);
  assert.equal(value.probeCalls,1);
  assert.equal(value.remainingCalls,1);
  assert.equal(value.stop.cleanup.verified,true);
  assert.deepEqual(value.stop.failure,value.firstFailure);
  return value;
}

const third = result => {
  assert.equal(result.report.frameCount,3);
  assert.equal(result.report.frames.length,3);
  const frame=result.report.frames[2];
  if(frame.pass) assert.equal(frame.error,null);
  else {
    assert.deepEqual(Object.keys(frame.error).sort(),['code','stage','pid','errorType','hresult','nativeErrorCode'].sort());
    assert.equal(frame.error.code,'P2_REFRESH_FRAME_FAILED');
    assert.equal(frame.error.stage,'SNAPSHOT');
    assert.equal(frame.error.pid,null);
    assert.equal(typeof frame.error.errorType,'string');
    assert.ok(frame.error.errorType.length>0);
    assert.equal(typeof frame.error.hresult,'number');
    assert.ok(frame.error.nativeErrorCode===null||Number.isInteger(frame.error.nativeErrorCode));
  }
  return frame;
};

test('the definition-only READY refresh observation source exists', () => {
  assert.ok(fs.existsSync(observation), 'P2_REFRESH_OBSERVATION_NOT_IMPLEMENTED');
});

test('frozen07 baseline and one refresh preserve all thirteen original clocks and three snapshots',()=>{
  const result=measure();const frame=third(result);
  assert.equal(result.initialStatus,'READY');assert.equal(result.refreshStatus,'READY');
  assert.equal(result.clockCore,13);assert.equal(result.clockFinal,15);assert.equal(result.snapshotCalls,3);
  assert.equal(result.frameCount,3);assert.equal(frame.pass,true);assert.deepEqual(frame.reasonCodes,[]);
  assert.equal(frame.baseline,true);assert.equal(frame.entryMs,40);assert.equal(frame.previousLastFrameMs,20);
  assert.equal(frame.providerBeforeMs,40);assert.equal(frame.providerAfterMs,50);assert.equal(frame.providerElapsedMs,10);
  assert.equal(frame.entryGapMs,20);assert.equal(frame.frameGapMs,30);assert.equal(frame.rowCount,1);
  assert.equal(frame.candidateCount,0);assert.equal(frame.complete,true);assert.equal(frame.rowsIsArray,true);
});

test('exactly100ms source and completed frame gap retain the original inclusive boundary',()=>{
  const result=measure({beforeRefresh:20,thirdMs:100});const frame=third(result);
  assert.equal(frame.pass,true);assert.equal(frame.providerElapsedMs,100);assert.equal(frame.frameGapMs,100);
  assert.equal(result.clockCore,13);assert.equal(result.clockFinal,15);assert.equal(result.refreshStatus,'READY');
});

test('one101ms snapshot fails the call guard without a diagnostic clock reread',()=>{
  const result=measure({beforeRefresh:20,thirdMs:101});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_RECORDER_CALL_LAGGED'));
  assert.equal(frame.providerElapsedMs,101);assert.equal(result.clockCore,12);assert.equal(result.clockFinal,14);
  assert.equal(result.snapshotCalls,3);assert.equal(result.refreshStatus,'BLOCKED');
});

test('entry gap101ms rejects before the third source and before the original frame increment',()=>{
  const result=measure({beforeRefresh:121,thirdMs:0});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_RECORDER_POLL_LAGGED_ENTRY'));
  assert.equal(frame.entryGapMs,101);assert.equal(frame.providerBeforeMs,null);assert.equal(frame.providerAfterMs,null);
  assert.equal(result.frameCount,2);assert.equal(result.snapshotCalls,2);assert.equal(result.clockCore,10);assert.equal(result.clockFinal,12);
});

test('a fast source can fail completed frame gap101ms independently of call duration',()=>{
  const result=measure({beforeRefresh:110,thirdMs:11});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_RECORDER_POLL_LAGGED_COMPLETED'));
  assert.equal(frame.entryGapMs,90);assert.equal(frame.providerElapsedMs,11);assert.equal(frame.frameGapMs,101);
  assert.equal(result.snapshotCalls,3);assert.equal(result.clockCore,12);assert.equal(result.clockFinal,14);
});

for(const badClock of ['backwards','noninteger','throw'])test('a '+badClock+' clock preserves the first failure with no catch-time read',()=>{
  const badClockAt=badClock==='throw'?11:12;
  const result=measure({badClockAt,badClock});const frame=third(result);
  const reason=badClock==='throw'?'P2_REFRESH_CLOCK_SOURCE_ERROR':'P2_RECORDER_CLOCK_INVALID';
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes(reason));
  assert.equal(result.snapshotCalls,badClock==='throw'?2:3);
  assert.equal(result.clockCore,badClockAt);assert.equal(result.clockFinal,badClockAt+2);assert.equal(result.refreshStatus,'BLOCKED');
  if(badClockAt===12){assert.equal(frame.providerBeforeMs,40);assert.equal(frame.providerAfterMs,null);}
});

test('a snapshot source exception leaves its postclock absent and projects no raw error',()=>{
  const result=measure({mode:'source-error'});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_REFRESH_SNAPSHOT_SOURCE_ERROR'));
  assert.equal(frame.providerBeforeMs,40);assert.equal(frame.providerAfterMs,null);
  assert.equal(result.snapshotCalls,3);assert.equal(result.clockCore,11);assert.equal(result.clockFinal,13);
});

for(const mode of ['incomplete','empty-rows','nonarray-rows','source-error-field','errors-present'])test('snapshot '+mode+' is diagnosed without reading the source again',()=>{
  const result=measure({mode});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_RECORDER_SNAPSHOT_INCOMPLETE'));
  assert.equal(result.snapshotCalls,3);assert.equal(result.clockCore,12);assert.equal(result.clockFinal,14);
});

test('an invalid row preserves the original row guard and source/clock counts',()=>{
  const result=measure({mode:'invalid-row'});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_RECORDER_ROW_INVALID'));
  assert.equal(result.snapshotCalls,3);assert.equal(result.clockCore,12);assert.equal(result.clockFinal,14);
});

test('a failing complete getter is observed once and never formatted or reread',()=>{
  const result=measure({mode:'poison-complete'});const frame=third(result);
  assert.equal(frame.pass,false);assert.ok(frame.reasonCodes.includes('P2_REFRESH_SNAPSHOT_PROPERTY_ERROR'));
  assert.equal(result.getterReads,1);assert.equal(result.snapshotCalls,3);assert.equal(result.clockCore,12);
});

test('an unexpected baseline candidate stops before any Pin or Metadata source',()=>{
  const result=measure({mode:'candidate'});const frame=third(result);
  assert.equal(frame.pass,false);assert.equal(frame.candidateCount,1);
  assert.ok(frame.reasonCodes.includes('P2_REFRESH_BASELINE_CANDIDATE'));
  assert.equal(result.snapshotCalls,3);assert.equal(result.clockCore,12);assert.equal(result.clockFinal,14);
});
