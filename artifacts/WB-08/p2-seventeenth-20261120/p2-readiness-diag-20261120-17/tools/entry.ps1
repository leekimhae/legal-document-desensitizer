# Callable future bridge only; loading never launches, queries, samples, or writes.
function Close-P2RecorderEntryReceipt($Resource) {
 if($null-ne$Resource.receipt-and$null-ne$Resource.receipt.reply-and!$Resource.receipt.closed) {
  $Resource.receipt.reply.done.Dispose();$Resource.receipt.closed=$true
 }
}
function Complete-P2RecorderEntryAccepted($Runner,$Resource) {
 $ErrorActionPreference='Stop';$Resource.phase='ACCEPTED'
 try {
  if($null-ne$Resource.afterAccepted){$null=& $Resource.afterAccepted $Resource.pin}
  $null=$Runner.callerRecovery.Remove($Resource);Close-P2RecorderEntryReceipt $Resource;return $true
 } catch {$Resource.failure=Get-P2RecorderError $_ 'CALLER_DETACH_UNVERIFIED' 'CALLER_DETACH';return $false}
}
function Invoke-P2RecorderEntryRelease($Runner,$Resource) {
 $ErrorActionPreference='Stop'
 try {
  $ok=& $Resource.release $Resource.pin
  if($ok-isnot[bool]-or!$ok){throw 'P2_ENTRY_CALLER_RELEASE_UNVERIFIED'}
  $null=$Runner.callerRecovery.Remove($Resource);Close-P2RecorderEntryReceipt $Resource;return $true
 } catch {$Resource.failure=Get-P2RecorderError $_ 'CALLER_RELEASE_UNVERIFIED' 'CALLER_RELEASE';return $false}
}
function Get-P2RecorderEntryCleanupStatus($Runner) {
 $errors=@($Runner.callerRecovery|ForEach-Object{$_.failure}|Where-Object{$null-ne$_})
 ([pscustomobject]@{verified=($Runner.callerRecovery.Count-eq0);remainingCount=$Runner.callerRecovery.Count;errors=$errors}|ConvertTo-Json -Depth 12|ConvertFrom-Json)
}
function Retry-P2RecorderEntryCleanup($Runner) {
 if(!$Runner.entryGate.Wait(0)){throw 'P2_ENTRY_CONCURRENT_INVOCATION'}
 try {Retry-P2RecorderEntryCleanupCore $Runner} finally {$null=$Runner.entryGate.Release()}
}
function Retry-P2RecorderEntryCleanupCore($Runner) {
 $ErrorActionPreference='Stop'
 foreach($resource in @($Runner.callerRecovery.ToArray())) {
  if($resource.phase-ceq'SUBMITTED') {
   try {
    # Only this command's projected reply can establish ownership after lost ack.
    if($null-eq$resource.receipt.reply-or!$resource.receipt.submitted){$resource.phase='OWNED'}
    elseif(!$resource.receipt.reply.completed){throw 'P2_ENTRY_HANDOFF_UNACKNOWLEDGED'}
    else {
    $report=$resource.receipt.reply.result
    if($report.lastHandoffAccepted-isnot[bool]){throw 'P2_ENTRY_HANDOFF_UNACKNOWLEDGED'}
    if($report.lastHandoffAccepted){$null=Complete-P2RecorderEntryAccepted $Runner $resource;continue}
    $resource.phase='OWNED'
    }
   } catch {$resource.failure=Get-P2RecorderError $_ 'HANDOFF_UNACKNOWLEDGED' 'HANDOFF';continue}
  }
  if($resource.phase-ceq'ACCEPTED'){$null=Complete-P2RecorderEntryAccepted $Runner $resource;continue}
  if($resource.phase-ceq'OWNED'){$null=Invoke-P2RecorderEntryRelease $Runner $resource}
 }
 Get-P2RecorderEntryCleanupStatus $Runner
}
function Invoke-P2RecorderEntryBridge($Runner,[scriptblock]$LaunchAndPin,[scriptblock]$ReleaseCaller,[scriptblock]$AfterAccepted=$null,[scriptblock]$MetadataFailureLookup=$null) {
 if(!$Runner.entryGate.Wait(0)){throw 'P2_ENTRY_CONCURRENT_INVOCATION'}
 try {Invoke-P2RecorderEntryBridgeCore $Runner $LaunchAndPin $ReleaseCaller $AfterAccepted $MetadataFailureLookup} finally {$null=$Runner.entryGate.Release()}
}
function Invoke-P2RecorderEntryBridgeCore($Runner,[scriptblock]$LaunchAndPin,[scriptblock]$ReleaseCaller,[scriptblock]$AfterAccepted=$null,[scriptblock]$MetadataFailureLookup=$null) {
 $ErrorActionPreference='Stop'
 if($null-eq$LaunchAndPin-or$null-eq$ReleaseCaller){throw 'P2_ENTRY_CALLBACKS_REQUIRED'}
 $report=Get-P2RecorderRunnerReport $Runner
 $result=[ordered]@{scope='LOCAL_REFERENCE_ONLY';launchInvoked=$false;callerReleaseVerified=$null;failure=$null;report=$report;entryCleanup=(Get-P2RecorderEntryCleanupStatus $Runner)}
 if($report.status-cne'READY'-or$report.stopped){return [pscustomobject]$result}
 $grant=Request-P2RecorderRunnerPermit $Runner $report.generation;$result.report=$grant.report
 if(!$grant.permit-or$grant.report.status-cne'CAPTURING'){return [pscustomobject]$result}
 $handoff=$null;$pin=$null;$resource=$null
 try {
  $result.launchInvoked=$true
  $handoff=& $LaunchAndPin $grant.permit
  $pin=Read-P2RecorderProperty $handoff 'pin'
  if($null-eq$pin){throw 'P2_ENTRY_CALLER_PIN_REQUIRED'}
  $resource=@{pin=$pin;release=$ReleaseCaller;afterAccepted=$AfterAccepted;phase='OWNED';failure=$null;receipt=@{}}
  $Runner.callerRecovery.Add($resource)
  $launcher=Read-P2RecorderProperty $handoff 'launcher'
  $resource.phase='SUBMITTED'
  $report=Set-P2RecorderRunnerLauncher $Runner $grant.permit $launcher $pin $resource.receipt
  $result.report=$report
  # BLOCKED after an accepted transfer still belongs to the worker.
  if($report.lastHandoffAccepted-isnot[bool]){throw 'P2_ENTRY_HANDOFF_UNACKNOWLEDGED'}
  if($report.lastHandoffAccepted) {
   $detached=Complete-P2RecorderEntryAccepted $Runner $resource
   if(!$detached){$result.failure=$resource.failure}
   $resource=$null
  } else {
   $resource.phase='OWNED';$result.callerReleaseVerified=Invoke-P2RecorderEntryRelease $Runner $resource
   if(!$result.callerReleaseVerified){$result.failure=$resource.failure}
   $resource=$null
  }
 } catch {
  $record=$_;$source=$null;if($null-ne$MetadataFailureLookup){try{$source=& $MetadataFailureLookup $record}catch{}}
  $result.failure=Get-P2RecorderError $record 'ENTRY_UNPROVEN' 'ENTRY' $null $null $source
  if($null-ne$resource-and$resource.phase-ceq'OWNED'){$result.callerReleaseVerified=Invoke-P2RecorderEntryRelease $Runner $resource}
  # A submitted but unacknowledged handoff remains private for FIFO ack recovery.
  elseif($null-ne$resource){$resource.failure=Get-P2RecorderError $record 'HANDOFF_UNACKNOWLEDGED' 'HANDOFF';$result.callerReleaseVerified=$false}
 }
 $result.entryCleanup=Get-P2RecorderEntryCleanupStatus $Runner
 return [pscustomobject]$result
}
function Invoke-P2RecorderOriginalEntry([string]$Install,[scriptblock]$AcquireCaller) {
 $ErrorActionPreference='Stop'
 if(!$Install-or![IO.Path]::IsPathRooted($Install)-or$null-eq$AcquireCaller){throw 'P2_ENTRY_ACQUIRE_CALLBACK_REQUIRED'}
 # This future-only callable retains the original launch identity and parameters.
 $process=Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -WorkingDirectory $Install -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden -PassThru
 try {& $AcquireCaller $process} finally {$process.Dispose()}
}
function ConvertTo-P2RecorderLegacyAnchor($Report,$Config,[string]$Binding) {
 $ErrorActionPreference='Stop'
 if(!$Binding-or$Report.status-cne'CAPTURED'-or$null-eq$Report.guiCandidate-or$Report.lastHandoffAccepted-ne$true){throw 'P2_ENTRY_ANCHOR_UNPROVEN'}
 $gui=$Report.guiCandidate;$cmd=@($Report.nodes|Where-Object{$_.role-ceq'CMD'})
 if($cmd.Count-ne1-or$gui.role-cne'GUI'-or$gui.handle-le0-or$gui.visible-ne$true){throw 'P2_ENTRY_ANCHOR_UNPROVEN'}
 $expected=Join-Path $Config.install 'runtime\electron\electron.exe'
 if($gui.exe-isnot[string]-or!$gui.exe.Equals($expected,[StringComparison]::OrdinalIgnoreCase)-or$gui.account-cne$Config.account-or$gui.session-cne$Config.session){throw 'P2_ENTRY_ANCHOR_CONTEXT_DIFFERS'}
 $anchor=[ordered]@{}
 foreach($key in @('mainPid','startedUtc','parentPid','account','session','exe','handle','role','argumentKind')){$anchor[$key]=$gui.$key}
 $anchor.entry=Join-Path $Config.install 'start-portable.cmd';$anchor.launcherPid=$cmd[0].mainPid
 $anchor.launcher=Join-Path $env:SystemRoot 'System32\cmd.exe';$anchor.parameters='/d /c start-portable.cmd'
 $anchor.run=$Binding;$anchor.expectedApplicationName='法律文书脱敏助手';$anchor.bindingStage='WINDOW';$anchor.lineage=@($Report.nodes)
 [pscustomobject]$anchor
}
function Invoke-P2RecorderLegacyAdapter($Runner,$Config,[string]$Binding,[scriptblock]$LaunchAndPin,[scriptblock]$ReleaseCaller,[scriptblock]$AfterAccepted=$null,[scriptblock]$MetadataFailureLookup=$null) {
 $ErrorActionPreference='Stop'
 if(!$Binding){throw 'P2_ENTRY_EXPLICIT_BINDING_REQUIRED'}
 $limit=[long]$Config.maxCaptureMs+[long]$Config.maxCallMs
 if($limit-le0-or$limit-gt40000-or$Config.pollMs-lt1-or$Config.pollMs-gt1000){throw 'P2_ENTRY_WAIT_CONFIG_INVALID'}
 $wait=[Diagnostics.Stopwatch]::StartNew()
 $result=Invoke-P2RecorderEntryBridge $Runner $LaunchAndPin $ReleaseCaller $AfterAccepted $MetadataFailureLookup
 $result|Add-Member NoteProperty anchor $null
 if($result.failure-or!$result.report.lastHandoffAccepted){return $result}
 while($result.report.status-ceq'CAPTURING') {
  if($wait.ElapsedMilliseconds-ge$limit){$result.failure=Get-P2RecorderError $null 'LEGACY_WAIT_DEADLINE' 'WAIT';return $result}
  Start-Sleep -Milliseconds ([int][Math]::Min($Config.pollMs,[Math]::Max(1,$limit-$wait.ElapsedMilliseconds)))
  $result.report=Get-P2RecorderRunnerReport $Runner
 }
 if($wait.ElapsedMilliseconds-ge$limit){$result.failure=Get-P2RecorderError $null 'LEGACY_WAIT_DEADLINE' 'WAIT';return $result}
 if($result.report.status-ceq'CAPTURED') {
  try {$result.anchor=ConvertTo-P2RecorderLegacyAnchor $result.report $Config $Binding}
  catch {$result.failure=Get-P2RecorderError $_ 'LEGACY_ANCHOR_UNPROVEN' 'ANCHOR'}
 }
 return $result
}
