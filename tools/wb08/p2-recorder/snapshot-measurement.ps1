# Definitions only. The controlled run compiles an observed copy of the pinned recorder in memory.
function Set-P2RecorderSnapshotReason($State,
 [ValidateSet('ROW_INVALID','KNOWN_IDENTITY_DRIFT','CAPTURE_DEADLINE','FRAME_LIMIT','POLL_LAGGED+ENTRY','CALL_LAGGED',
  'SNAPSHOT_INCOMPLETE','POLL_LAGGED+RETURN','CLOCK_INVALID','OTHER_UNPROVEN','NOT_REPRODUCED')][string]$Reason){
 $measurement=$State.snapshotMeasurement
 if($null-eq$measurement-or$null-ne$measurement.reasonCode){return}
 $measurement.reasonCode=$Reason
 if($null-ne$measurement.current){$measurement.current.reasonCode=$Reason}
}
function New-P2SnapshotFrameObservation($State,[bool]$Baseline){
 $measurement=$State.snapshotMeasurement
 $observation=[ordered]@{
  sequence=($measurement.frames.Count+1);phase=$measurement.phase;entryMs=$null
  previousLastFrameMs=$State.lastFrame;entryGapMs=$null;baselineRowAllowanceMs=0
  sourceCalled=$false;sourceStartedMs=$null;sourceReturned=$false;sourceReturnedMs=$null
  sourceElapsedMs=$null;returnGapMs=$null;bookedMs=$null;rowStartMs=$null;rowEndMs=$null
  rowFailureMs=$null;rowFailureIndex=$null;frameEndMs=$null;reasonCode=$null
 }
 if($Baseline-and$null-ne$State.lastFrame){$observation.baselineRowAllowanceMs=$State.baselineRowAuditMs}
 $measurement.current=$observation;$measurement.frames.Add($observation)
 $observation
}
function Add-P2SnapshotBudgetCheck($State,[long]$Now,[string]$Check){
 $measurement=$State.snapshotMeasurement
 $observation=[ordered]@{
  frameSequence=$null;phase=$measurement.phase;check=$Check;atMs=$Now;lastFrameMs=$State.lastFrame
  elapsedCaptureMs=$null;sinceLastFrameMs=$null;reasonCode=$null
 }
 if($null-ne$measurement.current){$observation.frameSequence=$measurement.current.sequence}
 if($null-ne$State.captureStart){$observation.elapsedCaptureMs=$Now-$State.captureStart}
 if($null-ne$State.lastFrame){$observation.sinceLastFrameMs=$Now-$State.lastFrame}
 $measurement.budgetChecks.Add($observation)
 $observation
}
function Add-P2SnapshotSourceHook([string]$Text,[string]$Anchor,[string]$Replacement){
 if(([regex]::Matches($Text,[regex]::Escape($Anchor))).Count-ne1){throw 'P2_SNAPSHOT_MEASUREMENT_SOURCE_SHAPE'}
 $Text.Replace($Anchor,$Replacement)
}
function Read-P2SnapshotModuleDefinitions([string]$Path){
 $tokens=$null;$errors=$null
 $text=[IO.File]::ReadAllText($Path,[Text.UTF8Encoding]::new($false,$true))
 $ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
 if($errors.Count-or$null-ne$ast.ParamBlock-or$null-ne$ast.BeginBlock-or$null-ne$ast.ProcessBlock-or
    $null-ne$ast.DynamicParamBlock-or!$ast.EndBlock.Unnamed-or
    @($ast.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){
  throw 'P2_SNAPSHOT_MEASUREMENT_MODULE_SHAPE'
 }
 [scriptblock]::Create($text)
}
function New-P2MeasuredRecorderSource([string]$ModuleRoot){
 $path=Join-Path $ModuleRoot 'recorder.ps1'
 $bytes=[IO.File]::ReadAllBytes($path)
 $sha=[Security.Cryptography.SHA256]::Create()
 try{$digest=([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
 if($digest-cne'd714b3a46815b3e8987b76c8634e64501211e7f0aaaa8991b50b008569498682'){throw 'P2_SNAPSHOT_MEASUREMENT_SOURCE_PIN'}
 $text=[Text.UTF8Encoding]::new($false,$true).GetString($bytes).Replace("`r`n","`n")
 # Attach to the original clock and guards. No error message is used as a classification.
 $text=Add-P2SnapshotSourceHook $text '$v=& $Provider.Clock' @'
try{$v=& $Provider.Clock}catch{Set-P2RecorderSnapshotReason $State 'CLOCK_INVALID';throw}
 if(($v-is[int]-or$v-is[long])-and$v-gt([long]::MaxValue-$State.config.maxCaptureMs)){
  Set-P2RecorderSnapshotReason $State 'CLOCK_INVALID';throw 'P2_RECORDER_CLOCK_INVALID'
 }
'@
 $text=Add-P2SnapshotSourceHook $text 'throw ''P2_RECORDER_CLOCK_INVALID''}' 'Set-P2RecorderSnapshotReason $State ''CLOCK_INVALID'';throw ''P2_RECORDER_CLOCK_INVALID''}'
 $text=Add-P2SnapshotSourceHook $text 'function Assert-P2RecorderBudget($State,[long]$Now){' @'
function Assert-P2RecorderBudget($State,[long]$Now,[string]$Check='TICK_END'){
 $observation=Add-P2SnapshotBudgetCheck $State $Now $Check
'@
 $text=Add-P2SnapshotSourceHook $text "throw 'P2_RECORDER_CAPTURE_DEADLINE'" @'
$observation.reasonCode='CAPTURE_DEADLINE';Set-P2RecorderSnapshotReason $State $observation.reasonCode;throw 'P2_RECORDER_CAPTURE_DEADLINE'
'@
 $text=Add-P2SnapshotSourceHook $text 'if($null-ne$State.captureStart-and$null-ne$State.lastFrame-and$Now-$State.lastFrame-gt$State.config.maxGapMs){' @'
if($null-ne$State.captureStart-and$null-ne$State.lastFrame-and$Now-$State.lastFrame-gt$State.config.maxGapMs){
  $observation.reasonCode=switch -CaseSensitive ($Check){
   {$_-cin@('FRAME_ENTRY','SOURCE_PRECHECK')}{'POLL_LAGGED+ENTRY'}
   'SOURCE_RETURN'{'POLL_LAGGED+RETURN'}
   default{'OTHER_UNPROVEN'}
  }
  Set-P2RecorderSnapshotReason $State $observation.reasonCode;
'@
 $text=Add-P2SnapshotSourceHook $text 'Assert-P2RecorderBudget $State $before' 'Assert-P2RecorderBudget $State $before ''SOURCE_PRECHECK'''
 $text=Add-P2SnapshotSourceHook $text 'try{$value=& $Provider[$Method] @Arguments}catch{' @'
$snapshot=$null
 if($Method-ceq'Snapshot'){
  $snapshot=$State.snapshotMeasurement.current
  $snapshot.sourceStartedMs=$before;$snapshot.sourceCalled=$true
 }
 try{$value=& $Provider[$Method] @Arguments}catch{
'@
 $text=Add-P2SnapshotSourceHook $text @'
 $after=Read-P2RecorderClock $State $Provider
 if($Method-ceq'Metadata')
'@ @'
 if($null-ne$snapshot){$snapshot.sourceReturned=$true}
 $after=Read-P2RecorderClock $State $Provider
 if($null-ne$snapshot){
  $snapshot.sourceReturnedMs=$after;$snapshot.sourceElapsedMs=$after-$before
  if($null-ne$snapshot.previousLastFrameMs){$snapshot.returnGapMs=$after-$snapshot.previousLastFrameMs}
 }
 if($Method-ceq'Metadata')
'@
 $text=Add-P2SnapshotSourceHook $text 'if($after-$before-gt$State.config.maxCallMs){' @'
$callCheck=Add-P2SnapshotBudgetCheck $State $after 'CALL_LIMIT'
 if($after-$before-gt$State.config.maxCallMs){
  $callCheck.reasonCode='CALL_LAGGED';Set-P2RecorderSnapshotReason $State $callCheck.reasonCode;
'@
 $text=Add-P2SnapshotSourceHook $text 'Assert-P2RecorderBudget $State $after' 'Assert-P2RecorderBudget $State $after ''SOURCE_RETURN'''
 $text=Add-P2SnapshotSourceHook $text '$now=Read-P2RecorderClock $State $Provider;Assert-P2RecorderBudget $State $now' @'
$observation=New-P2SnapshotFrameObservation $State ([bool]$Baseline)
 $now=Read-P2RecorderClock $State $Provider
 $observation.entryMs=$now
 if($null-ne$observation.previousLastFrameMs){$observation.entryGapMs=$now-$observation.previousLastFrameMs}
 Assert-P2RecorderBudget $State $now 'FRAME_ENTRY'
'@
 $text=Add-P2SnapshotSourceHook $text 'if($null-ne$gapAnchor-and$now-$gapAnchor-gt$State.config.maxGapMs){' @'
$entryCheck=Add-P2SnapshotBudgetCheck $State $now 'ENTRY_GAP'
 if($null-ne$gapAnchor-and$now-$gapAnchor-gt$State.config.maxGapMs){
  $entryCheck.reasonCode='POLL_LAGGED+ENTRY';Set-P2RecorderSnapshotReason $State $entryCheck.reasonCode;
'@
 $text=Add-P2SnapshotSourceHook $text 'if($State.frameCount-ge$State.config.maxFrames){' @'
$frameCheck=Add-P2SnapshotBudgetCheck $State $now 'FRAME_LIMIT'
 if($State.frameCount-ge$State.config.maxFrames){
  $frameCheck.reasonCode='FRAME_LIMIT';Set-P2RecorderSnapshotReason $State $frameCheck.reasonCode;
'@
 $text=Add-P2SnapshotSourceHook $text '$frame=Invoke-P2RecorderProvider $State $Provider ''Snapshot''' @'
$frame=Invoke-P2RecorderProvider $State $Provider 'Snapshot'
 try{
'@
 $text=Add-P2SnapshotSourceHook $text 'if($null-ne$gapAnchor-and$State.lastClock-$gapAnchor-gt$State.config.maxGapMs){' @'
 }catch{Set-P2RecorderSnapshotReason $State 'SNAPSHOT_INCOMPLETE';throw}
 $returnCheck=Add-P2SnapshotBudgetCheck $State $State.lastClock 'RETURN_GAP'
 if($null-ne$gapAnchor-and$State.lastClock-$gapAnchor-gt$State.config.maxGapMs){
  $returnCheck.reasonCode='POLL_LAGGED+RETURN';Set-P2RecorderSnapshotReason $State $returnCheck.reasonCode;
'@
 $text=Add-P2SnapshotSourceHook $text "Add-P2RecorderRecord `$State 'SNAPSHOT'" @'
Add-P2RecorderRecord $State 'SNAPSHOT'
 $observation.bookedMs=Read-P2RecorderClock $State $Provider
 Assert-P2RecorderBudget $State $observation.bookedMs 'BOOKED'
'@
 $text=Add-P2SnapshotSourceHook $text 'if($Baseline){$auditStart=Read-P2RecorderClock $State $Provider}' @'
$auditStart=Read-P2RecorderClock $State $Provider
 $observation.rowStartMs=$auditStart
 Assert-P2RecorderBudget $State $auditStart 'ROWS_START'
 $rowIndex=0
 try{
'@
 $text=Add-P2SnapshotSourceHook $text 'foreach($row in $rows){' 'foreach($row in $rows){$rowIndex++'
 $text=Add-P2SnapshotSourceHook $text @'
$id=Read-P2RecorderProperty $row 'pid';$parent=Read-P2RecorderProperty $row 'parentPid';$name=Read-P2RecorderProperty $row 'name'
'@ @'
try{$id=Read-P2RecorderProperty $row 'pid';$parent=Read-P2RecorderProperty $row 'parentPid';$name=Read-P2RecorderProperty $row 'name'}
  catch{Set-P2RecorderSnapshotReason $State 'ROW_INVALID';throw}
'@
 $text=Add-P2SnapshotSourceHook $text "throw 'P2_RECORDER_ROW_INVALID'" 'Set-P2RecorderSnapshotReason $State ''ROW_INVALID'';throw ''P2_RECORDER_ROW_INVALID'''
 $text=Add-P2SnapshotSourceHook $text "throw 'P2_RECORDER_KNOWN_IDENTITY_DRIFT'" 'Set-P2RecorderSnapshotReason $State ''KNOWN_IDENTITY_DRIFT'';throw ''P2_RECORDER_KNOWN_IDENTITY_DRIFT'''
 $text=Add-P2SnapshotSourceHook $text '  $auditEnd=Read-P2RecorderClock $State $Provider' ''
 $text=Add-P2SnapshotSourceHook $text @'
 if($Baseline){
  # Cap the exclusion
'@ @'
 }catch{
  $observation.rowFailureIndex=$rowIndex
  try{$observation.rowFailureMs=Read-P2RecorderClock $State $Provider}catch{}
  throw
 }
 $auditEnd=Read-P2RecorderClock $State $Provider
 $observation.rowEndMs=$auditEnd
 Assert-P2RecorderBudget $State $auditEnd 'ROWS_END'
 if($Baseline){
  # Cap the exclusion
'@
 $text=Add-P2SnapshotSourceHook $text 'foreach($row in $candidates){' @'
# The controlled path never pins a process candidate or requests its window metadata.
 if($candidates.Count-or$refresh.Count){throw 'P2_RECORDER_MEASUREMENT_CANDIDATE'}
 foreach($row in $candidates){
'@
 $text=Add-P2SnapshotSourceHook $text '$State.activePid=$null;$State.baselineRowAuditMs=$auditMs' @'
$State.activePid=$null;$State.baselineRowAuditMs=$auditMs
 $observation.frameEndMs=Read-P2RecorderClock $State $Provider
 Assert-P2RecorderBudget $State $observation.frameEndMs 'FRAME_END'
'@
 $text=Add-P2SnapshotSourceHook $text 'if($now-$State.readyMs-gt$State.config.maxGapMs){' @'
$readyCheck=Add-P2SnapshotBudgetCheck $State $now 'READY_FRESHNESS'
  if($now-$State.readyMs-gt$State.config.maxGapMs){
   $readyCheck.reasonCode='OTHER_UNPROVEN';Set-P2RecorderSnapshotReason $State $readyCheck.reasonCode;
'@
 [scriptblock]::Create($text)
}
function Get-P2RecorderSnapshotMeasurementReport($State,[bool]$CleanupVerified){
 # Only the closed measurement schema is projected. The ordinary report contains identities.
 $report=[ordered]@{
  schemaVersion=1;reasonCode='OTHER_UNPROVEN';captureStartMs=$null;captureDeadlineMs=$null;lastFrameMs=$null
  productStarts=0;uiaSamples=0;cleanupVerified=$CleanupVerified;frames=@();budgetChecks=@()
 }
 if($null-ne$State){
  $measurement=$State.snapshotMeasurement
  $report.reasonCode=$measurement.reasonCode
  $report.captureStartMs=$State.captureStart
  if($null-ne$State.captureStart){$report.captureDeadlineMs=$State.captureStart+$State.config.maxCaptureMs}
  $report.lastFrameMs=$State.lastFrame
  $report.frames=$measurement.frames.ToArray();$report.budgetChecks=$measurement.budgetChecks.ToArray()
 }
 [pscustomobject]$report
}
function Invoke-P2RecorderSnapshotMeasurement($Config,$Provider,[scriptblock]$WaitBetweenFrames,[string]$ModuleRoot){
 $ErrorActionPreference='Stop'
 $state=$null;$cleanupVerified=$false;$providerEntered=$false
 try{
  . (New-P2MeasuredRecorderSource $ModuleRoot)
  . (Read-P2SnapshotModuleDefinitions (Join-Path $ModuleRoot 'runner.ps1'))
  $state=New-P2RecorderState $Config
  $state['snapshotMeasurement']=@{
   phase='BASELINE';reasonCode=$null;current=$null
   frames=[Collections.Generic.List[object]]::new();budgetChecks=[Collections.Generic.List[object]]::new()
  }
  # Only these callbacks are reachable during the controlled cycle.
  $source=@{Clock=$Provider.Clock;Probe=$Provider.Probe;Snapshot=$Provider.Snapshot}
  $providerEntered=$true
  Initialize-P2Recorder $state $source
  if($state.status-cne'READY'){throw 'P2_RECORDER_MEASUREMENT_STOP'}
  $state.snapshotMeasurement.phase='READY_REFRESH'
  Update-P2RecorderRunnerReady $state $source
  if($state.status-cne'READY'){throw 'P2_RECORDER_MEASUREMENT_STOP'}
  $state.snapshotMeasurement.phase='CAPTURE';$state.snapshotMeasurement.current=$null
  # Follow permit timing privately. There is no launcher handoff or exported permit.
  $null=Request-P2RecorderPermit $state $source $state.generation
  if($state.status-cne'CAPTURING'){throw 'P2_RECORDER_MEASUREMENT_STOP'}
  # Three readiness frames plus four capture attempts cover the tenth run's
  # six booked frames and the unresolved seventh entry. Stop after that window.
  for($index=0;$index-lt4;$index++){
   if($index){
    $state.snapshotMeasurement.current=$null
    $null=& $WaitBetweenFrames $state.config.pollMs
   }
   Invoke-P2RecorderRunnerPendingTick $state $source
   if($state.status-cne'CAPTURING'){throw 'P2_RECORDER_MEASUREMENT_STOP'}
  }
 }catch{
  if($null-ne$state){Set-P2RecorderSnapshotReason $state 'OTHER_UNPROVEN'}
 }finally{
  if($null-ne$state){$state.stopped=$true;$state.snapshotMeasurement.current=$null}
  # Remaining only closes or checks resources held in the provider's registries.
  # Do not sample the clock or enter another frame after a first failure.
  if($providerEntered){
   try{
    $remaining=& $Provider.Remaining
    $errors=Read-P2RecorderProperty $remaining 'errors'
    $resources=Read-P2RecorderProperty $remaining 'remaining'
    $cleanupVerified=((Test-P2RecorderTrue (Read-P2RecorderProperty $remaining 'complete'))-and
     $null-eq(Read-P2RecorderProperty $remaining 'error')-and$errors-is[array]-and!$errors.Count-and
     $resources-is[array]-and!$resources.Count)
   }catch{}
  }
 }
 if($null-ne$state-and$null-eq$state.snapshotMeasurement.reasonCode){
  if($cleanupVerified){Set-P2RecorderSnapshotReason $state 'NOT_REPRODUCED'}
  else{Set-P2RecorderSnapshotReason $state 'OTHER_UNPROVEN'}
 }
 Get-P2RecorderSnapshotMeasurementReport $state $cleanupVerified
}
function Invoke-P2RecorderNativeSnapshotMeasurement([string]$Install,[string]$Account,[int]$Session,[string]$ModuleRoot){
 $ErrorActionPreference='Stop'
 try{
  $config=@{install=$Install;account=$Account;session=$Session;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
  foreach($file in @('recorder.ps1','provider.ps1')){
   . (Read-P2SnapshotModuleDefinitions (Join-Path $ModuleRoot $file))
  }
  $provider=New-P2NativeProvider -Config $config -ModuleRoot $ModuleRoot
  Invoke-P2RecorderSnapshotMeasurement $config $provider {param($PollMs)[Threading.Thread]::Sleep([int]$PollMs)} $ModuleRoot
 }catch{Get-P2RecorderSnapshotMeasurementReport $null $false}
}
