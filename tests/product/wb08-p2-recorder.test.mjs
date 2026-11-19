import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-recorder/recorder.ps1');
const moduleRoot=path.resolve('artifacts/WB-08/p2-snapshot-measurement-20261119-03/tools');
const measurement=path.join(moduleRoot,'snapshot-measurement.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
function ps(body){
 assert.ok(fs.existsSync(source),'P2_RECORDER_REFERENCE_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);foreach($file in @(${q(source)},${q(measurement)})){$tokens=$null;$errors=$null;$text=[IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'RECORDER_FIXTURE_PARSE'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))}};${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const seed=`
$script:t0=[DateTime]::Parse('2026-11-17T00:00:00.0000000Z').ToUniversalTime();$script:ms=[long]0;$script:mode='good';$script:calls=@();$script:privateReads=0;$script:frames=@();$script:frameIndex=0;$script:released=@()
function Born([int]$ms){$script:t0.AddMilliseconds($ms).ToString('o')}
function Safe-Node([int]$id,[int]$parent,[string]$role,[int]$born){
 $exe=if($role-ceq'CMD'){'C:\\Windows\\System32\\cmd.exe'}else{'C:\\fixture\\runtime\\electron\\electron.exe'}
 $kind=@{CMD='START_PORTABLE';BOOTSTRAP='PORTABLE_START';GUI='INSTALL_ROOT'}[$role]
 $n=[pscustomobject]@{mainPid=$id;startedUtc=(Born $born);parentPid=$parent;account='fixture\\user';session=1;exe=$exe;role=$role;argumentKind=$kind;handle=[long]$(if($role-ceq'GUI'){123}else{0});visible=($role-ceq'GUI')}
 foreach($key in @('CommandLine','Value','appName')){$n|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_NODE_PAYLOAD'}};$n
}
function Row([int]$id,[int]$parent,[string]$name='electron.exe'){[pscustomobject]@{pid=$id;parentPid=$parent;name=$name}}
function Frame($rows){[pscustomobject]@{complete=$true;rows=@($rows);error=$null;errors=@()}}
$script:cmd=Safe-Node 90 80 CMD 0;$script:boot=Safe-Node 71 90 BOOTSTRAP 10;$script:gui=Safe-Node 72 71 GUI 20;$script:nodes=@{'90'=$script:cmd;'71'=$script:boot;'72'=$script:gui}
$script:system=Row 4 0 System
$config=@{install='C:\\fixture';account='fixture\\user';session=1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
function New-FixturePin([int]$id){$n=$script:nodes[[string]$id];$p=[pscustomobject]@{Pid=$id;StartedUtc=$n.startedUtc;ImagePath=$n.exe};foreach($key in @('Handle','CommandLine','Value')){$p|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_PIN_PAYLOAD'}};$p}
$provider=@{
 Clock={$script:ms};UtcNow={$script:t0.AddMilliseconds($script:ms)}
 Probe={$script:calls+=@('probe');if($script:mode-ceq'probe-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_PROBE_DENIED')};[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}
 Snapshot={
  $script:calls+=@('snapshot');if($script:mode-ceq'snapshot-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_SNAPSHOT_DENIED')};if($script:mode-ceq'slow-snapshot'){$script:ms+=101};if($script:mode-ceq'completed-frame-gap'){$script:ms+=20};if($script:mode-ceq'backward'){$script:ms=-1}
  if($script:frameIndex-lt$script:frames.Count){$f=$script:frames[$script:frameIndex];$script:frameIndex++;return ,$f};Frame @($script:system)
 }
 Pin={param($row)$script:calls+=@('pin:'+$row.pid);if($script:mode-ceq'pin-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_PIN_DENIED')};$p=New-FixturePin $row.pid;if($script:mode-ceq'pin-reused'){$p.StartedUtc=Born 99};if($script:mode-ceq'slow-pin'){$script:ms+=101};$p}
 Metadata={param($pin,$row)$script:calls+=@('meta:'+$row.pid);if($script:mode-ceq'slow-metadata'){$script:ms+=101};$n=$script:nodes[[string]$row.pid];if($script:mode-ceq'getter-denied'){$n.PSObject.Properties.Remove('account');$n|Add-Member ScriptProperty account {throw [UnauthorizedAccessException]::new('PRIVATE_METADATA_DENIED')}};$n}
 Exit={param($pin)$script:calls+=@('exit:'+$pin.Pid);$exited=$pin.Pid-in@(90,71);[pscustomobject]@{checked=$true;exited=$exited;exitUtc=$(if($exited){Born 30}else{$null});checkedUtc=(Born $script:ms)}}
 Release={param($pin)$script:calls+=@('release:'+$pin.Pid);$script:released+=@($pin.Pid);if($script:mode-ceq'slow-release'){$script:ms+=101};if($script:mode-ceq'release-failure'-and$pin.Pid-eq71){throw [InvalidOperationException]::new('PRIVATE_CLOSE_FAILURE')};$true}
 Remaining={
  $script:calls+=@('remaining');if($script:mode-ceq'slow-remaining'){$script:ms+=101};if($script:mode-ceq'remaining-failure'){throw [UnauthorizedAccessException]::new('PRIVATE_REMAINING_DENIED')};if($script:mode-ceq'remaining-null'){return $null};$remainingErrors=@();if($script:mode-ceq'remaining-null-errors'){$remainingErrors=$null};[pscustomobject]@{complete=$true;remaining=@();error=$null;errors=$remainingErrors}
 }
}
function Arm{$script:state=New-P2RecorderState $config;Initialize-P2Recorder $script:state $provider}
function Launch([switch]$AllowBlockedSetup){
 Arm;$script:permit=Request-P2RecorderPermit $script:state $provider ((Get-P2RecorderReport $script:state).generation)
 $script:launcherPin=New-FixturePin 90;Set-P2RecorderLauncher $script:state $script:permit $script:cmd $script:launcherPin
 if(!$AllowBlockedSetup-and(Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_VALID_LAUNCH_REQUIRED'}
}
function Good-Tick{$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider}
function Out-Report{Get-P2RecorderReport $script:state|ConvertTo-Json -Depth 16}
`;
const run=body=>ps(seed+body);
function blocked(r){assert.equal(r.status,'BLOCKED');assert.ok(typeof r.failure?.code==='string'&&r.failure.code.length);assert.equal(r.guiCandidate,null);}
function privateSafe(r){assert.doesNotMatch(JSON.stringify(r),/PRIVATE_|"(?:CommandLine|Value|appName|nativeHandle|queryHandle)"/iu);}

const snapshotReasons=new Set([
 'ROW_INVALID','KNOWN_IDENTITY_DRIFT','CAPTURE_DEADLINE','FRAME_LIMIT','POLL_LAGGED+ENTRY','CALL_LAGGED',
 'SNAPSHOT_INCOMPLETE','POLL_LAGGED+RETURN','CLOCK_INVALID','OTHER_UNPROVEN','NOT_REPRODUCED',
]);
const snapshotPhases=new Set(['BASELINE','READY_REFRESH','CAPTURE']);
const snapshotChecks=new Set([
 'ENTRY_GAP','FRAME_LIMIT','CALL_LIMIT','RETURN_GAP','READY_FRESHNESS',
 'FRAME_ENTRY','SOURCE_PRECHECK','SOURCE_RETURN','BOOKED','ROWS_START','ROWS_END','FRAME_END','TICK_END',
]);
const reportScalars='schemaVersion captureStartMs captureDeadlineMs lastFrameMs productStarts uiaSamples cleanupVerified reasonCode';
const frameScalars='sequence phase entryMs previousLastFrameMs entryGapMs baselineRowAllowanceMs sourceCalled sourceStartedMs sourceReturned sourceReturnedMs sourceElapsedMs returnGapMs bookedMs rowStartMs rowEndMs rowFailureMs rowFailureIndex frameEndMs reasonCode';
const checkScalars='frameSequence phase check atMs lastFrameMs elapsedCaptureMs sinceLastFrameMs reasonCode';
test('200 note-property rows bypass row fallback and preserve mixed row validation',()=>{
 const r=run(`
$script:originalProperty=(Get-Command Read-P2RecorderProperty).ScriptBlock
$script:rowFallbacks=0;$script:getterReads=0
function Read-P2RecorderProperty($Object,[string]$Name){
 if($Name-in@('pid','parentPid','name')){$script:rowFallbacks++}
 return ,(& $script:originalProperty $Object $Name)
}
$rows=@(1..200|ForEach-Object {Row $_ 0 'System'})
$provider.Snapshot={Frame $script:fixtureRows}
function Audit($Rows){
 $script:fixtureRows=$Rows;$state=New-P2RecorderState $config
 try{Read-P2RecorderFrame $state $provider -Baseline;'PASS'}catch{$_.Exception.Message}
}
$fast=Audit $rows;$fastFallbacks=$script:rowFallbacks
$scriptRow=[pscustomobject]@{parentPid=[int]0;name='System'}
$scriptRow|Add-Member ScriptProperty pid {$script:getterReads++;[int]202}
$dictionary=[ordered]@{pid=[int]201;parentPid=[int]0;name='System'}
$mixed=Audit ($rows+@($dictionary,$scriptRow));$mixedFallbacks=$script:rowFallbacks-$fastFallbacks
$duplicate=Audit ($rows+@(@{pid=[int]200;parentPid=[int]0;name='System'}))
$missing=Audit @([pscustomobject]@{pid=[int]1;name='System'})
$wrongType=Audit @([pscustomobject]@{pid=[long]1;parentPid=[int]0;name='System'})
$arrayType=Audit @([pscustomobject]@{pid=@([int]1);parentPid=[int]0;name='System'})
@{fast=$fast;fastFallbacks=$fastFallbacks;mixed=$mixed;mixedFallbacks=$mixedFallbacks;getterReads=$script:getterReads;duplicate=$duplicate;missing=$missing;wrongType=$wrongType;arrayType=$arrayType}|ConvertTo-Json
`);
 assert.deepEqual(r,{fast:'PASS',fastFallbacks:0,mixed:'PASS',mixedFallbacks:6,getterReads:1,
  duplicate:'P2_RECORDER_ROW_INVALID',missing:'P2_RECORDER_PROPERTY_UNAVAILABLE',
  wrongType:'P2_RECORDER_ROW_INVALID',arrayType:'P2_RECORDER_ROW_INVALID'});
});

test('EXIT and UTC_NOW preserve all guards, including the 81 ms boundary',()=>{
 const cases=run(String.raw`
$rows=@(foreach($method in @('Exit','UtcNow')){
 foreach($mode in @('gap-before','gap-after','capture-before','capture-after','call-after','clock-before','clock-after','callback','81-plus-19','81-plus-20')){
  $s=New-P2RecorderState $config
  $s.captureStart=[long]0;$s.lastFrame=[long]100
  $track=@{ms=[long]181;spent=0;calls=0}
  switch($mode){
   'gap-before'{$track.ms=[long]201}
   'gap-after'{$track.ms=[long]195;$track.spent=6}
   'capture-before'{$track.ms=[long]1500;$s.lastFrame=[long]1499}
   'capture-after'{$track.ms=[long]1499;$track.spent=1;$s.lastFrame=[long]1499}
   'call-after'{$track.ms=[long]100;$track.spent=101}
   'clock-before'{$track.ms='PRIVATE_CLOCK'}
   'clock-after'{$track.spent=-1}
   '81-plus-19'{$track.spent=19}
   '81-plus-20'{$track.spent=20}
  }
  $p=@{Clock={$track.ms}.GetNewClosure()}
  $p[$method]={$track.calls++;$track.ms+=$track.spent;$true}.GetNewClosure()
  if($mode-ceq'callback'){$p[$method]='PRIVATE_CALLBACK'}
  try{$null=Invoke-P2RecorderProvider $s $p $method}
  catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_ 71}
  @{failure=$s.failure;calls=$track.calls}
 }
})
$rows|ConvertTo-Json -Depth 8
 `);
 const reasons=['POLL_LAGGED','POLL_LAGGED','CAPTURE_DEADLINE','CAPTURE_DEADLINE','CALL_LAGGED','CLOCK_INVALID',
  'CLOCK_INVALID','PROVIDER_CONTRACT',null,'POLL_LAGGED'];
 const phases=['PRE','POST','PRE','POST','POST','PRE','POST','PRE',null,'POST'];
 assert.equal(cases.length,20);
 for(const [index,{failure,calls}] of cases.entries()){
  const i=index%10;
  assert.equal(calls,phases[i]==='PRE'?0:1);
  if(reasons[i]===null){assert.equal(failure,null);continue;}
  assert.equal(failure.stage,'EXIT');
  assert.equal(failure.exitOperation,index<10?'EXIT_PROOF':'UTC_NOW');
  assert.equal(failure.exitSubstage,'CALL_'+phases[i]+'CHECK');
  assert.equal(failure.reasonCode,'P2_RECORDER_'+reasons[i]);
 }
 assert.doesNotMatch(JSON.stringify(cases),/PRIVATE/u);
});

test('EXIT proof validation pinpoints unsafe fields and preserves the unchecked node on refusal',()=>{
 const cases=run(String.raw`
$rows=@(foreach($mode in @('missing','checked','exited','bad-at','non-utc-at','future-at','bad-born','prebirth-at','bad-exit','prebirth-exit','future-exit','live-with-exit','utc-type','utc-kind','utc-throw','record')){
 $s=New-P2RecorderState $config
 $proof=@{checked=$true;exited=$true;exitUtc=(Born 30);checkedUtc=(Born 40)}
 $n=[pscustomobject]@{mainPid=[int]71;startedUtc=(Born 20);exitSource='NOT_CHECKED';exited=$null;exitUtc=$null;exitCheckedUtc=$null}
 $s.nodes.Add($n);$s.pins['71']=@{pin=@{Pid=[int]71}}
 $wall=$script:t0.AddMilliseconds(50)
 switch($mode){
  'missing'{$proof.Remove('checked')}
  'checked'{$proof.checked=1}
  'exited'{$proof.exited='PRIVATE_BOOLEAN'}
  'bad-at'{$proof.checkedUtc='PRIVATE_INVALID_TIME'}
  'non-utc-at'{$proof.checkedUtc='2026-11-17T00:00:00.0400000'}
  'future-at'{$proof.checkedUtc=Born 51}
  'bad-born'{$n.startedUtc='PRIVATE_INVALID_BIRTH'}
  'prebirth-at'{$proof.checkedUtc=Born 19}
  'bad-exit'{$proof.exitUtc='PRIVATE_INVALID_EXIT'}
  'prebirth-exit'{$proof.exitUtc=Born 19}
  'future-exit'{$proof.exitUtc=Born 41}
  'live-with-exit'{$proof.exited=$false}
  'utc-type'{$wall='PRIVATE_INVALID_UTC'}
  'utc-kind'{$wall=$wall.ToLocalTime()}
  'record'{$s.config.maxRecords=0}
 }
 $p=@{Clock={[long]20};Exit={$proof}.GetNewClosure();UtcNow={if($mode-ceq'utc-throw'){throw 'PRIVATE_UTC_THROW'};$wall}.GetNewClosure()}
 try{Update-P2RecorderExits $s $p}catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_ $s.activePid}
 @{failure=$s.failure;checked=$n.exitSource;records=$s.records.Count}
})
$rows|ConvertTo-Json -Depth 8
 `);
 assert.deepEqual(cases.map(({failure})=>failure.fieldCode),[
  'CHECKED','CHECKED','EXITED','CHECKED_UTC','CHECKED_UTC','CHECKED_AFTER_NOW','BIRTH_UTC',
  'CHECKED_BEFORE_BIRTH','EXIT_UTC','EXIT_BEFORE_BIRTH','EXIT_AFTER_CHECK','EXIT_UTC','UTC_NOW','UTC_NOW','PROVIDER','RECORD',
 ]);
 assert.deepEqual(cases.slice(0,12).map(({failure})=>failure.exitSubstage),Array(12).fill('PROOF_VALIDATE'));
 assert.deepEqual(cases.slice(12).map(({failure})=>[failure.exitSubstage,failure.exitOperation,failure.reasonCode]),[
  ['UTC_NOW','UTC_NOW','P2_RECORDER_EXIT_UNAVAILABLE'],['UTC_NOW','UTC_NOW','P2_RECORDER_EXIT_UNAVAILABLE'],
  ['PROVIDER_CALL','UTC_NOW','SOURCE_EXCEPTION'],['RECORD','EXIT_PROOF','P2_RECORDER_RECORD_LIMIT'],
 ]);
 for(const entry of cases){assert.equal(entry.checked,'NOT_CHECKED');assert.equal(entry.records,0);}
 assert.doesNotMatch(JSON.stringify(cases),/PRIVATE/u);
});

test('the final frame guard distinguishes lag after an accepted EXIT_CHECK',()=>{
 const r=run(String.raw`
$s=New-P2RecorderState $config;$s.captureStart=[long]0;$s.lastFrame=[long]20
$n=[pscustomobject]@{mainPid=[int]71;startedUtc=(Born 20);exitSource='NOT_CHECKED';exited=$null;exitUtc=$null;exitCheckedUtc=$null}
$s.nodes.Add($n);$s.pins['71']=@{pin=@{Pid=[int]71}}
$clock=[long]21;$wall=$script:t0.AddMilliseconds(30);$proof=@{checked=$true;exited=$false;exitUtc=$null;checkedUtc=(Born 29)}
$p=@{Clock={$clock}.GetNewClosure();UtcNow={$wall}.GetNewClosure();Exit={$proof}.GetNewClosure()}
try{Update-P2RecorderExits $s $p;Assert-P2RecorderBudget $s 121}catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_}
@{failure=$s.failure;records=@($s.records.ToArray());status=$s.status}|ConvertTo-Json -Depth 8
 `);
 assert.equal(r.status,'BLOCKED');
 assert.deepEqual(r.records.map(record=>record.kind),['EXIT_CHECK']);
 assert.equal(r.failure.exitSubstage,'FRAME_POSTCHECK');
 assert.equal(r.failure.reasonCode,'P2_RECORDER_POLL_LAGGED');
});

test('local measurement uses runner wait budget while leaving capture row time charged',()=>{
 const r=run(`
$script:frameNumber=0;$script:waitMs=@()
$provider.Snapshot={
 $script:frameNumber++
 $row=[pscustomobject]@{parentPid=[int]0;name='System';auditMs=[int]0}
 if($script:frameNumber-eq4){$row.auditMs=7}
 if($script:frameNumber-eq5){$row.auditMs=77}
 $row|Add-Member ScriptProperty pid {$script:ms+=$this.auditMs;[int]4}
 Frame @($row)
}
$report=Invoke-P2RecorderSnapshotMeasurement $config $provider {param($budget)$script:waitMs+=@($budget);$script:ms+=$budget} ${q(moduleRoot)}
@{report=$report;waitMs=$script:waitMs}|ConvertTo-Json -Depth 12
`);
 assert.equal(r.report.reasonCode,'NOT_REPRODUCED');
 assert.deepEqual(r.waitMs,[13,0,20]);
 const capture=r.report.frames.slice(3);
 assert.deepEqual(capture.map(frame=>frame.rowEndMs-frame.rowStartMs),[7,77,0,0]);
 assert.deepEqual(capture.slice(1).map(frame=>frame.entryGapMs),[20,77,20]);
 assert.ok(capture.every(frame=>frame.baselineRowAllowanceMs===0));
});

function snapshotScalars(record,keys){
 assert.deepEqual(Object.keys(record).sort(),keys.split(' ').sort());
 for(const [key,value] of Object.entries(record)){
  if(value===null)continue;
  if(key==='reasonCode')assert.ok(snapshotReasons.has(value));
  else if(key==='phase')assert.ok(snapshotPhases.has(value));
  else if(key==='check')assert.ok(snapshotChecks.has(value));
  else assert.ok(typeof value==='boolean'||Number.isSafeInteger(value),key);
 }
}
function measureSnapshot(mode){
 return run(`
$script:measureMode='${mode}';$script:snapshots=0;$script:waits=0
if($script:measureMode-ceq'frame-limit'){$config.maxFrames=4}
if($script:measureMode-ceq'clock-throws'){
 $provider.Clock={if($script:snapshots-eq4){throw 'PRIVATE_CLOCK_EXCEPTION'};$script:ms}
}
$provider.Snapshot={
 $script:snapshots++;$script:calls+=@('snapshot')
 if($script:snapshots-eq4){
  switch -CaseSensitive ($script:measureMode){
   'row' {
    $row=[pscustomobject]@{parentPid=[int]0;name='PRIVATE_ROW_NAME'}
    $row|Add-Member ScriptProperty pid {$script:ms+=7;throw 'PRIVATE_ROW_EXCEPTION'}
    return (Frame @($script:system,$row))
   }
   'candidate' {return (Frame @($script:system,(Row 717171 616161)))}
   'incomplete' {$f=Frame @($script:system);$f.complete=$false;return $f}
   'call' {$script:ms+=101}
   'source' {throw 'P2_RECORDER_ROW_INVALID'}
   'clock' {$script:ms=-1}
   'clock-range' {$script:ms=[long]::MaxValue}
  }
 }
 if($script:snapshots-eq5-and$script:measureMode-ceq'return'){$script:ms+=21}
 return (Frame @($script:system))
}
function Wait-Fixture($pollMs){
 $script:waits++
 $script:ms+=switch -CaseSensitive ($script:measureMode){'entry'{101};'return'{80};'deadline'{1500};'entry-clock'{-1};default{$pollMs}}
}
$report=Invoke-P2RecorderSnapshotMeasurement $config $provider (Get-Command Wait-Fixture).ScriptBlock ${q(moduleRoot)}
@{report=$report;snapshots=$script:snapshots;waits=$script:waits;calls=$script:calls}|ConvertTo-Json -Depth 12
`);
}

for(const [mode,reason,snapshots,waits] of [
 ['row','ROW_INVALID',4,0],['deadline','CAPTURE_DEADLINE',4,1],
 ['entry','POLL_LAGGED+ENTRY',4,1],['return','POLL_LAGGED+RETURN',5,1],
 ['clean','NOT_REPRODUCED',7,3],['call','CALL_LAGGED',4,0],
 ['incomplete','SNAPSHOT_INCOMPLETE',4,0],['clock','CLOCK_INVALID',4,0],
 ['clock-throws','CLOCK_INVALID',4,0],['clock-range','CLOCK_INVALID',4,0],
 ['entry-clock','CLOCK_INVALID',4,1],
 ['frame-limit','FRAME_LIMIT',4,1],
 ['source','OTHER_UNPROVEN',4,0],['candidate','OTHER_UNPROVEN',4,0],
])test('controlled snapshot measurement '+mode+' stops at the observed boundary and projects only scalars',()=>{
 const {report,snapshots:actual,waits:actualWaits,calls}=measureSnapshot(mode);
 const {frames,budgetChecks,...scalars}=report;
 snapshotScalars(scalars,reportScalars);frames.forEach(frame=>snapshotScalars(frame,frameScalars));
 budgetChecks.forEach(check=>snapshotScalars(check,checkScalars));
 assert.equal(scalars.reasonCode,reason);assert.equal(scalars.lastFrameMs,mode==='clean'?60:0);
 assert.equal(scalars.captureStartMs,0);assert.equal(scalars.captureDeadlineMs,1500);
 assert.equal(scalars.productStarts,0);assert.equal(scalars.uiaSamples,0);assert.equal(scalars.cleanupVerified,true);
 assert.equal(actual,snapshots);assert.equal(actualWaits,waits);
 assert.deepEqual(calls,['probe',...Array(snapshots).fill('snapshot'),'remaining']);
 assert.deepEqual(frames.slice(0,3).map(f=>f.phase),['BASELINE','BASELINE','READY_REFRESH']);
 assert.deepEqual(frames.map(f=>f.sequence),Array.from({length:frames.length},(_,index)=>index+1));
 const last=frames.at(-1);
 if(mode==='row'){
  assert.equal(last.bookedMs,0);assert.equal(last.rowStartMs,0);
  assert.equal(last.rowFailureMs,7);assert.equal(last.rowFailureIndex,2);
  assert.equal(last.rowEndMs,null);assert.equal(last.frameEndMs,null);assert.equal(frames.length,4);
 }else if(mode==='entry'||mode==='deadline'){
  assert.equal(last.sequence,5);assert.equal(last.entryMs,mode==='entry'?101:1500);
  assert.equal(last.sourceCalled,false);assert.equal(last.sourceStartedMs,null);assert.equal(last.sourceReturnedMs,null);
  assert.equal(budgetChecks.at(-1).check,'FRAME_ENTRY');assert.equal(budgetChecks.at(-1).reasonCode,reason);
 }else if(mode==='return'){
  assert.equal(last.sequence,5);assert.equal(last.entryGapMs,80);assert.equal(last.previousLastFrameMs,0);
  assert.equal(last.sourceCalled,true);assert.equal(last.sourceReturned,true);assert.equal(last.sourceStartedMs,80);
  assert.equal(last.sourceElapsedMs,21);assert.equal(last.sourceReturnedMs,101);assert.equal(last.returnGapMs,101);
  assert.equal(last.bookedMs,null);
  assert.equal(budgetChecks.at(-1).check,'SOURCE_RETURN');assert.equal(budgetChecks.at(-1).reasonCode,reason);
 }else if(mode==='clean'){
  assert.equal(last.sequence,7);assert.equal(last.frameEndMs,60);assert.equal(last.rowEndMs,60);
  assert.equal(last.reasonCode,null);assert.equal(budgetChecks.at(-1).check,'TICK_END');
 }else if(mode.startsWith('clock')||mode==='source'){
  assert.equal(last.sourceCalled,true);assert.equal(last.sourceReturned,mode!=='source');
  assert.equal(last.sourceReturnedMs,null);assert.equal(last.bookedMs,null);
 }else if(mode==='frame-limit'){
  assert.equal(last.sequence,5);assert.equal(last.entryMs,20);assert.equal(last.sourceCalled,false);
  assert.equal(budgetChecks.at(-1).check,'FRAME_LIMIT');assert.equal(budgetChecks.at(-1).reasonCode,reason);
 }else if(mode==='entry-clock'){
  assert.equal(last.sequence,5);assert.equal(last.entryMs,null);assert.equal(last.sourceCalled,false);
  assert.equal(budgetChecks.at(-1).check,'TICK_END');
 }else if(mode==='call'){
  assert.equal(last.sourceElapsedMs,101);assert.equal(last.bookedMs,null);
  assert.equal(budgetChecks.at(-1).check,'CALL_LIMIT');assert.equal(budgetChecks.at(-1).reasonCode,reason);
 }
 assert.doesNotMatch(JSON.stringify(report),/PRIVATE|P2_RECORDER_|717171|616161|fixture|exception/iu);
});

test('controlled snapshot measurement rejects an unpinned recorder before entering any provider callback',()=>{
 const r=run(`
$root=Join-Path ([IO.Path]::GetTempPath()) ('wb08-p2-unpinned-'+[guid]::NewGuid().ToString('n'))
$null=[IO.Directory]::CreateDirectory($root)
$file=Join-Path $root 'recorder.ps1'
try{
 [IO.File]::WriteAllText($file,"throw 'PRIVATE_UNPINNED_SOURCE'")
 $report=Invoke-P2RecorderSnapshotMeasurement $config $provider {} $root
 @{report=$report;calls=$script:calls}|ConvertTo-Json -Depth 12
}finally{[IO.File]::Delete($file);[IO.Directory]::Delete($root)}
`);
 assert.deepEqual(r.calls,[]);assert.equal(r.report.reasonCode,'OTHER_UNPROVEN');
 assert.deepEqual(r.report.frames,[]);assert.deepEqual(r.report.budgetChecks,[]);
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE/u);
});

test('two complete no-candidate baselines arm the observer without claiming live process-birth proof',()=>{
 const r=run(`Arm;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.status,'READY');assert.equal(r.calls.filter(x=>x==='snapshot').length,2);assert.equal(r.report.cleanup.verified,false);
 assert.equal(r.report.fullBirthProof,'UNKNOWN');assert.equal(r.report.nextStageAllowed,false);assert.equal(r.report.p1DecisionChanged,false);privateSafe(r.report);
});

const timedBaselineRow=`
function Timed-Row([int]$auditMs){
 $row=[pscustomobject]@{parentPid=[int]0;name='System';auditMs=$auditMs}
 $row|Add-Member ScriptProperty pid {$script:ms+=$this.auditMs;[int]4}
 $row
}
`;

for(const [mode,count,auditMs,callMs,expectedPhase,allowance,rawGap] of [
 ['baseline cap',2,75,100,'BASELINE',74,175],
 ['active raw gap',4,74,27,'CAPTURE',0,101],
])test('controlled snapshot measurement preserves '+mode,()=>{
 const {frames,reasonCode}=run(timedBaselineRow+`
$script:snapshots=0
$provider.Snapshot={
 $script:snapshots++
 if($script:snapshots-eq${count-1}){return (Frame @((Timed-Row ${auditMs})))}
 if($script:snapshots-eq${count}){$script:ms+=${callMs}}
 Frame @($script:system)
}
Invoke-P2RecorderSnapshotMeasurement $config $provider {} ${q(moduleRoot)} | ConvertTo-Json -Depth 12
`);
 const last=frames.at(-1);
 assert.equal(reasonCode,'POLL_LAGGED+RETURN');assert.equal(frames.length,count);
 assert.equal(last.phase,expectedPhase);assert.equal(last.baselineRowAllowanceMs,allowance);
 assert.equal(last.returnGapMs,rawGap);assert.equal(last.sourceElapsedMs,callMs);assert.equal(last.bookedMs,null);
});

test('controlled snapshot measurement keeps drift distinct from a malformed row without disclosing its identity',()=>{
 const r=run(`
Launch
. (New-P2MeasuredRecorderSource ${q(moduleRoot)})
$script:state['snapshotMeasurement']=@{
 phase='CAPTURE';reasonCode=$null;current=$null
 frames=[Collections.Generic.List[object]]::new();budgetChecks=[Collections.Generic.List[object]]::new()
}
$script:frames=@((Frame @($script:system,(Row 90 999999 'cmd.exe'))))
try{Read-P2RecorderFrame $script:state $provider}catch{}
Get-P2RecorderSnapshotMeasurementReport $script:state $true | ConvertTo-Json -Depth 12
`);
 assert.equal(r.reasonCode,'KNOWN_IDENTITY_DRIFT');assert.equal(r.frames[0].rowFailureIndex,2);
 assert.equal(r.frames[0].rowFailureMs,0);assert.equal(r.frames[0].rowEndMs,null);
 assert.doesNotMatch(JSON.stringify(r),/999999|cmd\.exe|fixture/iu);
});

for(const [label,rowMs,idleMs,snapshotMs,expectedError,snapshots] of [
 ['measured 113ms entry and completed frame',74,39,7,null,2],
 ['adjusted entry at 100ms',74,100,0,null,2],
 ['adjusted entry at 101ms',74,101,0,'P2_RECORDER_POLL_LAGGED',1],
 ['adjusted completion at 100ms',74,90,10,null,2],
 ['adjusted completion at 101ms',74,90,11,'P2_RECORDER_POLL_LAGGED',2],
 ['row exclusion capped at 74ms',75,100,0,'P2_RECORDER_POLL_LAGGED',1],
 ['snapshot call still capped at 100ms',74,0,101,'P2_RECORDER_CALL_LAGGED',2],
])test('baseline gap guard: '+label,()=>{
 const r=run(timedBaselineRow+`
 $script:ms=397;$script:frames=@((Frame @((Timed-Row ${rowMs}))));$script:state=New-P2RecorderState $config
 Read-P2RecorderFrame $script:state $provider -Baseline
 $script:ms+=${idleMs};$entry=$script:ms
 $provider.Snapshot={$script:calls+=@('snapshot');$script:ms+=${snapshotMs};Frame @($script:system)}
 $failure=$null;try{Read-P2RecorderFrame $script:state $provider -Baseline}catch{$failure=$_.Exception.Message}
 @{failure=$failure;times=@($script:state.records|ForEach-Object atMs);entry=$entry;snapshots=$script:calls.Count}|ConvertTo-Json
 `);
 assert.equal(r.failure,expectedError);assert.equal(r.snapshots,snapshots);
 assert.deepEqual(r.times,expectedError===null?[397,r.entry+snapshotMs]:[397]);
});

test('baseline audit clock reversal blocks readiness before a second snapshot',()=>{
 const r=run(timedBaselineRow+`$script:ms=397;$script:frames=@((Frame @((Timed-Row -1))));Arm;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.report.failure.code,'READINESS_UNPROVEN');assert.equal(r.report.failure.stage,'SNAPSHOT');
 assert.equal(r.calls.filter(x=>x==='snapshot').length,1);
});

test('the latest baseline replaces the previous row allowance before a third frame',()=>{
 const r=run(timedBaselineRow+`
 $script:frames=@((Frame @((Timed-Row 74))));Arm
 $initial=Get-P2RecorderReport $script:state
 $script:ms+=101
 $failure=$null;try{Read-P2RecorderFrame $script:state $provider -Baseline}catch{$failure=$_.Exception.Message}
 @{failure=$failure;initial=$initial;snapshots=@($script:calls|Where-Object {$_-ceq'snapshot'}).Count}|ConvertTo-Json -Depth 16
 `);
 assert.equal(r.initial.status,'READY');assert.equal(r.failure,'P2_RECORDER_POLL_LAGGED');assert.equal(r.snapshots,2);
});

test('active capture still charges raw gap from the preceding baseline',()=>{
 const r=run(timedBaselineRow+`
 $script:frames=@((Frame @($script:system)),(Frame @((Timed-Row 74))));Launch
 $script:ms+=27;Invoke-P2RecorderTick $script:state $provider
 @{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16
 `);
 blocked(r.report);assert.equal(r.report.failure.code,'CAPTURE_UNPROVEN');
 assert.equal(r.calls.filter(x=>x==='snapshot').length,2);
});

test('unadjusted capture deadline blocks at exactly 1500ms with a timely previous frame',()=>{
 const r=run(`
 Launch
 for($at=80;$at-lt1500;$at+=80){$script:ms=$at;Invoke-P2RecorderTick $script:state $provider}
 $before=Get-P2RecorderReport $script:state
 $script:ms=1500;Invoke-P2RecorderTick $script:state $provider
 @{before=$before;after=(Get-P2RecorderReport $script:state);snapshots=@($script:calls|Where-Object {$_-ceq'snapshot'}).Count}|ConvertTo-Json -Depth 16
 `);
 assert.equal(r.before.status,'CAPTURING');blocked(r.after);assert.equal(r.after.failure.code,'CAPTURE_UNPROVEN');
 assert.equal(r.before.frameCount,20);assert.equal(r.after.frameCount,20);assert.equal(r.snapshots,20);
});

for(const mode of ['before-ready','wrong-generation','reused'])test('a '+mode+' permit cannot authorize another recording start',()=>{
 const r=run(`$script:state=New-P2RecorderState $config;if(${q(mode)}-cne'before-ready'){Initialize-P2Recorder $script:state $provider};try{$g=(Get-P2RecorderReport $script:state).generation;if(${q(mode)}-ceq'wrong-generation'){$g='foreign-generation'};$null=Request-P2RecorderPermit $script:state $provider $g;if(${q(mode)}-ceq'reused'){$null=Request-P2RecorderPermit $script:state $provider $g}}catch{};Out-Report`);
 blocked(r);
});

test('ordinary query-handle capability refusal blocks before a baseline or launch permit',()=>{
 const r=run(`$script:mode='probe-denied';Arm;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.calls.filter(x=>x==='snapshot').length,0);assert.equal(r.report.failure.errorType,'System.UnauthorizedAccessException');assert.equal(r.report.failure.hresult,-2147024891);
});

for(const mode of ['null','incomplete','null-rows','empty-full-snapshot','null-errors','denied'])test('baseline '+mode+' cannot masquerade as a complete empty candidate set',()=>{
 const mutate={null:`$f=$null`,incomplete:`$f=Frame @($script:system);$f.complete=$false`,'null-rows':`$f=Frame @($script:system);$f.rows=$null`,'empty-full-snapshot':`$f=Frame @()`,'null-errors':`$f=Frame @($script:system);$f.errors=$null`,denied:`$f=Frame @($script:system);$script:mode='snapshot-denied'`}[mode];
 const r=run(`${mutate};$script:frames=@($f);Arm;Out-Report`);blocked(r);
});

test('all cheap candidate rows are pinned before any metadata and retained parents can already have exited',()=>{
 const r=run(`Launch;Good-Tick;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls;privateReads=$script:privateReads}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.status,'CAPTURED',JSON.stringify(r.report.failure));assert.equal(r.report.guiCandidate.mainPid,72);assert.equal(r.report.guiCandidate.handle,123);
 const pins=r.calls.map((x,i)=>x.startsWith('pin:')?i:-1).filter(i=>i>=0),metas=r.calls.map((x,i)=>x.startsWith('meta:')?i:-1).filter(i=>i>=0);
 assert.equal(pins.length,2);assert.ok(Math.max(...pins)<Math.min(...metas));assert.equal(r.calls.some(x=>x.startsWith('release:')),false);
 assert.equal(r.report.nodes.find(n=>n.mainPid===71).exitUtc,'2026-11-17T00:00:00.0300000Z');assert.equal(r.privateReads,0);privateSafe(r.report);
});

test('a bootstrap missed wholly between snapshots stays an unobserved parent rather than inferred from GUI parent PID',()=>{
 const r=run(`Launch;$script:frames=@((Frame @($script:system,(Row 72 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);assert.equal(r.failure.code,'PARENT_UNOBSERVED');assert.equal(r.fullBirthProof,'UNKNOWN');
});

for(const mode of ['wrong-parent','child-before-parent','child-after-exit','pid-reuse','foreign-account','foreign-session','foreign-exe'])test('capture rejects '+mode+' without fixing a GUI candidate',()=>{
 const change={'wrong-parent':`$script:gui.parentPid=90`,'child-before-parent':`$script:gui.startedUtc=Born 5`,'child-after-exit':`$script:gui.startedUtc=Born 35`,'pid-reuse':`$script:mode='pin-reused'`,'foreign-account':`$script:gui.account='foreign\\user'`,'foreign-session':`$script:gui.session=2`,'foreign-exe':`$script:gui.exe='C:\\foreign\\electron.exe'`}[mode];
 blocked(run(`Launch;${change};Good-Tick;Out-Report`));
});

test('two GUI candidates remain ambiguous even if only one has a window',()=>{
 const r=run(`Launch;$other=Safe-Node 73 71 GUI 21;$other.handle=[long]0;$other.visible=$false;$script:nodes['73']=$other;$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71),(Row 73 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;Out-Report`);blocked(r);
});

for(const mode of ['pin-denied','getter-denied'])test(mode+' retains the original CLR failure and blocks ownership',()=>{
 const r=run(`Launch;$script:mode=${q(mode)};Good-Tick;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.report.failure.errorType,'System.UnauthorizedAccessException');assert.equal(r.report.failure.hresult,-2147024891);privateSafe(r.report);
 if(mode==='pin-denied')assert.equal(r.calls.filter(x=>x.startsWith('meta:')).length,0);
});

for(const mode of ['slow-snapshot','slow-metadata','backward'])test(mode+' ends capture with no late success',()=>{
 const r=run(`Launch;$script:mode=${q(mode)};Good-Tick;Out-Report`);blocked(r);
});

for(const mode of ['gap','deadline','frames','pins','records'])test('the '+mode+' bound cannot be exceeded to obtain a candidate',()=>{
 const change={gap:`$script:ms=101`,deadline:`$script:ms=1501`,frames:`$config.maxFrames=2`,pins:`$config.maxPins=1`,records:`$config.maxRecords=1`}[mode];
 const r=run(`${mode==='frames'||mode==='pins'||mode==='records'?change+';':''}Launch${mode==='records'?' -AllowBlockedSetup':''};$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71))));$script:ms=40;${mode==='gap'||mode==='deadline'?change+';':''}try{Invoke-P2RecorderTick $script:state $provider}catch{};Out-Report`);blocked(r);
});

test('a late successful pin remains owned and is released even though capture is already blocked by its elapsed time',()=>{
 const r=run(`Launch;$script:mode='slow-pin';Good-Tick;$first=Get-P2RecorderReport $script:state;Stop-P2Recorder $script:state $provider;@{first=$first;final=(Get-P2RecorderReport $script:state);released=$script:released;calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.first);assert.equal(r.released.filter(id=>id===71).length,1);assert.equal(r.released.filter(id=>id===90).length,1);
 assert.equal(r.calls.filter(x=>x.startsWith('meta:')).length,0);assert.equal(r.final.cleanup.verified,true);assert.deepEqual(r.final.cleanup.remaining,[]);
});

test('a stopped observer cannot issue a recording permit from a stale READY status',()=>{
 const r=run(`Arm;Stop-P2Recorder $script:state $provider;$callsBefore=@($script:calls);$permit=Request-P2RecorderPermit $script:state $provider ((Get-P2RecorderReport $script:state).generation);@{report=(Get-P2RecorderReport $script:state);permit=$permit;callsBefore=$callsBefore;callsAfter=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.permit,null);assert.deepEqual(r.callsAfter,r.callsBefore);
});

test('a stopped capture never queries sources or obtains new pins after its verified cleanup',()=>{
 const r=run(`Launch;Stop-P2Recorder $script:state $provider;$callsBefore=@($script:calls);$closed=Get-P2RecorderReport $script:state;Good-Tick;@{report=(Get-P2RecorderReport $script:state);closed=$closed;callsBefore=$callsBefore;callsAfter=$script:calls;released=$script:released}|ConvertTo-Json -Depth 16`);
 assert.deepEqual(r.callsAfter,r.callsBefore);assert.notEqual(r.report.status,'CAPTURED');assert.deepEqual(r.report.cleanup,r.closed.cleanup);assert.deepEqual(r.released,[90]);
});

for(const field of ['role','account','session','argumentKind'])test('an object in '+field+' is type-rejected before its text or nested payload can be used',()=>{
 const r=run(`Launch;$script:stringReads=0;$script:objectText=${q({role:'GUI',account:String.raw`fixture\user`,session:'1',argumentKind:'INSTALL_ROOT'}[field])};$obj=[pscustomobject]@{safe='SAFE'};$obj|Add-Member ScriptMethod ToString {$script:stringReads++;$script:objectText} -Force;foreach($key in @('CommandLine','Value')){$obj|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_NESTED_PAYLOAD'}};$script:gui.${field}=$obj;Good-Tick;@{report=(Get-P2RecorderReport $script:state);privateReads=$script:privateReads;stringReads=$script:stringReads}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.privateReads,0);assert.equal(r.stringReads,0);privateSafe(r.report);
});

test('a known retained bootstrap cannot silently change its parent PID in a later complete snapshot',()=>{
 const r=run(`Launch;$provider.Exit={param($pin)[pscustomobject]@{checked=$true;exited=$false;exitUtc=$null;checkedUtc=(Born $script:ms)}};$script:frames=@((Frame @($script:system,(Row 71 90))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;if((Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_PENDING_BOOTSTRAP_REQUIRED'};$script:frames=@((Frame @($script:system,(Row 71 999),(Row 72 71))));$script:frameIndex=0;$script:ms=60;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('the completed frame interval includes snapshot time even when each call fits its individual bound',()=>{
 const r=run(`Launch;$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71))));$script:mode='completed-frame-gap';$script:ms=90;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('a pending GUI receives fresh same-identity metadata before a later visible HWND is recorded',()=>{
 const r=run(`Launch;$script:gui.handle=[long]0;$script:gui.visible=$false;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_PENDING_GUI_REQUIRED'};$script:gui.handle=[long]123;$script:gui.visible=$true;$script:frames=@((Frame @($script:system,(Row 72 71))));$script:frameIndex=0;$script:ms=60;Invoke-P2RecorderTick $script:state $provider;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.status,'CAPTURED',JSON.stringify(r.report.failure));assert.equal(r.report.guiCandidate.handle,123);assert.equal(r.calls.filter(x=>x==='meta:72').length,2);privateSafe(r.report);
});

test('fresh GUI metadata with a changed identity is rejected while its original query pin is retained',()=>{
 const r=run(`Launch;$script:gui.handle=[long]0;$script:gui.visible=$false;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_PENDING_GUI_REQUIRED'};$script:gui.handle=[long]123;$script:gui.visible=$true;$script:gui.account='foreign\\user';$script:frames=@((Frame @($script:system,(Row 72 71))));$script:frameIndex=0;$script:ms=60;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('a future exit-check timestamp is not accepted as present retained-handle evidence',()=>{
 const r=run(`Launch;$provider.Exit={param($pin)$exited=$pin.Pid-in@(90,71);[pscustomobject]@{checked=$true;exited=$exited;exitUtc=$(if($exited){Born 30}else{$null});checkedUtc=(Born ($script:ms+1000))}};Good-Tick;Out-Report`);
 blocked(r);
});

for(const mode of ['slow-release','slow-remaining'])test(mode+' invalidates cleanup but still attempts every owned release and the final check',()=>{
 const r=run(`Launch;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURED'){throw 'FIXTURE_COMPLETE_CAPTURE_REQUIRED'};$script:mode=${q(mode)};Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);released=$script:released;calls=$script:calls}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.cleanup.verified,false);assert.ok(r.report.cleanup.errors.length>0);assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);assert.equal(r.calls.filter(x=>x==='remaining').length,1);
});

test('provider completion and capability flags must be CLR booleans rather than coercible values',()=>{
 for(const stage of ['probe','frame','exit','remaining']){
  const change={probe:`$provider.Probe={[pscustomobject]@{complete=1;queryHandles=1;readOnly='True';error=$null;errors=@()}};Arm`,frame:`$f=Frame @($script:system);$f.complete='True';$script:frames=@($f);Arm`,exit:`Launch;$provider.Exit={param($pin)$exited=$pin.Pid-in@(90,71);[pscustomobject]@{checked=1;exited=$exited;exitUtc=$(if($exited){Born 30}else{$null});checkedUtc=(Born $script:ms)}};Good-Tick`,remaining:`Launch;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURED'){throw 'FIXTURE_COMPLETE_CAPTURE_REQUIRED'};$provider.Remaining={[pscustomobject]@{complete='True';remaining=@();error=$null;errors=@()}};Stop-P2Recorder $script:state $provider`}[stage];
  const r=run(`${change};Out-Report`);
  if(stage==='remaining'){assert.equal(r.cleanup.verified,false,stage);assert.ok(r.cleanup.errors.length>0,stage);}else blocked(r);
 }
});

test('a cheap cmd name cannot be paired with bootstrap metadata from an electron image',()=>{
 const r=run(`Launch;$script:frames=@((Frame @($script:system,(Row 71 90 cmd.exe),(Row 72 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('an invalid later snapshot row prevents every earlier candidate pin from being acquired',()=>{
 const r=run(`Launch;$bad=[pscustomobject]@{pid='not-an-int';parentPid=0;name='electron.exe'};$script:frames=@((Frame @($script:system,(Row 71 90),$bad)));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.calls.filter(x=>x.startsWith('pin:')).length,0);
});

test('GUI without a visible HWND remains pending until the capture budget expires',()=>{
 const r=run(`Launch;$script:gui.handle=[long]0;$script:gui.visible=$false;Good-Tick;$first=Get-P2RecorderReport $script:state;$script:ms=1501;Invoke-P2RecorderTick $script:state $provider;@{first=$first;final=(Get-P2RecorderReport $script:state)}|ConvertTo-Json -Depth 16`);
 assert.equal(r.first.status,'CAPTURING');assert.equal(r.first.guiCandidate,null);blocked(r.final);
});

test('explicit stop releases every retained process pin once and never closes or kills a process',()=>{
 const r=run(`Launch;Good-Tick;Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls;released=$script:released;privateReads=$script:privateReads}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.cleanup.verified,true);assert.deepEqual(r.report.cleanup.remaining,[]);assert.deepEqual(r.report.cleanup.errors,[]);assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);assert.equal(r.privateReads,0);privateSafe(r.report);
});

for(const mode of ['remaining-null','remaining-failure','remaining-null-errors','release-failure'])test(mode+' leaves cleanup explicitly unverified',()=>{
 const r=run(`Launch;Good-Tick;$script:mode=${q(mode)};Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);released=$script:released}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.cleanup.verified,false);assert.ok(r.report.cleanup.errors.length>0);if(mode==='remaining-null'||mode==='remaining-failure')assert.equal(r.report.cleanup.remaining,null);
 assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);privateSafe(r.report);
});

test('the local reference has no event source dependency launch action UI action or force-stop API',()=>{
 const r=ps(`$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{forbiddenCommands=@($commands|Where-Object{$_-match'^(Get-WinEvent|Register-CimIndicationEvent|Register-WmiEvent|Register-ObjectEvent|Start-Process|Stop-Process|Set-ExecutionPolicy|New-Service|Set-Service|Set-Acl|Invoke-P2SingleSample|Read-R17InitialSample)$'});forbiddenMethods=@($methods|Where-Object{$_-in@('Kill','Terminate','CloseMainWindow','SaveChanges')});forbiddenSource=($text-match'Win32_ProcessStartTrace|Sysmon/Operational|Security.4688')}|ConvertTo-Json -Depth 6`);
 assert.deepEqual(r.forbiddenCommands,[]);assert.deepEqual(r.forbiddenMethods,[]);assert.equal(r.forbiddenSource,false);
});

test('a nonterminating provider permission error cannot become READY under a Continue caller',()=>{
 const r=run(`$ErrorActionPreference='Continue';$provider.Probe={Write-Error -Exception ([UnauthorizedAccessException]::new('PRIVATE_NONTERMINATING'));[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}};Arm;Out-Report`);
 blocked(r);assert.equal(r.failure.errorType,'System.UnauthorizedAccessException');privateSafe(r);
});

test('a provider cannot mutate its delivered row to lose ownership of the pin it just returned',()=>{
 const r=run(`Launch;$script:lateRowReads=0;$provider.Pin={param($row)$id=$row.pid;$script:calls+=@('pin:'+$id);$pin=New-FixturePin $id;$row.PSObject.Properties.Remove('pid');$row|Add-Member ScriptProperty pid {$script:lateRowReads++;throw [UnauthorizedAccessException]::new('PRIVATE_MUTATED_ROW')};$pin};Good-Tick;Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);lateRowReads=$script:lateRowReads;released=$script:released}|ConvertTo-Json -Depth 16`);
 assert.equal(r.lateRowReads,0);assert.equal(r.report.cleanup.verified,true);assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);privateSafe(r.report);
});

test('cumulative individually timely metadata calls cannot authorize a stale completed frame',()=>{
 const r=run(`Launch;$provider.Metadata={param($pin,$row)$script:ms+=60;$script:nodes[[string]$row.pid]};Good-Tick;Out-Report`);
 blocked(r);
});
