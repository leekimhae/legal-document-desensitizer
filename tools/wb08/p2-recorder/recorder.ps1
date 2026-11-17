# Local provider contract only. Loading this file performs no source query.
function Read-P2RecorderProperty($Object,[string]$Name){
 if($null-eq$Object){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'}
 if($Object-is[Collections.IDictionary]){if(!$Object.Contains($Name)){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'};return ,$Object[$Name]}
 $p=$Object.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'}
 return ,($p.GetType().GetProperty('Value').GetValue($p,$null))
}
function Get-P2RecorderError($Record,[string]$Code,[string]$Stage,$ProcessId=$null){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
 $type=$null;$hr=$null;$native=$null
 if($null-ne$e){for($i=0;$i-lt8-and$null-ne$e.InnerException;$i++){$e=$e.InnerException};$type=$e.GetType().FullName;$hr=$e.HResult;if($e-is[ComponentModel.Win32Exception]){$native=$e.NativeErrorCode}
  if($type-ceq'Wb08.P2Recorder.SnapshotException'){$type=$e.OriginalErrorType;$hr=$e.OriginalHResult;$native=$e.NativeErrorCode}
 }
 [pscustomobject]@{code=$Code;stage=$Stage;pid=$ProcessId;errorType=$type;hresult=$hr;nativeErrorCode=$native}
}
function Set-P2RecorderFailure($State,[string]$Code,[string]$Stage,$Record=$null,$ProcessId=$null){
 if($null-eq$State.failure){$State.failure=Get-P2RecorderError $Record $Code $Stage $ProcessId}
 $State.status='BLOCKED';$State.guiCandidate=$null
}
function Test-P2RecorderTrue($Value){return ($Value-is[bool]-and$Value)}
function Read-P2RecorderClock($State,$Provider){
 $ErrorActionPreference='Stop'
 $v=& $Provider.Clock
 if(($v-isnot[int]-and$v-isnot[long])-or$v-lt0-or($null-ne$State.lastClock-and$v-lt$State.lastClock)){throw 'P2_RECORDER_CLOCK_INVALID'}
 $State.lastClock=[long]$v;return [long]$v
}
function Assert-P2RecorderBudget($State,[long]$Now){
 if($null-ne$State.captureStart-and$Now-$State.captureStart-ge$State.config.maxCaptureMs){throw 'P2_RECORDER_CAPTURE_DEADLINE'}
 if($null-ne$State.captureStart-and$null-ne$State.lastFrame-and$Now-$State.lastFrame-gt$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}
}
function Copy-P2RecorderRow($Row){[pscustomobject]@{pid=$Row.pid;parentPid=$Row.parentPid;name=$Row.name}}
function Invoke-P2RecorderProvider($State,$Provider,[string]$Method,[object[]]$Arguments=@(),[string]$OwnershipKey=$null,$OwnershipRow=$null){
 $ErrorActionPreference='Stop'
 $State.stage=$Method.ToUpperInvariant();$before=Read-P2RecorderClock $State $Provider;Assert-P2RecorderBudget $State $before
 if($Provider[$Method]-isnot[scriptblock]){throw 'P2_RECORDER_PROVIDER_CONTRACT'}
 $value=& $Provider[$Method] @Arguments
 if($Method-ceq'Pin'-and$null-ne$value){$State.pins[$OwnershipKey]=@{pin=$value;row=$OwnershipRow;node=$null;released=$false}}
 $after=Read-P2RecorderClock $State $Provider
 if($after-$before-gt$State.config.maxCallMs){throw 'P2_RECORDER_CALL_LAGGED'}
 Assert-P2RecorderBudget $State $after
 return ,$value
}
function Add-P2RecorderRecord($State,[string]$Kind,$ProcessId=$null){
 if($State.records.Count-ge$State.config.maxRecords){throw 'P2_RECORDER_RECORD_LIMIT'}
 $State.records.Add([pscustomobject]@{sequence=($State.records.Count+1);kind=$Kind;pid=$ProcessId;atMs=$State.lastClock})
}
function New-P2RecorderState($Config){
 $c=@{};foreach($key in @('install','account','session','pollMs','maxGapMs','maxCallMs','maxCaptureMs','maxFrames','maxPins','maxRecords')){$c[$key]=Read-P2RecorderProperty $Config $key}
 if($c.install-isnot[string]-or!$c.install-or![IO.Path]::IsPathRooted($c.install)-or$c.account-isnot[string]-or!$c.account){throw 'P2_RECORDER_CONFIG_INVALID'}
 foreach($pair in @(@('session',65535),@('pollMs',1000),@('maxGapMs',10000),@('maxCallMs',10000),@('maxCaptureMs',30000),@('maxFrames',1500),@('maxPins',128),@('maxRecords',2000))){$v=$c[$pair[0]];if(($v-isnot[int]-and$v-isnot[long])-or$v-lt1-or$v-gt$pair[1]){throw 'P2_RECORDER_CONFIG_INVALID'}}
 [ordered]@{config=$c;generation=[guid]::NewGuid().ToString();status='NEW';failure=$null;stage='NEW';activePid=$null;lastClock=$null;lastFrame=$null;readyMs=$null;captureStart=$null;frameCount=0;permit=$null;permitUsed=$false;launcher=$null;lastHandoffAccepted=$false;pins=@{};nodes=[Collections.Generic.List[object]]::new();records=[Collections.Generic.List[object]]::new();guiCandidate=$null;stopped=$false;cleanup=[ordered]@{verified=$false;checked=$false;remaining=$null;errors=@()}}
}
function ConvertTo-P2RecorderNode($State,$Metadata,$Pin,$Row){
 $n=[ordered]@{}
 foreach($key in @('mainPid','startedUtc','parentPid','account','session','exe','role','argumentKind','handle','visible')){$n[$key]=Read-P2RecorderProperty $Metadata $key}
 $pidValue=Read-P2RecorderProperty $Pin 'Pid';$bornValue=Read-P2RecorderProperty $Pin 'StartedUtc'
 if($n.mainPid-isnot[int]-or$n.mainPid-le0-or$pidValue-isnot[int]-or$n.mainPid-ne$pidValue-or$n.startedUtc-isnot[string]-or$bornValue-isnot[string]-or$n.startedUtc-cne$bornValue-or$n.parentPid-isnot[int]-or$n.parentPid-lt0-or$n.account-isnot[string]-or$n.account-cne$State.config.account-or$n.session-isnot[int]-or$n.session-ne$State.config.session-or$n.role-isnot[string]-or$n.argumentKind-isnot[string]-or$n.exe-isnot[string]-or$n.visible-isnot[bool]-or($n.handle-isnot[int]-and$n.handle-isnot[long])-or$n.handle-lt0){throw 'P2_RECORDER_IDENTITY_INVALID'}
 $born=[DateTime]::ParseExact($n.startedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
 if($born.Kind-ne[DateTimeKind]::Utc){throw 'P2_RECORDER_IDENTITY_INVALID'}
 if($null-ne$Row-and($n.mainPid-ne$Row.pid-or$n.parentPid-ne$Row.parentPid-or!([IO.Path]::GetFileName($n.exe)).Equals($Row.name,[StringComparison]::OrdinalIgnoreCase))){throw 'P2_RECORDER_SNAPSHOT_IDENTITY_RACED'}
 $expected=Join-Path $State.config.install 'runtime\electron\electron.exe'
 switch -CaseSensitive ($n.role){
  'CMD'{if($n.argumentKind-cne'START_PORTABLE'-or!$n.exe.Equals((Join-Path $env:SystemRoot 'System32\cmd.exe'),[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  'BOOTSTRAP'{if($n.argumentKind-cne'PORTABLE_START'-or!$n.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  'GUI'{if($n.argumentKind-cne'INSTALL_ROOT'-or!$n.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  'IGNORE'{if($n.argumentKind-cne'CHROMIUM_CHILD'-or!$n.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  default{throw 'P2_RECORDER_ROLE_INVALID'}
 }
 $n.pinSource='PROVIDER_QUERY_PIN_BEFORE_METADATA';$n.pinRetained=$true;$n.pinRetainedAtObservation=$true;$n.observedMs=$State.lastClock;$n.exitUtc=$null;$n.exitCheckedUtc=$null;$n.exitSource='NOT_CHECKED';$n.exited=$null
 [pscustomobject]$n
}
function Read-P2RecorderFrame($State,$Provider,[switch]$Baseline){
 $now=Read-P2RecorderClock $State $Provider;Assert-P2RecorderBudget $State $now
 if($null-ne$State.lastFrame-and$now-$State.lastFrame-gt$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}
 if($State.frameCount-ge$State.config.maxFrames){throw 'P2_RECORDER_FRAME_LIMIT'}
 $State.frameCount++;$frame=Invoke-P2RecorderProvider $State $Provider 'Snapshot'
 if($null-eq$frame-or!(Test-P2RecorderTrue (Read-P2RecorderProperty $frame 'complete'))-or$null-ne(Read-P2RecorderProperty $frame 'error')){throw 'P2_RECORDER_SNAPSHOT_INCOMPLETE'}
 $errors=Read-P2RecorderProperty $frame 'errors';$rows=Read-P2RecorderProperty $frame 'rows'
 if($errors-isnot[array]-or$errors.Count-or$rows-isnot[array]-or!$rows.Count-or$rows.Count-gt8192){throw 'P2_RECORDER_SNAPSHOT_INCOMPLETE'}
 if($null-ne$State.lastFrame-and$State.lastClock-$State.lastFrame-gt$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}
 $State.lastFrame=$State.lastClock;Add-P2RecorderRecord $State 'SNAPSHOT'
 $seen=@{};$new=[Collections.Generic.List[object]]::new();$candidates=[Collections.Generic.List[object]]::new();$refresh=[Collections.Generic.List[object]]::new()
 foreach($row in $rows){
  $id=Read-P2RecorderProperty $row 'pid';$parent=Read-P2RecorderProperty $row 'parentPid';$name=Read-P2RecorderProperty $row 'name'
  if($id-isnot[int]-or$id-lt0-or$parent-isnot[int]-or$parent-lt0-or$name-isnot[string]-or!$name-or$seen.ContainsKey([string]$id)){throw 'P2_RECORDER_ROW_INVALID'};$seen[[string]$id]=$true
  $safeRow=[pscustomobject]@{pid=$id;parentPid=$parent;name=$name}
  $key=[string]$id
  if($State.pins.ContainsKey($key)){
   $entry=$State.pins[$key];$old=$entry.node
   if($null-eq$old-or$old.parentPid-ne$parent-or!([IO.Path]::GetFileName($old.exe)).Equals($name,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_KNOWN_IDENTITY_DRIFT'}
   if($old.role-ceq'GUI'-and$old.exited-ne$true){$refresh.Add(@{entry=$entry;row=$safeRow})};continue
  }
  if($name-notin@('cmd.exe','electron.exe')){continue};$candidates.Add($safeRow)
 }
 foreach($row in $candidates){
  $id=$row.pid;$key=[string]$id
  if($State.pins.Count-ge$State.config.maxPins){throw 'P2_RECORDER_PIN_LIMIT'}
  $State.activePid=$id;$State.stage='PIN';$pin=Invoke-P2RecorderProvider $State $Provider 'Pin' @((Copy-P2RecorderRow $row)) -OwnershipKey $key -OwnershipRow $row
  # Ownership transfers before any pin property or metadata getter is read.
  $entry=$State.pins[$key];$new.Add($entry)
  if($null-eq$pin-or(Read-P2RecorderProperty $pin 'Pid')-ne$id){throw 'P2_RECORDER_PIN_IDENTITY_INVALID'}
  Add-P2RecorderRecord $State 'PIN' $id
 }
 foreach($entry in $new){
  $State.activePid=$entry.row.pid;$meta=Invoke-P2RecorderProvider $State $Provider 'Metadata' @($entry.pin,(Copy-P2RecorderRow $entry.row))
  $node=ConvertTo-P2RecorderNode $State $meta $entry.pin $entry.row
  if($Baseline){throw 'P2_RECORDER_BASELINE_CANDIDATE_PRESENT'}
  $entry.node=$node;$State.nodes.Add($node);Add-P2RecorderRecord $State 'METADATA' $node.mainPid
 }
 foreach($item in $refresh){
  $entry=$item.entry;$old=$entry.node;$State.activePid=$old.mainPid
  $meta=Invoke-P2RecorderProvider $State $Provider 'Metadata' @($entry.pin,(Copy-P2RecorderRow $item.row));$fresh=ConvertTo-P2RecorderNode $State $meta $entry.pin $item.row
  foreach($key in @('mainPid','startedUtc','parentPid','account','session','exe','role','argumentKind')){if($old.$key-cne$fresh.$key){throw 'P2_RECORDER_REFRESH_IDENTITY_DRIFT'}}
  $old.handle=$fresh.handle;$old.visible=$fresh.visible;$old.observedMs=$State.lastClock;Add-P2RecorderRecord $State 'WINDOW_REFRESH' $old.mainPid
 }
 $State.activePid=$null
}
function Initialize-P2Recorder($State,$Provider){
 if($State.stopped-or$State.status-cne'NEW'){Set-P2RecorderFailure $State 'INVALID_INITIALIZE' 'INITIALIZE';return}
 try{
  $probe=Invoke-P2RecorderProvider $State $Provider 'Probe'
  if($null-eq$probe-or!(Test-P2RecorderTrue (Read-P2RecorderProperty $probe 'complete'))-or!(Test-P2RecorderTrue (Read-P2RecorderProperty $probe 'queryHandles'))-or!(Test-P2RecorderTrue (Read-P2RecorderProperty $probe 'readOnly'))-or$null-ne(Read-P2RecorderProperty $probe 'error')){throw 'P2_RECORDER_CAPABILITY_UNPROVEN'}
  $probeErrors=Read-P2RecorderProperty $probe 'errors';if($probeErrors-isnot[array]-or$probeErrors.Count){throw 'P2_RECORDER_CAPABILITY_UNPROVEN'}
  Add-P2RecorderRecord $State 'PROBE';Read-P2RecorderFrame $State $Provider -Baseline;Read-P2RecorderFrame $State $Provider -Baseline
  $State.readyMs=Read-P2RecorderClock $State $Provider;$State.status='READY';Add-P2RecorderRecord $State 'READY'
 }catch{Set-P2RecorderFailure $State 'READINESS_UNPROVEN' $State.stage $_ $State.activePid}
}
function Request-P2RecorderPermit($State,$Provider,[string]$Generation){
 try{
  if($State.stopped-or$State.status-cne'READY'-or$State.permitUsed-or$Generation-cne$State.generation){throw 'P2_RECORDER_PERMIT_INVALID'}
  $now=Read-P2RecorderClock $State $Provider;if($now-$State.readyMs-gt$State.config.maxGapMs){throw 'P2_RECORDER_READY_STALE'}
  $State.permitUsed=$true;$State.permit=[guid]::NewGuid().ToString();$State.captureStart=$now;$State.status='CAPTURING';Add-P2RecorderRecord $State 'REFERENCE_PERMIT';return $State.permit
 }catch{Set-P2RecorderFailure $State 'PERMIT_REJECTED' 'PERMIT' $_;return ,$null}
}
function Set-P2RecorderLauncher($State,[string]$Permit,$Launcher,$Pin){
 $State.lastHandoffAccepted=$false
 if($State.stopped-or$State.status-cne'CAPTURING'){return}
 try{
  if(!$Permit-or$Permit-cne$State.permit-or$null-ne$State.launcher){throw 'P2_RECORDER_LAUNCHER_REJECTED'}
  $id=Read-P2RecorderProperty $Launcher 'mainPid';if($id-isnot[int]-or$id-le0-or$State.pins.ContainsKey([string]$id)-or$State.pins.Count-ge$State.config.maxPins){throw 'P2_RECORDER_LAUNCHER_REJECTED'}
  $State.pins[[string]$id]=@{pin=$Pin;node=$null;row=$null;released=$false}
  $State.lastHandoffAccepted=$true
  $node=ConvertTo-P2RecorderNode $State $Launcher $Pin $null;if($node.role-cne'CMD'){throw 'P2_RECORDER_LAUNCHER_REJECTED'}
  $node.pinSource='ORIGINAL_ENTRY_QUERY_PIN_CONTRACT';$State.pins[[string]$id].node=$node;$State.launcher=$node;$State.nodes.Add($node);Add-P2RecorderRecord $State 'LAUNCHER_CONTRACT' $id
 }catch{Set-P2RecorderFailure $State 'LAUNCHER_REJECTED' 'LAUNCHER' $_}
}
function Update-P2RecorderExits($State,$Provider){
 foreach($node in $State.nodes){
  if($node.exited-eq$true){continue};$State.activePid=$node.mainPid
  $proof=Invoke-P2RecorderProvider $State $Provider 'Exit' @($State.pins[[string]$node.mainPid].pin)
  $checked=Read-P2RecorderProperty $proof 'checked';$exited=Read-P2RecorderProperty $proof 'exited';$exit=Read-P2RecorderProperty $proof 'exitUtc';$at=Read-P2RecorderProperty $proof 'checkedUtc'
  if(!(Test-P2RecorderTrue $checked)-or$exited-isnot[bool]-or$at-isnot[string]){throw 'P2_RECORDER_EXIT_UNAVAILABLE'}
  $atDate=[DateTime]::ParseExact($at,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
  $nowUtc=Invoke-P2RecorderProvider $State $Provider 'UtcNow'
  if($nowUtc-isnot[DateTime]-or$nowUtc.Kind-ne[DateTimeKind]::Utc-or$atDate.Kind-ne[DateTimeKind]::Utc-or$atDate-gt$nowUtc-or$atDate-lt[DateTime]::Parse($node.startedUtc).ToUniversalTime()){throw 'P2_RECORDER_EXIT_UNAVAILABLE'}
  if($exited){if($exit-isnot[string]){throw 'P2_RECORDER_EXIT_UNAVAILABLE'};$exitDate=[DateTime]::ParseExact($exit,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind);if($exitDate.Kind-ne[DateTimeKind]::Utc-or$exitDate-lt[DateTime]::Parse($node.startedUtc).ToUniversalTime()-or$exitDate-gt$atDate){throw 'P2_RECORDER_EXIT_UNAVAILABLE'}}elseif($null-ne$exit){throw 'P2_RECORDER_EXIT_UNAVAILABLE'}
  $node.exited=$exited;$node.exitUtc=$exit;$node.exitCheckedUtc=$at;$node.exitSource='RETAINED_QUERY_PIN_EXIT_CONTRACT';Add-P2RecorderRecord $State 'EXIT_CHECK' $node.mainPid
 }
 $State.activePid=$null
}
function Resolve-P2RecorderChain($State){
 if($null-eq$State.launcher){throw 'P2_RECORDER_LAUNCHER_REQUIRED'}
 foreach($role in @('CMD','BOOTSTRAP','GUI')){if(@($State.nodes|Where-Object{$_.role-ceq$role}).Count-gt1){throw 'P2_RECORDER_ROLE_NOT_UNIQUE'}}
 foreach($node in @($State.nodes|Where-Object{$_.role-in@('BOOTSTRAP','GUI')})){
  $parentRole=if($node.role-ceq'BOOTSTRAP'){'CMD'}else{'BOOTSTRAP'}
  $parents=@($State.nodes|Where-Object{$_.role-ceq$parentRole-and$_.mainPid-eq$node.parentPid})
  if($parents.Count-ne1){Set-P2RecorderFailure $State 'PARENT_UNOBSERVED' 'CHAIN' $null $node.mainPid;return}
  $parent=$parents[0];$born=[DateTime]::Parse($node.startedUtc).ToUniversalTime()
  if($born-lt[DateTime]::Parse($parent.startedUtc).ToUniversalTime()-or$null-eq$parent.exited-or($parent.exited-and$born-gt[DateTime]::Parse($parent.exitUtc).ToUniversalTime())-or(!$parent.exited-and$born-gt[DateTime]::Parse($parent.exitCheckedUtc).ToUniversalTime())){throw 'P2_RECORDER_PARENT_TEMPORAL_UNPROVEN'}
 }
 $gui=@($State.nodes|Where-Object{$_.role-ceq'GUI'})
 if($gui.Count-eq1-and$gui[0].handle-gt0-and$gui[0].visible-and$gui[0].exited-eq$false){$State.guiCandidate=$gui[0];$State.status='CAPTURED'}
}
function Invoke-P2RecorderTick($State,$Provider){
 if($State.stopped-or$State.status-cne'CAPTURING'){return}
 try{Read-P2RecorderFrame $State $Provider;Update-P2RecorderExits $State $Provider;Resolve-P2RecorderChain $State;Assert-P2RecorderBudget $State (Read-P2RecorderClock $State $Provider)}catch{Set-P2RecorderFailure $State 'CAPTURE_UNPROVEN' $State.stage $_ $State.activePid}
}
function Invoke-P2RecorderCleanupCall($State,$Provider,[string]$Method,[object[]]$Arguments=@()){
 $ErrorActionPreference='Stop';$before=$null
 try{$before=Read-P2RecorderClock $State $Provider}catch{$State.cleanup.errors+=@(Get-P2RecorderError $_ 'CLEANUP_CLOCK_UNVERIFIED' $Method)}
 $value=& $Provider[$Method] @Arguments
 try{$after=Read-P2RecorderClock $State $Provider;if($null-eq$before-or$after-$before-gt$State.config.maxCallMs){throw 'P2_RECORDER_CLEANUP_LAGGED'}}catch{$State.cleanup.errors+=@(Get-P2RecorderError $_ 'CLEANUP_CALL_LAGGED' $Method)}
 return ,$value
}
function Stop-P2Recorder($State,$Provider){
 if($State.stopped-and$State.cleanup.verified){return};$State.stopped=$true;$State.cleanup.verified=$false;$State.cleanup.checked=$false;$State.cleanup.errors=@();$State.cleanup.remaining=$null
 if($State.status-notin@('CAPTURED','BLOCKED')){$State.status='STOPPED'}
 foreach($entry in $State.pins.Values){
  if($entry.released){continue}
  try{$ok=Invoke-P2RecorderCleanupCall $State $Provider 'Release' @($entry.pin);if($ok-isnot[bool]-or!$ok){throw 'P2_RECORDER_RELEASE_UNVERIFIED'};$entry.released=$true;if($null-ne$entry.node){$entry.node.pinRetained=$false}}catch{$State.cleanup.errors+=@(Get-P2RecorderError $_ 'PIN_RELEASE_UNVERIFIED' 'RELEASE')}
 }
 try{
  $last=Invoke-P2RecorderCleanupCall $State $Provider 'Remaining'
  if($null-eq$last-or!(Test-P2RecorderTrue (Read-P2RecorderProperty $last 'complete'))-or$null-ne(Read-P2RecorderProperty $last 'error')){throw 'P2_RECORDER_REMAINING_UNAVAILABLE'}
  $remaining=Read-P2RecorderProperty $last 'remaining';$errors=Read-P2RecorderProperty $last 'errors'
  if($remaining-isnot[array]-or$errors-isnot[array]-or$errors.Count){throw 'P2_RECORDER_REMAINING_UNAVAILABLE'}
  if(@($remaining|Where-Object{($_-isnot[int]-and$_-isnot[long])-or$_-le0}).Count){throw 'P2_RECORDER_REMAINING_UNAVAILABLE'}
  $State.cleanup.remaining=@($remaining);$State.cleanup.checked=$true
  if($remaining.Count){throw 'P2_RECORDER_PIN_REMAINING'}
 }catch{$State.cleanup.errors+=@(Get-P2RecorderError $_ 'REMAINING_UNVERIFIED' 'REMAINING')}
 $State.cleanup.verified=($State.cleanup.checked-and$null-ne$State.cleanup.remaining-and$State.cleanup.remaining.Count-eq0-and$State.cleanup.errors.Count-eq0-and@($State.pins.Values|Where-Object{!$_.released}).Count-eq0)
 if(!$State.cleanup.verified){Set-P2RecorderFailure $State 'CLEANUP_UNVERIFIED' 'CLEANUP'}
}
function Get-P2RecorderReport($State){
 # Only objects created by this module enter the report. Private pins stay private.
 $safe=[ordered]@{schemaVersion=1;scope='LOCAL_REFERENCE_ONLY';generation=$State.generation;status=$State.status;failure=$State.failure;frameCount=$State.frameCount;nodes=@($State.nodes.ToArray());records=@($State.records.ToArray());guiCandidate=$State.guiCandidate;cleanup=$State.cleanup;stopped=$State.stopped;lastHandoffAccepted=$State.lastHandoffAccepted;fullBirthProof='UNKNOWN';actualProviderAvailable='UNKNOWN';hardCallDeadline='UNKNOWN';p1DecisionChanged=$false;nextStageAllowed=$false;productStarts=0;uiaSamples=0}
 ($safe|ConvertTo-Json -Depth 16)|ConvertFrom-Json
}
