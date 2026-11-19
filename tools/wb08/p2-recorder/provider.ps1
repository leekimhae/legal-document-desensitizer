# Definitions only. Native sources are constructed only by an explicit factory call.
function Initialize-P2NativeTypes([string]$ModuleRoot) {
 if(!('Wb08.P2Recorder.WindowMetadataReader'-as[type])){
  Add-Type -Path @((Join-Path $ModuleRoot 'query-pin.cs'),(Join-Path $ModuleRoot 'process-snapshot.cs'),(Join-Path $ModuleRoot 'window-metadata.cs')) -ErrorAction Stop
 }
}
function Get-P2ProviderException($Record){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
 while($null-ne$e){
  if($e-is[Wb08.P2Recorder.QueryPinException]-or$e-is[Wb08.P2Recorder.SnapshotException]-or$e-is[Wb08.P2Recorder.ProcessMetadataException]){return $e}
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
 $detail=@{metadataSubstage='ARGUMENT_ROLE';reasonCode='SOURCE_EXCEPTION';fieldCode='ARGUMENT_TEXT';observedClrType='System.String'}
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
function Invoke-P2NativeMetadataWarmup($Context,$ReadClock=${function:Read-P2MetadataWarmupClock},$Provider=$null) {
 $ErrorActionPreference='Stop'
 if($Context.metadataWarmupUsed){throw 'P2_PROVIDER_WARMUP_ALREADY_USED'}
 $Context.metadataWarmupUsed=$true
 # Three measured sources, each limited by the existing call limit and at most 100 ms.
 $limit=[Math]::Min([long]$Context.maxCallMs,[long]100)
 $budget=@{Clock=$Context.dependencies.Clock;ReadClock=$ReadClock;start=$null;last=$null;segmentMs=$limit;totalMs=3*$limit}
 $budget.start=& $ReadClock $budget
 $self=$Context.dependencies.CurrentPid
 if($null-ne$Context.ProcessMetadataReader){
  $pin=& $Context.AcquirePin $Context $self
  $sourceFailed=$false
  try{
   $Context.warmupBudget=$budget
   try{$metadata=& $Provider.Metadata $pin $null}finally{$Context.warmupBudget=$null}
   $null=& $ReadClock $budget
   $warmState=& $Context.NewState $Context.config
   # Replay one private frame with the existing self pin and already read metadata.
   $row=[pscustomobject]@{pid=$self;parentPid=$metadata.parentPid;name='cmd.exe'}
   $frameProvider=$Provider.Clone()
   $frameProvider.Snapshot={[pscustomobject]@{complete=$true;rows=@($row);error=$null;errors=@()}}.GetNewClosure()
   $frameProvider.Pin={$pin}.GetNewClosure()
   $frameProvider.Metadata={$metadata}.GetNewClosure()
   & $Context.ReadFrame $warmState $frameProvider
   $segmentStart=& $ReadClock $budget
   & $Context.UpdateExits $warmState $frameProvider
   $node=$warmState.nodes[0]
   if($node.exited-isnot[bool]-or$node.exited-or$node.exitSource-cne'RETAINED_QUERY_PIN_EXIT_CONTRACT'){throw 'P2_PROVIDER_WARMUP_EXIT_UNPROVEN'}
   $null=& $ReadClock $budget $segmentStart
  }
  catch{$sourceFailed=$true;throw}
  finally{try{& $Context.ReleaseTemporaryPin $Context $pin}catch{if(!$sourceFailed){throw}}}
 }else{
  $raw=& $Context.dependencies.ReadMetadata $self $budget
  if($null-eq$raw-or$raw.pid-isnot[int]-or$raw.pid-ne$self-or$raw.account-cne$Context.account-or$raw.session-ne$Context.session){throw 'P2_PROVIDER_WARMUP_IDENTITY_UNPROVEN'}
 }
 $null=& $ReadClock $budget
 return $true
}
function Read-P2RetainedMetadata($Context,$Pin,$Warmup=$null){
 $ErrorActionPreference='Stop'
 $detail=@{metadataSubstage='SOURCE_QUERY';reasonCode='SOURCE_EXCEPTION';fieldCode='PIN';observedClrType=$null;cachedPinStartedUtc=$Pin.StartedUtc}
 try {
  if($null-ne$Warmup){$segmentStart=& $Warmup.ReadClock $Warmup}
  $query=$Context.ProcessMetadataReader.ReadQuery($Pin)
  if($null-ne$Warmup){$null=& $Warmup.ReadClock $Warmup $segmentStart}
  $detail.metadataSubstage='SOURCE_OWNER';$detail.fieldCode='OWNER_STATUS'
  if($null-ne$Warmup){$segmentStart=& $Warmup.ReadClock $Warmup}
  $owner=$Context.ProcessMetadataReader.ReadOwner($Pin)
  if($null-ne$Warmup){$null=& $Warmup.ReadClock $Warmup $segmentStart}
  $detail.metadataSubstage='SOURCE_WINDOW';$detail.fieldCode='WINDOW_API'
  if($null-ne$Warmup){$segmentStart=& $Warmup.ReadClock $Warmup}
  $window=[Wb08.P2Recorder.WindowMetadataReader]::Read($Context.WindowApi,$Pin.Pid)
  if($null-ne$Warmup){$null=& $Warmup.ReadClock $Warmup $segmentStart}
  # Bracket PID-only session and window calls with liveness on the retained process.
  $Context.ProcessMetadataReader.RequireAlive($Pin)
  $handle=$window.Handle
  @{pid=$query.Pid;parentPid=$query.ParentPid;startedUtc=$query.StartedUtc;session=$query.Session;exe=$query.Exe;account=($owner.Domain+'\'+$owner.User);commandLine=$query.CommandLine;handle=$handle;visible=$window.Visible;windowPid=$(if($handle-gt0){$query.Pid}else{0})}
 } catch {
  $e=& $Context.FindException $_
  if($e-is[Wb08.P2Recorder.ProcessMetadataException]){
   $detail.metadataSubstage=$e.MetadataSubstage;$detail.reasonCode=$e.ReasonCode;$detail.fieldCode=$e.FieldCode;$detail.observedClrType=$e.ObservedClrType
  }
  & $Context.Annotate $_ $detail $Context.Projection.Store
  throw
 }
}
# Keep the query/owner injection contract for source-isolated tests and pinned timing tools.
function Read-P2NativeMetadata([int]$ProcessId,$Dependencies=$null,$Projection=$null,$Warmup=$null){
 $ErrorActionPreference='Stop'
 if($null-eq$Projection){$Projection=@{TypeOf=(Get-Command Get-P2MetadataClrType -CommandType Function).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure -CommandType Function).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure -CommandType Function).ScriptBlock;Store=@{}}}
 $detail=@{metadataSubstage='SOURCE_SCHEMA';reasonCode='SOURCE_EXCEPTION';fieldCode='PID';observedClrType=(& $Projection.TypeOf $ProcessId)}
 try {
  if($ProcessId-le0){$detail.reasonCode='P2_PROVIDER_METADATA_PID_INVALID';throw 'P2_PROVIDER_METADATA_PID_INVALID'}
  $detail.metadataSubstage='SOURCE_QUERY';$detail.fieldCode='DEPENDENCIES';$detail.observedClrType=$null
  if($null-eq$Dependencies){$detail.reasonCode='P2_PROVIDER_METADATA_DEPENDENCIES_INVALID';throw 'P2_PROVIDER_METADATA_DEPENDENCIES_INVALID'}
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
}
function Read-P2ProviderMetadata($Context,$Pin,$Row,$Warmup=$null){
 $ErrorActionPreference='Stop'
 $null=$Context.ClearStore.Invoke($Context.Projection.Store,@())
 $detail=@{metadataSubstage='IDENTITY_BIND';reasonCode='SOURCE_EXCEPTION';fieldCode='PIN';observedClrType=$null}
 try {
  if($Pin-isnot[Wb08.P2Recorder.QueryPin]-or!$Pin.IdentityVerified-or$Pin.IsClosed){$detail.reasonCode='P2_PROVIDER_PIN_REQUIRED';throw 'P2_PROVIDER_PIN_REQUIRED'}
  $detail.metadataSubstage='PROPERTY_READ';$detail.fieldCode='IDENTITY'
  if($null-ne$Context.ProcessMetadataReader){
   # This hashtable is assembled exclusively from the typed retained-handle readers.
   $safe=& $Context.ReadRetainedMetadata $Context $Pin $Warmup
  }else{
   $raw=& $Context.dependencies.ReadMetadata $Pin.Pid
   $safe=@{};$fields=@{pid='PID';parentPid='PARENT_PID';startedUtc='BIRTH_UTC';account='ACCOUNT';session='SESSION';exe='EXE';commandLine='ARGUMENT_TEXT';handle='HWND';visible='VISIBLE';windowPid='WINDOW_PID'}
   foreach($key in @('pid','parentPid','startedUtc','account','session','exe','commandLine','handle','visible','windowPid')){
    $detail.fieldCode=$fields[$key];$safe[$key]=& $Context.ReadProperty $raw $key
   }
  }
  $detail.metadataSubstage='IDENTITY_BIND';$badField=$null
  if($safe.pid-isnot[int]-or$safe.pid-ne$Pin.Pid){$badField='PID';$badValue=$safe.pid}
  elseif($safe.parentPid-isnot[int]-or$safe.parentPid-lt0){$badField='PARENT_PID';$badValue=$safe.parentPid}
  elseif($safe.startedUtc-isnot[string]){$badField='BIRTH_UTC';$badValue=$safe.startedUtc}
  elseif($safe.account-isnot[string]-or$safe.account-cne$Context.account){$badField='ACCOUNT';$badValue=$safe.account}
  elseif($safe.session-isnot[int]-or$safe.session-ne$Context.session){$badField='SESSION';$badValue=$safe.session}
  elseif($safe.exe-isnot[string]){$badField='EXE';$badValue=$safe.exe}
  elseif($safe.commandLine-isnot[string]){$badField='ARGUMENT_TEXT';$badValue=$safe.commandLine}
  elseif($safe.visible-isnot[bool]){$badField='VISIBLE';$badValue=$safe.visible}
  elseif(($safe.handle-isnot[int]-and$safe.handle-isnot[long])-or$safe.handle-lt0){$badField='HWND';$badValue=$safe.handle}
  elseif($safe.windowPid-isnot[int]){$badField='WINDOW_PID';$badValue=$safe.windowPid}
  if($null-ne$badField){$detail.fieldCode=$badField;$detail.observedClrType=& $Context.TypeOf $badValue;$detail.reasonCode='P2_PROVIDER_METADATA_INVALID';throw $detail.reasonCode}
  $detail.fieldCode='BIRTH_UTC';$pinStartedUtc=$Pin.StartedUtc
  $detail.cachedPinStartedUtc=$pinStartedUtc
  if($safe.startedUtc-cne$pinStartedUtc){
   $detail.observedClrType='System.String'
   # The legacy injected source can round FILETIME to whole microseconds.
   if($null-ne$Context.ProcessMetadataReader){$detail.reasonCode='P2_PROVIDER_BIRTH_RACED';throw $detail.reasonCode}
   $born=[DateTime]::ParseExact($safe.startedUtc,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
   if($born.Kind-ne[DateTimeKind]::Utc-or[math]::Abs(($Pin.BirthUtc()-$born).Ticks)-gt9){$detail.reasonCode='P2_PROVIDER_BIRTH_RACED';throw $detail.reasonCode}
  }
  $detail.fieldCode='ROW_BINDING';$detail.observedClrType=$null
  if($null-ne$Row-and($Row.pid-isnot[int]-or$Row.pid-ne$safe.pid-or$Row.parentPid-isnot[int]-or$Row.parentPid-ne$safe.parentPid-or$Row.name-isnot[string]-or!([IO.Path]::GetFileName($safe.exe)).Equals($Row.name,[StringComparison]::OrdinalIgnoreCase))){$detail.reasonCode='P2_PROVIDER_ROW_RACED';throw 'P2_PROVIDER_ROW_RACED'}
  $detail.fieldCode='WINDOW_API';$detail.observedClrType=$null
  if(($safe.handle-gt0-and(!$safe.visible-or$safe.windowPid-ne$Pin.Pid))-or($safe.handle-eq0-and($safe.visible-or$safe.windowPid-ne0))){$detail.reasonCode='P2_PROVIDER_WINDOW_RACED';throw 'P2_PROVIDER_WINDOW_RACED'}
  if($null-ne$Warmup){
   # Exercise the CMD projection on private data derived from our own temporary pin.
   $safe.exe=[IO.Path]::Combine($env:SystemRoot,'System32\cmd.exe')
   $safe.commandLine='"'+$safe.exe+'" /d /c start-portable.cmd'
  }
  $detail.metadataSubstage='ARGUMENT_ROLE';$detail.fieldCode='ARGUMENT_TEXT';$detail.observedClrType='System.String'
  $role=& $Context.GetRole $safe.commandLine $Context.install $safe.exe $Context.Projection
  $detail.metadataSubstage='IDENTITY_BIND';$detail.fieldCode='IDENTITY';$detail.observedClrType=$null
  @{mainPid=$Pin.Pid;startedUtc=$pinStartedUtc;parentPid=$safe.parentPid;account=$safe.account;session=$safe.session;exe=$safe.exe;role=$role;argumentKind=@{CMD='START_PORTABLE';BOOTSTRAP='PORTABLE_START';GUI='INSTALL_ROOT';IGNORE='CHROMIUM_CHILD'}[$role];handle=[long]$safe.handle;visible=$safe.visible}
 } catch {& $Context.Annotate $_ $detail $Context.Projection.Store;throw}
}
function Read-P2ProviderExit($Context,$Pin){
 $ErrorActionPreference='Stop'
 $Context.ExitStore.Clear()
 $detail=@{exitSubstage='WALL_BRACKET';reasonCode='SOURCE_EXCEPTION';fieldCode='BEFORE_CLOCK';observedClrType=$null}
 try{
  $beforeMs=& $Context.dependencies.Clock
  $detail.fieldCode='BEFORE_UTC';$beforeUtc=& $Context.dependencies.UtcNow
  $detail.exitSubstage='PIN_PROOF';$detail.fieldCode='PIN';$detail.reasonCode='P2_PROVIDER_EXIT_UNAVAILABLE'
  if($Pin-isnot[Wb08.P2Recorder.QueryPin]){$detail.observedClrType=& $Context.TypeOf $Pin;throw $detail.reasonCode}
  $proof=$Pin.ExitProof()
  $detail.exitSubstage='WALL_BRACKET';$detail.fieldCode='AFTER_UTC';$detail.reasonCode='SOURCE_EXCEPTION'
  $afterUtc=& $Context.dependencies.UtcNow
  $detail.fieldCode='AFTER_CLOCK';$afterMs=& $Context.dependencies.Clock
  $detail.reasonCode='P2_PROVIDER_EXIT_CLOCK_INVALID';$badField=$null
  if(($beforeMs-isnot[int]-and$beforeMs-isnot[long])-or$beforeMs-lt0){$badField='BEFORE_CLOCK';$badValue=$beforeMs}
  elseif($afterMs-isnot[int]-and$afterMs-isnot[long]){$badField='AFTER_CLOCK';$badValue=$afterMs}
  elseif($afterMs-lt$beforeMs){$badField='CLOCK_REVERSED';$badValue=$afterMs}
  elseif($afterMs-$beforeMs-gt$Context.maxCallMs){$badField='CALL_DURATION';$badValue=$afterMs}
  elseif($beforeUtc-isnot[DateTime]-or$beforeUtc.Kind-ne[DateTimeKind]::Utc){$badField='BEFORE_UTC';$badValue=$beforeUtc}
  elseif($afterUtc-isnot[DateTime]-or$afterUtc.Kind-ne[DateTimeKind]::Utc){$badField='AFTER_UTC';$badValue=$afterUtc}
  elseif($afterUtc-lt$beforeUtc){$badField='UTC_REVERSED';$badValue=$afterUtc}
  else{
   $wallMs=($afterUtc-$beforeUtc).TotalMilliseconds
   if($wallMs-gt$Context.maxCallMs){$badField='UTC_DURATION';$badValue=$wallMs}
   elseif([math]::Abs($wallMs-($afterMs-$beforeMs))-gt$Context.maxCallMs){$badField='CLOCK_DRIFT';$badValue=$wallMs}
   elseif($beforeUtc-lt$Pin.BirthUtc()){$badField='BIRTH_UTC';$badValue=$beforeUtc}
  }
  if($null-ne$badField){$detail.fieldCode=$badField;$detail.observedClrType=& $Context.TypeOf $badValue;throw $detail.reasonCode}
  $detail.exitSubstage='PIN_PROOF';$detail.fieldCode='CHECKED';$detail.reasonCode='P2_PROVIDER_EXIT_UNAVAILABLE'
  if(!$proof.Checked){$detail.observedClrType='System.Boolean';throw $detail.reasonCode}
  $at=$beforeUtc;$culture=[Globalization.CultureInfo]::InvariantCulture
  if($proof.Exited){
   $detail.fieldCode='EXIT_UTC';$exit=[DateTime]::ParseExact($proof.ExitUtc,'o',$culture,[Globalization.DateTimeStyles]::RoundtripKind)
   if($exit-gt$afterUtc){$detail.reasonCode='P2_PROVIDER_EXIT_FUTURE';$detail.observedClrType='System.DateTime';throw $detail.reasonCode}
   $at=$afterUtc
  }
  @{checked=$true;exited=$proof.Exited;exitUtc=$proof.ExitUtc;checkedUtc=$at.ToString('o',$culture)}
 }catch{
  if($detail.exitSubstage-ceq'PIN_PROOF'-and$detail.fieldCode-ceq'PIN'){
   $native=& $Context.FindException $_
   if($native-is[Wb08.P2Recorder.QueryPinException]){$detail.nativeReasonCode=$native.SafeCode}
  }
  & $Context.Annotate $_ $detail $Context.ExitStore
  throw
 }
}
function Release-P2ProviderPin($Context,$Pin){
 $ErrorActionPreference='Stop';$Pin.Dispose();$null=$Context.pins.Remove($Pin);return $true
}
function New-P2ProviderPin($Context,[int]$ProcessId){
 $ErrorActionPreference='Stop'
 try{$pin=[Wb08.P2Recorder.QueryPin]::Acquire($Context.dependencies.QueryApi,$ProcessId);$Context.pins.Add($pin);return $pin}
 catch{& $Context.AddRecovery $Context $_;throw}
}
function Release-P2ProviderTemporaryPin($Context,$Pin){
 try{$null=& $Context.ReleasePin $Context $Pin}
 catch{$null=$Context.pins.Remove($Pin);$Context.recoveryPins.Add($Pin);throw}
}
function Read-P2ProviderRemaining($Context){
 $ErrorActionPreference='Stop';$errors=[Collections.Generic.List[object]]::new()
 if($null-ne$Context.ProcessMetadataReader){
  try{$Context.ProcessMetadataReader.RetryTokenCleanup()}catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_TOKEN_UNRELEASED' 'RECOVERY'))}
 }
 foreach($pin in @($Context.recoveryPins.ToArray())){try{$pin.Dispose();$null=$Context.recoveryPins.Remove($pin)}catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_PIN_UNRELEASED' 'RECOVERY'))}}
 foreach($snapshot in @($Context.snapshots.ToArray())){
  try{
   if($snapshot.RetryCleanup()){$null=$Context.snapshots.Remove($snapshot)}else{$errors.Add([pscustomobject]@{code='RECOVERY_SNAPSHOT_UNRELEASED';stage='RECOVERY';pid=$null;errorType=$snapshot.CleanupErrorType;hresult=$snapshot.CleanupHResult;nativeErrorCode=$snapshot.CleanupNativeErrorCode})}
  }catch{$errors.Add((& $Context.GetError $_ 'RECOVERY_SNAPSHOT_UNRELEASED' 'RECOVERY'))}
 }
 $remaining=@(foreach($pin in $Context.pins){if(!$pin.IsClosed){$pin.Pid}})
 $tokensReleased=$null-eq$Context.ProcessMetadataReader-or$Context.ProcessMetadataReader.OutstandingTokenCount-eq0
 [pscustomobject]@{complete=($errors.Count-eq0-and$tokensReleased-and$Context.recoveryPins.Count-eq0-and$Context.snapshots.Count-eq0);remaining=$remaining;error=$null;errors=@($errors.ToArray())}
}
function New-P2NativeProvider($Config,$Dependencies=$null,[string]$ModuleRoot=(Join-Path (Get-Location) 'tools\wb08\p2-recorder')){
 $ErrorActionPreference='Stop'
 $install=Read-P2RecorderProperty $Config 'install';$account=Read-P2RecorderProperty $Config 'account';$session=Read-P2RecorderProperty $Config 'session';$maxCall=Read-P2RecorderProperty $Config 'maxCallMs'
 if($install-isnot[string]-or![IO.Path]::IsPathRooted($install)-or$account-isnot[string]-or!$account-or$session-isnot[int]-or$session-lt1-or($maxCall-isnot[int]-and$maxCall-isnot[long])-or$maxCall-lt1-or$maxCall-gt10000){throw 'P2_PROVIDER_CONFIG_INVALID'}
 $projection=@{TypeOf=(Get-Command Get-P2MetadataClrType -CommandType Function).ScriptBlock;Annotate=(Get-Command Add-P2MetadataFailure -CommandType Function).ScriptBlock;Lookup=(Get-Command Get-P2MetadataFailure -CommandType Function).ScriptBlock;Store=@{}}
 $native=$null-eq$Dependencies
 if($native){
  Initialize-P2NativeTypes $ModuleRoot;$watch=[Diagnostics.Stopwatch]::StartNew()
  $Dependencies=@{QueryApi=[Wb08.P2Recorder.NativeQueryApi]::new();SnapshotApi=[Wb08.P2Recorder.NativeProcessSnapshotApi]::new();CurrentPid=[int]$PID;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[Wb08.P2Recorder.NativeUtcClock]::Now()};ProcessMetadataApi=[Wb08.P2Recorder.NativeProcessMetadataApi]::new();WindowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new()}
 }
 foreach($key in @('QueryApi','SnapshotApi','CurrentPid','Clock','UtcNow')){if(!$Dependencies.ContainsKey($key)){throw 'P2_PROVIDER_DEPENDENCIES_INCOMPLETE'}}
 if($Dependencies.QueryApi-isnot[Wb08.P2Recorder.IQueryApi]-or$Dependencies.SnapshotApi-isnot[Wb08.P2Recorder.IProcessSnapshotApi]-or$Dependencies.CurrentPid-isnot[int]-or$Dependencies.CurrentPid-le0){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}
 foreach($key in @('Clock','UtcNow')){if($Dependencies[$key]-isnot[scriptblock]){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}}
 $metadataReader=$null
 if($Dependencies.ContainsKey('ProcessMetadataApi')-or$Dependencies.ContainsKey('WindowApi')){
  if($Dependencies.ProcessMetadataApi-isnot[Wb08.P2Recorder.IProcessMetadataApi]-or$Dependencies.WindowApi-isnot[Wb08.P2Recorder.IWindowMetadataApi]-or$Dependencies.ContainsKey('ReadMetadata')){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}
  $metadataReader=[Wb08.P2Recorder.ProcessMetadataReader]::new($Dependencies.ProcessMetadataApi)
 }elseif(!$Dependencies.ContainsKey('ReadMetadata')){throw 'P2_PROVIDER_DEPENDENCIES_INCOMPLETE'}
 elseif($Dependencies.ReadMetadata-isnot[scriptblock]){throw 'P2_PROVIDER_DEPENDENCIES_INVALID'}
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
 $context=@{dependencies=$deps;install=$install;account=$account;session=$session;maxCallMs=$maxCall;pins=[Collections.Generic.List[object]]::new();recoveryPins=[Collections.Generic.List[object]]::new();snapshots=[Collections.Generic.List[object]]::new();Projection=$projection;TypeOf=$projection.TypeOf;Annotate=$projection.Annotate;Lookup=$projection.Lookup;ProcessMetadataReader=$metadataReader;WindowApi=$deps.WindowApi;ExitStore=@{};ClearStore=[hashtable].GetMethod('Clear')}
 # Closures may outlive a local runspace-loader scope. Capture helpers explicitly,
 # rather than resolving their names from GetNewClosure's dynamic module.
 foreach($pair in @(@('FindException','Get-P2ProviderException'),@('AddRecovery','Add-P2ProviderRecovery'),@('ReadProperty','Read-P2RecorderProperty'),@('GetRole','Get-P2ProviderRole'),@('GetError','Get-P2RecorderError'),@('ReadMetadata','Read-P2ProviderMetadata'),@('ReadExit','Read-P2ProviderExit'),@('ReleasePin','Release-P2ProviderPin'),@('ReadRemaining','Read-P2ProviderRemaining'))){$context[$pair[0]]=(Get-Command $pair[1] -CommandType Function).ScriptBlock}
 $context.AcquirePin=${function:New-P2ProviderPin}
 $context.ReleaseTemporaryPin=${function:Release-P2ProviderTemporaryPin}
 $context.ReadRetainedMetadata=${function:Read-P2RetainedMetadata}
 $provider=@{
  Clock={& $context.dependencies.Clock}.GetNewClosure();UtcNow={& $context.dependencies.UtcNow}.GetNewClosure()
  Probe={
   $ErrorActionPreference='Stop'
   $pin=& $context.AcquirePin $context $context.dependencies.CurrentPid
   & $context.ReleaseTemporaryPin $context $pin
   [pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}
  }.GetNewClosure()
  Snapshot={
   $ErrorActionPreference='Stop'
   try{$frame=[Wb08.P2Recorder.SnapshotReader]::Read($context.dependencies.SnapshotApi)}catch{& $context.AddRecovery $context $_;throw}
   [pscustomobject]@{complete=$frame.Complete;rows=@(foreach($row in $frame.Rows){@{pid=$row.Pid;parentPid=$row.ParentPid;name=$row.Name}});error=$null;errors=@()}
  }.GetNewClosure()
  Pin={param($row)& $context.AcquirePin $context $row.pid}.GetNewClosure()
  Metadata={param($pin,$row)& $context.ReadMetadata $context $pin $row $context.warmupBudget}.GetNewClosure()
  MetadataFailureLookup={param($record)& $context.Lookup $record $context.Projection.Store}.GetNewClosure()
  Exit={param($pin)& $context.ReadExit $context $pin}.GetNewClosure()
  ExitFailureLookup={param($record)& $context.Lookup $record $context.ExitStore}.GetNewClosure()
  Release={param($pin)& $context.ReleasePin $context $pin}.GetNewClosure()
  Detach={param($pin)$context.pins.Remove($pin)}.GetNewClosure()
  Remaining={& $context.ReadRemaining $context}.GetNewClosure()
 }
 if($null-ne$metadataReader) {
  $context.metadataWarmupUsed=$false
  $context.config=@{install=$install;account=$account;session=$session;maxCallMs=$maxCall;pollMs=20;maxGapMs=100;maxCaptureMs=1500;maxFrames=1;maxPins=1;maxRecords=4}
  $context.NewState=${function:New-P2RecorderState}
  $context.ReadFrame=${function:Read-P2RecorderFrame}
  $context.UpdateExits=${function:Update-P2RecorderExits}
  $warmup=${function:Invoke-P2NativeMetadataWarmup};$readClock=${function:Read-P2MetadataWarmupClock}
  $warmProvider=@{Clock=$provider.Clock;UtcNow=$provider.UtcNow;Metadata=$provider.Metadata;Exit=$provider.Exit;ExitFailureLookup=$provider.ExitFailureLookup}
  $provider.MetadataWarmup={& $warmup $context $readClock $warmProvider}.GetNewClosure()
 }
 return $provider
}
