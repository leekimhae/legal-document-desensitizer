# Definitions only. Native sources are constructed only by an explicit factory call.
function Initialize-P2NativeTypes([string]$ModuleRoot) {
 if(!('Wb08.P2Recorder.WindowMetadataReader'-as[type])){
  Add-Type -Path @((Join-Path $ModuleRoot 'query-pin.cs'),(Join-Path $ModuleRoot 'process-snapshot.cs'),(Join-Path $ModuleRoot 'window-metadata.cs')) -ErrorAction Stop
 }
}
function Get-P2ProviderException($Record){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
 while($null-ne$e){
  if($e-is[Wb08.P2Recorder.QueryPinException]-or$e-is[Wb08.P2Recorder.SnapshotException]){return $e}
  if($null-eq$e.InnerException){return $e};$e=$e.InnerException
 }
}
function Add-P2ProviderRecovery($Context,$Record){
 $e=& $Context.FindException $Record
 if($e-is[Wb08.P2Recorder.QueryPinException]){$pin=$e.TakeRecoveryPin();if($null-ne$pin){$Context.recoveryPins.Add($pin)}}
 if($e-is[Wb08.P2Recorder.SnapshotException]-and$e.HasRetainedSnapshot){$Context.snapshots.Add($e)}
}
function Get-P2ProviderRole([string]$Line,[string]$Install,[string]$Exe,$Projection=$null){
 if($null-eq$Projection){$Projection=@{TypeOf=(Get-Command Get-P2MetadataClrType -CommandType Function).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure -CommandType Function).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure -CommandType Function).ScriptBlock;Store=@{}}}
 $detail=@{metadataSubstage='ARGUMENT_ROLE';reasonCode='SOURCE_EXCEPTION';fieldCode='ARGUMENT_TEXT';observedClrType=(& $Projection.TypeOf $Line)}
 try {
  if([string]::IsNullOrWhiteSpace($Line)){$detail.reasonCode='P2_PROVIDER_ARGUMENTS_UNAVAILABLE';throw 'P2_PROVIDER_ARGUMENTS_UNAVAILABLE'}
  $cmd=Join-Path $env:SystemRoot 'System32\cmd.exe';$electron=Join-Path $Install 'runtime\electron\electron.exe'
  if($Exe.Equals($cmd,[StringComparison]::OrdinalIgnoreCase)){
   $prefix='^\s*(?:"'+[regex]::Escape($cmd)+'"|'+[regex]::Escape($cmd)+')\s+'
   if($Line-cmatch($prefix+'/d\s+/c\s+start-portable\.cmd\s*$')){return 'CMD'}
  }elseif($Exe.Equals($electron,[StringComparison]::OrdinalIgnoreCase)){
   $prefix='^\s*(?:"'+[regex]::Escape($electron)+'"|'+[regex]::Escape($electron)+')\s+'
   foreach($pair in @(@('BOOTSTRAP',(Join-Path $Install 'tools\portable-start.mjs')),@('GUI',$Install))){$arg=[regex]::Escape($pair[1]);if($Line-cmatch($prefix+'(?:"'+$arg+'"|'+$arg+')\s*$')){return $pair[0]}}
   if($Line-cmatch$prefix-and$Line-match'(?i)(?:^|\s)--type(?:=|\s)(?:renderer|gpu-process|utility|crashpad-handler)(?:\s|$)'){return 'IGNORE'}
  }
  $detail.reasonCode='P2_PROVIDER_ROLE_UNAPPROVED';throw 'P2_PROVIDER_ROLE_UNAPPROVED'
 } catch {& $Projection.Annotate $_ $detail $Projection.Store;throw}
}
function Read-P2MetadataWarmupClock($Budget,$SegmentStart=$null) {
 $now=& $Budget.Clock
 if(($now-isnot[int]-and$now-isnot[long])-or$now-lt0-or($null-ne$Budget.last-and$now-lt$Budget.last)){throw 'P2_PROVIDER_WARMUP_CLOCK_INVALID'}
 $Budget.last=[long]$now
 if($null-ne$SegmentStart-and$now-$SegmentStart-gt$Budget.segmentMs){throw 'P2_PROVIDER_WARMUP_SOURCE_LAGGED'}
 if($null-ne$Budget.start-and$now-$Budget.start-gt$Budget.totalMs){throw 'P2_PROVIDER_WARMUP_TOTAL_LAGGED'}
 return [long]$now
}
function Invoke-P2NativeMetadataWarmup($Context,$ReadClock=${function:Read-P2MetadataWarmupClock}) {
 $ErrorActionPreference='Stop'
 if($Context.metadataWarmupUsed){throw 'P2_PROVIDER_WARMUP_ALREADY_USED'}
 $Context.metadataWarmupUsed=$true
 # Three measured sources, each limited by the existing call limit and at most 100 ms.
 $limit=[Math]::Min([long]$Context.maxCallMs,[long]100)
 $budget=@{Clock=$Context.dependencies.Clock;ReadClock=$ReadClock;start=$null;last=$null;segmentMs=$limit;totalMs=3*$limit}
 $budget.start=& $ReadClock $budget
 $self=$Context.dependencies.CurrentPid
 $raw=& $Context.dependencies.ReadMetadata $self $budget
 if($null-eq$raw-or$raw.pid-isnot[int]-or$raw.pid-ne$self-or$raw.account-cne$Context.account-or$raw.session-ne$Context.session){throw 'P2_PROVIDER_WARMUP_IDENTITY_UNPROVEN'}
 $null=& $ReadClock $budget
 return $true
}
function New-P2NativeMetadataSources($Cim) {
 @{
  Query={param($id,$properties)
   if($Cim.closed){throw 'P2_PROVIDER_METADATA_SESSION_CLOSED'}
   if($null-eq$Cim.session){$Cim.session=New-CimSession -ErrorAction Stop}
   # The local DCOM session resolves Win32_Process by its string Handle key.
   $key=[Microsoft.Management.Infrastructure.CimInstance]::new('Win32_Process','root/cimv2')
   try {
    $key.CimInstanceProperties.Add([Microsoft.Management.Infrastructure.CimProperty]::Create('Handle',$id.ToString([Globalization.CultureInfo]::InvariantCulture),'String','Key'))
    Get-CimInstance -InputObject $key -CimSession $Cim.session -ErrorAction Stop
   } catch [Microsoft.Management.Infrastructure.CimException] {
    # A missing key is the zero-row case. GetOwner still propagates CIM failures.
    if($_.Exception.NativeErrorCode-ne[Microsoft.Management.Infrastructure.NativeErrorCode]::NotFound){throw}
   } finally {$key.Dispose()}
  }.GetNewClosure()
  Owner={param($c)Invoke-CimMethod -InputObject $c -MethodName GetOwner -CimSession $Cim.session -ErrorAction Stop}.GetNewClosure()
  WindowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new()
 }
}
function Close-P2NativeMetadataSession($Cim) {
 $Cim.closed=$true
 if($null-ne$Cim.session){
  Remove-CimSession -CimSession $Cim.session -ErrorAction Stop
  $Cim.session=$null
 }
}
function Read-P2NativeMetadata([int]$ProcessId,$Dependencies=$null,$Projection=$null,$Warmup=$null){
 $ErrorActionPreference='Stop'
 if($null-eq$Projection){$Projection=@{TypeOf=(Get-Command Get-P2MetadataClrType -CommandType Function).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure -CommandType Function).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure -CommandType Function).ScriptBlock;Store=@{}}}
 $detail=@{metadataSubstage='SOURCE_SCHEMA';reasonCode='SOURCE_EXCEPTION';fieldCode='PID';observedClrType=(& $Projection.TypeOf $ProcessId)}
 $ownedCim=$null
 try {
  if($ProcessId-le0){$detail.reasonCode='P2_PROVIDER_METADATA_PID_INVALID';throw 'P2_PROVIDER_METADATA_PID_INVALID'}
  if($null-eq$Dependencies){$ownedCim=@{session=$null;closed=$false};$Dependencies=New-P2NativeMetadataSources $ownedCim}
  $detail.metadataSubstage='SOURCE_QUERY';$detail.fieldCode='DEPENDENCIES';$detail.observedClrType=$null
  $query=$Dependencies.Query;$detail.observedClrType=& $Projection.TypeOf $query
  if($query-isnot[scriptblock]){$detail.reasonCode='P2_PROVIDER_METADATA_DEPENDENCIES_INVALID';throw 'P2_PROVIDER_METADATA_DEPENDENCIES_INVALID'}
  $detail.observedClrType=$null;$readOwner=$Dependencies.Owner;$detail.observedClrType=& $Projection.TypeOf $readOwner
  if($readOwner-isnot[scriptblock]){$detail.reasonCode='P2_PROVIDER_METADATA_DEPENDENCIES_INVALID';throw 'P2_PROVIDER_METADATA_DEPENDENCIES_INVALID'}
  $detail.observedClrType=$null;$windowApi=$Dependencies.WindowApi;$detail.observedClrType=& $Projection.TypeOf $windowApi
  if($windowApi-isnot[Wb08.P2Recorder.IWindowMetadataApi]){$detail.reasonCode='P2_PROVIDER_METADATA_DEPENDENCIES_INVALID';throw 'P2_PROVIDER_METADATA_DEPENDENCIES_INVALID'}
  $properties=@('ProcessId','ParentProcessId','CreationDate','SessionId','ExecutablePath','CommandLine')
  $detail.fieldCode='QUERY_ROWS';$detail.observedClrType=$null
  if($null-ne$Warmup){$segmentStart=& $Warmup.ReadClock $Warmup}
  $rows=@(& $query $ProcessId $properties)
  if($null-ne$Warmup){$null=& $Warmup.ReadClock $Warmup $segmentStart}
  $detail.observedClrType=& $Projection.TypeOf $rows
  if($rows.Count-ne1){$detail.reasonCode='P2_PROVIDER_METADATA_UNAVAILABLE';throw 'P2_PROVIDER_METADATA_UNAVAILABLE'};$c=$rows[0]
  $detail.metadataSubstage='SOURCE_OWNER';$detail.fieldCode='OWNER_STATUS';$detail.observedClrType=$null
  if($null-ne$Warmup){$segmentStart=& $Warmup.ReadClock $Warmup}
  $owner=& $readOwner $c
  if($null-ne$Warmup){$null=& $Warmup.ReadClock $Warmup $segmentStart}
  # Validate and project the same values in the original first-read order.
  $value=$owner.ReturnValue;$detail.observedClrType=& $Projection.TypeOf $value
  if($value-isnot[uint32]-or$value-ne0){$detail.reasonCode='P2_PROVIDER_OWNER_UNAVAILABLE';throw 'P2_PROVIDER_OWNER_UNAVAILABLE'}
  $detail.fieldCode='OWNER_DOMAIN';$detail.observedClrType=$null;$domain=$owner.Domain;$detail.observedClrType=& $Projection.TypeOf $domain
  if($domain-isnot[string]){$detail.reasonCode='P2_PROVIDER_OWNER_UNAVAILABLE';throw 'P2_PROVIDER_OWNER_UNAVAILABLE'}
  $detail.fieldCode='OWNER_USER';$detail.observedClrType=$null;$user=$owner.User;$detail.observedClrType=& $Projection.TypeOf $user
  if($user-isnot[string]-or!$user){$detail.reasonCode='P2_PROVIDER_OWNER_UNAVAILABLE';throw 'P2_PROVIDER_OWNER_UNAVAILABLE'}
  $detail.metadataSubstage='SOURCE_SCHEMA';$fields=@{ProcessId='PID';ParentProcessId='PARENT_PID';SessionId='SESSION'}
  $ids=@{}
  foreach($key in @('ProcessId','ParentProcessId','SessionId')){
   $detail.fieldCode=$fields[$key];$detail.observedClrType=$null;$value=$c.$key;$detail.observedClrType=& $Projection.TypeOf $value
   if($value-isnot[uint32]-or$value-gt[int]::MaxValue){$detail.reasonCode='P2_PROVIDER_METADATA_TYPE';throw 'P2_PROVIDER_METADATA_TYPE'}
   $ids[$key]=$value
  }
  $detail.fieldCode='BIRTH_UTC';$detail.observedClrType=$null;$born=$c.CreationDate;$detail.observedClrType=& $Projection.TypeOf $born
  if($born-isnot[DateTime]){$detail.reasonCode='P2_PROVIDER_METADATA_TYPE';throw 'P2_PROVIDER_METADATA_TYPE'}
  $detail.fieldCode='EXE';$detail.observedClrType=$null;$exe=$c.ExecutablePath;$detail.observedClrType=& $Projection.TypeOf $exe
  if($exe-isnot[string]){$detail.reasonCode='P2_PROVIDER_METADATA_TYPE';throw 'P2_PROVIDER_METADATA_TYPE'}
  $detail.fieldCode='ARGUMENT_TEXT';$detail.observedClrType=$null;$commandLine=$c.CommandLine;$detail.observedClrType=& $Projection.TypeOf $commandLine
  if($commandLine-isnot[string]){$detail.reasonCode='P2_PROVIDER_METADATA_TYPE';throw 'P2_PROVIDER_METADATA_TYPE'}
  $detail.fieldCode='PID';$detail.observedClrType=& $Projection.TypeOf $ids.ProcessId
  if($ids.ProcessId-ne$ProcessId){$detail.reasonCode='P2_PROVIDER_METADATA_PID_RACED';throw 'P2_PROVIDER_METADATA_PID_RACED'}
  $detail.metadataSubstage='SOURCE_WINDOW';$detail.fieldCode='WINDOW_API';$detail.observedClrType=$null
  if($null-ne$Warmup){$segmentStart=& $Warmup.ReadClock $Warmup}
  $window=[Wb08.P2Recorder.WindowMetadataReader]::Read($windowApi,$ProcessId)
  if($null-ne$Warmup){$null=& $Warmup.ReadClock $Warmup $segmentStart}
  $detail.metadataSubstage='SOURCE_SCHEMA';$detail.fieldCode='IDENTITY';$detail.observedClrType=$null
  $handle=[long]$window.Handle
  [pscustomobject]@{pid=[int]$ids.ProcessId;parentPid=[int]$ids.ParentProcessId;startedUtc=$born.ToUniversalTime().ToString('o');session=[int]$ids.SessionId;exe=$exe;account=($domain+'\'+$user);commandLine=$commandLine;handle=$handle;visible=[bool]$window.Visible;windowPid=$(if($handle-gt0){$ProcessId}else{0})}
 } catch {& $Projection.Annotate $_ $detail $Projection.Store;throw}
 finally {if($null-ne$ownedCim){Close-P2NativeMetadataSession $ownedCim}}
}
function Read-P2ProviderMetadata($Context,$Pin,$Row){
 $ErrorActionPreference='Stop'
 $null=[hashtable].GetMethod('Clear').Invoke($Context.Projection.Store,@())
 $detail=@{metadataSubstage='IDENTITY_BIND';reasonCode='SOURCE_EXCEPTION';fieldCode='PIN';observedClrType=$null}
 try {
  if($Pin-isnot[Wb08.P2Recorder.QueryPin]-or!$Pin.IdentityVerified-or$Pin.IsClosed){$detail.reasonCode='P2_PROVIDER_PIN_REQUIRED';throw 'P2_PROVIDER_PIN_REQUIRED'}
  $detail.metadataSubstage='PROPERTY_READ';$detail.fieldCode='IDENTITY';$detail.observedClrType=$null
  $raw=& $Context.dependencies.ReadMetadata $Pin.Pid
  $safe=@{};$fields=@{pid='PID';parentPid='PARENT_PID';startedUtc='BIRTH_UTC';account='ACCOUNT';session='SESSION';exe='EXE';commandLine='ARGUMENT_TEXT';handle='HWND';visible='VISIBLE';windowPid='WINDOW_PID'}
  foreach($key in @('pid','parentPid','startedUtc','account','session','exe','commandLine','handle','visible','windowPid')){
   $detail.fieldCode=$fields[$key];$detail.observedClrType=$null;$value=& $Context.ReadProperty $raw $key;$detail.observedClrType=& $Context.TypeOf $value;$safe[$key]=$value
  }
  $detail.metadataSubstage='IDENTITY_BIND';$detail.fieldCode='PID';$detail.observedClrType=& $Context.TypeOf $safe.pid
  if($safe.pid-isnot[int]-or$safe.pid-ne$Pin.Pid){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='PARENT_PID';$detail.observedClrType=& $Context.TypeOf $safe.parentPid
  if($safe.parentPid-isnot[int]-or$safe.parentPid-lt0){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='BIRTH_UTC';$detail.observedClrType=& $Context.TypeOf $safe.startedUtc
  if($safe.startedUtc-isnot[string]){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='ACCOUNT';$detail.observedClrType=& $Context.TypeOf $safe.account
  if($safe.account-isnot[string]-or$safe.account-cne$Context.account){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='SESSION';$detail.observedClrType=& $Context.TypeOf $safe.session
  if($safe.session-isnot[int]-or$safe.session-ne$Context.session){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='EXE';$detail.observedClrType=& $Context.TypeOf $safe.exe
  if($safe.exe-isnot[string]){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='ARGUMENT_TEXT';$detail.observedClrType=& $Context.TypeOf $safe.commandLine
  if($safe.commandLine-isnot[string]){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='VISIBLE';$detail.observedClrType=& $Context.TypeOf $safe.visible
  if($safe.visible-isnot[bool]){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='HWND';$detail.observedClrType=& $Context.TypeOf $safe.handle
  if(($safe.handle-isnot[int]-and$safe.handle-isnot[long])-or$safe.handle-lt0){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='WINDOW_PID';$detail.observedClrType=& $Context.TypeOf $safe.windowPid
  if($safe.windowPid-isnot[int]){$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw 'P2_PROVIDER_METADATA_INVALID'}
  $detail.fieldCode='BIRTH_UTC';$detail.observedClrType=& $Context.TypeOf $safe.startedUtc
  $born=[DateTime]::ParseExact($safe.startedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
  $detail.observedClrType=$null;$pinStartedUtc=$Pin.StartedUtc;$detail.observedClrType=& $Context.TypeOf $pinStartedUtc
  $pinned=[DateTime]::ParseExact($pinStartedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
  if($pinStartedUtc-is[string]-and$pinned.Kind-eq[DateTimeKind]::Utc-and$pinStartedUtc-cmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$'){$detail.cachedPinStartedUtc=$pinStartedUtc}
  # CIM truncates to microseconds. Only the same retained query handle supplies the output birth time.
  if($born.Kind-ne[DateTimeKind]::Utc-or[math]::Abs(($pinned-$born).Ticks)-ge10){$detail.reasonCode='P2_PROVIDER_BIRTH_RACED';throw 'P2_PROVIDER_BIRTH_RACED'}
  $detail.fieldCode='ROW_BINDING';$detail.observedClrType=$null
  if($null-ne$Row-and($Row.pid-isnot[int]-or$Row.pid-ne$safe.pid-or$Row.parentPid-isnot[int]-or$Row.parentPid-ne$safe.parentPid-or$Row.name-isnot[string]-or!([IO.Path]::GetFileName($safe.exe)).Equals($Row.name,[StringComparison]::OrdinalIgnoreCase))){$detail.reasonCode='P2_PROVIDER_ROW_RACED';throw 'P2_PROVIDER_ROW_RACED'}
  $detail.fieldCode='WINDOW_API';$detail.observedClrType=$null
  if(($safe.handle-gt0-and(!$safe.visible-or$safe.windowPid-ne$Pin.Pid))-or($safe.handle-eq0-and($safe.visible-or$safe.windowPid-ne0))){$detail.reasonCode='P2_PROVIDER_WINDOW_RACED';throw 'P2_PROVIDER_WINDOW_RACED'}
  $detail.metadataSubstage='ARGUMENT_ROLE';$detail.fieldCode='ARGUMENT_TEXT';$detail.observedClrType=& $Context.TypeOf $safe.commandLine
  $role=& $Context.GetRole $safe.commandLine $Context.install $safe.exe $Context.Projection
  $detail.metadataSubstage='IDENTITY_BIND';$detail.fieldCode='IDENTITY';$detail.observedClrType=$null
  [pscustomobject]@{mainPid=$Pin.Pid;startedUtc=$Pin.StartedUtc;parentPid=$safe.parentPid;account=$safe.account;session=$safe.session;exe=$safe.exe;role=$role;argumentKind=@{CMD='START_PORTABLE';BOOTSTRAP='PORTABLE_START';GUI='INSTALL_ROOT';IGNORE='CHROMIUM_CHILD'}[$role];handle=[long]$safe.handle;visible=$safe.visible}
 } catch {& $Context.Annotate $_ $detail $Context.Projection.Store;throw}
}
function Read-P2ProviderExit($Context,$Pin){
 $ErrorActionPreference='Stop'
 $beforeMs=& $Context.dependencies.Clock;$beforeUtc=& $Context.dependencies.UtcNow
 $proof=$Pin.ExitProof()
 $afterUtc=& $Context.dependencies.UtcNow;$afterMs=& $Context.dependencies.Clock
 if(($beforeMs-isnot[int]-and$beforeMs-isnot[long])-or($afterMs-isnot[int]-and$afterMs-isnot[long])-or$beforeMs-lt0-or$afterMs-lt$beforeMs-or$afterMs-$beforeMs-gt$Context.maxCallMs-or$beforeUtc-isnot[DateTime]-or$afterUtc-isnot[DateTime]-or$beforeUtc.Kind-ne[DateTimeKind]::Utc-or$afterUtc.Kind-ne[DateTimeKind]::Utc-or$afterUtc-lt$beforeUtc-or($afterUtc-$beforeUtc).TotalMilliseconds-gt$Context.maxCallMs-or[math]::Abs(($afterUtc-$beforeUtc).TotalMilliseconds-($afterMs-$beforeMs))-gt$Context.maxCallMs-or$beforeUtc-lt[DateTime]::Parse($Pin.StartedUtc).ToUniversalTime()){throw 'P2_PROVIDER_EXIT_CLOCK_INVALID'}
 if($proof.Checked-isnot[bool]-or!$proof.Checked-or$proof.Exited-isnot[bool]){throw 'P2_PROVIDER_EXIT_UNAVAILABLE'}
 $at=$beforeUtc
 if($proof.Exited){$exit=[DateTime]::ParseExact($proof.ExitUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind);if($exit-gt$afterUtc){throw 'P2_PROVIDER_EXIT_FUTURE'};$at=$afterUtc}
 [pscustomobject]@{checked=$true;exited=$proof.Exited;exitUtc=$proof.ExitUtc;checkedUtc=$at.ToString('o')}
}
function Release-P2ProviderPin($Context,$Pin){
 $ErrorActionPreference='Stop';$Pin.Dispose();$null=$Context.pins.Remove($Pin);return $true
}
function Read-P2ProviderRemaining($Context){
 $ErrorActionPreference='Stop';$errors=[Collections.Generic.List[object]]::new()
 if($null-ne$Context.metadataCim){
  try{& $Context.CloseMetadataSession $Context.metadataCim}catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_CIM_SESSION_UNRELEASED' 'RECOVERY'))}
 }
 foreach($pin in @($Context.recoveryPins.ToArray())){try{$pin.Dispose();$null=$Context.recoveryPins.Remove($pin)}catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_PIN_UNRELEASED' 'RECOVERY'))}}
 foreach($snapshot in @($Context.snapshots.ToArray())){
  try{
   if($snapshot.RetryCleanup()){$null=$Context.snapshots.Remove($snapshot)}else{$errors.Add([pscustomobject]@{code='RECOVERY_SNAPSHOT_UNRELEASED';stage='RECOVERY';pid=$null;errorType=$snapshot.CleanupErrorType;hresult=$snapshot.CleanupHResult;nativeErrorCode=$snapshot.CleanupNativeErrorCode})}
  }catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_SNAPSHOT_UNRELEASED' 'RECOVERY'))}
 }
 $remaining=@(foreach($pin in $Context.pins){if(!$pin.IsClosed){$pin.Pid}})
 $cimReleased=$null-eq$Context.metadataCim-or$null-eq$Context.metadataCim.session
 [pscustomobject]@{complete=($errors.Count-eq0-and$cimReleased-and$Context.recoveryPins.Count-eq0-and$Context.snapshots.Count-eq0);remaining=$remaining;error=$null;errors=@($errors.ToArray())}
}
function New-P2NativeProvider($Config,$Dependencies=$null,[string]$ModuleRoot=(Join-Path (Get-Location) 'tools\wb08\p2-recorder')){
 $ErrorActionPreference='Stop'
 $install=Read-P2RecorderProperty $Config 'install';$account=Read-P2RecorderProperty $Config 'account';$session=Read-P2RecorderProperty $Config 'session';$maxCall=Read-P2RecorderProperty $Config 'maxCallMs'
 if($install-isnot[string]-or![IO.Path]::IsPathRooted($install)-or$account-isnot[string]-or!$account-or$session-isnot[int]-or$session-lt1-or($maxCall-isnot[int]-and$maxCall-isnot[long])-or$maxCall-lt1-or$maxCall-gt10000){throw 'P2_PROVIDER_CONFIG_INVALID'}
 $projection=@{TypeOf=(Get-Command Get-P2MetadataClrType -CommandType Function).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure -CommandType Function).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure -CommandType Function).ScriptBlock;Store=@{}}
 $native=$null-eq$Dependencies
 $metadataCim=$null
 if($native){
  Initialize-P2NativeTypes $ModuleRoot;$watch=[Diagnostics.Stopwatch]::StartNew()
  $readNative=(Get-Command Read-P2NativeMetadata -CommandType Function).ScriptBlock
  $metadataCim=@{session=$null;closed=$false}
  $metadataSources=New-P2NativeMetadataSources $metadataCim
  $Dependencies=@{QueryApi=[Wb08.P2Recorder.NativeQueryApi]::new();SnapshotApi=[Wb08.P2Recorder.NativeProcessSnapshotApi]::new();CurrentPid=[int]$PID;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[DateTime]::UtcNow};ReadMetadata={param($id,$warmup=$null)& $readNative $id $metadataSources $projection $warmup}.GetNewClosure()}
 }
 foreach($key in @('QueryApi','SnapshotApi','CurrentPid','Clock','UtcNow','ReadMetadata')){if(!$Dependencies.ContainsKey($key)){throw 'P2_PROVIDER_DEPENDENCIES_INCOMPLETE'}}
 if($Dependencies.QueryApi-isnot[Wb08.P2Recorder.IQueryApi]-or$Dependencies.SnapshotApi-isnot[Wb08.P2Recorder.IProcessSnapshotApi]-or$Dependencies.CurrentPid-isnot[int]-or$Dependencies.CurrentPid-le0){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}
 foreach($key in @('Clock','UtcNow','ReadMetadata')){if($Dependencies[$key]-isnot[scriptblock]){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}}
 # This optional internal seam shares storage only, never foreign callbacks or ETS.
 try {
  $getType=[object].GetMethod('GetType');$item=[hashtable].GetProperty('Item')
  if($getType.Invoke($Dependencies,@())-eq[hashtable]) {
   $hint=$item.GetValue($Dependencies,@('MetadataProjection'))
   if($null-ne$hint-and$getType.Invoke($hint,@())-eq[hashtable]) {
    $store=$item.GetValue($hint,@('Store'))
    if($null-ne$store-and$getType.Invoke($store,@())-eq[hashtable]){$projection.Store=$store}
   }
  }
 } catch {} # A malformed optional hint must not change source behavior.
 $deps=@{};foreach($key in $Dependencies.Keys){$deps[$key]=$Dependencies[$key]}
 $context=@{dependencies=$deps;install=$install;account=$account;session=$session;maxCallMs=$maxCall;pins=[Collections.Generic.List[object]]::new();recoveryPins=[Collections.Generic.List[object]]::new();snapshots=[Collections.Generic.List[object]]::new();Projection=$projection;TypeOf=$projection.TypeOf;Annotate=$projection.Annotate;Lookup=$projection.Lookup;metadataCim=$metadataCim;CloseMetadataSession=${function:Close-P2NativeMetadataSession}}
 # Closures may outlive a local runspace-loader scope. Capture helpers explicitly,
 # rather than resolving their names from GetNewClosure's dynamic module.
 foreach($pair in @(@('FindException','Get-P2ProviderException'),@('AddRecovery','Add-P2ProviderRecovery'),@('ReadProperty','Read-P2RecorderProperty'),@('GetRole','Get-P2ProviderRole'),@('GetError','Get-P2RecorderError'),@('ReadMetadata','Read-P2ProviderMetadata'),@('ReadExit','Read-P2ProviderExit'),@('ReleasePin','Release-P2ProviderPin'),@('ReadRemaining','Read-P2ProviderRemaining'))){$context[$pair[0]]=(Get-Command $pair[1] -CommandType Function).ScriptBlock}
 $provider=@{
  Clock={& $context.dependencies.Clock}.GetNewClosure();UtcNow={& $context.dependencies.UtcNow}.GetNewClosure()
  Probe={
   $ErrorActionPreference='Stop';$pin=$null
   try{$pin=[Wb08.P2Recorder.QueryPin]::Acquire($context.dependencies.QueryApi,$context.dependencies.CurrentPid);$context.pins.Add($pin)}catch{& $context.AddRecovery $context $_;throw}
   try{$null=& $context.ReleasePin $context $pin}catch{$null=$context.pins.Remove($pin);$context.recoveryPins.Add($pin);throw}
   [pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}
  }.GetNewClosure()
  Snapshot={
   $ErrorActionPreference='Stop'
   try{$frame=[Wb08.P2Recorder.SnapshotReader]::Read($context.dependencies.SnapshotApi)}catch{& $context.AddRecovery $context $_;throw}
   [pscustomobject]@{complete=$frame.Complete;rows=@(foreach($row in $frame.Rows){[pscustomobject]@{pid=$row.Pid;parentPid=$row.ParentPid;name=$row.Name}});error=$null;errors=@()}
  }.GetNewClosure()
  Pin={param($row)
   $ErrorActionPreference='Stop'
   try{$pin=[Wb08.P2Recorder.QueryPin]::Acquire($context.dependencies.QueryApi,$row.pid);$context.pins.Add($pin);return $pin}catch{& $context.AddRecovery $context $_;throw}
  }.GetNewClosure()
  Metadata={param($pin,$row)& $context.ReadMetadata $context $pin $row}.GetNewClosure()
  MetadataFailureLookup={param($record)& $context.Lookup $record $context.Projection.Store}.GetNewClosure()
  Exit={param($pin)& $context.ReadExit $context $pin}.GetNewClosure()
  Release={param($pin)& $context.ReleasePin $context $pin}.GetNewClosure()
  Detach={param($pin)$context.pins.Remove($pin)}.GetNewClosure()
  Remaining={& $context.ReadRemaining $context}.GetNewClosure()
 }
 if($native) {
  $context.metadataWarmupUsed=$false
  $warmup=${function:Invoke-P2NativeMetadataWarmup};$readClock=${function:Read-P2MetadataWarmupClock}
  $provider.MetadataWarmup={& $warmup $context $readClock}.GetNewClosure()
 }
 return $provider
}
