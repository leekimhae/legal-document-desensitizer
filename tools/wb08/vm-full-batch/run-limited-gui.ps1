[CmdletBinding(PositionalBinding=$false)]
param([string]$RunManifestPath,[string]$RunManifestSha256,[string]$LaunchManifestPath,[string]$LaunchManifestSha256)

# Fixed launch transport only. Dot sourcing defines functions and starts nothing.
# This script never reserves the model budget, modifies product files, or retries.
function Get-BusinessFixed {
  $name=[string][char]0x5c0f+[string][char]0x674e
  [pscustomobject]@{
    guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
    identity=('DESKTOP-NTBK127\'+$name);userProfile=('C:\Users\'+$name)
    task='WB08-VM-BUSINESS-GUI-SCHEDULER-R4-20261113';scope='r4-business-gui'
    runTask='WB08-VM-FULL-BATCH-R4-20261113'
    sourceCommit='5c1108ac230d6e3c8e6edec9a8ff2bd92559b485'
    candidateZipSha256='06fdc20782ea88567447defe24a88b605433cdf91bb997144ea13be0f96ae379'
    softwareManifestSha256='8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997'
    scanSha256='b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba'
    electron=(ConvertFrom-Json '"C:\\WB08\u72ec\u7acb\u9a8c\u6536-R4-20261113\\WB08\u7ec8\u6d4b-20261112\\\u8f6f\u4ef6\\\u6cd5\u5f8b\u6587\u4e66\u8131\u654f\u52a9\u624b-\u4fbf\u643a\u7248\\runtime\\electron\\electron.exe"')
    powershell='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
    driverNames=@('main.mjs','policy.mjs','flow.mjs','token-proof.ps1','package.json')
    helperPins=[ordered]@{
      'tools/portable/journey/ui-controls.mjs'='2b583a67d7d70d3878d5973adfe308b874470253eb4b88a7734ea4cb4b81b680'
      'tools/portable/journey/ui-ipc-observer.mjs'='7a46b4bf32987d44430cdf36f0a2ab4cbd6c0c3c469fbd2c23cb2e85b2f5a727'
      'tools/portable/journey/capture-page.mjs'='da321d2e48e162b9457a9e6c37bc15899bea06061b11f4c5ef90d1e1e0f5bc9b'
    }
  }
}
function Get-BusinessSha([byte[]]$Bytes) {
  $h=[Security.Cryptography.SHA256]::Create()
  try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
}
function Read-BusinessJson([byte[]]$Bytes,[string]$Digest) {
  if($Digest -cnotmatch '^[a-f0-9]{64}$' -or $Bytes.Length -gt 1048576 -or (Get-BusinessSha $Bytes) -cne $Digest){throw 'MANIFEST_SHA_OR_SIZE'}
  ConvertFrom-Json (([Text.UTF8Encoding]::new($false,$true)).GetString($Bytes).TrimStart([char]0xfeff)) -ErrorAction Stop
}
function New-BusinessPlan([byte[]]$RunBytes,[string]$RunManifestPath,[string]$RunManifestSha256,[byte[]]$LaunchBytes,[string]$LaunchManifestPath,[string]$LaunchManifestSha256,[string]$ScriptRoot) {
  $fixed=Get-BusinessFixed;$run=Read-BusinessJson $RunBytes $RunManifestSha256;$launch=Read-BusinessJson $LaunchBytes $LaunchManifestSha256
  if($run.schemaVersion -isnot [int] -or $run.schemaVersion -ne 1 -or $run.task -cne $fixed.runTask -or $run.runId -isnot [string] -or $run.runId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'){throw 'FIXED_R4_RUN_REQUIRED'}
  foreach($key in @('sourceCommit','candidateZipSha256','softwareManifestSha256','scanSha256')){if($run.$key -isnot [string] -or $run.$key -cne $fixed.$key){throw 'FIXED_R4_CANDIDATE_REQUIRED'}}
  if($run.attemptBudget -isnot [int] -or $run.attemptBudget -ne 1 -or $run.phase -cne 'import-parse-only'){throw 'SINGLE_IMPORT_PARSE_ATTEMPT_ONLY'}
  Assert-BusinessExactKeys $run.driverFiles $fixed.driverNames
  Assert-BusinessExactKeys $launch @('schemaVersion','task','runId','runManifestSha256','wrapperSha256','files')
  if($launch.schemaVersion -isnot [int] -or $launch.schemaVersion -ne 1 -or $launch.task -cne $fixed.task -or $launch.runId -cne $run.runId -or $launch.runManifestSha256 -cne $RunManifestSha256 -or $launch.wrapperSha256 -isnot [string] -or $launch.wrapperSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'SEPARATE_LAUNCH_BINDING_REQUIRED'}
  $expectedNames=@($fixed.driverNames|ForEach-Object{'tools/wb08/vm-full-batch/'+$_})+@($fixed.helperPins.Keys)
  Assert-BusinessExactKeys $launch.files $expectedNames
  foreach($name in $fixed.driverNames){
    $path='tools/wb08/vm-full-batch/'+$name
    if($run.driverFiles.$name -isnot [string] -or $run.driverFiles.$name -cnotmatch '^[a-f0-9]{64}$' -or $launch.files.$path -cne $run.driverFiles.$name){throw 'DRIVER_LAUNCH_PIN_MISMATCH'}
  }
  foreach($path in $fixed.helperPins.Keys){if($launch.files.$path -cne $fixed.helperPins[$path]){throw 'FIXED_HELPER_PIN_MISMATCH'}}
  $root=Join-Path (Join-Path $fixed.guestRoot 'tools\business-r4') $run.runId
  $expectedSource=Join-Path $root 'tools\wb08\vm-full-batch'
  $receiptPath=Join-Path (Join-Path $fixed.guestRoot 'results') ('host-budget-'+$run.runId+'.json')
  if($run.hostBudgetReceiptPath -isnot [string] -or -not ([IO.Path]::GetFullPath($run.hostBudgetReceiptPath)).Equals($receiptPath,[StringComparison]::OrdinalIgnoreCase) -or $run.hostBudgetReceiptSha256 -isnot [string] -or $run.hostBudgetReceiptSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'FIXED_HOST_RECEIPT_BINDING_REQUIRED'}
  foreach($path in @($RunManifestPath,$LaunchManifestPath,$ScriptRoot)){if(-not [IO.Path]::IsPathRooted($path)){throw 'ABSOLUTE_DEPLOYMENT_REQUIRED'}}
  $sourceRoot=[IO.Path]::GetFullPath($ScriptRoot).TrimEnd('\')
  if(-not $sourceRoot.Equals($expectedSource,[StringComparison]::OrdinalIgnoreCase) -or -not ([IO.Path]::GetFullPath($RunManifestPath)).Equals((Join-Path $root 'run-manifest.json'),[StringComparison]::OrdinalIgnoreCase) -or -not ([IO.Path]::GetFullPath($LaunchManifestPath)).Equals((Join-Path $root 'launch-manifest.json'),[StringComparison]::OrdinalIgnoreCase)){throw 'FIXED_BUSINESS_DEPLOYMENT_REQUIRED'}
  $prefix=Join-Path (Join-Path $fixed.guestRoot 'results') ('business-gui-r4-'+$run.runId)
  [pscustomobject]@{
    schemaVersion=1;task=$fixed.task;scope=$fixed.scope;runId=$run.runId;runRoot=$root;sourceRoot=$sourceRoot
    runManifestPath=[IO.Path]::GetFullPath($RunManifestPath);runManifestSha256=$RunManifestSha256
    launchManifestPath=[IO.Path]::GetFullPath($LaunchManifestPath);launchManifestSha256=$LaunchManifestSha256
    hostBudgetReceiptPath=$receiptPath;hostBudgetReceiptSha256=$run.hostBudgetReceiptSha256
    files=$launch.files;wrapperSha256=$launch.wrapperSha256
    identity=$fixed.identity;userProfile=$fixed.userProfile;electron=$fixed.electron;powershell=$fixed.powershell
    taskName=('WB08-VM-BusinessGui-R4-'+$run.runId);taskPath='\'
    description=('WB08 fixed R4 GUI '+$run.runId+' '+$RunManifestSha256+' '+$LaunchManifestSha256)
    # The pinned package establishes Electron productName/version before main.
    arguments=@($sourceRoot,'--wb08-run-manifest',[IO.Path]::GetFullPath($RunManifestPath),'--wb08-run-sha256',$RunManifestSha256)
    stdoutPath=($prefix+'.stdout.bin');stderrPath=($prefix+'.stderr.bin');workerPath=($prefix+'.worker.json');wrapperPath=($prefix+'.wrapper.json')
    claimPath=(Join-Path (Join-Path $fixed.guestRoot 'scratch') ('business-gui-r4-'+$run.runId+'.claim.json'))
  }
}
function Assert-BusinessSources($Plan) {
  foreach($name in @($Plan.files.PSObject.Properties.Name)){
    $path=Join-Path $Plan.runRoot $name.Replace('/','\');Assert-BusinessPlainPath $path
    if(-not [IO.File]::Exists($path)){throw 'SOURCE_MISSING'}
    $stream=[IO.File]::OpenRead($path);$hash=[Security.Cryptography.SHA256]::Create()
    try{$digest=([BitConverter]::ToString($hash.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose();$stream.Dispose()}
    if($digest -cne $Plan.files.$name){throw 'SOURCE_PIN_MISMATCH'}
  }
  $wrapper=Join-Path $Plan.sourceRoot 'run-limited-gui.ps1';Assert-BusinessPlainPath $wrapper
  if((Get-BusinessSha ([IO.File]::ReadAllBytes($wrapper))) -cne $Plan.wrapperSha256){throw 'WRAPPER_PIN_MISMATCH'}
}
function Assert-BusinessReceiptBytes([byte[]]$Bytes,$Plan) {
  $receipt=Read-BusinessJson $Bytes $Plan.hostBudgetReceiptSha256;$fixed=Get-BusinessFixed
  if($receipt.schemaVersion -isnot [int] -or $receipt.schemaVersion -ne 1 -or $receipt.runId -cne $Plan.runId -or $receipt.candidateZipSha256 -cne $fixed.candidateZipSha256 -or $receipt.scanSha256 -cne $fixed.scanSha256 -or $receipt.consumedBeforeLaunch -isnot [bool] -or $receipt.consumedBeforeLaunch -ne $true){throw 'HOST_RECEIPT_NOT_CONSUMED_OR_BOUND'}
  if($receipt.PSObject.Properties.Name -contains 'task' -and $receipt.task -cne $fixed.runTask){throw 'HOST_RECEIPT_TASK'}
}
function Assert-BusinessReceipt($Plan) {
  Assert-BusinessPlainPath $Plan.hostBudgetReceiptPath
  Assert-BusinessReceiptBytes -Bytes ([IO.File]::ReadAllBytes($Plan.hostBudgetReceiptPath)) -Plan $Plan
}

function Assert-BusinessExactKeys($Value,[string[]]$Names) {
  if($null -eq $Value -or $Value -isnot [Management.Automation.PSCustomObject]){throw 'QA_OBJECT_REQUIRED'}
  [string[]]$actual=@($Value.PSObject.Properties.Name);[string[]]$expected=@($Names)
  [Array]::Sort($actual,[StringComparer]::Ordinal);[Array]::Sort($expected,[StringComparer]::Ordinal)
  if(($actual -join [char]10) -cne ($expected -join [char]10)){throw 'QA_KEYS'}
}

function Assert-BusinessPlainPath([string]$Path) {
  $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
  while($null -ne $item){
    if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'REPARSE_POINT_REFUSED'}
    if($item -is [IO.DirectoryInfo]){$item=$item.Parent}else{$item=$item.Directory}
  }
}

function Write-BusinessAtomicJson([string]$Path,$Value,[switch]$NewFile) {
  $temporary=$Path+'.tmp-'+[guid]::NewGuid().ToString('N')
  $bytes=([Text.UTF8Encoding]::new($false)).GetBytes((ConvertTo-Json -InputObject $Value -Depth 40 -Compress)+[Environment]::NewLine)
  $s=[IO.FileStream]::new($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  try{$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
  if($NewFile -or -not [IO.File]::Exists($Path)){[IO.File]::Move($temporary,$Path)}
  else{[IO.File]::Replace($temporary,$Path,[NullString]::Value)}
}

function ConvertTo-WindowsArgument([string]$Value) {
  $b=[Text.StringBuilder]::new();[void]$b.Append('"');$slashes=0
  foreach($ch in $Value.ToCharArray()){
    if($ch -eq [char]92){$slashes++;continue}
    if($ch -eq [char]34){[void]$b.Append([char]92,($slashes*2+1));[void]$b.Append($ch);$slashes=0;continue}
    if($slashes){[void]$b.Append([char]92,$slashes);$slashes=0};[void]$b.Append($ch)
  }
  if($slashes){[void]$b.Append([char]92,($slashes*2))};[void]$b.Append('"');$b.ToString()
}

function Invoke-BusinessCapturedProcess([string]$FilePath,[string[]]$Arguments,[string]$WorkingDirectory,[string]$StdoutPath,[string]$StderrPath) {
  $p=$null;$o=$null;$e=$null;$ot=$null;$et=$null;$started=$false
  $r=[ordered]@{pid=$null;exitCode=$null;naturalExit=$false;captureComplete=$false;streamsSettled=$false;stdoutBytes=0;stderrBytes=0}
  try{
    $o=[IO.FileStream]::new($StdoutPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    $e=[IO.FileStream]::new($StderrPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    $si=[Diagnostics.ProcessStartInfo]::new();$si.FileName=$FilePath;$si.WorkingDirectory=$WorkingDirectory
    $si.UseShellExecute=$false;$si.CreateNoWindow=$true;$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
    $si.Arguments=(@($Arguments|ForEach-Object{ConvertTo-WindowsArgument $_}) -join ' ')
    foreach($key in @($si.EnvironmentVariables.Keys)){if($key -match '^(NODE_|ELECTRON_|T011_|VITE_)'){$si.EnvironmentVariables.Remove($key)}}
    $p=[Diagnostics.Process]::new();$p.StartInfo=$si
    if(-not $p.Start()){throw 'PROCESS_START_FAILED'}
    $started=$true;$r.pid=$p.Id
    $ot=$p.StandardOutput.BaseStream.CopyToAsync($o);$et=$p.StandardError.BaseStream.CopyToAsync($e)
  }catch{$r.error='PROCESS_CAPTURE_FAILED';$r.errorType=$_.Exception.GetType().FullName}
  finally{
    # No timeout, kill, retry, or task stop. Wait for the real child and streams.
    if($started){
      try{$p.WaitForExit();$r.exitCode=$p.ExitCode;$r.naturalExit=$true}catch{$r.error='PROCESS_WAIT_FAILED'}
      try{[Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($ot,$et));$r.captureComplete=$true}catch{$r.error='STREAM_CAPTURE_FAILED'}
      $r.streamsSettled=($ot.IsCompleted -and $et.IsCompleted)
    }else{$r.streamsSettled=$true}
    if($o){try{$o.Flush($true);$r.stdoutBytes=$o.Length}finally{$o.Dispose()}}
    if($e){try{$e.Flush($true);$r.stderrBytes=$e.Length}finally{$e.Dispose()}}
    if($p){$p.Dispose()}
  }
  [pscustomobject]$r
}

function Get-BusinessTaskActionArguments($Plan) {
  $source=Get-BusinessWorkerSource -Plan $Plan
  $memory=[IO.MemoryStream]::new()
  $gzip=[IO.Compression.GZipStream]::new($memory,[IO.Compression.CompressionMode]::Compress,$true)
  $bytes=[Text.Encoding]::UTF8.GetBytes($source);$gzip.Write($bytes,0,$bytes.Length);$gzip.Dispose()
  $packed=[Convert]::ToBase64String($memory.ToArray());$memory.Dispose()
  $bootstrap='$m=[IO.MemoryStream]::new([Convert]::FromBase64String('''+$packed+'''));$g=[IO.Compression.GZipStream]::new($m,[IO.Compression.CompressionMode]::Decompress);$r=[IO.StreamReader]::new($g,[Text.Encoding]::UTF8);& ([scriptblock]::Create($r.ReadToEnd()))'
  $arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
  if(($Plan.powershell.Length+$arguments.Length+3) -ge 25000){throw 'TASK_COMMAND_TOO_LONG'}
  $arguments
}

function Register-BusinessPlan($Plan) {
  if(Get-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction SilentlyContinue){throw 'TASK_NAME_COLLISION'}
  $arguments=Get-BusinessTaskActionArguments -Plan $Plan
  $Plan|Add-Member -NotePropertyName expectedTaskArguments -NotePropertyValue $arguments -Force
  $principal=New-ScheduledTaskPrincipal -UserId $Plan.identity -LogonType Interactive -RunLevel Limited
  $action=New-ScheduledTaskAction -Execute $Plan.powershell -Argument $arguments -WorkingDirectory $Plan.sourceRoot
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DisallowHardTerminate
  $registered=Register-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -Principal $principal -Action $action -Settings $settings -Description $Plan.description -ErrorAction Stop
  # Capture the registered normalization, especially a UserId normalized to SID.
  # A changed task is retained rather than stopped, overwritten, or unregistered.
  $fingerprint=Get-BusinessTaskDefinitionFingerprint $registered
  if([Xml.XmlConvert]::ToTimeSpan([string]$registered.Settings.ExecutionTimeLimit).Ticks -ne 0 -or $registered.Settings.AllowHardTerminate -ne $false){throw 'TASK_SETTINGS_NOT_UNLIMITED'}
  foreach($key in @('MultipleInstances','DisallowStartIfOnBatteries','StopIfGoingOnBatteries')){
    if([string]$registered.Settings.$key -cne [string]$settings.$key){throw 'TASK_SETTINGS_CHANGED_AT_REGISTRATION'}
  }
  if([string]$registered.Principal.LogonType -cne [string]$principal.LogonType -or [string]$registered.Principal.RunLevel -cne [string]$principal.RunLevel){throw 'TASK_PRINCIPAL_CHANGED_AT_REGISTRATION'}
  $Plan|Add-Member -NotePropertyName expectedTaskDefinition -NotePropertyValue $fingerprint -Force
  Start-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction Stop
}

function Get-BusinessTaskDefinitionFingerprint($Task) {
  if(-not $Task.Principal.UserId -or -not $Task.Settings.ExecutionTimeLimit){throw 'TASK_DEFINITION_MISSING'}
  ConvertTo-Json -InputObject ([ordered]@{
    userId=[string]$Task.Principal.UserId;logonType=[string]$Task.Principal.LogonType;runLevel=[string]$Task.Principal.RunLevel
    executionTimeLimit=[string]$Task.Settings.ExecutionTimeLimit;allowHardTerminate=$Task.Settings.AllowHardTerminate
    multipleInstances=[string]$Task.Settings.MultipleInstances;disallowStartIfOnBatteries=$Task.Settings.DisallowStartIfOnBatteries
    stopIfGoingOnBatteries=$Task.Settings.StopIfGoingOnBatteries
  }) -Compress
}

function Get-BusinessTaskSnapshot($Plan) {
  $task=Get-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction Stop
  $actions=@($task.Actions)
  if($task.Description -cne $Plan.description -or $actions.Count -ne 1 -or $actions[0].Execute -cne $Plan.powershell -or $actions[0].Arguments -cne $Plan.expectedTaskArguments -or $actions[0].WorkingDirectory -cne $Plan.sourceRoot){throw 'TASK_OWNERSHIP_CHANGED'}
  if((Get-BusinessTaskDefinitionFingerprint $task) -cne $Plan.expectedTaskDefinition){throw 'TASK_OWNERSHIP_CHANGED'}
  $info=Get-ScheduledTaskInfo -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction Stop
  [pscustomobject]@{state=$task.State.ToString();lastTaskResult=$info.LastTaskResult;lastRunTime=$info.LastRunTime.ToString('o')}
}

function Get-BusinessElapsedSeconds($Clock) { $Clock.Elapsed.TotalSeconds }

function Read-BusinessWorkerRecord($Plan) {
  if(-not [IO.File]::Exists($Plan.workerPath)){return $null}
  Assert-BusinessPlainPath $Plan.workerPath
  if(([IO.FileInfo]$Plan.workerPath).Length -gt 1048576){throw 'WORKER_RECORD_TOO_LARGE'}
  $r=ConvertFrom-Json ([IO.File]::ReadAllText($Plan.workerPath,[Text.Encoding]::UTF8))
  if($r.schemaVersion -ne 1 -or $r.task -cne $Plan.task -or $r.scope -cne $Plan.scope -or $r.runId -cne $Plan.runId -or ($r.runManifestSha256 -cne $Plan.runManifestSha256 -or $r.launchManifestSha256 -cne $Plan.launchManifestSha256 -or $r.hostBudgetReceiptSha256 -cne $Plan.hostBudgetReceiptSha256) -or $r.taskName -cne $Plan.taskName){throw 'WORKER_RECORD_IDENTITY'}
  $r
}

function Wait-BusinessResult($Plan) {
  $clock=[Diagnostics.Stopwatch]::StartNew()
  $result=[ordered]@{schemaVersion=1;task=$Plan.task;scope=$Plan.scope;runId=$Plan.runId;runManifestSha256=$Plan.runManifestSha256;launchManifestSha256=$Plan.launchManifestSha256;hostBudgetReceiptSha256=$Plan.hostBudgetReceiptSha256;taskName=$Plan.taskName
    status='PENDING';processSucceeded=$false;businessPassed=$false;ocrPassed=$false;dispatchAccepted=$true;cleanup=$false;pid=$null;observationLimitSeconds=900;retryPerformed=$false
    workerPath=$Plan.workerPath;stdoutPath=$Plan.stdoutPath;stderrPath=$Plan.stderrPath;failureEvidencePreserved=$true}
  $result.observeCommand="Get-ScheduledTask -TaskName '"+$Plan.taskName+"' -TaskPath '\'; Get-ScheduledTaskInfo -TaskName '"+$Plan.taskName+"' -TaskPath '\'; Get-Content -LiteralPath '"+$Plan.workerPath+"'; Get-Content -LiteralPath '"+$Plan.wrapperPath+"'"
  while($true){
    $elapsed=Get-BusinessElapsedSeconds $clock
    $snapshot=Get-BusinessTaskSnapshot -Plan $Plan;$worker=Read-BusinessWorkerRecord -Plan $Plan
    $result.taskInfo=$snapshot;$result.elapsedSeconds=$elapsed
    if($null -ne $worker){$result.worker=$worker;$result.pid=$worker.pid}
    if($elapsed -ge 900){return [pscustomobject]$result}
    $terminal=($null -ne $worker -and $worker.state -in @('NATURAL_EXIT','WORKER_FAILED'))
    if($terminal -and $snapshot.state -eq 'Ready'){
      if($worker.state -eq 'NATURAL_EXIT' -and ($worker.pid -isnot [int] -or $worker.pid -le 0 -or $worker.exitCode -isnot [int])){throw 'CHILD_TERMINAL_NOT_PROVEN'}
      if($null -ne $worker.pid -and (-not $worker.naturalExit -or -not $worker.streamsSettled)){throw 'CHILD_TERMINAL_NOT_PROVEN'}
      $again=Get-BusinessTaskSnapshot -Plan $Plan
      if($again.state -ne 'Ready'){throw 'TASK_BECAME_ACTIVE'}
      Unregister-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -Confirm:$false -ErrorAction Stop
      if(Get-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction SilentlyContinue){throw 'TASK_CLEANUP_NOT_CONFIRMED'}
      $result.cleanup=$true;$result.status='COMPLETE'
      $result.processSucceeded=($worker.state -eq 'NATURAL_EXIT' -and $worker.naturalExit -and $worker.captureComplete -and $worker.exitCode -eq 0 -and $again.lastTaskResult -eq 0)
      return [pscustomobject]$result
    }
    Start-Sleep -Milliseconds 500
  }
}

function Invoke-BusinessWorker($Plan) {
  $state=[ordered]@{schemaVersion=1;task=$Plan.task;scope=$Plan.scope;runId=$Plan.runId;runManifestSha256=$Plan.runManifestSha256;launchManifestSha256=$Plan.launchManifestSha256;hostBudgetReceiptSha256=$Plan.hostBudgetReceiptSha256;taskName=$Plan.taskName
    state='STARTING';pid=$null;exitCode=$null;naturalExit=$false;captureComplete=$false;streamsSettled=$false;workerPid=$PID;startedAt=(Get-Date -Format o);businessPassed=$false;ocrPassed=$false}
  $exit=2;$created=$false
  try{
    Assert-BusinessPlainPath $Plan.runManifestPath;Assert-BusinessPlainPath $Plan.launchManifestPath
    $verified=New-BusinessPlan -RunBytes ([IO.File]::ReadAllBytes($Plan.runManifestPath)) -RunManifestPath $Plan.runManifestPath -RunManifestSha256 $Plan.runManifestSha256 -LaunchBytes ([IO.File]::ReadAllBytes($Plan.launchManifestPath)) -LaunchManifestPath $Plan.launchManifestPath -LaunchManifestSha256 $Plan.launchManifestSha256 -ScriptRoot $Plan.sourceRoot
    Assert-BusinessSources $verified
    Assert-BusinessReceipt $verified
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$principal=[Security.Principal.WindowsPrincipal]::new($identity)
    $state.identity=$identity.Name;$state.sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId
    $state.isInRoleAdministrator=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);$state.userInteractive=[Environment]::UserInteractive
    if($state.identity -cne $Plan.identity -or $env:USERPROFILE -cne $Plan.userProfile -or $state.sessionId -ne 1 -or $state.isInRoleAdministrator -or -not $state.userInteractive){throw 'ORDINARY_DESKTOP_GUARD'}
    Write-BusinessAtomicJson -Path $Plan.workerPath -Value $state -NewFile;$created=$true
    # Keep capture free of PowerShell dynamic callbacks. PID and terminal facts
    # are published only after the real process and both streams settle.
    $captured=Invoke-BusinessCapturedProcess -FilePath $verified.electron -Arguments $verified.arguments -WorkingDirectory $verified.sourceRoot -StdoutPath $Plan.stdoutPath -StderrPath $Plan.stderrPath
    foreach($key in $captured.PSObject.Properties.Name){$state[$key]=$captured.$key}
    if(-not $captured.naturalExit -or -not $captured.captureComplete -or $captured.PSObject.Properties.Name -contains 'error'){throw 'CHILD_OR_CAPTURE_FAILED'}
    $state.state='NATURAL_EXIT';$exit=[int]$captured.exitCode
  }catch{$state.state='WORKER_FAILED';$state.error=$_.Exception.Message;$state.failurePreserved=$true}
  finally{$state.finishedAt=(Get-Date -Format o);try{Write-BusinessAtomicJson -Path $Plan.workerPath -Value $state -NewFile:(!$created)}catch{$exit=2}}
  exit $exit
}
function Get-BusinessWorkerSource($Plan) {
  $names=@('Get-BusinessFixed','Get-BusinessSha','Read-BusinessJson','Assert-BusinessExactKeys','Assert-BusinessPlainPath','New-BusinessPlan','Assert-BusinessSources','Assert-BusinessReceiptBytes','Assert-BusinessReceipt','Write-BusinessAtomicJson','ConvertTo-WindowsArgument','Invoke-BusinessCapturedProcess','Invoke-BusinessWorker')
  $parts=@('$ErrorActionPreference=''Stop''','$ProgressPreference=''SilentlyContinue''')
  foreach($name in $names){$parts+=('function '+$name+' {'+[Environment]::NewLine+(Get-Command $name -CommandType Function).ScriptBlock.ToString()+[Environment]::NewLine+'}')}
  # A quoted JSON literal lets gzip reuse the same fixed paths and hashes in
  # the worker and plan. Escaping apostrophes keeps this strictly data.
  $literal=(ConvertTo-Json -InputObject $Plan -Depth 20 -Compress).Replace("'","''")
  $parts+=('$plan=ConvertFrom-Json '''+$literal+''';Invoke-BusinessWorker -Plan $plan')
  $parts -join [Environment]::NewLine
}
function Invoke-BusinessScheduler([string]$RunManifestPath,[string]$RunManifestSha256,[string]$LaunchManifestPath,[string]$LaunchManifestSha256,[string]$ScriptRoot) {
  Assert-BusinessPlainPath $RunManifestPath;Assert-BusinessPlainPath $LaunchManifestPath
  $plan=New-BusinessPlan -RunBytes ([IO.File]::ReadAllBytes($RunManifestPath)) -RunManifestPath $RunManifestPath -RunManifestSha256 $RunManifestSha256 -LaunchBytes ([IO.File]::ReadAllBytes($LaunchManifestPath)) -LaunchManifestPath $LaunchManifestPath -LaunchManifestSha256 $LaunchManifestSha256 -ScriptRoot $ScriptRoot
  Assert-BusinessSources $plan
  Assert-BusinessReceipt $plan
  foreach($path in @($plan.stdoutPath,$plan.stderrPath,$plan.workerPath,$plan.wrapperPath,$plan.claimPath)){if(Test-Path -LiteralPath $path){throw 'SCHEDULER_EVIDENCE_ALREADY_EXISTS'}}
  foreach($directory in @((Split-Path $plan.wrapperPath -Parent),(Split-Path $plan.claimPath -Parent))){[IO.Directory]::CreateDirectory($directory)|Out-Null;Assert-BusinessPlainPath $directory}
  Write-BusinessAtomicJson -Path $plan.claimPath -Value @{runId=$plan.runId;wrapperPid=$PID;runManifestSha256=$plan.runManifestSha256;launchManifestSha256=$plan.launchManifestSha256;createdAt=(Get-Date -Format o)} -NewFile
  $report=[pscustomobject]@{schemaVersion=1;task=$plan.task;scope=$plan.scope;status='SCHEDULING';runId=$plan.runId;runManifestSha256=$plan.runManifestSha256;launchManifestSha256=$plan.launchManifestSha256;hostBudgetReceiptSha256=$plan.hostBudgetReceiptSha256;taskName=$plan.taskName;cleanup=$false;processSucceeded=$false;dispatchAccepted=$false;businessPassed=$false;ocrPassed=$false}
  Write-BusinessAtomicJson -Path $plan.wrapperPath -Value $report -NewFile
  try{
    Register-BusinessPlan -Plan $plan
    $report.status='TASK_DISPATCH_ACCEPTED';$report.dispatchAccepted=$true
    Write-BusinessAtomicJson -Path $plan.wrapperPath -Value $report
    $report=Wait-BusinessResult -Plan $plan
  }catch{
    $report=[pscustomobject]@{schemaVersion=1;task=$plan.task;scope=$plan.scope;status='FAILED';runId=$plan.runId;runManifestSha256=$plan.runManifestSha256;launchManifestSha256=$plan.launchManifestSha256;hostBudgetReceiptSha256=$plan.hostBudgetReceiptSha256;taskName=$plan.taskName
      error=$_.Exception.Message;cleanup=$false;processSucceeded=$false;businessPassed=$false;ocrPassed=$false;failureEvidencePreserved=$true;retryPerformed=$false}
  }
  Write-BusinessAtomicJson -Path $plan.wrapperPath -Value $report;$report
}
if($MyInvocation.InvocationName -ne '.'){
  $ErrorActionPreference='Stop'
  $ProgressPreference='SilentlyContinue'
  try{
    if(-not $RunManifestPath -or -not $RunManifestSha256 -or -not $LaunchManifestPath -or -not $LaunchManifestSha256){throw 'FOUR_FIXED_MANIFEST_ARGUMENTS_REQUIRED'}
    $r=Invoke-BusinessScheduler -RunManifestPath $RunManifestPath -RunManifestSha256 $RunManifestSha256 -LaunchManifestPath $LaunchManifestPath -LaunchManifestSha256 $LaunchManifestSha256 -ScriptRoot $PSScriptRoot
    ConvertTo-Json -InputObject $r -Depth 40 -Compress
    if($r.status -eq 'PENDING'){exit 3}
    if($r.status -eq 'COMPLETE' -and $r.processSucceeded){exit 0}
    exit 1
  }catch{[Console]::Error.WriteLine('BUSINESS_GUI_SCHEDULER_FAILED: '+$_.Exception.Message);exit 2}
}

