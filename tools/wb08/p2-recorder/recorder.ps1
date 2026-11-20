# Local provider contract only. Loading this file performs no source query.
function Read-P2RecorderProperty($Object,[string]$Name){
 if($null-eq$Object){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'}
 if($Object-is[Collections.IDictionary]){if(!$Object.Contains($Name)){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'};return ,$Object[$Name]}
 $p=$Object.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'}
 return ,([Management.Automation.PSPropertyInfo].GetProperty('Value').GetValue($p,$null))
}
function Get-P2MetadataClrType($Value){
 if($null-eq$Value){return $null}
 # Invoke Object.GetType directly: do not execute an ETS GetType/ToString member.
 try{$name=[object].GetMethod('GetType').Invoke($Value,@()).FullName}catch{return 'OTHER'}
 if($name-cin@('System.String','System.Boolean','System.Int32','System.UInt32','System.Int64','System.UInt64','System.Int16','System.UInt16','System.Byte','System.SByte','System.Single','System.Double','System.Decimal','System.DateTime','System.Object[]','System.String[]')){return $name};'OTHER'
}
function Add-P2MetadataFailure($Record,$Details,$Store){
 # Per-call private scalar notes; never inspect Exception.Data or Message.
 try{
  if($null-eq$Store-or$null-eq$Details-or[object].GetMethod('GetType').Invoke($Store,@())-ne[hashtable]-or[object].GetMethod('GetType').Invoke($Details,@())-ne[hashtable]){return}
  $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record};$target=$e;$held=$null
  if($Store.exception-is[WeakReference]){$held=$Store.exception.Target}
  for($i=0;$i-le8-and$null-ne$e;$i++){
   if($null-ne$held-and[object]::ReferenceEquals($e,$held)){
    if($Store.note-is[hashtable]-and$null-eq$Store.note['cachedPinStartedUtc']-and$Details.Contains('cachedPinStartedUtc')-and$Details['cachedPinStartedUtc']-is[string]){$Store.note['cachedPinStartedUtc']=$Details['cachedPinStartedUtc']}
    return
   }
   $e=$e.InnerException
  }
  if($null-eq$target){return};$copy=@{}
  foreach($key in @('metadataSubstage','exitSubstage','reasonCode','fieldCode','observedClrType','nativeReasonCode','cachedPinStartedUtc')){if($Details.Contains($key)-and($null-eq$Details[$key]-or$Details[$key]-is[string])){$copy[$key]=$Details[$key]}}
  $Store.exception=[WeakReference]::new($target);$Store.note=$copy
 }catch{} # A diagnostic annotation can never replace the original failure.
}
function Get-P2MetadataFailure($Record,$Store){
 try{
  if($null-eq$Store-or[object].GetMethod('GetType').Invoke($Store,@())-ne[hashtable]-or$Store.exception-isnot[WeakReference]-or$Store.note-isnot[hashtable]){return $null}
  $held=$Store.exception.Target;if($null-eq$held){return $null}
  $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
  for($i=0;$i-le8-and$null-ne$e;$i++){
   if([object]::ReferenceEquals($e,$held)){$copy=@{};foreach($key in @('metadataSubstage','exitSubstage','reasonCode','fieldCode','observedClrType','nativeReasonCode','cachedPinStartedUtc')){if($Store.note.ContainsKey($key)){$copy[$key]=$Store.note[$key]}};return $copy}
   $e=$e.InnerException
  }
 }catch{};return $null
}
function Add-P2ExitDiagnostic($Safe,$Context,$SourceNote){
 $substage='PROVIDER_CALL';$operation='EXIT_PROOF';$reason='SOURCE_EXCEPTION';$field='PROVIDER';$observed=$null;$nativeReason=$null
 if($null-ne$Context-and[object].GetMethod('GetType').Invoke($Context,@())-eq[hashtable]){
  if($Context['exitOperation']-is[string]-and$Context['exitOperation']-ceq'UTC_NOW'){$operation='UTC_NOW'}
  if($Context['exitSubstage']-is[string]-and$Context['exitSubstage']-ceq'PROVIDER_CALL'-and$operation-ceq'EXIT_PROOF'-and
     $null-ne$SourceNote-and[object].GetMethod('GetType').Invoke($SourceNote,@())-eq[hashtable]-and
     $SourceNote['exitSubstage']-is[string]-and$SourceNote['exitSubstage']-cin@('PIN_PROOF','WALL_BRACKET')){
   $Context=$SourceNote
  }
  $s=$Context['exitSubstage'];$r=$Context['reasonCode'];$f=$Context['fieldCode'];$t=$Context['observedClrType']
  if($s-is[string]-and$s-cin@('CALL_PRECHECK','PROVIDER_CALL','CALL_POSTCHECK','PIN_PROOF','WALL_BRACKET','PROOF_VALIDATE','UTC_NOW','RECORD','FRAME_POSTCHECK')-and
     $r-is[string]-and$r-cin@('SOURCE_EXCEPTION','P2_RECORDER_CLOCK_INVALID','P2_RECORDER_PROVIDER_CONTRACT','P2_RECORDER_CALL_LAGGED','P2_RECORDER_CAPTURE_DEADLINE','P2_RECORDER_POLL_LAGGED','P2_PROVIDER_EXIT_CLOCK_INVALID','P2_PROVIDER_EXIT_FUTURE','P2_PROVIDER_EXIT_UNAVAILABLE','P2_RECORDER_EXIT_UNAVAILABLE','P2_RECORDER_RECORD_LIMIT')-and
     $f-is[string]-and$f-cin@('PROVIDER','CLOCK','CALL_DURATION','CAPTURE_BUDGET','PIN','CHECKED','EXITED','BIRTH_UTC','CHECKED_UTC','EXIT_UTC','UTC_NOW','RECORD','BEFORE_CLOCK','AFTER_CLOCK','CLOCK_REVERSED','BEFORE_UTC','AFTER_UTC','UTC_REVERSED','UTC_DURATION','CLOCK_DRIFT','CHECKED_AFTER_NOW','CHECKED_BEFORE_BIRTH','EXIT_BEFORE_BIRTH','EXIT_AFTER_CHECK')-and
     ($null-eq$t-or($t-is[string]-and$t-cin@('System.String','System.Boolean','System.Int32','System.UInt32','System.Int64','System.UInt64','System.Int16','System.UInt16','System.Byte','System.SByte','System.Single','System.Double','System.Decimal','System.DateTime','System.Object[]','System.String[]','OTHER')))){
   $substage=$s;$reason=$r;$field=$f;$observed=$t
   $n=$Context['nativeReasonCode']
   if($s-ceq'PIN_PROOF'-and$r-ceq'P2_PROVIDER_EXIT_UNAVAILABLE'-and$f-ceq'PIN'-and$n-is[string]-and
      $n-cin@('P2_QUERY_PIN_NOT_HELD','P2_QUERY_PIN_WAIT_FAILED','P2_QUERY_PIN_WAIT_UNEXPECTED','P2_QUERY_PIN_TIMES_FAILED','P2_QUERY_PIN_IDENTITY_CHANGED','P2_QUERY_PIN_EXIT_INVALID','P2_QUERY_PIN_API_FAILED')){$nativeReason=$n}
  }
 }
 $Safe.exitSubstage=$substage;$Safe.exitOperation=$operation;$Safe.reasonCode=$reason;$Safe.fieldCode=$field;$Safe.observedClrType=$observed;$Safe.nativeReasonCode=$nativeReason
}
function Get-P2RecorderError($Record,[string]$Code,[string]$Stage,$ProcessId=$null,$MetadataContext=$null,$SourceNote=$null){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
 $substage=@('CALL_PRECHECK','PROVIDER_CALL','SOURCE_QUERY','SOURCE_OWNER','SOURCE_SCHEMA','SOURCE_WINDOW','PROPERTY_READ','IDENTITY_BIND','ARGUMENT_ROLE','CALL_POSTCHECK','NODE_VALIDATE')
 $reasons=@('SOURCE_EXCEPTION','P2_PROVIDER_METADATA_PID_INVALID','P2_PROVIDER_METADATA_DEPENDENCIES_INVALID','P2_PROVIDER_METADATA_UNAVAILABLE','P2_PROVIDER_OWNER_UNAVAILABLE','P2_PROVIDER_METADATA_TYPE','P2_PROVIDER_METADATA_PID_RACED','P2_PROVIDER_PIN_REQUIRED','P2_PROVIDER_METADATA_INVALID','P2_PROVIDER_BIRTH_RACED','P2_PROVIDER_ROW_RACED','P2_PROVIDER_WINDOW_RACED','P2_PROVIDER_ARGUMENTS_UNAVAILABLE','P2_PROVIDER_ROLE_UNAPPROVED','P2_RECORDER_CLOCK_INVALID','P2_RECORDER_PROVIDER_CONTRACT','P2_RECORDER_CALL_LAGGED','P2_RECORDER_CAPTURE_DEADLINE','P2_RECORDER_POLL_LAGGED','P2_RECORDER_PROPERTY_UNAVAILABLE','P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_SNAPSHOT_IDENTITY_RACED','P2_RECORDER_ROLE_INVALID','P2_RECORDER_REFRESH_IDENTITY_DRIFT')
 $fields=@('QUERY_ROWS','OWNER_STATUS','OWNER_DOMAIN','OWNER_USER','PID','PARENT_PID','BIRTH_UTC','SESSION','ACCOUNT','EXE','ARGUMENT_TEXT','HWND','VISIBLE','WINDOW_PID','PIN','DEPENDENCIES','IDENTITY','ROW_BINDING','WINDOW_API','CLOCK','CALL_DURATION','CAPTURE_BUDGET','PROVIDER','ARGUMENT_KIND','ROLE')
 $types=@('System.String','System.Boolean','System.Int32','System.UInt32','System.Int64','System.UInt64','System.Int16','System.UInt16','System.Byte','System.SByte','System.Single','System.Double','System.Decimal','System.DateTime','System.Object[]','System.String[]','OTHER')
 $note=$null
 $type=$null;$hr=$null;$native=$null
 if($null-ne$e){for($i=0;$i-lt8-and$null-ne$e.InnerException;$i++){$e=$e.InnerException};$type=$e.GetType().FullName;$hr=$e.HResult;if($e-is[ComponentModel.Win32Exception]){$native=$e.NativeErrorCode}
  if($type-ceq'Wb08.P2Recorder.SnapshotException'){$type=$e.OriginalErrorType;$hr=$e.OriginalHResult;$native=$e.NativeErrorCode}
 }
 $safe=[ordered]@{code=$Code;stage=$Stage;pid=$ProcessId;errorType=$type;hresult=$hr;nativeErrorCode=$native}
 if($Stage-ceq'EXIT'){
  if($null-ne$type-and$type-cnotin@('System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.UnauthorizedAccessException','System.InvalidOperationException','System.ArgumentException','System.ArgumentOutOfRangeException','System.FormatException','System.ComponentModel.Win32Exception','Wb08.P2Recorder.QueryPinException')){$safe.errorType='OTHER'}
  Add-P2ExitDiagnostic $safe $MetadataContext $SourceNote
  return [pscustomobject]$safe
 }
 $contextOk=($null-ne$MetadataContext-and[object].GetMethod('GetType').Invoke($MetadataContext,@())-eq[hashtable])
 $sourceOk=($null-ne$SourceNote-and[object].GetMethod('GetType').Invoke($SourceNote,@())-eq[hashtable])
 $preferContext=($contextOk-and$MetadataContext['metadataSubstage']-cin@('CALL_PRECHECK','CALL_POSTCHECK','NODE_VALIDATE'))
 if(!$preferContext-and$sourceOk){
  $s=$SourceNote['metadataSubstage'];$r=$SourceNote['reasonCode'];$f=$SourceNote['fieldCode'];$t=$SourceNote['observedClrType']
  if($s-is[string]-and$s-cin@('SOURCE_QUERY','SOURCE_OWNER','SOURCE_SCHEMA','SOURCE_WINDOW','PROPERTY_READ','IDENTITY_BIND','ARGUMENT_ROLE')-and$r-is[string]-and$r-cin$reasons-and$f-is[string]-and$f-cin$fields-and($null-eq$t-or($t-is[string]-and$t-cin$types))){$note=@{metadataSubstage=$s;reasonCode=$r;fieldCode=$f;observedClrType=$t;cachedPinStartedUtc=$SourceNote['cachedPinStartedUtc']}}
 }
 if($null-eq$note-and$contextOk){
  $s=$MetadataContext['metadataSubstage'];$f=$MetadataContext['fieldCode'];$t=$MetadataContext['observedClrType']
  $r=$MetadataContext['reasonCode'];if($r-isnot[string]-or$r-cnotin$reasons){$r='SOURCE_EXCEPTION'}
  if($s-is[string]-and$s-cin$substage-and$f-is[string]-and$f-cin$fields-and($null-eq$t-or($t-is[string]-and$t-cin$types))){$note=@{metadataSubstage=$s;reasonCode=$r;fieldCode=$f;observedClrType=$t;cachedPinStartedUtc=$MetadataContext['cachedPinStartedUtc']}}
 }
 if($null-ne$note){
  foreach($key in @('metadataSubstage','reasonCode','fieldCode','observedClrType')){$safe[$key]=$note[$key]}
  $safe.cachedSnapshotPid=$null;$safe.cachedSnapshotParentPid=$null;$safe.cachedSnapshotName=$null;$safe.cachedPinStartedUtc=$null
  if($contextOk){
   $id=$MetadataContext['cachedSnapshotPid'];$parent=$MetadataContext['cachedSnapshotParentPid'];$name=$MetadataContext['cachedSnapshotName']
   if($id-is[int]-and$id-gt0-and$parent-is[int]-and$parent-ge0-and$name-is[string]-and$name-in@('cmd.exe','electron.exe')){$safe.cachedSnapshotPid=$id;$safe.cachedSnapshotParentPid=$parent;$safe.cachedSnapshotName=$name.ToLowerInvariant()}
  }
  $text=$note['cachedPinStartedUtc'];$date=[DateTime]::MinValue
  if($text-is[string]-and$text-cmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$'-and[DateTime]::TryParseExact($text,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind,[ref]$date)-and$date.Kind-eq[DateTimeKind]::Utc){$safe.cachedPinStartedUtc=$text}
 }
 [pscustomobject]$safe
}
function Set-P2RecorderFailure($State,[string]$Code,[string]$Stage,$Record=$null,$ProcessId=$null){
 if($null-eq$State.failure){$context=$(if($Stage-ceq'METADATA'){$State.metadataDiagnostic}elseif($Stage-ceq'EXIT'){$State.exitDiagnostic});$source=$(if($null-ne$context){$context.sourceNote});$State.failure=Get-P2RecorderError $Record $Code $Stage $ProcessId $context $source}
 $State.status='BLOCKED';$State.guiCandidate=$null
}
function Test-P2RecorderTrue($Value){return ($Value-is[bool]-and$Value)}
function Read-P2RecorderClock($State,$Provider){
 $ErrorActionPreference='Stop'
 Set-P2RecorderClock $State (& $Provider.Clock)
}
function Set-P2RecorderClock($State,$v){
 if(($v-isnot[int]-and$v-isnot[long])-or$v-lt0-or($null-ne$State.lastClock-and$v-lt$State.lastClock)){
  $diag=if($State.stage-ceq'METADATA'){$State.metadataDiagnostic}elseif($State.stage-ceq'EXIT'){$State.exitDiagnostic}
  if($null-ne$diag){$diag.fieldCode='CLOCK';$diag.observedClrType=Get-P2MetadataClrType $v;$diag.reasonCode='P2_RECORDER_CLOCK_INVALID'}
  throw 'P2_RECORDER_CLOCK_INVALID'
 }
 $State.lastClock=[long]$v;return [long]$v
}
function Test-P2RecorderObservedClock($State,$Value,$Before,$diagnostic){
 $now=Set-P2RecorderClock $State $Value
 if($null-ne$Before-and$now-$Before-gt$State.config.maxCallMs){
  if($null-ne$diagnostic){$diagnostic.fieldCode='CALL_DURATION';$diagnostic.observedClrType='System.Int64';$diagnostic.reasonCode='P2_RECORDER_CALL_LAGGED'}
  throw 'P2_RECORDER_CALL_LAGGED'
 }
 Assert-P2RecorderBudget $State $now
 $now
}
function Assert-P2RecorderBudget($State,[long]$Now){
 $reason=$null
 if($null-ne$State.captureStart){
  if($Now-$State.captureStart-ge$State.config.maxCaptureMs){$reason='P2_RECORDER_CAPTURE_DEADLINE'}
  elseif($null-ne$State.lastFrame-and$Now-$State.lastFrame-gt$State.config.maxGapMs){$reason='P2_RECORDER_POLL_LAGGED'}
 }
 if($null-ne$reason){
  $diag=if($State.stage-ceq'METADATA'){$State.metadataDiagnostic}elseif($State.stage-ceq'EXIT'){$State.exitDiagnostic}
  if($null-ne$diag){$diag.fieldCode='CAPTURE_BUDGET';$diag.observedClrType='System.Int64';$diag.reasonCode=$reason}
  throw $reason
 }
}
function Copy-P2RecorderRow($Row){[pscustomobject]@{pid=$Row.pid;parentPid=$Row.parentPid;name=$Row.name}}
function Invoke-P2RecorderProvider($State,$Provider,[string]$Method,[object[]]$Arguments=@(),[string]$OwnershipKey=$null,$OwnershipRow=$null){
 $ErrorActionPreference='Stop'
 $diag=$null;$substage=$null
 $State.stage=$Method.ToUpperInvariant()
 if($Method-ceq'Metadata'){
  $State.metadataDiagnostic=@{metadataSubstage='CALL_PRECHECK';reasonCode='SOURCE_EXCEPTION';fieldCode='CLOCK';observedClrType=$null;sourceNote=$null;cachedSnapshotPid=$null;cachedSnapshotParentPid=$null;cachedSnapshotName=$null;cachedPinStartedUtc=$null}
  $diag=$State.metadataDiagnostic;$substage='metadataSubstage'
  $key=[string]$State.activePid;if($State.pins.ContainsKey($key)){$row=$State.pins[$key].row;if($null-ne$row){$diag.cachedSnapshotPid=$row.pid;$diag.cachedSnapshotParentPid=$row.parentPid;$diag.cachedSnapshotName=$row.name}}
 }elseif($Method-ceq'Exit'-or$Method-ceq'UtcNow'){
  $State.stage='EXIT'
  $State.exitDiagnostic=@{exitSubstage='CALL_PRECHECK';exitOperation=$(if($Method-ceq'Exit'){'EXIT_PROOF'}else{'UTC_NOW'});reasonCode='SOURCE_EXCEPTION';fieldCode='CLOCK';observedClrType=$null;sourceNote=$null}
  $diag=$State.exitDiagnostic;$substage='exitSubstage'
 }
 $before=Read-P2RecorderClock $State $Provider;Assert-P2RecorderBudget $State $before
 $methodValue=$Provider[$Method]
 if($methodValue-isnot[scriptblock]){if($null-ne$diag){$diag.fieldCode='PROVIDER';$diag.observedClrType=Get-P2MetadataClrType $methodValue;$diag.reasonCode='P2_RECORDER_PROVIDER_CONTRACT'};throw 'P2_RECORDER_PROVIDER_CONTRACT'}
 if($null-ne$diag){$diag[$substage]='PROVIDER_CALL';$diag.fieldCode='PROVIDER'}
 try{$value=& $methodValue @Arguments}catch{
  $record=$_
  if($Method-cin@('Metadata','Exit')){try{if([object].GetMethod('GetType').Invoke($Provider,@())-eq[hashtable]){$lookup=[hashtable].GetProperty('Item').GetValue($Provider,@($Method+'FailureLookup'));if($lookup-is[scriptblock]){$diag.sourceNote=& $lookup $record}}}catch{}}
  throw
 }
 if($Method-ceq'Pin'-and$null-ne$value){$State.pins[$OwnershipKey]=@{pin=$value;row=$OwnershipRow;node=$null;released=$false}}
 if($null-ne$diag){$diag[$substage]='CALL_POSTCHECK';$diag.fieldCode='CLOCK'}
 $after=Read-P2RecorderClock $State $Provider
 if($after-$before-gt$State.config.maxCallMs){if($null-ne$diag){$diag.fieldCode='CALL_DURATION';$diag.observedClrType='System.Int64';$diag.reasonCode='P2_RECORDER_CALL_LAGGED'};throw 'P2_RECORDER_CALL_LAGGED'}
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
 try{$c.nativeElectronPath=Join-Path $c.install 'runtime\electron\electron.exe' -ErrorAction Stop}catch{} # Preserve the diagnostic fallback.
 [ordered]@{config=$c;generation=[guid]::NewGuid().ToString();status='NEW';failure=$null;metadataDiagnostic=$null;exitDiagnostic=$null;stage='NEW';activePid=$null;lastClock=$null;lastFrame=$null;baselineRowAuditMs=0;readyMs=$null;captureStart=$null;frameCount=0;permit=$null;permitUsed=$false;launcher=$null;lastHandoffAccepted=$false;pins=@{};nodes=[Collections.Generic.List[object]]::new();records=[Collections.Generic.List[object]]::new();guiCandidate=$null;stopped=$false;cleanup=[ordered]@{verified=$false;checked=$false;remaining=$null;errors=@()}}
}
function ConvertTo-P2RecorderNode($State,$Metadata,$Pin,$Row){
 if($Metadata-is[hashtable]-and($null-eq$Row-or$Row-is[hashtable])-and$null-ne$State.lastClock-and
   ('Wb08.P2Recorder.QueryPin'-as[type])-and$Pin-is[Wb08.P2Recorder.QueryPin]){
  $native=[Wb08.P2Recorder.NativeRecorderProjection]::TryNativeNode($Metadata,$Pin,$Row,$State.config.account,
   $State.config.session,$env:SystemRoot,$State.config.nativeElectronPath,$State.lastClock)
  if($null-ne$native){return [pscustomobject]$native}
 }
 ConvertTo-P2RecorderNodeWithDiagnostics $State $Metadata $Pin $Row
}
function ConvertTo-P2RecorderNodeWithDiagnostics($State,$Metadata,$Pin,$Row){
 $n=[ordered]@{}
 $diag=$(if($State.stage-ceq'METADATA'){$State.metadataDiagnostic}else{$null})
 $aliases=@{mainPid='PID';startedUtc='BIRTH_UTC';parentPid='PARENT_PID';account='ACCOUNT';session='SESSION';exe='EXE';role='ROLE';argumentKind='ARGUMENT_KIND';handle='HWND';visible='VISIBLE'}
 foreach($key in @('mainPid','startedUtc','parentPid','account','session','exe','role','argumentKind','handle','visible')){
  if($null-ne$diag){$diag.metadataSubstage='NODE_VALIDATE';$diag.reasonCode='SOURCE_EXCEPTION';$diag.fieldCode=$aliases[$key];$diag.observedClrType=$null}
  $n[$key]=Read-P2RecorderProperty $Metadata $key
 }
 if($null-ne$diag){$diag.fieldCode='PIN';$diag.observedClrType=$null}
 $pidValue=Read-P2RecorderProperty $Pin 'Pid';$bornValue=Read-P2RecorderProperty $Pin 'StartedUtc'
 if($null-ne$diag){$diag.cachedPinStartedUtc=$(if($bornValue-is[string]-and$bornValue-cmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$'){$bornValue}else{$null});$diag.fieldCode='IDENTITY';$diag.observedClrType=$null}
 if($n.mainPid-isnot[int]-or$n.mainPid-le0-or$pidValue-isnot[int]-or$n.mainPid-ne$pidValue-or$n.startedUtc-isnot[string]-or$bornValue-isnot[string]-or$n.startedUtc-cne$bornValue-or$n.parentPid-isnot[int]-or$n.parentPid-lt0-or$n.account-isnot[string]-or$n.account-cne$State.config.account-or$n.session-isnot[int]-or$n.session-ne$State.config.session-or$n.role-isnot[string]-or$n.argumentKind-isnot[string]-or$n.exe-isnot[string]-or$n.visible-isnot[bool]-or($n.handle-isnot[int]-and$n.handle-isnot[long])-or$n.handle-lt0){
  if($null-ne$diag){
   $field=$null
   if($n.mainPid-isnot[int]-or$n.mainPid-le0-or$pidValue-isnot[int]-or$n.mainPid-ne$pidValue){$field='mainPid'}
   elseif($n.startedUtc-isnot[string]-or$bornValue-isnot[string]-or$n.startedUtc-cne$bornValue){$field='startedUtc'}
   elseif($n.parentPid-isnot[int]-or$n.parentPid-lt0){$field='parentPid'}
   elseif($n.account-isnot[string]-or$n.account-cne$State.config.account){$field='account'}
   elseif($n.session-isnot[int]-or$n.session-ne$State.config.session){$field='session'}
   elseif($n.role-isnot[string]){$field='role'}elseif($n.argumentKind-isnot[string]){$field='argumentKind'}elseif($n.exe-isnot[string]){$field='exe'}elseif($n.visible-isnot[bool]){$field='visible'}else{$field='handle'}
   $diag.fieldCode=$aliases[$field];$diag.observedClrType=Get-P2MetadataClrType $n[$field]
  }
  if($null-ne$diag){$diag.reasonCode='P2_RECORDER_IDENTITY_INVALID'};throw 'P2_RECORDER_IDENTITY_INVALID'
 }
 if($null-ne$diag){$diag.fieldCode='BIRTH_UTC';$diag.observedClrType='System.String'}
 $born=[DateTime]::ParseExact($n.startedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
 if($born.Kind-ne[DateTimeKind]::Utc){if($null-ne$diag){$diag.reasonCode='P2_RECORDER_IDENTITY_INVALID'};throw 'P2_RECORDER_IDENTITY_INVALID'}
 if($null-ne$diag){$diag.fieldCode='ROW_BINDING';$diag.observedClrType=$null}
 if($null-ne$Row-and($n.mainPid-ne$Row.pid-or$n.parentPid-ne$Row.parentPid-or!([IO.Path]::GetFileName($n.exe)).Equals($Row.name,[StringComparison]::OrdinalIgnoreCase))){if($null-ne$diag){$diag.reasonCode='P2_RECORDER_SNAPSHOT_IDENTITY_RACED'};throw 'P2_RECORDER_SNAPSHOT_IDENTITY_RACED'}
 if($null-ne$diag){$diag.fieldCode='ARGUMENT_KIND';$diag.observedClrType='System.String';$diag.reasonCode='P2_RECORDER_ROLE_INVALID'}
 if($n.role-cne'CMD'){$expected=Join-Path $State.config.install 'runtime\electron\electron.exe'}
 switch -CaseSensitive ($n.role){
  'CMD'{if($n.argumentKind-cne'START_PORTABLE'-or!$n.exe.Equals([IO.Path]::Combine($env:SystemRoot,'System32\cmd.exe'),[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  'BOOTSTRAP'{if($n.argumentKind-cne'PORTABLE_START'-or!$n.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  'GUI'{if($n.argumentKind-cne'INSTALL_ROOT'-or!$n.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  'IGNORE'{if($n.argumentKind-cne'CHROMIUM_CHILD'-or!$n.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_ROLE_INVALID'}}
  default{throw 'P2_RECORDER_ROLE_INVALID'}
 }
 if($null-ne$diag){$diag.reasonCode='SOURCE_EXCEPTION'}
 $n.pinSource='PROVIDER_QUERY_PIN_BEFORE_METADATA';$n.pinRetained=$true;$n.pinRetainedAtObservation=$true;$n.observedMs=$State.lastClock;$n.exitUtc=$null;$n.exitCheckedUtc=$null;$n.exitSource='NOT_CHECKED';$n.exited=$null
 [pscustomobject]$n
}
function Read-P2RecorderFrame($State,$Provider,[switch]$Baseline){
 $now=Read-P2RecorderClock $State $Provider;Assert-P2RecorderBudget $State $now
 $gapAnchor=$State.lastFrame
 if($Baseline-and$null-ne$gapAnchor){$gapAnchor+=$State.baselineRowAuditMs}
 if($null-ne$gapAnchor-and$now-$gapAnchor-gt$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}
 if($State.frameCount-ge$State.config.maxFrames){throw 'P2_RECORDER_FRAME_LIMIT'}
 $State.frameCount++;$frame=Invoke-P2RecorderProvider $State $Provider 'Snapshot'
 if($null-eq$frame-or!(Test-P2RecorderTrue (Read-P2RecorderProperty $frame 'complete'))-or$null-ne(Read-P2RecorderProperty $frame 'error')){throw 'P2_RECORDER_SNAPSHOT_INCOMPLETE'}
 $errors=Read-P2RecorderProperty $frame 'errors';$rows=Read-P2RecorderProperty $frame 'rows'
 if($errors-isnot[array]-or$errors.Count-or$rows-isnot[array]-or!$rows.Count-or$rows.Count-gt8192){throw 'P2_RECORDER_SNAPSHOT_INCOMPLETE'}
 if($null-ne$gapAnchor-and$State.lastClock-$gapAnchor-gt$State.config.maxGapMs){throw 'P2_RECORDER_POLL_LAGGED'}
 $State.lastFrame=$State.lastClock;$State.baselineRowAuditMs=0;Add-P2RecorderRecord $State 'SNAPSHOT'
 $seen=[Collections.Generic.HashSet[int]]::new();$candidates=[Collections.Generic.List[object]]::new();$refresh=[Collections.Generic.List[object]]::new()
 $noteValue=$null
 $auditMs=0
 if($Baseline){$auditStart=Read-P2RecorderClock $State $Provider}
 foreach($row in $rows){
  if($row-is[hashtable]){
   $id=$row['pid'];$parent=$row['parentPid'];$name=$row['name']
   if(($null-eq$id-and!$row.ContainsKey('pid'))-or($null-eq$parent-and!$row.ContainsKey('parentPid'))-or($null-eq$name-and!$row.ContainsKey('name'))){throw 'P2_RECORDER_PROPERTY_UNAVAILABLE'}
  }elseif($null-ne$row-and$row-isnot[Collections.IDictionary]){
   $properties=$row.PSObject.Properties
   $idProperty=$properties['pid'];$parentProperty=$properties['parentPid'];$nameProperty=$properties['name']
   if($idProperty-is[Management.Automation.PSNoteProperty]-and$parentProperty-is[Management.Automation.PSNoteProperty]-and$nameProperty-is[Management.Automation.PSNoteProperty]){
    if($null-eq$noteValue){$noteValue=[Management.Automation.PSNoteProperty].GetProperty('Value')}
    $id=$noteValue.GetValue($idProperty,$null);$parent=$noteValue.GetValue($parentProperty,$null);$name=$noteValue.GetValue($nameProperty,$null)
   }else{
    $id=Read-P2RecorderProperty $row 'pid';$parent=Read-P2RecorderProperty $row 'parentPid';$name=Read-P2RecorderProperty $row 'name'
   }
  }else{
   $id=Read-P2RecorderProperty $row 'pid';$parent=Read-P2RecorderProperty $row 'parentPid';$name=Read-P2RecorderProperty $row 'name'
  }
  if($id-isnot[int]-or$id-lt0-or$parent-isnot[int]-or$parent-lt0-or$name-isnot[string]-or!$name-or!$seen.Add($id)){throw 'P2_RECORDER_ROW_INVALID'}
  if($State.pins.Count-gt0){
   $key=[string]$id
   if($State.pins.ContainsKey($key)){
    $entry=$State.pins[$key];$old=$entry.node
    if($null-eq$old-or$old.parentPid-ne$parent-or!([IO.Path]::GetFileName($old.exe)).Equals($name,[StringComparison]::OrdinalIgnoreCase)){throw 'P2_RECORDER_KNOWN_IDENTITY_DRIFT'}
    if($old.role-ceq'GUI'-and$old.exited-ne$true){$refresh.Add(@{entry=$entry;row=@{pid=$id;parentPid=$parent;name=$name}})};continue
   }
  }
  if(![string]::Equals($name,'cmd.exe',[StringComparison]::OrdinalIgnoreCase)-and![string]::Equals($name,'electron.exe',[StringComparison]::OrdinalIgnoreCase)){continue}
  $candidates.Add(@{pid=$id;parentPid=$parent;name=$name})
 }
 if($Baseline){
  # Cap the exclusion at the measured 73.9085 ms rounded up to the clock's ms resolution.
  $auditEnd=Read-P2RecorderClock $State $Provider
  $auditMs=[Math]::Min([long]74,($auditEnd-$auditStart))
 }
 Read-P2RecorderCandidates $State $Provider $candidates $Baseline
 if($refresh.Count){Update-P2RecorderWindows $State $Provider $refresh}
 $State.activePid=$null;$State.baselineRowAuditMs=$auditMs
}
function Update-P2RecorderWindows($State,$Provider,$Refresh){
 if($Provider-is[hashtable]-and$Provider.NativeCapture-is[bool]-and$Provider.NativeCapture-and
  $State-is[Collections.Specialized.OrderedDictionary]-and$Provider.Clock-is[scriptblock]-and$Provider.Metadata-is[scriptblock]){
  $ErrorActionPreference='Stop'
  [Wb08.P2Recorder.NativeRecorderProjection]::RefreshWindows($State,$Provider,$Refresh,
   ${function:Test-P2RecorderObservedClock},${function:Update-P2RecorderWindowWithDiagnostics},${function:Add-P2RecorderRecord},$env:SystemRoot)
  return
 }
 foreach($item in $Refresh){
  $entry=$item.entry;$old=$entry.node;$State.activePid=$old.mainPid
  $meta=Invoke-P2RecorderProvider $State $Provider 'Metadata' @($entry.pin,(Copy-P2RecorderRow $item.row))
  Update-P2RecorderWindowWithDiagnostics $State $old $meta $entry.pin $item.row
 }
}
function Update-P2RecorderWindowWithDiagnostics($State,$Old,$Metadata,$Pin,$Row){
 $fresh=ConvertTo-P2RecorderNodeWithDiagnostics $State $Metadata $Pin $Row
 $fields=[ordered]@{mainPid='PID';startedUtc='BIRTH_UTC';parentPid='PARENT_PID';account='ACCOUNT';session='SESSION';exe='EXE';role='ROLE';argumentKind='ARGUMENT_KIND'}
 foreach($key in $fields.Keys){
  if($Old.$key-cne$fresh.$key){
   $State.metadataDiagnostic.fieldCode=$fields[$key]
   $State.metadataDiagnostic.observedClrType=Get-P2MetadataClrType $fresh.$key
   $State.metadataDiagnostic.reasonCode='P2_RECORDER_REFRESH_IDENTITY_DRIFT'
   throw 'P2_RECORDER_REFRESH_IDENTITY_DRIFT'
  }
 }
 $Old.handle=$fresh.handle;$Old.visible=$fresh.visible;$Old.observedMs=$State.lastClock
 Add-P2RecorderRecord $State 'WINDOW_REFRESH' $Old.mainPid
}
function Read-P2RecorderCandidates($State,$Provider,$Candidates,$Baseline){
 if(!$Candidates.Count){return}
 if($Provider-is[hashtable]-and$Provider.NativeCapture-is[bool]-and$Provider.NativeCapture-and
  $State-is[Collections.Specialized.OrderedDictionary]-and$Provider.Clock-is[scriptblock]-and
  $Provider.Pin-is[scriptblock]-and$Provider.Metadata-is[scriptblock]){
  $ErrorActionPreference='Stop'
  [Wb08.P2Recorder.NativeRecorderProjection]::ReadCandidates($State,$Provider,$Candidates,[bool]$Baseline,
   ${function:Test-P2RecorderObservedClock},${function:ConvertTo-P2RecorderNodeWithDiagnostics},${function:Add-P2RecorderRecord},$env:SystemRoot)
  return
 }
 Read-P2RecorderCandidateRows $State $Provider $Candidates $Baseline
}
function Read-P2RecorderCandidateRows($State,$Provider,$Candidates,$Baseline){
 $new=[Collections.Generic.List[object]]::new()
 foreach($row in $Candidates){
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
function Read-P2RecorderExitFields($proof,$diag){
 $culture=[Globalization.CultureInfo]::InvariantCulture;$styles=[Globalization.DateTimeStyles]::RoundtripKind
  $diag.fieldCode='CHECKED';$checked=Read-P2RecorderProperty $proof 'checked'
  if($checked-isnot[bool]-or!$checked){$diag.observedClrType=Get-P2MetadataClrType $checked;throw $diag.reasonCode}
  $diag.fieldCode='EXITED';$exited=Read-P2RecorderProperty $proof 'exited'
  if($exited-isnot[bool]){$diag.observedClrType=Get-P2MetadataClrType $exited;throw $diag.reasonCode}
  $diag.fieldCode='EXIT_UTC';$exit=Read-P2RecorderProperty $proof 'exitUtc'
  $diag.fieldCode='CHECKED_UTC';$at=Read-P2RecorderProperty $proof 'checkedUtc'
  if($at-isnot[string]){$diag.observedClrType=Get-P2MetadataClrType $at;throw $diag.reasonCode}
  $atDate=[DateTime]::MinValue
  if(![DateTime]::TryParseExact($at,'o',$culture,$styles,[ref]$atDate)-or$atDate.Kind-ne[DateTimeKind]::Utc){$diag.observedClrType='System.String';throw $diag.reasonCode}
  @{Exited=$exited;ExitUtc=$exit;CheckedUtc=$at;CheckedAt=$atDate}
}
function Assert-P2RecorderExitOrdering($atDate,$birth,$nowUtc,$exited,$exit,$diag){
 $culture=[Globalization.CultureInfo]::InvariantCulture;$styles=[Globalization.DateTimeStyles]::RoundtripKind
  $diag.fieldCode='CHECKED_UTC'
  if($atDate-gt$nowUtc){$diag.fieldCode='CHECKED_AFTER_NOW';$diag.observedClrType='System.String';throw $diag.reasonCode}
  $diag.fieldCode='BIRTH_UTC';$born=[DateTime]::MinValue
  if(![DateTime]::TryParseExact($birth,'o',$culture,$styles,[ref]$born)-or$born.Kind-ne[DateTimeKind]::Utc){$diag.observedClrType='System.String';throw $diag.reasonCode}
  if($atDate-lt$born){$diag.fieldCode='CHECKED_BEFORE_BIRTH';$diag.observedClrType='System.String';throw $diag.reasonCode}
  $diag.fieldCode='EXIT_UTC'
  if($exited){
   $exitDate=[DateTime]::MinValue
   if($exit-isnot[string]-or![DateTime]::TryParseExact($exit,'o',$culture,$styles,[ref]$exitDate)-or$exitDate.Kind-ne[DateTimeKind]::Utc){$diag.observedClrType=Get-P2MetadataClrType $exit;throw $diag.reasonCode}
   if($exitDate-lt$born){$diag.fieldCode='EXIT_BEFORE_BIRTH';$diag.observedClrType='System.String';throw $diag.reasonCode}
   if($exitDate-gt$atDate){$diag.fieldCode='EXIT_AFTER_CHECK';$diag.observedClrType='System.String';throw $diag.reasonCode}
  }elseif($null-ne$exit){$diag.observedClrType=Get-P2MetadataClrType $exit;throw $diag.reasonCode}
}
function Assert-P2RecorderExitUtc($nowUtc,$utcDiag){
 $utcDiag.exitSubstage='UTC_NOW';$utcDiag.reasonCode='P2_RECORDER_EXIT_UNAVAILABLE';$utcDiag.fieldCode='UTC_NOW'
 if($nowUtc-isnot[DateTime]-or$nowUtc.Kind-ne[DateTimeKind]::Utc){$utcDiag.observedClrType=Get-P2MetadataClrType $nowUtc;throw $utcDiag.reasonCode}
}
function Update-P2RecorderExits($State,$Provider){
 if($Provider-is[hashtable]-and$Provider.NativeCapture-is[bool]-and$Provider.NativeCapture-and
  $State-is[Collections.Specialized.OrderedDictionary]-and$Provider.Clock-is[scriptblock]-and
  $Provider.Exit-is[scriptblock]-and$Provider.UtcNow-is[scriptblock]){
  $ErrorActionPreference='Stop'
  [Wb08.P2Recorder.NativeRecorderProjection]::ReadExits($State,$Provider,${function:Test-P2RecorderObservedClock},
   ${function:Read-P2RecorderExitFields},${function:Assert-P2RecorderExitUtc},${function:Assert-P2RecorderExitOrdering},${function:Add-P2RecorderRecord})
  return
 }
 Update-P2RecorderExitRows $State $Provider
}
function Update-P2RecorderExitRows($State,$Provider){
 foreach($node in $State.nodes){
  if($node.exited-eq$true){continue};$State.activePid=$node.mainPid
  $proof=Invoke-P2RecorderProvider $State $Provider 'Exit' @($State.pins[[string]$node.mainPid].pin)
  $diag=$State.exitDiagnostic;$diag.exitSubstage='PROOF_VALIDATE';$diag.reasonCode='P2_RECORDER_EXIT_UNAVAILABLE'
  $fields=Read-P2RecorderExitFields $proof $diag
  $nowUtc=Invoke-P2RecorderProvider $State $Provider 'UtcNow'
  Assert-P2RecorderExitUtc $nowUtc $State.exitDiagnostic
  $State.exitDiagnostic=$diag
  Assert-P2RecorderExitOrdering $fields.CheckedAt $node.startedUtc $nowUtc $fields.Exited $fields.ExitUtc $diag
  $diag.exitSubstage='RECORD';$diag.reasonCode='P2_RECORDER_RECORD_LIMIT';$diag.fieldCode='RECORD'
  Add-P2RecorderRecord $State 'EXIT_CHECK' $node.mainPid
  $node.exited=$fields.Exited;$node.exitUtc=$fields.ExitUtc;$node.exitCheckedUtc=$fields.CheckedUtc;$node.exitSource='RETAINED_QUERY_PIN_EXIT_CONTRACT'
 }
 if($State.stage-ceq'EXIT'){
  $diag=$State.exitDiagnostic;$diag.exitSubstage='FRAME_POSTCHECK';$diag.reasonCode='SOURCE_EXCEPTION';$diag.fieldCode='CLOCK'
 }
 $State.activePid=$null
}
function Confirm-P2RecorderSelfExit($ReadExits,$Provider,$Pin,[long]$Limit){
 # Exercise the actual self proof once with the already owned pin. The private
 # observation has no snapshot or candidate role and is never added to a run.
 $self=[pscustomobject]@{mainPid=$Pin.Pid;startedUtc=$Pin.StartedUtc;exited=$null;exitSource='NOT_CHECKED';exitUtc=$null;exitCheckedUtc=$null}
 $nodes=[Collections.Generic.List[object]]::new();$nodes.Add($self)
 $state=[ordered]@{config=@{maxCallMs=$Limit;maxRecords=1};nodes=$nodes;pins=@{([string]$Pin.Pid)=@{pin=$Pin}};
  records=[Collections.Generic.List[object]]::new();lastClock=$null;captureStart=$null}
 & $ReadExits $state $Provider
 if($state.records.Count-ne1-or$self.exited-isnot[bool]-or$self.exited){throw 'P2_PROVIDER_WARMUP_EXIT_UNPROVEN'}
}
function Resolve-P2RecorderChain($State){
 $State.stage='CHAIN'
 if($State-is[Collections.Specialized.OrderedDictionary]-and('Wb08.P2Recorder.NativeRecorderProjection'-as[type])-and
  [Wb08.P2Recorder.NativeRecorderProjection]::TryResolveChain($State)){return}
 Resolve-P2RecorderChainWithDiagnostics $State
}
function Resolve-P2RecorderChainWithDiagnostics($State){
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
