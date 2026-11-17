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
function Get-P2ProviderRole([string]$Line,[string]$Install,[string]$Exe){
 if([string]::IsNullOrWhiteSpace($Line)){throw 'P2_PROVIDER_ARGUMENTS_UNAVAILABLE'}
 $cmd=Join-Path $env:SystemRoot 'System32\cmd.exe';$electron=Join-Path $Install 'runtime\electron\electron.exe'
 if($Exe.Equals($cmd,[StringComparison]::OrdinalIgnoreCase)){
  $prefix='^\s*(?:"'+[regex]::Escape($cmd)+'"|'+[regex]::Escape($cmd)+')\s+'
  if($Line-cmatch($prefix+'/d\s+/c\s+start-portable\.cmd\s*$')){return 'CMD'}
 }elseif($Exe.Equals($electron,[StringComparison]::OrdinalIgnoreCase)){
  $prefix='^\s*(?:"'+[regex]::Escape($electron)+'"|'+[regex]::Escape($electron)+')\s+'
  foreach($pair in @(@('BOOTSTRAP',(Join-Path $Install 'tools\portable-start.mjs')),@('GUI',$Install))){$arg=[regex]::Escape($pair[1]);if($Line-cmatch($prefix+'(?:"'+$arg+'"|'+$arg+')\s*$')){return $pair[0]}}
  if($Line-cmatch$prefix-and$Line-match'(?i)(?:^|\s)--type(?:=|\s)(?:renderer|gpu-process|utility|crashpad-handler)(?:\s|$)'){return 'IGNORE'}
 }
 throw 'P2_PROVIDER_ROLE_UNAPPROVED'
}
function Read-P2NativeMetadata([int]$ProcessId,$Dependencies=$null){
 $ErrorActionPreference='Stop'
 if($ProcessId-le0){throw 'P2_PROVIDER_METADATA_PID_INVALID'}
 if($null-eq$Dependencies){$Dependencies=@{Query={param($id,$properties)Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = '+$id) -Property $properties -ErrorAction Stop};Owner={param($c)Invoke-CimMethod -InputObject $c -MethodName GetOwner -ErrorAction Stop};WindowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new()}}
 if($Dependencies.Query-isnot[scriptblock]-or$Dependencies.Owner-isnot[scriptblock]-or$Dependencies.WindowApi-isnot[Wb08.P2Recorder.IWindowMetadataApi]){throw 'P2_PROVIDER_METADATA_DEPENDENCIES_INVALID'}
 $properties=@('ProcessId','ParentProcessId','CreationDate','SessionId','ExecutablePath','CommandLine')
 $rows=@(& $Dependencies.Query $ProcessId $properties)
 if($rows.Count-ne1){throw 'P2_PROVIDER_METADATA_UNAVAILABLE'};$c=$rows[0]
 $owner=& $Dependencies.Owner $c
 if($owner.ReturnValue-isnot[uint32]-or$owner.ReturnValue-ne0-or$owner.Domain-isnot[string]-or$owner.User-isnot[string]-or!$owner.User){throw 'P2_PROVIDER_OWNER_UNAVAILABLE'}
 foreach($key in @('ProcessId','ParentProcessId','SessionId')){if($c.$key-isnot[uint32]-or$c.$key-gt[int]::MaxValue){throw 'P2_PROVIDER_METADATA_TYPE'}}
 if($c.CreationDate-isnot[DateTime]-or$c.ExecutablePath-isnot[string]-or$c.CommandLine-isnot[string]){throw 'P2_PROVIDER_METADATA_TYPE'}
 if($c.ProcessId-ne$ProcessId){throw 'P2_PROVIDER_METADATA_PID_RACED'}
 $window=[Wb08.P2Recorder.WindowMetadataReader]::Read($Dependencies.WindowApi,$ProcessId)
 # CommandLine exists only in this private transient result and is classified before projection.
 [pscustomobject]@{pid=[int]$c.ProcessId;parentPid=[int]$c.ParentProcessId;startedUtc=$c.CreationDate.ToUniversalTime().ToString('o');session=[int]$c.SessionId;exe=$c.ExecutablePath;account=($owner.Domain+'\'+$owner.User);commandLine=$c.CommandLine;handle=[long]$window.Handle;visible=[bool]$window.Visible;windowPid=$(if($window.Handle-gt0){$ProcessId}else{0})}
}
function Read-P2ProviderMetadata($Context,$Pin,$Row){
 $ErrorActionPreference='Stop'
 if($Pin-isnot[Wb08.P2Recorder.QueryPin]-or!$Pin.IdentityVerified-or$Pin.IsClosed){throw 'P2_PROVIDER_PIN_REQUIRED'}
 $raw=& $Context.dependencies.ReadMetadata $Pin.Pid
 $safe=@{};foreach($key in @('pid','parentPid','startedUtc','account','session','exe','commandLine','handle','visible','windowPid')){$safe[$key]=& $Context.ReadProperty $raw $key}
 if($safe.pid-isnot[int]-or$safe.pid-ne$Pin.Pid-or$safe.parentPid-isnot[int]-or$safe.parentPid-lt0-or$safe.startedUtc-isnot[string]-or$safe.account-isnot[string]-or$safe.account-cne$Context.account-or$safe.session-isnot[int]-or$safe.session-ne$Context.session-or$safe.exe-isnot[string]-or$safe.commandLine-isnot[string]-or$safe.visible-isnot[bool]-or($safe.handle-isnot[int]-and$safe.handle-isnot[long])-or$safe.handle-lt0-or$safe.windowPid-isnot[int]){throw 'P2_PROVIDER_METADATA_INVALID'}
 $born=[DateTime]::ParseExact($safe.startedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
 $pinned=[DateTime]::ParseExact($Pin.StartedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
 # CIM truncates to microseconds. Only the same retained query handle supplies the output birth time.
 if($born.Kind-ne[DateTimeKind]::Utc-or[math]::Abs(($pinned-$born).Ticks)-ge10){throw 'P2_PROVIDER_BIRTH_RACED'}
 if($null-ne$Row-and($Row.pid-isnot[int]-or$Row.pid-ne$safe.pid-or$Row.parentPid-isnot[int]-or$Row.parentPid-ne$safe.parentPid-or$Row.name-isnot[string]-or!([IO.Path]::GetFileName($safe.exe)).Equals($Row.name,[StringComparison]::OrdinalIgnoreCase))){throw 'P2_PROVIDER_ROW_RACED'}
 if(($safe.handle-gt0-and(!$safe.visible-or$safe.windowPid-ne$Pin.Pid))-or($safe.handle-eq0-and($safe.visible-or$safe.windowPid-ne0))){throw 'P2_PROVIDER_WINDOW_RACED'}
 $role=& $Context.GetRole $safe.commandLine $Context.install $safe.exe
 [pscustomobject]@{mainPid=$Pin.Pid;startedUtc=$Pin.StartedUtc;parentPid=$safe.parentPid;account=$safe.account;session=$safe.session;exe=$safe.exe;role=$role;argumentKind=@{CMD='START_PORTABLE';BOOTSTRAP='PORTABLE_START';GUI='INSTALL_ROOT';IGNORE='CHROMIUM_CHILD'}[$role];handle=[long]$safe.handle;visible=$safe.visible}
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
 foreach($pin in @($Context.recoveryPins.ToArray())){try{$pin.Dispose();$null=$Context.recoveryPins.Remove($pin)}catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_PIN_UNRELEASED' 'RECOVERY'))}}
 foreach($snapshot in @($Context.snapshots.ToArray())){
  try{
   if($snapshot.RetryCleanup()){$null=$Context.snapshots.Remove($snapshot)}else{$errors.Add([pscustomobject]@{code='RECOVERY_SNAPSHOT_UNRELEASED';stage='RECOVERY';pid=$null;errorType=$snapshot.CleanupErrorType;hresult=$snapshot.CleanupHResult;nativeErrorCode=$snapshot.CleanupNativeErrorCode})}
  }catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_SNAPSHOT_UNRELEASED' 'RECOVERY'))}
 }
 $remaining=@(foreach($pin in $Context.pins){if(!$pin.IsClosed){$pin.Pid}})
 [pscustomobject]@{complete=($errors.Count-eq0-and$Context.recoveryPins.Count-eq0-and$Context.snapshots.Count-eq0);remaining=$remaining;error=$null;errors=@($errors.ToArray())}
}
function New-P2NativeProvider($Config,$Dependencies=$null,[string]$ModuleRoot=(Join-Path (Get-Location) 'tools\wb08\p2-recorder')){
 $ErrorActionPreference='Stop'
 $install=Read-P2RecorderProperty $Config 'install';$account=Read-P2RecorderProperty $Config 'account';$session=Read-P2RecorderProperty $Config 'session';$maxCall=Read-P2RecorderProperty $Config 'maxCallMs'
 if($install-isnot[string]-or![IO.Path]::IsPathRooted($install)-or$account-isnot[string]-or!$account-or$session-isnot[int]-or$session-lt1-or($maxCall-isnot[int]-and$maxCall-isnot[long])-or$maxCall-lt1-or$maxCall-gt10000){throw 'P2_PROVIDER_CONFIG_INVALID'}
 if($null-eq$Dependencies){
  Initialize-P2NativeTypes $ModuleRoot;$watch=[Diagnostics.Stopwatch]::StartNew()
  $readNative=(Get-Command Read-P2NativeMetadata -CommandType Function).ScriptBlock
  $Dependencies=@{QueryApi=[Wb08.P2Recorder.NativeQueryApi]::new();SnapshotApi=[Wb08.P2Recorder.NativeProcessSnapshotApi]::new();CurrentPid=[int]$PID;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[DateTime]::UtcNow};ReadMetadata={param($id)& $readNative $id}.GetNewClosure()}
 }
 foreach($key in @('QueryApi','SnapshotApi','CurrentPid','Clock','UtcNow','ReadMetadata')){if(!$Dependencies.ContainsKey($key)){throw 'P2_PROVIDER_DEPENDENCIES_INCOMPLETE'}}
 if($Dependencies.QueryApi-isnot[Wb08.P2Recorder.IQueryApi]-or$Dependencies.SnapshotApi-isnot[Wb08.P2Recorder.IProcessSnapshotApi]-or$Dependencies.CurrentPid-isnot[int]-or$Dependencies.CurrentPid-le0){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}
 foreach($key in @('Clock','UtcNow','ReadMetadata')){if($Dependencies[$key]-isnot[scriptblock]){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}}
 $deps=@{};foreach($key in $Dependencies.Keys){$deps[$key]=$Dependencies[$key]}
 $context=@{dependencies=$deps;install=$install;account=$account;session=$session;maxCallMs=$maxCall;pins=[Collections.Generic.List[object]]::new();recoveryPins=[Collections.Generic.List[object]]::new();snapshots=[Collections.Generic.List[object]]::new()}
 # Closures may outlive a local runspace-loader scope. Capture helpers explicitly,
 # rather than resolving their names from GetNewClosure's dynamic module.
 foreach($pair in @(@('FindException','Get-P2ProviderException'),@('AddRecovery','Add-P2ProviderRecovery'),@('ReadProperty','Read-P2RecorderProperty'),@('GetRole','Get-P2ProviderRole'),@('GetError','Get-P2RecorderError'),@('ReadMetadata','Read-P2ProviderMetadata'),@('ReadExit','Read-P2ProviderExit'),@('ReleasePin','Release-P2ProviderPin'),@('ReadRemaining','Read-P2ProviderRemaining'))){$context[$pair[0]]=(Get-Command $pair[1] -CommandType Function).ScriptBlock}
 @{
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
  Exit={param($pin)& $context.ReadExit $context $pin}.GetNewClosure()
  Release={param($pin)& $context.ReleasePin $context $pin}.GetNewClosure()
  Detach={param($pin)$context.pins.Remove($pin)}.GetNewClosure()
  Remaining={& $context.ReadRemaining $context}.GetNewClosure()
 }
}
