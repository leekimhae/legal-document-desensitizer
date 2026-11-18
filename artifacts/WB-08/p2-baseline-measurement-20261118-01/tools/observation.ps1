# Definitions only. The caller owns the single original recorder refresh.
function New-P2RefreshMeasurementState {
 @{schemaVersion=1;frames=[Collections.Generic.List[object]]::new();current=$null}
}
function Get-P2RefreshMeasurementCurrent($State){
 if($null-eq$State-or!$State.Contains('refreshMeasurement')){return $null}
 $m=$State['refreshMeasurement'];if($null-eq$m){return $null};return $m.current
}
function Start-P2RefreshMeasurementFrame($State,[bool]$Baseline){
 if(!$State.Contains('refreshMeasurement')-or$null-eq$State['refreshMeasurement']){return}
 $m=$State['refreshMeasurement']
 $f=[ordered]@{index=($m.frames.Count+1);baseline=$Baseline;entryMs=$null;previousLastFrameMs=$State.lastFrame;providerBeforeMs=$null;providerAfterMs=$null;providerElapsedMs=$null;entryGapMs=$null;frameGapMs=$null;snapshotPresent=$null;complete=$null;completeIsBoolean=$null;errorPresent=$null;errorsIsArray=$null;rowsIsArray=$null;errorCount=$null;rowCount=$null;candidateCount=$null;pass=$false;reasonCodes=[Collections.Generic.List[string]]::new();error=$null;snapshotErrorStage=$null;snapshotCleanupVerified=$null}
 $m.frames.Add($f);$m.current=$f
}
function Add-P2RefreshMeasurementReason($State,[string]$Reason){
 $f=Get-P2RefreshMeasurementCurrent $State;if($null-ne$f-and!$f.reasonCodes.Contains($Reason)){$f.reasonCodes.Add($Reason)}
}
function Set-P2RefreshMeasurementClock($State,[string]$Kind,[long]$Value){
 $f=Get-P2RefreshMeasurementCurrent $State;if($null-eq$f){return}
 switch -CaseSensitive ($Kind){
  'ENTRY' {$f.entryMs=$Value;if($null-ne$f.previousLastFrameMs){$f.entryGapMs=$Value-$f.previousLastFrameMs;$f.frameGapMs=$f.entryGapMs}}
  'BEFORE' {$f.providerBeforeMs=$Value}
  'AFTER' {$f.providerAfterMs=$Value;$f.providerElapsedMs=$Value-$f.providerBeforeMs;if($null-ne$f.previousLastFrameMs){$f.frameGapMs=$Value-$f.previousLastFrameMs}}
 }
}
function Read-P2RefreshMeasurementProperty($State,$Frame,[string]$Name){
 # This replaces the original read, rather than adding another property read.
 try{$v=Read-P2RecorderProperty $Frame $Name}catch{Add-P2RefreshMeasurementReason $State 'P2_REFRESH_SNAPSHOT_PROPERTY_ERROR';throw}
 $f=Get-P2RefreshMeasurementCurrent $State
 if($null-ne$f){
  switch -CaseSensitive ($Name){
   'complete' {$f.completeIsBoolean=($v-is[bool]);if($v-is[bool]){$f.complete=$v}}
   'error' {$f.errorPresent=($null-ne$v)}
   'errors' {$f.errorsIsArray=($v-is[array]);if($v-is[array]){$f.errorCount=[Array].GetProperty('Length').GetValue($v,$null)}}
   'rows' {$f.rowsIsArray=($v-is[array]);if($v-is[array]){$f.rowCount=[Array].GetProperty('Length').GetValue($v,$null)}}
  }
 }
 return ,$v
}
function Set-P2RefreshMeasurementSourceFailure($State,$Record){
 Add-P2RefreshMeasurementReason $State 'P2_REFRESH_SNAPSHOT_SOURCE_ERROR'
 $f=Get-P2RefreshMeasurementCurrent $State;if($null-eq$f){return}
 # Only the sealed native snapshot wrapper has these cached safe properties.
 # No returned frame.error object, Message, Data or ToString is inspected.
 try{
  $e=$Record.Exception
  for($i=0;$i-lt9-and$null-ne$e;$i++){
   $t=[object].GetMethod('GetType').Invoke($e,@())
   if($t.FullName-ceq'Wb08.P2Recorder.SnapshotException'-and$t.IsSealed){
    $stage=$t.GetProperty('Stage').GetValue($e,$null);$clean=$t.GetProperty('CleanupVerified').GetValue($e,$null)
    if($stage-is[string]-and$stage-cin@('CREATE','FIRST','VALIDATE','LIMIT','NEXT','CLOSE')){$f.snapshotErrorStage=$stage}
    if($clean-is[bool]){$f.snapshotCleanupVerified=$clean};break
   }
   $e=[Exception].GetProperty('InnerException').GetValue($e,$null)
  }
 }catch{}
}
function Complete-P2RefreshMeasurementFrame($State,$Record=$null){
 $f=Get-P2RefreshMeasurementCurrent $State;if($null-eq$f){return}
 if($null-eq$Record){$f.pass=$true;return}
 if(!$f.reasonCodes.Count){Add-P2RefreshMeasurementReason $State 'P2_REFRESH_OTHER_GUARD'}
 # Reuse the existing safe shell; never request metadata context or source note.
 $f.error=Get-P2RecorderError $Record 'P2_REFRESH_FRAME_FAILED' $State.stage
}
function Close-P2RefreshMeasurementFrame($State){
 if($State.Contains('refreshMeasurement')-and$null-ne$State['refreshMeasurement']){$State['refreshMeasurement'].current=$null}
}
function Get-P2RefreshMeasurementReport($Measurement){
 $rows=[Collections.Generic.List[object]]::new()
 foreach($f in $Measurement.frames){
  $copy=[ordered]@{}
  foreach($key in @('index','baseline','entryMs','previousLastFrameMs','providerBeforeMs','providerAfterMs','providerElapsedMs','entryGapMs','frameGapMs','snapshotPresent','complete','completeIsBoolean','errorPresent','errorsIsArray','rowsIsArray','errorCount','rowCount','candidateCount','pass','snapshotErrorStage','snapshotCleanupVerified')){$copy[$key]=$f[$key]}
  $copy.reasonCodes=@($f.reasonCodes.ToArray());$copy.error=$null
  if($null-ne$f.error){$errorCopy=[ordered]@{};foreach($key in @('code','stage','pid','errorType','hresult','nativeErrorCode')){$errorCopy[$key]=$f.error.$key};$copy.error=[pscustomobject]$errorCopy}
  $rows.Add([pscustomobject]$copy)
 }
 [pscustomobject]@{schemaVersion=1;frameCount=$rows.Count;frames=@($rows.ToArray())}
}
function Set-P2RefreshMeasurementSourcePart([string]$Text,[string]$Old,[string]$New){
 if(!$Old-or([regex]::Matches($Text,[regex]::Escape($Old))).Count-ne1){throw 'P2_REFRESH_SOURCE_SHAPE'}
 $Text.Replace($Old,$New)
}
function New-P2RefreshMeasurementRecorderSource([string]$Source){
 $ErrorActionPreference='Stop'
 if(!$Source-or$Source.Contains('# P2_REFRESH_OBSERVATION_V1')){throw 'P2_REFRESH_SOURCE_SHAPE'}
 $tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($Source,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw 'P2_REFRESH_SOURCE_SHAPE'}
 foreach($name in @('Read-P2RecorderClock','Invoke-P2RecorderProvider','Read-P2RecorderFrame')){
  $functions=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq$name},$true))
  if($functions.Count-ne1){throw 'P2_REFRESH_SOURCE_SHAPE'}
  $original=$functions[0].Extent.Text;$part=$original
  switch -CaseSensitive ($name){
   'Read-P2RecorderClock' {
    $part=Set-P2RefreshMeasurementSourcePart $part '$v=& $Provider.Clock' 'try{$v=& $Provider.Clock}catch{Add-P2RefreshMeasurementReason $State ''P2_REFRESH_CLOCK_SOURCE_ERROR'';throw}'
    $part=Set-P2RefreshMeasurementSourcePart $part "throw 'P2_RECORDER_CLOCK_INVALID'" "Add-P2RefreshMeasurementReason `$State 'P2_RECORDER_CLOCK_INVALID';throw 'P2_RECORDER_CLOCK_INVALID'"
   }
   'Invoke-P2RecorderProvider' {
    # Copy timing after the original post-call clock so observation does not
    # run inside the measured provider interval. Exceptions retain only the
    # original already-read before value; no replacement clock is acquired.
    $part=Set-P2RefreshMeasurementSourcePart $part '$after=Read-P2RecorderClock $State $Provider' 'try{$after=Read-P2RecorderClock $State $Provider}catch{if($Method-ceq''Snapshot''){Set-P2RefreshMeasurementClock $State ''BEFORE'' $before};throw};if($Method-ceq''Snapshot''){Set-P2RefreshMeasurementClock $State ''BEFORE'' $before;Set-P2RefreshMeasurementClock $State ''AFTER'' $after}'
    $part=Set-P2RefreshMeasurementSourcePart $part '$record=$_' '$record=$_;if($Method-ceq''Snapshot''){Set-P2RefreshMeasurementClock $State ''BEFORE'' $before;Set-P2RefreshMeasurementSourceFailure $State $record}'
    $part=Set-P2RefreshMeasurementSourcePart $part "throw 'P2_RECORDER_CALL_LAGGED'" "if(`$Method-ceq'Snapshot'){Add-P2RefreshMeasurementReason `$State 'P2_RECORDER_CALL_LAGGED'};throw 'P2_RECORDER_CALL_LAGGED'"
    $part=Set-P2RefreshMeasurementSourcePart $part "throw 'P2_RECORDER_PROVIDER_CONTRACT'" "if(`$Method-ceq'Snapshot'){Set-P2RefreshMeasurementClock `$State 'BEFORE' `$before;Add-P2RefreshMeasurementReason `$State 'P2_RECORDER_PROVIDER_CONTRACT'};throw 'P2_RECORDER_PROVIDER_CONTRACT'"
   }
   'Read-P2RecorderFrame' {
    $part=Set-P2RefreshMeasurementSourcePart $part '$now=Read-P2RecorderClock $State $Provider;' '$now=Read-P2RecorderClock $State $Provider;Set-P2RefreshMeasurementClock $State ''ENTRY'' $now;'
    $entry="if(`$null-ne`$State.lastFrame-and`$now-`$State.lastFrame-gt`$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}"
    $completed="if(`$null-ne`$State.lastFrame-and`$State.lastClock-`$State.lastFrame-gt`$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}"
    $part=Set-P2RefreshMeasurementSourcePart $part $entry $entry.Replace("throw 'P2_RECORDER_POLL_LAGGED'","Add-P2RefreshMeasurementReason `$State 'P2_RECORDER_POLL_LAGGED_ENTRY';throw 'P2_RECORDER_POLL_LAGGED'")
    $part=Set-P2RefreshMeasurementSourcePart $part $completed $completed.Replace("throw 'P2_RECORDER_POLL_LAGGED'","Add-P2RefreshMeasurementReason `$State 'P2_RECORDER_POLL_LAGGED_COMPLETED';throw 'P2_RECORDER_POLL_LAGGED'")
    $part=Set-P2RefreshMeasurementSourcePart $part "`$frame=Invoke-P2RecorderProvider `$State `$Provider 'Snapshot'" "`$frame=Invoke-P2RecorderProvider `$State `$Provider 'Snapshot';`$observationFrame=Get-P2RefreshMeasurementCurrent `$State;if(`$null-ne`$observationFrame){`$observationFrame.snapshotPresent=(`$null-ne`$frame)}"
    foreach($property in @('complete','error','errors','rows')){$part=Set-P2RefreshMeasurementSourcePart $part "Read-P2RecorderProperty `$frame '$property'" "Read-P2RefreshMeasurementProperty `$State `$frame '$property'"}
    $candidate='foreach($row in $candidates){'
    $candidatePrefix='$observationFrame=Get-P2RefreshMeasurementCurrent $State;if($null-ne$observationFrame){$observationFrame.candidateCount=$candidates.Count};if($candidates.Count){Add-P2RefreshMeasurementReason $State ''P2_REFRESH_BASELINE_CANDIDATE'';throw ''P2_REFRESH_BASELINE_CANDIDATE''};'
    $part=Set-P2RefreshMeasurementSourcePart $part $candidate ($candidatePrefix+$candidate)
    # Each original fixed guard receives its own code without parsing an error.
    $part=[regex]::Replace($part,"throw '(P2_RECORDER_(?!POLL_LAGGED')[A-Z_]+)'",{param($m)"Add-P2RefreshMeasurementReason `$State '$($m.Groups[1].Value)';$($m.Value)"})
    $open=$part.IndexOf('{');$close=$part.LastIndexOf('}')
    $part=$part.Substring(0,$open+1)+"`n Start-P2RefreshMeasurementFrame `$State ([bool]`$Baseline)`n try {"+$part.Substring($open+1,$close-$open-1)+"`n Complete-P2RefreshMeasurementFrame `$State`n }catch{Complete-P2RefreshMeasurementFrame `$State `$_;throw}finally{Close-P2RefreshMeasurementFrame `$State}`n}"
   }
  }
  $Source=Set-P2RefreshMeasurementSourcePart $Source $original $part
 }
 $checkTokens=$null;$checkErrors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($Source,[ref]$checkTokens,[ref]$checkErrors)
 if($checkErrors.Count){throw 'P2_REFRESH_SOURCE_SHAPE'}
 return "# P2_REFRESH_OBSERVATION_V1`n"+$Source
}
