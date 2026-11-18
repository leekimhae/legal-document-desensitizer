# Definitions only. The caller retains and normally releases the original pin.
function Read-P2GetOwnerProperty($Value,[string]$Name){
 if($null-eq$Value){throw 'P2_GETOWNER_PROPERTY_UNAVAILABLE'}
 if($Value-is[Collections.IDictionary]){if(!$Value.Contains($Name)){throw 'P2_GETOWNER_PROPERTY_UNAVAILABLE'};return ,$Value[$Name]}
 $p=$Value.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_GETOWNER_PROPERTY_UNAVAILABLE'}
 return ,($p.GetType().GetProperty('Value').GetValue($p,$null))
}
function Get-P2GetOwnerClrType($Value){
 if($null-eq$Value){return $null}
 $name=[object].GetMethod('GetType').Invoke($Value,@()).FullName
 if($name-cin@('System.UInt32','System.Int32','System.Int64','System.UInt64','System.String','System.Boolean','System.DateTime','System.Object[]')){return $name};return 'OTHER'
}
function New-P2GetOwnerSafeError($Record,[string]$Stage,[string]$Code){
 $safe=[ordered]@{stage=$Stage;code=$Code;errorType=$null;hresult=$null;cimStatusCode=$null;cimNativeErrorCode=$null}
 $e=$null
 if($Record-is[Management.Automation.ErrorRecord]){$e=[Management.Automation.ErrorRecord].GetProperty('Exception').GetValue($Record,$null)}elseif($Record-is[Exception]){$e=$Record}
 $cimType='Microsoft.Management.Infrastructure.CimException'-as[type];$chosen=$e;$cim=$null
 for($i=0;$i-lt9-and$null-ne$e;$i++){
  $chosen=$e;if($null-ne$cimType-and$cimType.IsInstanceOfType($e)){$cim=$e}
  $e=[Exception].GetProperty('InnerException').GetValue($e,$null)
 }
 if($null-ne$cim){$chosen=$cim}
 if($null-ne$chosen){
  $name=[object].GetMethod('GetType').Invoke($chosen,@()).FullName
  if($name-cin@('Microsoft.Management.Infrastructure.CimException','System.UnauthorizedAccessException','System.InvalidOperationException','System.ArgumentException','System.ArgumentNullException','System.TimeoutException','System.ComponentModel.Win32Exception','System.Management.Automation.RuntimeException','System.Management.Automation.GetValueInvocationException','System.Management.Automation.MethodInvocationException','System.Reflection.TargetInvocationException','System.Exception')){$safe.errorType=$name}else{$safe.errorType='OTHER'}
  $hr=[Exception].GetProperty('HResult').GetValue($chosen,$null)
  if($hr-cin@(-2146233088,-2146233079,-2147024891,-2147024809,-2147217407,-2147217406,-2147217405)){$safe.hresult=[int]$hr}
 }
 if($null-ne$cim){
  # Read only the actual typed CLR properties, never ETS members or ErrorData.
  try{$status=$cimType.GetProperty('StatusCode').GetValue($cim,$null);if($status-is[uint32]-and($status-le17-or($status-ge20-and$status-le28)-or$status-in@([uint32]2147749890,[uint32]2147749891))){$safe.cimStatusCode=$status}}catch{}
  try{
   $native=$cimType.GetProperty('NativeErrorCode').GetValue($cim,$null);$nativeName=[Enum]::GetName($cimType.GetProperty('NativeErrorCode').PropertyType,$native)
   if($nativeName-cin@('Ok','Failed','AccessDenied','InvalidNamespace','InvalidParameter','InvalidClass','NotFound','NotSupported','ClassHasChildren','ClassHasInstances','InvalidSuperClass','AlreadyExists','NoSuchProperty','TypeMismatch','QueryLanguageNotSupported','InvalidQuery','MethodNotAvailable','MethodNotFound','NamespaceNotEmpty','InvalidEnumerationContext','InvalidOperationTimeout','PullHasBeenAbandoned','PullCannotBeAbandoned','FilteredEnumerationNotSupported','ContinuationOnErrorNotSupported','ServerLimitsExceeded','ServerIsShuttingDown')){$safe.cimNativeErrorCode=$nativeName}else{$safe.cimNativeErrorCode='OTHER'}
  }catch{}
 }
 [pscustomobject]$safe
}
function Set-P2GetOwnerFirstError($Context,$ErrorView){if($null-eq$Context.firstError){$Context.firstError=$ErrorView}}
function Read-P2GetOwnerClock($Context){
 if($Context.clockFailed){throw 'P2_GETOWNER_CLOCK_UNPROVEN'}
 try{$v=& $Context.clock}catch{$Context.clockFailed=$true;Set-P2GetOwnerFirstError $Context (New-P2GetOwnerSafeError $_ 'CLOCK' 'P2_GETOWNER_CLOCK_ERROR');throw 'P2_GETOWNER_CLOCK_ERROR'}
 if(($v-isnot[int]-and$v-isnot[long])-or$v-lt0-or($null-ne$Context.lastClock-and$v-lt$Context.lastClock)){$Context.clockFailed=$true;Set-P2GetOwnerFirstError $Context (New-P2GetOwnerSafeError $null 'CLOCK' 'P2_GETOWNER_CLOCK_INVALID');throw 'P2_GETOWNER_CLOCK_INVALID'}
 $Context.lastClock=[long]$v;return [long]$v
}
function Invoke-P2GetOwnerStage($Context,[string]$Stage,[string]$Code,[scriptblock]$Callback,[object[]]$Arguments=@(),[string]$CallKey=$null){
 $r=@{values=@();elapsedMs=$null;error=$null;executed=$false};$before=$null
 try{$before=Read-P2GetOwnerClock $Context}catch{$r.error=$Context.firstError;return $r}
 try{$r.executed=$true;if($CallKey){$Context.calls[$CallKey]++};$r.values=@(& $Callback @Arguments)}catch{$r.error=New-P2GetOwnerSafeError $_ $Stage $Code;Set-P2GetOwnerFirstError $Context $r.error}
 try{$after=Read-P2GetOwnerClock $Context;$r.elapsedMs=[long]($after-$before)}catch{if($null-eq$r.error){$r.error=$Context.firstError}}
 return $r
}
function ConvertTo-P2GetOwnerProof($Context,$StageResult,[string]$Stage){
 $proof=[ordered]@{checked=$false;exited=$null;exitUtc=$null;elapsedMs=$StageResult.elapsedMs;error=$StageResult.error}
 if($null-ne$proof.error){return [pscustomobject]$proof}
 try{
  if($StageResult.values.Count-ne1){throw 'P2_GETOWNER_LIVE_SCHEMA'}
  $raw=$StageResult.values[0];$checked=Read-P2GetOwnerProperty $raw 'checked';$exited=Read-P2GetOwnerProperty $raw 'exited';$exitUtc=Read-P2GetOwnerProperty $raw 'exitUtc'
  if($checked-isnot[bool]-or!$checked-or$exited-isnot[bool]){throw 'P2_GETOWNER_LIVE_SCHEMA'}
  if($exited){$parsed=[DateTime]::MinValue;if($exitUtc-isnot[string]-or$exitUtc-cnotmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$'-or![DateTime]::TryParseExact($exitUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind,[ref]$parsed)-or$parsed.Kind-ne[DateTimeKind]::Utc){throw 'P2_GETOWNER_LIVE_SCHEMA'};$proof.exitUtc=$exitUtc}elseif($null-ne$exitUtc){throw 'P2_GETOWNER_LIVE_SCHEMA'}
  $proof.checked=$true;$proof.exited=$exited
 }catch{$proof.error=New-P2GetOwnerSafeError $_ $Stage 'P2_GETOWNER_LIVE_SCHEMA';Set-P2GetOwnerFirstError $Context $proof.error}
 [pscustomobject]$proof
}
function Read-P2GetOwnerLive($Context,$Pin,[string]$Stage){
 $r=Invoke-P2GetOwnerStage $Context $Stage 'P2_GETOWNER_LIVE_ERROR' $Context.checkLive @($Pin) 'checkLive'
 ConvertTo-P2GetOwnerProof $Context $r $Stage
}
function New-P2GetOwnerSample {
 [ordered]@{status='NOT_RUN';before=$null;after=$null;lifetime='UNPROVEN';elapsedMs=$null;returnReadMs=$null;returnValue=$null;returnValueClrType=$null;error=$null}
}
function Invoke-P2GetOwnerSample($Context,$Pin,$Row,[string]$Phase,[bool]$ExpectedExited){
 $sample=New-P2GetOwnerSample;$sample.before=Read-P2GetOwnerLive $Context $Pin ($Phase+'_BEFORE')
 if(!$sample.before.checked-or$sample.before.exited-ne$ExpectedExited){
  $sample.status='SKIPPED';$sample.error=$sample.before.error
  if($null-eq$sample.error){$sample.error=New-P2GetOwnerSafeError $null ($Phase+'_BEFORE') 'P2_GETOWNER_LIFETIME_UNPROVEN';Set-P2GetOwnerFirstError $Context $sample.error};return $sample
 }
 $callKey=$(if($ExpectedExited){'ownerExited'}else{'ownerActive'})
 $owner=Invoke-P2GetOwnerStage $Context ($Phase+'_OWNER') 'P2_GETOWNER_OWNER_ERROR' $Context.owner @($Row) $callKey
 $sample.elapsedMs=$owner.elapsedMs;$sample.error=$owner.error;$sample.status='ERROR'
 if($null-eq$sample.error-and$owner.executed){
  $read={param($values)if($values.Count-ne1){throw 'P2_GETOWNER_RETURN_VALUE_GETTER'};Read-P2GetOwnerProperty $values[0] 'ReturnValue'}
  $return=Invoke-P2GetOwnerStage $Context ($Phase+'_RETURN_VALUE') 'P2_GETOWNER_RETURN_VALUE_GETTER' $read @(,$owner.values)
  $sample.returnReadMs=$return.elapsedMs;$sample.error=$return.error
  if($null-eq$sample.error){
   $value=$(if($return.values.Count-eq1){$return.values[0]}else{$null});$sample.returnValueClrType=Get-P2GetOwnerClrType $value
   if($value-isnot[uint32]){$sample.error=New-P2GetOwnerSafeError $null ($Phase+'_RETURN_VALUE') 'P2_GETOWNER_RETURN_VALUE_TYPE'}else{
    $sample.returnValue=$(if($value-in@([uint32]0,[uint32]2,[uint32]3,[uint32]8,[uint32]9,[uint32]21,[uint32]22)){$value}else{'OTHER'})
    if($value-ne0){$sample.error=New-P2GetOwnerSafeError $null ($Phase+'_RETURN_VALUE') 'P2_GETOWNER_RETURN_VALUE_NONZERO'}else{$sample.status='OK'}
   }
   if($null-ne$sample.error){Set-P2GetOwnerFirstError $Context $sample.error}
  }
 }
 $sample.after=Read-P2GetOwnerLive $Context $Pin ($Phase+'_AFTER')
 if($sample.before.checked-and$sample.after.checked){
  if(!$sample.before.exited-and!$sample.after.exited){$sample.lifetime='ACTIVE_BRACKET'}elseif(!$sample.before.exited-and$sample.after.exited){$sample.lifetime='EXIT_OVERLAPS_CALL_OR_POSTCHECK'}elseif($sample.before.exited-and$sample.after.exited){$sample.lifetime='EXITED_BRACKET'}
 }
 if(!$sample.after.checked-or$sample.lifetime-ceq'UNPROVEN'){
  $sample.status='ERROR';if($null-eq$sample.error){$sample.error=$sample.after.error;if($null-eq$sample.error){$sample.error=New-P2GetOwnerSafeError $null ($Phase+'_AFTER') 'P2_GETOWNER_LIFETIME_UNPROVEN';Set-P2GetOwnerFirstError $Context $sample.error}}
 }
 return $sample
}
function Invoke-P2GetOwnerTimingAttempt {
 param([int]$ProcessId,[string]$StartedUtc,$Pin,[scriptblock]$Query,[scriptblock]$Owner,[scriptblock]$CheckLive,[scriptblock]$RequestExit,[scriptblock]$Clock)
 $ErrorActionPreference='Stop'
 $ctx=@{clock=$Clock;query=$Query;owner=$Owner;checkLive=$CheckLive;lastClock=$null;clockFailed=$false;firstError=$null;calls=[ordered]@{query=0;ownerActive=0;requestExit=0;ownerExited=0;checkLive=0}}
 $identity=[ordered]@{pid=$ProcessId;startedUtc=$null;queryPidMatched=$null;queryBirthMatched=$null}
 $queryView=[ordered]@{status='NOT_RUN';rowCount=$null;elapsedMs=$null;error=$null};$active=New-P2GetOwnerSample;$exited=New-P2GetOwnerSample
 $exitView=[ordered]@{status='NOT_RUN';elapsedMs=$null;proof=$null;error=$null};$sequence='NOT_REACHED';$total=$null;$began=$null;$proven=$false
 try{
  $birth=[DateTime]::MinValue
  if($ProcessId-le0-or$null-eq$Pin-or$Query-isnot[scriptblock]-or$Owner-isnot[scriptblock]-or$CheckLive-isnot[scriptblock]-or$RequestExit-isnot[scriptblock]-or$Clock-isnot[scriptblock]-or$StartedUtc-cnotmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$'-or![DateTime]::TryParseExact($StartedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind,[ref]$birth)-or$birth.Kind-ne[DateTimeKind]::Utc){Set-P2GetOwnerFirstError $ctx (New-P2GetOwnerSafeError $null 'ARGUMENTS' 'P2_GETOWNER_ARGUMENTS_INVALID');throw 'P2_GETOWNER_ARGUMENTS_INVALID'}
  $identity.startedUtc=$StartedUtc;$began=Read-P2GetOwnerClock $ctx
  $qr=Invoke-P2GetOwnerStage $ctx 'QUERY' 'P2_GETOWNER_QUERY_ERROR' $Query @($ProcessId,@('ProcessId','CreationDate')) 'query'
  $queryView.elapsedMs=$qr.elapsedMs;$queryView.error=$qr.error;$queryView.status='ERROR'
  if($null-ne$qr.error){throw 'P2_GETOWNER_QUERY_ERROR'}
  $queryView.rowCount=$qr.values.Count
  if($qr.values.Count-ne1){$queryView.error=New-P2GetOwnerSafeError $null 'QUERY' 'P2_GETOWNER_QUERY_COUNT';Set-P2GetOwnerFirstError $ctx $queryView.error;throw 'P2_GETOWNER_QUERY_COUNT'}
  $row=$qr.values[0];$identityCode='P2_GETOWNER_QUERY_PID_GETTER'
  try{
   $pidValue=Read-P2GetOwnerProperty $row 'ProcessId';$identityCode='P2_GETOWNER_QUERY_PID_TYPE';if($pidValue-isnot[uint32]){throw 'P2_GETOWNER_QUERY_PID_TYPE'}
   $identity.queryPidMatched=($pidValue-eq$ProcessId);$identityCode='P2_GETOWNER_QUERY_PID_MISMATCH';if(!$identity.queryPidMatched){throw 'P2_GETOWNER_QUERY_PID_MISMATCH'}
   $identityCode='P2_GETOWNER_QUERY_BIRTH_GETTER';$birthValue=Read-P2GetOwnerProperty $row 'CreationDate';$identityCode='P2_GETOWNER_QUERY_BIRTH_TYPE';if($birthValue-isnot[DateTime]){throw 'P2_GETOWNER_QUERY_BIRTH_TYPE'}
   $identity.queryBirthMatched=([math]::Abs(($birthValue.ToUniversalTime().Ticks-$birth.Ticks))-lt10);$identityCode='P2_GETOWNER_QUERY_BIRTH_MISMATCH';if(!$identity.queryBirthMatched){throw 'P2_GETOWNER_QUERY_BIRTH_MISMATCH'}
  }catch{$queryView.error=New-P2GetOwnerSafeError $_ 'IDENTITY' $identityCode;Set-P2GetOwnerFirstError $ctx $queryView.error;throw}
  $queryView.status='OK';$proven=$true
  $active=Invoke-P2GetOwnerSample $ctx $Pin $row 'ACTIVE' $false
  if($null-ne$active.before-and$active.before.checked-and!$active.before.exited){
   $er=Invoke-P2GetOwnerStage $ctx 'REQUEST_EXIT' 'P2_GETOWNER_EXIT_ERROR' $RequestExit @($Pin) 'requestExit'
   $exitView.elapsedMs=$er.elapsedMs;$exitView.proof=ConvertTo-P2GetOwnerProof $ctx $er 'REQUEST_EXIT';$exitView.error=$exitView.proof.error;$exitView.status='ERROR';$sequence='EXIT_UNPROVEN'
   if($exitView.proof.checked-and$exitView.proof.exited){
    $exitView.status='OK';$sequence=$(if($null-ne$active.after-and$active.after.checked-and$active.after.exited){'EXITED_BEFORE_REQUEST'}else{'ACTIVE_TO_EXITED'})
    $exited=Invoke-P2GetOwnerSample $ctx $Pin $row 'EXITED' $true
   }elseif($null-eq$exitView.error){$exitView.error=New-P2GetOwnerSafeError $null 'REQUEST_EXIT' 'P2_GETOWNER_EXIT_UNPROVEN';Set-P2GetOwnerFirstError $ctx $exitView.error}
  }
 }catch{if($null-eq$ctx.firstError){Set-P2GetOwnerFirstError $ctx (New-P2GetOwnerSafeError $_ 'CORE' 'P2_GETOWNER_CORE_ERROR')}}
 if($null-ne$began){try{$end=Read-P2GetOwnerClock $ctx;$total=[long]($end-$began)}catch{}}
 $status='ERROR'
 if($proven-and!$ctx.clockFailed){$status='PARTIAL';if($null-ne$active.before-and$active.before.checked-and!$active.before.exited-and$null-ne$active.after-and$active.after.checked-and$null-ne$exited.before-and$exited.before.checked-and$exited.before.exited-and$null-ne$exited.after-and$exited.after.checked-and$exited.after.exited-and$exitView.status-ceq'OK'){$status='OBSERVED'}}
 [pscustomobject]@{schemaVersion=1;status=$status;identity=[pscustomobject]$identity;calls=[pscustomobject]$ctx.calls;query=[pscustomobject]$queryView;active=[pscustomobject]$active;exit=[pscustomobject]$exitView;exited=[pscustomobject]$exited;totalMs=$total;firstError=$ctx.firstError;exitSequence=$sequence}
}
