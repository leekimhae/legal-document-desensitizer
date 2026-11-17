param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'

function Read-P2SourceProperty($Object,[string]$Name){
 if($null-eq$Object){throw 'P2_SOURCE_METADATA_UNAVAILABLE'}
 $p=$Object.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_SOURCE_METADATA_UNAVAILABLE'}
 $v=$p.GetType().GetProperty('Value').GetValue($p,$null)
 return ,$v
}
function Get-P2SourceError($Record){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
 $type=$null;$hr=$null;$native=$null;$category='FAILED'
 if($null-ne$e){
  for($i=0;$i-lt8-and$null-ne$e.InnerException;$i++){$e=$e.InnerException}
  $type=$e.GetType().FullName;$hr=$e.HResult
  if($type-ceq'Microsoft.Management.Infrastructure.CimException'){
   try{$n=Read-P2SourceProperty $e 'NativeErrorCode';if($n-is[Enum]-or$n-is[int]){$native=[int]$n}}catch{}
  }
  if($e-is[UnauthorizedAccessException]-or$hr-in@(-2147024891,-2147023582)-or($type-ceq'Microsoft.Management.Infrastructure.CimException'-and$native-eq2)){$category='ACCESS_DENIED'}
  elseif($type-ceq'System.Diagnostics.Eventing.Reader.EventLogNotFoundException'){$category='CHANNEL_NOT_FOUND'}
  elseif($type-ceq'Microsoft.Management.Infrastructure.CimException'-and$native-in@(3,5,6)){$category='SOURCE_NOT_FOUND'}
 }
 if($category-ceq'FAILED'){
  $id=[string]$Record.FullyQualifiedErrorId
  if(($id-split',')[0]-ceq'NoMatchingEventsFound'){$category='NO_MATCH'}
  elseif(($id-split',')[0]-ceq'NoMatchingLogsFound'){$category='LOG_UNCONFIRMED'}
 }
 [pscustomobject]@{type=$type;hresult=$hr;nativeErrorCode=$native;category=$category}
}
function Read-P2SourceEvent([string]$Log,[int]$EventId){
 if(!(($Log-ceq'Security'-and$EventId-eq4688)-or($Log-ceq'Microsoft-Windows-Sysmon/Operational'-and$EventId-eq1))){throw 'P2_SOURCE_UNAPPROVED_LOG'}
 $r=[ordered]@{source=($Log+'/'+$EventId);status='UNKNOWN';reason='QUERY_FAILED';failureStage=$null;channelPresent=$null;logMetadataReadable=$false;channelReadable=$null;channelEnabled=$null;existingRecordFound=$null;record=$null;error=$null;cleanupErrors=@();parentBirthProof='UNKNOWN';payloadInspected=$false}
 $logs=@();$events=@();$stage='LIST_LOG'
 try{
  $logs=@(Get-WinEvent -ListLog $Log -ErrorAction Stop)
  $stage='LOG_METADATA'
  if($logs.Count-ne1){throw 'P2_SOURCE_LOG_METADATA_UNAVAILABLE'}
  $name=Read-P2SourceProperty $logs[0] 'LogName';if($name-isnot[string]-or$name-cne$Log){throw 'P2_SOURCE_LOG_METADATA_UNAVAILABLE'}
  $r.channelPresent=$true;$r.logMetadataReadable=$true
  if($null-ne$logs[0].PSObject.Properties['IsEnabled']){$enabled=Read-P2SourceProperty $logs[0] 'IsEnabled';if($enabled-isnot[bool]){throw 'P2_SOURCE_LOG_METADATA_UNAVAILABLE'};$r.channelEnabled=$enabled}
  $stage='EVENT_QUERY';$events=@(Get-WinEvent -FilterHashtable @{LogName=$Log;Id=$EventId} -MaxEvents 1 -ErrorAction Stop)
  $r.channelReadable=$true
  if(!$events.Count){$r.existingRecordFound=$false;$r.reason='NO_MATCH_IN_RETAINED_LOG'}
  elseif($events.Count-ne1){throw 'P2_SOURCE_RECORD_COUNT_UNCONFIRMED'}
  else{
   $stage='RECORD_METADATA';$event=$events[0]
   $id=Read-P2SourceProperty $event 'Id';$recordId=Read-P2SourceProperty $event 'RecordId';$time=Read-P2SourceProperty $event 'TimeCreated';$provider=Read-P2SourceProperty $event 'ProviderName'
   if($id-isnot[int]-or$id-ne$EventId-or($recordId-isnot[int]-and$recordId-isnot[long])-or$recordId-le0-or$time-isnot[DateTime]-or$provider-isnot[string]-or!$provider){throw 'P2_SOURCE_RECORD_METADATA_UNAVAILABLE'}
   $r.record=[pscustomobject]@{eventId=$id;recordId=$recordId;timeCreatedUtc=$time.ToUniversalTime().ToString('o');provider=$provider};$r.existingRecordFound=$true;$r.status='AVAILABLE';$r.reason='EXISTING_RECORD_METADATA_READ'
  }
 }catch{
  $r.failureStage=$stage;$r.error=Get-P2SourceError $_;$r.record=$null
  if($stage-in@('LOG_METADATA','RECORD_METADATA')){$r.status='UNKNOWN';$r.reason='METADATA_UNCONFIRMED'}else{switch($r.error.category){
   ACCESS_DENIED{$r.status='UNAVAILABLE';$r.reason='CURRENT_SESSION_ACCESS_DENIED';$r.channelReadable=$false}
   CHANNEL_NOT_FOUND{$r.status='UNAVAILABLE';$r.reason='CHANNEL_NOT_FOUND';$r.channelPresent=$false}
   NO_MATCH{$r.status='UNKNOWN';$r.reason='NO_MATCH_IN_RETAINED_LOG';$r.channelReadable=$true;$r.existingRecordFound=$false}
   LOG_UNCONFIRMED{$r.status='UNKNOWN';$r.reason='LOG_PRESENCE_UNCONFIRMED'}
   default{$r.status='UNKNOWN';$r.reason='QUERY_FAILED'}
  }}
 }finally{
  foreach($item in @($events)+@($logs)){
   if($null-ne$item-and$null-ne$item.PSObject.Methods['Dispose']){try{$item.Dispose()}catch{$r.cleanupErrors+=@(Get-P2SourceError $_)}}
  }
  if($r.cleanupErrors.Count){$r.status='UNKNOWN';$r.reason='CLEANUP_UNVERIFIED';$r.failureStage='CLEANUP'}
 }
 [pscustomobject]$r
}
function Test-P2SourceSubscription {
 $sid='WB08-P2-SOURCE-AVAILABILITY-20261117-01'
 $r=[ordered]@{source='root/cimv2:Win32_ProcessStartTrace';status='UNKNOWN';reason='SUBSCRIPTION_NOT_CONFIRMED';failureStage=$null;registrationAttempted=$false;registrationAccepted=$false;subscriptionConfirmed=$false;sourceIdentifier=$sid;deliveryValidated=$false;parentBirthProof='UNKNOWN';payloadInspected=$false;error=$null;cleanup=[ordered]@{verified=$false;remainingSubscribers=$null;remainingQueuedEvents=$null;errors=@()}}
 $owned=$false;$stage='COLLISION_CHECK'
 try{
  $subs=@(Get-EventSubscriber -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid});$queue=@(Get-Event -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid})
  if($subs.Count-or$queue.Count){$r.reason='SOURCE_IDENTIFIER_COLLISION';$r.cleanup.remainingSubscribers=$subs.Count;$r.cleanup.remainingQueuedEvents=$queue.Count;$r.cleanup.verified=$true}
  else{
   $stage='SUBSCRIBE';$owned=$true;$r.registrationAttempted=$true
   Register-CimIndicationEvent -Namespace 'root/cimv2' -ClassName 'Win32_ProcessStartTrace' -SourceIdentifier $sid -OperationTimeoutSec 3 -MaxTriggerCount 1 -ErrorAction Stop|Out-Null
   $r.registrationAccepted=$true;Start-Sleep -Milliseconds 250
   $stage='REGISTRATION_CONFIRMATION';$subs=@(Get-EventSubscriber -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid});$queue=@(Get-Event -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid})
   if($subs.Count-eq1-and$queue.Count-eq0){$r.subscriptionConfirmed=$true;$r.status='AVAILABLE';$r.reason='TEMPORARY_REGISTRATION_ACCEPTED_ONLY'}
  }
 }catch{
  $r.failureStage=$stage;$r.error=Get-P2SourceError $_
  if($stage-ceq'SUBSCRIBE'-and$r.error.category-ceq'ACCESS_DENIED'){$r.status='UNAVAILABLE';$r.reason='CURRENT_SESSION_ACCESS_DENIED'}
  elseif($stage-ceq'SUBSCRIBE'-and$r.error.category-ceq'SOURCE_NOT_FOUND'){$r.status='UNAVAILABLE';$r.reason='SOURCE_NOT_FOUND'}
  else{$r.status='UNKNOWN';$r.reason='QUERY_FAILED'}
 }finally{
  if($owned){
   try{$subs=@(Get-EventSubscriber -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid});foreach($sub in $subs){Unregister-Event -SourceIdentifier $sid -ErrorAction Stop}}catch{$r.cleanup.errors+=@(Get-P2SourceError $_)}
   try{$queue=@(Get-Event -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid});foreach($queued in $queue){$eventId=Read-P2SourceProperty $queued 'EventIdentifier';if($eventId-isnot[int]){throw 'P2_SOURCE_QUEUE_ID_UNAVAILABLE'};Remove-Event -EventIdentifier $eventId -ErrorAction Stop}}catch{$r.cleanup.errors+=@(Get-P2SourceError $_)}
   try{$r.cleanup.remainingSubscribers=@(Get-EventSubscriber -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid}).Count;$r.cleanup.remainingQueuedEvents=@(Get-Event -ErrorAction Stop|Where-Object{$_.SourceIdentifier-ceq$sid}).Count;$r.cleanup.verified=($r.cleanup.errors.Count-eq0-and$r.cleanup.remainingSubscribers-eq0-and$r.cleanup.remainingQueuedEvents-eq0)}catch{$r.cleanup.errors+=@(Get-P2SourceError $_)}
   if(!$r.cleanup.verified){$r.status='UNKNOWN';$r.reason='CLEANUP_UNVERIFIED';$r.failureStage='CLEANUP'}
  }
 }
 [pscustomobject]$r
}
function Get-P2SourceContext {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 try{$principal=[Security.Principal.WindowsPrincipal]$identity;$account=$identity.Name;$elevated=$principal.IsInRole([Security.Principal.WindowsBuiltinRole]::Administrator)}finally{$identity.Dispose()}
 $p=Get-Process -Id $PID -ErrorAction Stop;$session=Read-P2SourceProperty $p 'SessionId'
 $c=Get-CimInstance Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop;$line=Read-P2SourceProperty $c 'CommandLine'
 if($line-isnot[string]){throw 'P2_SOURCE_COMMAND_CONTEXT_UNAVAILABLE'}
 [pscustomobject]@{identity=$account;session=$session;elevated=$elevated;psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});requiredCommandFlags=($line-match'(?i)-NoProfile\b'-and$line-match'(?i)-NonInteractive\b'-and$line-match'(?i)-STA\b'-and$line-match'(?i)-WindowStyle\s+Hidden\b'-and$line-match'(?i)-EncodedCommand\b');bypassPresent=($line-match'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')}
}
function Assert-P2SourceContext($Context){
 if($Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy-or$Context.requiredCommandFlags-ne$true-or$Context.bypassPresent-ne$false){throw 'P2_SOURCE_ORDINARY_CONTEXT_REQUIRED'}
 if(@($Context.scopes).Count-ne5-or@($Context.scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($Context.scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'){throw 'P2_SOURCE_FIVE_UNDEFINED_REQUIRED'}
}
function Write-P2SourceResult([string]$Path,$Data){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 16));$f=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
}

if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\source-availability-20261117-01'-or[IO.Path]::GetFullPath($Root)-cne$Root){throw 'P2_SOURCE_EXACT_ROOT_REQUIRED'}
$dir=Get-Item -LiteralPath $Root -ErrorAction Stop
while($null-ne$dir){if($dir.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_SOURCE_REPARSE_FORBIDDEN'};$dir=$dir.Parent}
$resultPath=Join-Path $Root 'source-result.json';if(Test-Path -LiteralPath $resultPath){throw 'P2_SOURCE_EXISTING_RESULT'}
$result=[ordered]@{kind='WB08_P2_SOURCE_AVAILABILITY_RESULT';probeId='P2-SOURCE-AVAILABILITY-20261117-01';startedUtc=[DateTime]::UtcNow.ToString('o');finishedUtc=$null;status='PROBE_FAILED';contextBefore=$null;contextAfter=$null;sources=@();error=$null;productStarts=0;uiaSamples=0;auditEnableAttempted=$false;servicesInstalled=0;permissionsChanged=$false;networkConfigurationChanged=$false;processTriggerStarted=$false;recorderDesigned=$false;newReadinessRunCreated=$false;fullBirthProof='UNKNOWN';nextStageAllowed=$false}
try{
 $result.contextBefore=Get-P2SourceContext;Assert-P2SourceContext $result.contextBefore
 $result.sources=@((Read-P2SourceEvent 'Security' 4688),(Read-P2SourceEvent 'Microsoft-Windows-Sysmon/Operational' 1),(Test-P2SourceSubscription))
 $result.contextAfter=Get-P2SourceContext;Assert-P2SourceContext $result.contextAfter
 if(($result.contextBefore|ConvertTo-Json -Depth 8 -Compress)-cne($result.contextAfter|ConvertTo-Json -Depth 8 -Compress)){throw 'P2_SOURCE_CONTEXT_CHANGED'}
 $result.status='SOURCE_CHECKS_COMPLETED'
}catch{$result.error=Get-P2SourceError $_}
$result.finishedUtc=[DateTime]::UtcNow.ToString('o');Write-P2SourceResult $resultPath $result
