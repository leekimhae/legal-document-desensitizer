# Loading defines functions only. The explicit Start call creates the sole owner.
function New-P2RecorderRunnerReply {
 [hashtable]::Synchronized(@{done=[Threading.ManualResetEvent]::new($false);result=$null;completed=$false})
}
function Get-P2RecorderRunnerWaitMs($State) {
 $pollMs=[int]$State.config.pollMs
 if($State.status-ceq'CAPTURING'-and$null-ne$State.lastFrame-and$null-ne$State.lastClock){
  return [int][Math]::Max(0L,($pollMs-($State.lastClock-$State.lastFrame)))
 }
 return $pollMs
}
function Invoke-P2RecorderRunnerPendingTick($State,$Provider) {
 if($State.stopped-or$State.status-cne'CAPTURING'){return}
 if($null-ne$State.launcher){Invoke-P2RecorderTick $State $Provider;return}
 try {
  Read-P2RecorderFrame $State $Provider
  Update-P2RecorderExits $State $Provider
  Assert-P2RecorderBudget $State (Read-P2RecorderClock $State $Provider)
 } catch {Set-P2RecorderFailure $State 'CAPTURE_UNPROVEN' $State.stage $_ $State.activePid}
}
function Update-P2RecorderRunnerReady($State,$Provider) {
 if($State.stopped-or$State.status-cne'READY'){return}
 try {
  Read-P2RecorderFrame $State $Provider -Baseline
  $State.readyMs=Read-P2RecorderClock $State $Provider
 } catch {Set-P2RecorderFailure $State 'READINESS_UNPROVEN' $State.stage $_ $State.activePid}
}
function Set-P2RecorderRunnerOwnedLauncher($State,$Provider,[string]$Permit,$Launcher,$Pin) {
 $State.lastHandoffAccepted=$false
 if($State.stopped-or$State.status-cne'CAPTURING'){return}
 try {
  if(!$Permit-or$Permit-cne$State.permit-or$null-ne$State.launcher){throw 'P2_RUNNER_HANDOFF_REJECTED'}
  Assert-P2RecorderBudget $State (Read-P2RecorderClock $State $Provider)
  $candidate=ConvertTo-P2RecorderNode $State $Launcher $Pin $null
  if($candidate.role-cne'CMD'){throw 'P2_RUNNER_HANDOFF_REJECTED'}
  $key=[string]$candidate.mainPid
  $previousExit=$null
  if($State.pins.ContainsKey($key)) {
   $old=$State.pins[$key];if($null-eq$old.node-or$old.released){throw 'P2_RUNNER_DUPLICATE_UNPROVEN'}
   foreach($field in @('mainPid','startedUtc','parentPid','account','session','exe','role','argumentKind')) {
    if($candidate.$field-cne$old.node.$field){throw 'P2_RUNNER_DUPLICATE_IDENTITY_DIFFERS'}
   }
   # Release the independently acquired duplicate before accepting caller ownership.
   $beforeErrors=$State.cleanup.errors.Count
   $ok=Invoke-P2RecorderCleanupCall $State $Provider 'Release' @($old.pin)
   if($ok-isnot[bool]-or!$ok){throw 'P2_RUNNER_DUPLICATE_RELEASE_UNVERIFIED'}
   $old.released=$true;$old.node.pinRetained=$false
   if($State.cleanup.errors.Count-ne$beforeErrors){throw 'P2_RUNNER_DUPLICATE_RELEASE_UNVERIFIED'}
   if($old.node.exitSource-cne'NOT_CHECKED'){$previousExit=$old.node}
   $null=$State.nodes.Remove($old.node);$State.pins.Remove($key)
  }
  # Ack is supplied exclusively by the recorder after its ownership transfer point.
  Set-P2RecorderLauncher $State $Permit $Launcher $Pin
  if($null-ne$previousExit-and$null-ne$State.launcher){
   # The two pins were bound to the same PID and birth time.
   $State.launcher.exited=$previousExit.exited
   $State.launcher.exitUtc=$previousExit.exitUtc
   $State.launcher.exitCheckedUtc=$previousExit.exitCheckedUtc
   $State.launcher.exitSource=$previousExit.exitSource
  }
 } catch {Set-P2RecorderFailure $State 'LAUNCHER_REJECTED' 'HANDOFF' $_}
}
function Close-P2RecorderRunnerAdmission($Queue,$Shared,$Terminal) {
 [Threading.Monitor]::Enter($Shared)
 try {
  $Shared.Terminal=($Terminal|ConvertTo-Json -Depth 20|ConvertFrom-Json);$Shared.Ended=$true
  $pending=$null
  while($Queue.TryDequeue([ref]$pending)) {
   $report=($Shared.Terminal|ConvertTo-Json -Depth 20|ConvertFrom-Json)
   if($pending.kind-ceq'HANDOFF'-or$pending.kind-ceq'PERMIT') {
    $report.lastHandoffAccepted=$false
    $report.failure=Get-P2RecorderError $null 'RUNNER_STOPPED' 'COMMAND'
    $report.status='BLOCKED'
   }
   if($pending.kind-ceq'PERMIT'){$pending.reply.result=[pscustomobject]@{permit=$null;report=$report}}
   else {$pending.reply.result=$report}
   # A queued caller pin was never adopted. Give its own false ownership ack.
   $pending.reply.completed=$true;$null=$pending.reply.done.Set();$pending=$null
  }
 } finally {[Threading.Monitor]::Exit($Shared)}
}
function Invoke-P2RecorderRunnerWorker($Config,$Queue,$Wake,$Startup,$Shared,[string]$SetupScript,[string]$FactoryText,[string]$ModuleRoot) {
 $ErrorActionPreference='Stop'
 foreach($file in @('recorder.ps1')) {
  $parseErrors=$null;$tokens=$null;$source=[IO.File]::ReadAllText((Join-Path $ModuleRoot $file),[Text.UTF8Encoding]::new($false,$true))
  $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$parseErrors)
  if($parseErrors.Count){throw 'P2_RUNNER_MODULE_PARSE'}
  foreach($function in $ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($function.Extent.Text))}
 }
 $state=$null;$provider=$null;$finish=$false;$startupStage='STARTUP'
 try {
  $state=New-P2RecorderState $Config
  if($SetupScript){. ([scriptblock]::Create($SetupScript))}
  $Shared.ProviderAttempted=$true
  if($FactoryText){$provider=& ([scriptblock]::Create($FactoryText)) $Config}
  else {
   $parseErrors=$null;$tokens=$null;$source=[IO.File]::ReadAllText((Join-Path $ModuleRoot 'provider.ps1'),[Text.UTF8Encoding]::new($false,$true))
   $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$parseErrors)
   if($parseErrors.Count){throw 'P2_RUNNER_MODULE_PARSE'}
   foreach($function in $ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($function.Extent.Text))}
   $provider=New-P2NativeProvider -Config $Config -ModuleRoot $ModuleRoot
  }
  if($provider-isnot[Collections.IDictionary]){throw 'P2_RUNNER_PROVIDER_INVALID'}
  if($provider.Contains('MetadataWarmup')){
   $startupStage='METADATA_WARMUP'
   $warmup=$provider['MetadataWarmup']
   if($warmup-isnot[scriptblock]){throw 'P2_RUNNER_WARMUP_CONTRACT'}
   $ready=& $warmup
   if(!(Test-P2RecorderTrue $ready)){throw 'P2_RUNNER_WARMUP_UNPROVEN'}
   $startupStage='STARTUP'
  }
  Initialize-P2Recorder $state $provider
 } catch {
  if($null-ne$state){Set-P2RecorderFailure $state 'RUNNER_STARTUP_UNPROVEN' $startupStage $_}
 }
 if($null-eq$state) {
  # No recorder/provider was acquired, so there are no worker resources to recover.
  $Startup.result=[pscustomobject]@{schemaVersion=1;scope='LOCAL_REFERENCE_ONLY';status='BLOCKED';generation=$null;failure=(Get-P2RecorderError $null 'RUNNER_CONFIG_INVALID' 'STARTUP');lastHandoffAccepted=$false;stopped=$true;cleanup=[pscustomobject]@{verified=$true;checked=$true;remaining=@();errors=@()};nextStageAllowed=$false}
  $Shared.Terminal=$Startup.result;$Shared.Ended=$true;$null=$Startup.done.Set();return
 }
 $Startup.result=Get-P2RecorderReport $state;$null=$Startup.done.Set()
 while(!$finish) {
  $command=$null
  if($Queue.TryDequeue([ref]$command)) {
   try {
    switch -CaseSensitive ($command.kind) {
     'REPORT' {$command.reply.result=Get-P2RecorderReport $state}
     'PERMIT' {
      Update-P2RecorderRunnerReady $state $provider
      $permit=Request-P2RecorderPermit $state $provider $command.payload.generation
      $command.reply.result=[pscustomobject]@{permit=$permit;report=(Get-P2RecorderReport $state)}
     }
     'HANDOFF' {
      Set-P2RecorderRunnerOwnedLauncher $state $provider $command.payload.permit $command.payload.launcher $command.payload.pin
      $command.reply.result=Get-P2RecorderReport $state
     }
     'STOP' {
      if($null-ne$provider){Stop-P2Recorder $state $provider}
      else {$state.stopped=$true;Set-P2RecorderFailure $state 'CLEANUP_UNVERIFIED' 'CLEANUP'}
      $command.reply.result=Get-P2RecorderReport $state
      if($state.cleanup.verified){Close-P2RecorderRunnerAdmission $Queue $Shared $command.reply.result;$finish=$true}
     }
     default {throw 'P2_RUNNER_COMMAND_INVALID'}
    }
   } catch {
    Set-P2RecorderFailure $state 'RUNNER_COMMAND_UNPROVEN' 'COMMAND' $_
    $command.reply.result=Get-P2RecorderReport $state
   } finally {
    $command.reply.result=($command.reply.result|ConvertTo-Json -Depth 20|ConvertFrom-Json)
    $command.reply.completed=$true;$null=$command.reply.done.Set()
   }
  }
  if($finish){break}
  # Only this runspace accesses state, provider, pins, and recovery registries.
  Update-P2RecorderRunnerReady $state $provider
  Invoke-P2RecorderRunnerPendingTick $state $provider
  $null=$Wake.WaitOne((Get-P2RecorderRunnerWaitMs $state))
 }
}
function Start-P2RecorderRunner($Config,[scriptblock]$ProviderFactory=$null,[string]$SetupScript='',[string]$ModuleRoot=(Join-Path (Get-Location) 'tools\wb08\p2-recorder')) {
 $ErrorActionPreference='Stop'
 $copy=@{};foreach($key in $Config.Keys){$copy[$key]=$Config[$key]}
 $queue=[Collections.Concurrent.ConcurrentQueue[object]]::new();$wake=[Threading.AutoResetEvent]::new($false)
 $startup=New-P2RecorderRunnerReply;$shared=[hashtable]::Synchronized(@{Ended=$false;Terminal=$null;ProviderAttempted=$false})
 $runspace=[RunspaceFactory]::CreateRunspace();$runspace.ApartmentState='STA';$runspace.ThreadOptions='ReuseThread';$runspace.Open()
 $pipeline=[PowerShell]::Create();$pipeline.Runspace=$runspace
 $worker={param($Root,$Config,$Queue,$Wake,$Startup,$Shared,$SetupScript,$FactoryText)
  $tokens=$null;$parseErrors=$null;$source=[IO.File]::ReadAllText((Join-Path $Root 'runner.ps1'),[Text.UTF8Encoding]::new($false,$true))
  $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$parseErrors)
  if($parseErrors.Count){throw 'P2_RUNNER_MODULE_PARSE'}
  foreach($function in $ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($function.Extent.Text))}
  Invoke-P2RecorderRunnerWorker $Config $Queue $Wake $Startup $Shared $SetupScript $FactoryText $Root
 }
 $factoryText=if($null-ne$ProviderFactory){$ProviderFactory.ToString()}else{''}
 $null=$pipeline.AddScript($worker.ToString()).AddArgument($ModuleRoot).AddArgument($copy).AddArgument($queue).AddArgument($wake).AddArgument($startup).AddArgument($shared).AddArgument($SetupScript).AddArgument($factoryText)
 $pending=$pipeline.BeginInvoke()
 $runner=[pscustomobject]@{queue=$queue;wake=$wake;shared=$shared;pipeline=$pipeline;runspace=$runspace;pending=$pending;disposed=$false;startupReport=$null;callerRecovery=[Collections.Generic.List[object]]::new();entryGate=[Threading.SemaphoreSlim]::new(1,1)}
 # No hard timeout or forced interruption can discard an acquired resource.
 while(!$startup.done.WaitOne(50)) {
  if($pending.IsCompleted){
   try {$null=$pipeline.EndInvoke($pending)}catch{}
   if(!$shared.ProviderAttempted){$pipeline.Dispose();$runspace.Dispose();$wake.Dispose();$startup.done.Dispose();$runner.entryGate.Dispose()}
   throw 'P2_RUNNER_STARTUP_UNACKNOWLEDGED'
  }
 }
 $runner.startupReport=$startup.result;$startup.done.Dispose();return $runner
}
function Invoke-P2RecorderRunnerCommand($Runner,[string]$Kind,$Payload=$null,$Receipt=$null) {
 $reply=$null
 [Threading.Monitor]::Enter($Runner.shared)
 try {
  if($Runner.disposed-or$Runner.shared.Ended){throw 'P2_RUNNER_STOPPED'}
  $reply=New-P2RecorderRunnerReply
  if($null-ne$Receipt){$Receipt.reply=$reply;$Receipt.submitted=$false;$Receipt.closed=$false}
  $Runner.queue.Enqueue([pscustomobject]@{kind=$Kind;payload=$Payload;reply=$reply})
  # Durable admission precedes signaling, under the same terminal-close monitor.
  if($null-ne$Receipt){$Receipt.submitted=$true}
  $null=$Runner.wake.Set()
 } finally {[Threading.Monitor]::Exit($Runner.shared)}
 while(!$reply.done.WaitOne(50)) {
  if($Runner.pending.IsCompleted){throw 'P2_RUNNER_COMMAND_UNACKNOWLEDGED'}
 }
 $value=$reply.result;if($null-eq$Receipt){$reply.done.Dispose()};return ,$value
}
function Get-P2RecorderRunnerReport($Runner) {
 if($Runner.disposed-or$Runner.shared.Ended){return ($Runner.shared.Terminal|ConvertTo-Json -Depth 20|ConvertFrom-Json)}
 Invoke-P2RecorderRunnerCommand $Runner 'REPORT'
}
function Request-P2RecorderRunnerPermit($Runner,[string]$Generation) {
 Invoke-P2RecorderRunnerCommand $Runner 'PERMIT' @{generation=$Generation}
}
function Set-P2RecorderRunnerLauncher($Runner,[string]$Permit,$Launcher,$Pin,$Receipt=$null) {
 Invoke-P2RecorderRunnerCommand $Runner 'HANDOFF' @{permit=$Permit;launcher=$Launcher;pin=$Pin} $Receipt
}
function Stop-P2RecorderRunner($Runner) {
 if($Runner.disposed){return ($Runner.shared.Terminal|ConvertTo-Json -Depth 20|ConvertFrom-Json)}
 $report=if($Runner.shared.Ended){$Runner.shared.Terminal}else{Invoke-P2RecorderRunnerCommand $Runner 'STOP'}
 if($report.cleanup.verified) {
  # Only verified normal cleanup permits ending/disposal. Failed Stop keeps ownership.
  [Threading.Monitor]::Enter($Runner.shared)
  try {
   if(!$Runner.disposed) {
    $null=$Runner.pipeline.EndInvoke($Runner.pending)
    $Runner.pipeline.Dispose();$Runner.runspace.Dispose();$Runner.wake.Dispose();$Runner.disposed=$true
   }
  } finally {[Threading.Monitor]::Exit($Runner.shared)}
 }
 return ($report|ConvertTo-Json -Depth 20|ConvertFrom-Json)
}
