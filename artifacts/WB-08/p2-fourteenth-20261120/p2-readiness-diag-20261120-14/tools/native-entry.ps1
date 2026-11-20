# Definitions only. Actual entry use requires an explicitly supplied future binding.
function Find-P2NativeEntryResource($Context,$Pin) {
 foreach($resource in $Context.pins){if([object]::ReferenceEquals($resource.pin,$Pin)){return $resource}}
 return $null
}
function Release-P2NativeEntryResource($Context,$Resource) {
 $ErrorActionPreference='Stop'
 if($Resource.phase-ceq'ACCEPTED'){throw 'P2_NATIVE_ENTRY_WORKER_OWNS_PIN'}
 $Resource.phase='OWNED'
 try {
  $ok=& $Context.provider.Release $Resource.pin
  if($ok-isnot[bool]-or!$ok){throw 'P2_NATIVE_ENTRY_RELEASE_UNVERIFIED'}
  $null=$Context.pins.Remove($Resource);$Context.released.Add($Resource.pin);return $true
 } catch {$Resource.failure=& $Context.error $_ 'CALLER_PIN_UNRELEASED' 'CALLER_RELEASE';return $false}
}
function Detach-P2NativeEntryResource($Context,$Resource) {
 $ErrorActionPreference='Stop'
 # Transfer is irrevocable before any fallible bookkeeping operation.
 $Resource.phase='ACCEPTED'
 try {
  if($Context.provider.Contains('Detach')) {
   if($Context.provider.Detach-isnot[scriptblock]){throw 'P2_NATIVE_ENTRY_DETACH_UNVERIFIED'}
   $ok=& $Context.provider.Detach $Resource.pin
   if($ok-isnot[bool]-or!$ok){throw 'P2_NATIVE_ENTRY_DETACH_UNVERIFIED'}
  }
  $null=$Context.pins.Remove($Resource);$Context.accepted.Add($Resource.pin);return $true
 } catch {$Resource.failure=& $Context.error $_ 'CALLER_DETACH_UNVERIFIED' 'CALLER_DETACH';throw}
}
function Close-P2NativeEntryWrapper($Context,$Resource) {
 $ErrorActionPreference='Stop'
 try {$Resource.process.Dispose();$null=$Context.wrappers.Remove($Resource);return $true}
 catch {$Resource.failure=& $Context.error $_ 'CALLER_WRAPPER_UNRELEASED' 'CALLER_DISPOSE';return $false}
}
function Get-P2NativeEntryCallerCleanup($Context) {
 $ErrorActionPreference='Stop';$errors=[Collections.Generic.List[object]]::new()
 foreach($resource in @($Context.pins.ToArray())) {
  if($resource.phase-ceq'ACCEPTED') {
   try {$null=& $Context.detach $Context $resource}catch{$errors.Add($resource.failure)}
  } elseif($resource.phase-ceq'OWNED') {
   if(!(& $Context.release $Context $resource)){$errors.Add($resource.failure)}
  } else {$errors.Add((& $Context.error $null 'CALLER_HANDOFF_UNACKNOWLEDGED' 'CALLER_CLEANUP'))}
 }
 foreach($resource in @($Context.wrappers.ToArray())){if(!(& $Context.close $Context $resource)){$errors.Add($resource.failure)}}
 $last=[ordered]@{complete=$false;remaining=$null;error=$null;errors=@()}
 try {
  $raw=& $Context.provider.Remaining
  $complete=& $Context.read $raw 'complete';$remaining=& $Context.read $raw 'remaining';$providerErrors=& $Context.read $raw 'errors';$errorValue=& $Context.read $raw 'error'
  if($complete-isnot[bool]-or!$complete-or$remaining-isnot[array]-or$providerErrors-isnot[array]-or$providerErrors.Count-or$null-ne$errorValue){throw 'P2_NATIVE_ENTRY_REMAINING_UNVERIFIED'}
  if(@($remaining|Where-Object{($_-isnot[int]-and$_-isnot[long])-or$_-le0}).Count){throw 'P2_NATIVE_ENTRY_REMAINING_UNVERIFIED'}
  $last.complete=$true;$last.remaining=@($remaining)
  if($remaining.Count){throw 'P2_NATIVE_ENTRY_PROVIDER_PIN_REMAINING'}
 } catch {$errors.Add((& $Context.error $_ 'CALLER_PROVIDER_REMAINING_UNVERIFIED' 'CALLER_REMAINING'))}
 $count=$Context.pins.Count+$Context.wrappers.Count
 [pscustomobject]@{verified=($count-eq0-and$last.complete-and$null-ne$last.remaining-and$last.remaining.Count-eq0-and$errors.Count-eq0);remainingCount=$count;errors=@($errors.ToArray());providerRemaining=[pscustomobject]$last}
}
function New-P2RecorderNativeEntryCallbacks($Config,$Provider=$null,[scriptblock]$StartEntry=$null,[string]$ModuleRoot=(Join-Path (Get-Location) 'tools\wb08\p2-recorder')) {
 $ErrorActionPreference='Stop'
 $install=Read-P2RecorderProperty $Config 'install'
 if($install-isnot[string]-or!$install-or![IO.Path]::IsPathRooted($install)){throw 'P2_NATIVE_ENTRY_INSTALL_REQUIRED'}
 $ownsProvider=$null-eq$Provider
 if($ownsProvider){$Provider=New-P2NativeProvider $Config $null -ModuleRoot $ModuleRoot}
 if($Provider-isnot[Collections.IDictionary]){throw 'P2_NATIVE_ENTRY_PROVIDER_REQUIRED'}
 foreach($name in @('Pin','Metadata','Release','Remaining')){if($Provider[$name]-isnot[scriptblock]){throw 'P2_NATIVE_ENTRY_PROVIDER_REQUIRED'}}
 if($ownsProvider-and$Provider.Contains('MetadataWarmup')){
  $warmup=$Provider['MetadataWarmup']
  if($warmup-isnot[scriptblock]){throw 'P2_NATIVE_ENTRY_WARMUP_CONTRACT'}
  try{
   $ready=& $warmup
   if(!(Test-P2RecorderTrue $ready)){throw 'P2_NATIVE_ENTRY_WARMUP_UNPROVEN'}
  }catch{
   $failure=$_
   # Give the provider's normal recovery path a chance to release temporary resources.
   try{$null=& $Provider['Remaining']}catch{}
   throw $failure
  }
 }
 if($null-eq$StartEntry) {
  $StartEntry={param($directory)
   Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -WorkingDirectory $directory -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden -PassThru
  }
 }
 $lookup=$null;if([object].GetMethod('GetType').Invoke($Provider,@())-eq[hashtable]){$candidate=[hashtable].GetProperty('Item').GetValue($Provider,@('MetadataFailureLookup'));if($candidate-is[scriptblock]){$lookup=$candidate}}
 $context=@{install=$install;provider=$Provider;start=$StartEntry;started=$false;pins=[Collections.Generic.List[object]]::new();wrappers=[Collections.Generic.List[object]]::new();released=[Collections.Generic.List[object]]::new();accepted=[Collections.Generic.List[object]]::new();find=${function:Find-P2NativeEntryResource};release=${function:Release-P2NativeEntryResource};detach=${function:Detach-P2NativeEntryResource};close=${function:Close-P2NativeEntryWrapper};cleanup=${function:Get-P2NativeEntryCallerCleanup};read=${function:Read-P2RecorderProperty};error=${function:Get-P2RecorderError}}
 @{
  LaunchAndPin={param($permit)
   $ErrorActionPreference='Stop'
   if($permit-isnot[string]-or!$permit-or$context.started){throw 'P2_NATIVE_ENTRY_START_BUDGET'}
   $context.started=$true;$wrapper=$null;$resource=$null;$failure=$null;$handoff=$null
   try {
    $process=& $context.start $context.install
    if($null-eq$process){throw 'P2_NATIVE_ENTRY_PROCESS_REQUIRED'}
    $wrapper=@{process=$process;failure=$null};$context.wrappers.Add($wrapper)
    $id=& $context.read $process 'Id'
    if($id-isnot[int]-or$id-le0){throw 'P2_NATIVE_ENTRY_PROCESS_REQUIRED'}
    $pin=& $context.provider.Pin ([pscustomobject]@{pid=$id})
    if($null-eq$pin){throw 'P2_NATIVE_ENTRY_PIN_REQUIRED'}
    # Preserve caller ownership before metadata getters or cleanup can fail.
    $resource=@{pin=$pin;phase='OWNED';failure=$null};$context.pins.Add($resource)
    $launcher=& $context.provider.Metadata $pin $null
    if($null-eq$launcher){throw 'P2_NATIVE_ENTRY_METADATA_REQUIRED'}
    $handoff=[pscustomobject]@{launcher=$launcher;pin=$pin};$resource.phase='RETURNED'
   } catch {$failure=$_}
   finally {
    if($null-ne$wrapper-and!(& $context.close $context $wrapper)) {
     if($null-eq$failure){$failure=[InvalidOperationException]::new('P2_NATIVE_ENTRY_WRAPPER_UNRELEASED')}
    }
   }
   if($null-ne$failure) {
    if($null-ne$resource){$resource.phase='OWNED';$null=& $context.release $context $resource}
    throw $failure
   }
   return $handoff
  }.GetNewClosure()
  ReleaseCaller={param($pin)
   $ErrorActionPreference='Stop';$resource=& $context.find $context $pin
   if($null-eq$resource){if($context.released.Contains($pin)){return $true};throw 'P2_NATIVE_ENTRY_CALLER_PIN_UNKNOWN'}
   & $context.release $context $resource
  }.GetNewClosure()
  AfterAccepted={param($pin)
   $ErrorActionPreference='Stop';$resource=& $context.find $context $pin
   if($null-eq$resource){if($context.accepted.Contains($pin)){return $true};throw 'P2_NATIVE_ENTRY_CALLER_PIN_UNKNOWN'}
   & $context.detach $context $resource
  }.GetNewClosure()
  CleanupCaller={& $context.cleanup $context}.GetNewClosure()
  MetadataFailureLookup=$lookup
 }
}
function Invoke-P2RecorderLegacyEntry($Runner,$Config,[string]$Binding,$Callbacks=$null,[string]$ModuleRoot=(Join-Path (Get-Location) 'tools\wb08\p2-recorder')) {
 $ErrorActionPreference='Stop'
 if($Binding-cnotmatch'^p2-readiness-diag-\d{8}-\d{2}$'){throw 'P2_NATIVE_ENTRY_EXPLICIT_BINDING_REQUIRED'}
 # Syntax validation does not allocate a run or prove filesystem freshness.
 if($null-eq$Runner-or($Runner-isnot[Collections.IDictionary]-and$Runner-isnot[Management.Automation.PSCustomObject])){throw 'P2_NATIVE_ENTRY_RUNNER_REQUIRED'}
 if(($Runner-is[Collections.IDictionary]-and$Runner.Contains('nativeEntryCallbacks'))-or($Runner-isnot[Collections.IDictionary]-and$null-ne$Runner.PSObject.Properties['nativeEntryCallbacks'])){throw 'P2_NATIVE_ENTRY_ALREADY_INVOKED'}
 if($null-eq$Callbacks){$Callbacks=New-P2RecorderNativeEntryCallbacks $Config $null $null -ModuleRoot $ModuleRoot}
 if($Callbacks-isnot[Collections.IDictionary]){throw 'P2_NATIVE_ENTRY_CALLBACKS_REQUIRED'}
 foreach($name in @('LaunchAndPin','ReleaseCaller','AfterAccepted','CleanupCaller')){if($Callbacks[$name]-isnot[scriptblock]){throw 'P2_NATIVE_ENTRY_CALLBACKS_REQUIRED'}}
 # Keep recovery callbacks private and reachable even if adapter or acknowledgement fails.
 if($Runner-is[Collections.IDictionary]){$Runner.nativeEntryCallbacks=$Callbacks;$Runner.nativeEntryBinding=$Binding}
 else {
  $Runner.PSObject.Properties.Add([Management.Automation.PSNoteProperty]::new('nativeEntryCallbacks',$Callbacks))
  $Runner.PSObject.Properties.Add([Management.Automation.PSNoteProperty]::new('nativeEntryBinding',$Binding))
 }
 $lookup=$null;if([object].GetMethod('GetType').Invoke($Callbacks,@())-eq[hashtable]){$candidate=[hashtable].GetProperty('Item').GetValue($Callbacks,@('MetadataFailureLookup'));if($candidate-is[scriptblock]){$lookup=$candidate}}
 try {$result=Invoke-P2RecorderLegacyAdapter $Runner $Config $Binding $Callbacks.LaunchAndPin $Callbacks.ReleaseCaller $Callbacks.AfterAccepted $lookup}
 catch {$result=[pscustomobject]@{scope='LOCAL_REFERENCE_ONLY';launchInvoked=$null;callerReleaseVerified=$null;failure=(Get-P2RecorderError $_ 'LEGACY_ENTRY_UNPROVEN' 'LEGACY_ENTRY');report=$null;entryCleanup=$null;anchor=$null}}
 try {$entryCleanup=Retry-P2RecorderEntryCleanup $Runner}
 catch {$entryCleanup=[pscustomobject]@{verified=$false;remainingCount=$null;errors=@(Get-P2RecorderError $_ 'ENTRY_CLEANUP_UNVERIFIED' 'ENTRY_CLEANUP')}}
 $result.entryCleanup=$entryCleanup
 if($entryCleanup.verified-is[bool]-and$entryCleanup.verified) {
  try {$callerCleanup=& $Callbacks.CleanupCaller}
  catch {$callerCleanup=[pscustomobject]@{verified=$false;remainingCount=$null;errors=@(Get-P2RecorderError $_ 'CALLER_CLEANUP_UNVERIFIED' 'CALLER_CLEANUP');providerRemaining=$null}}
 } else {$callerCleanup=[pscustomobject]@{verified=$false;remainingCount=$null;errors=@(Get-P2RecorderError $null 'CALLER_HANDOFF_UNACKNOWLEDGED' 'CALLER_CLEANUP');providerRemaining=$null}}
 $result|Add-Member NoteProperty callerCleanup $callerCleanup -Force
 if($callerCleanup.verified-isnot[bool]-or!$callerCleanup.verified-or!$entryCleanup.verified) {
  if($null-eq$result.failure){$result.failure=Get-P2RecorderError $null 'CALLER_CLEANUP_UNVERIFIED' 'CALLER_CLEANUP'}
  $result.anchor=$null
 }
 return $result
}
