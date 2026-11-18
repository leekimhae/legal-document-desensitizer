# Definitions only. Load the frozen refresh observation definitions first.
# Stopwatch deltas are diagnostic only and never participate in recorder guards.
function New-P2BaselineObservationState {
 $m=New-P2RefreshMeasurementState
 $m.baselineRowAudit=[ordered]@{started=$false;passed=$false;validatedRows=$null;totalRows=$null;failureCode=$null;elapsedTicks=$null;elapsedMs=$null;startedAtTicks=$null;finished=$false}
 return $m
}
function Start-P2BaselineRowAudit($State){
 $f=Get-P2RefreshMeasurementCurrent $State
 if($null-eq$f-or$f.index-ne1){return}
 $m=$State['refreshMeasurement'];$audit=$m.baselineRowAudit
 if($null-eq$audit-or$audit.started){return}
 $audit.started=$true;$audit.totalRows=$f.rowCount
 try{$audit.startedAtTicks=[Diagnostics.Stopwatch]::GetTimestamp()}catch{}
}
function Complete-P2BaselineRowAudit($State,[switch]$Passed){
 $f=Get-P2RefreshMeasurementCurrent $State
 if($null-eq$f-or$f.index-ne1){return}
 $audit=$State['refreshMeasurement'].baselineRowAudit
 if($null-eq$audit-or!$audit.started-or$audit.finished){return}
 # No per-row probe is inserted. A completed original loop verified every row;
 # a failed loop exposes no guessed progress and does not reread the last row.
 $audit.finished=$true;$audit.passed=[bool]$Passed
 if($Passed){$audit.validatedRows=$audit.totalRows}else{
  $audit.failureCode='P2_BASELINE_ROW_AUDIT_FAILED'
  if($f.reasonCodes.Count-and$f.reasonCodes[0]-cne'P2_REFRESH_OTHER_GUARD'){$audit.failureCode=$f.reasonCodes[0]}
 }
 if($null-ne$audit.startedAtTicks){
  try{
   $ticks=[Diagnostics.Stopwatch]::GetTimestamp()-$audit.startedAtTicks
   if($ticks-ge0){$audit.elapsedTicks=[long]$ticks;$audit.elapsedMs=[math]::Round(($ticks*1000.0/[Diagnostics.Stopwatch]::Frequency),6)}
  }catch{}
 }
}
function Get-P2BaselineObservationReport($Measurement){
 $audit=$Measurement.baselineRowAudit;$auditCopy=[ordered]@{}
 foreach($key in @('started','passed','validatedRows','totalRows','failureCode','elapsedTicks','elapsedMs')){$auditCopy[$key]=$audit[$key]}
 $second=[ordered]@{entered=$false;entryMs=$null;previousLastFrameMs=$null;entryGapMs=$null;reasonCode=$null;snapshotEntered=$false}
 if($Measurement.frames.Count-ge2){
  $f=$Measurement.frames[1];$second.entered=$true
  foreach($key in @('entryMs','previousLastFrameMs','entryGapMs')){$second[$key]=$f[$key]}
  # The frozen observer caches before only after a source call, its exception,
  # the post-call clock, or the fixed provider-contract refusal. Exclude that
  # refusal to distinguish reaching the snapshot delegate from merely entering
  # its wrapper, without another hook inside the measured provider interval.
  $second.snapshotEntered=($null-ne$f.providerBeforeMs-and!$f.reasonCodes.Contains('P2_RECORDER_PROVIDER_CONTRACT'))
  if(!$second.snapshotEntered-and!$f.pass){
   $second.reasonCode='P2_BASELINE_SECOND_ENTRY_UNPROVEN'
   if($f.reasonCodes.Count){$second.reasonCode=$f.reasonCodes[0]}
  }
 }
 $firstFailure=$null
 foreach($f in $Measurement.frames){if(!$f.pass){$firstFailure='P2_BASELINE_FRAME_UNPROVEN';if($f.reasonCodes.Count){$firstFailure=$f.reasonCodes[0]};break}}
 [pscustomobject]@{schemaVersion=1;firstRowAudit=[pscustomobject]$auditCopy;secondEntry=[pscustomobject]$second;firstFailureCode=$firstFailure}
}
function New-P2BaselineRecorderSource([string]$Source){
 $ErrorActionPreference='Stop'
 if(!$Source-or$Source.Contains('# P2_BASELINE_OBSERVATION_V1')){throw 'P2_BASELINE_SOURCE_SHAPE'}
 $instrumented=New-P2RefreshMeasurementRecorderSource $Source
 $tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($instrumented,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw 'P2_BASELINE_SOURCE_SHAPE'}
 $frames=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Read-P2RecorderFrame'},$true))
 if($frames.Count-ne1){throw 'P2_BASELINE_SOURCE_SHAPE'}
 $original=$frames[0].Extent.Text;$part=$original
 $start='$State.lastFrame=$State.lastClock;Add-P2RecorderRecord $State ''SNAPSHOT'''
 $part=Set-P2RefreshMeasurementSourcePart $part $start ($start+';Start-P2BaselineRowAudit $State')
 $end='$observationFrame=Get-P2RefreshMeasurementCurrent $State;if($null-ne$observationFrame){$observationFrame.candidateCount=$candidates.Count};'
 $part=Set-P2RefreshMeasurementSourcePart $part $end ('Complete-P2BaselineRowAudit $State -Passed;'+$end)
 $finally='finally{Close-P2RefreshMeasurementFrame $State}'
 $part=Set-P2RefreshMeasurementSourcePart $part $finally 'finally{Complete-P2BaselineRowAudit $State;Close-P2RefreshMeasurementFrame $State}'
 $instrumented=Set-P2RefreshMeasurementSourcePart $instrumented $original $part
 $checkTokens=$null;$checkErrors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($instrumented,[ref]$checkTokens,[ref]$checkErrors)
 if($checkErrors.Count){throw 'P2_BASELINE_SOURCE_SHAPE'}
 return "# P2_BASELINE_OBSERVATION_V1`n"+$instrumented
}
