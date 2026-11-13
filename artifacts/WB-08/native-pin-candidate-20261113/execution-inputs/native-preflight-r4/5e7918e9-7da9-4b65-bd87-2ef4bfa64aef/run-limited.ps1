[CmdletBinding(PositionalBinding=$false)]
param([string]$QaManifestPath,[string]$QaManifestSha256)

# Dot sourcing defines functions only. No password, task, process, or lock is touched.
function Get-R4Fixed {
  $name=[string][char]0x5c0f+[string][char]0x674e
  [pscustomobject]@{
    guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
    identity=('DESKTOP-NTBK127\'+$name); userProfile=('C:\Users\'+$name)
    task='WB08-VM-NATIVE-PREFLIGHT-R4-COMPONENT-20261113'; scope='r4-component'
    manifestSha='8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997'
    CandidatePinAuditAllConsistent=$true
    CandidatePinAuditReportSha256='03fe7c65b2eb055b2725e0bb0e03831513dd4b9f9f26f0489e675009a05302a8'
    electron=(ConvertFrom-Json '"C:\\WB08\u72ec\u7acb\u9a8c\u6536-R4-20261113\\WB08\u7ec8\u6d4b-20261112\\\u8f6f\u4ef6\\\u6cd5\u5f8b\u6587\u4e66\u8131\u654f\u52a9\u624b-\u4fbf\u643a\u7248\\runtime\\electron\\electron.exe"')
    powershell='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
    sourceNames=@('main.mjs','policy.mjs','lifecycle.mjs','token-proof.ps1','run-limited.ps1')
  }
}
function Assert-R4ExactKeys($Value,[string[]]$Names) {
  if($null -eq $Value -or $Value -isnot [Management.Automation.PSCustomObject]){throw 'QA_OBJECT_REQUIRED'}
  [string[]]$actual=@($Value.PSObject.Properties.Name);[string[]]$expected=@($Names)
  [Array]::Sort($actual,[StringComparer]::Ordinal);[Array]::Sort($expected,[StringComparer]::Ordinal)
  if(($actual -join [char]10) -cne ($expected -join [char]10)){throw 'QA_KEYS'}
}
function Assert-R4PlainPath([string]$Path) {
  $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
  while($null -ne $item){
    if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'REPARSE_POINT_REFUSED'}
    if($item -is [IO.DirectoryInfo]){$item=$item.Parent}else{$item=$item.Directory}
  }
}
function New-R4SchedulerPlan([byte[]]$ManifestBytes,[string]$QaManifestPath,[string]$QaManifestSha256,[string]$ScriptRoot) {
  $fixed=Get-R4Fixed
  if($QaManifestSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'QA_SHA_REQUIRED'}
  if($ManifestBytes.Length -gt 1048576){throw 'QA_MANIFEST_TOO_LARGE'}
  $h=[Security.Cryptography.SHA256]::Create()
  try{$digest=([BitConverter]::ToString($h.ComputeHash($ManifestBytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
  if($digest -cne $QaManifestSha256){throw 'QA_MANIFEST_SHA_MISMATCH'}
  $text=([Text.UTF8Encoding]::new($false,$true)).GetString($ManifestBytes).TrimStart([char]0xfeff)
  $m=ConvertFrom-Json $text -ErrorAction Stop
  Assert-R4ExactKeys $m @('schemaVersion','task','scope','runId','sourceCommit','reviewed','softwareManifestSha256','files')
  if($m.schemaVersion -isnot [int] -or $m.schemaVersion -ne 1 -or $m.task -isnot [string] -or $m.scope -isnot [string] -or $m.task -cne $fixed.task -or $m.scope -cne $fixed.scope){throw 'R4_COMPONENT_MANIFEST_ONLY'}
  if($m.runId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'){throw 'QA_RUN_ID'}
  if($m.sourceCommit -cnotmatch '^[a-f0-9]{40}$' -or $m.reviewed -isnot [bool] -or $m.reviewed -ne $true){throw 'SOURCE_REVIEW_REQUIRED'}
  if($m.softwareManifestSha256 -cne $fixed.manifestSha){throw 'R4_CANDIDATE_PIN'}
  Assert-R4ExactKeys $m.files $fixed.sourceNames
  foreach($n in $fixed.sourceNames){if($m.files.$n -isnot [string] -or $m.files.$n -cnotmatch '^[a-f0-9]{64}$'){throw 'SOURCE_SHA_REQUIRED'}}
  $expectedRoot=Join-Path (Join-Path $fixed.guestRoot 'tools\native-preflight-r4') $m.runId
  if(-not [IO.Path]::IsPathRooted($ScriptRoot) -or -not [IO.Path]::IsPathRooted($QaManifestPath)){throw 'ABSOLUTE_DEPLOYMENT_REQUIRED'}
  $sourceRoot=[IO.Path]::GetFullPath($ScriptRoot).TrimEnd('\')
  if(-not $sourceRoot.Equals($expectedRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'FIXED_QA_DEPLOYMENT_REQUIRED'}
  $manifestPath=[IO.Path]::GetFullPath($QaManifestPath)
  if(-not $manifestPath.Equals((Join-Path $sourceRoot 'qa-manifest.json'),[StringComparison]::OrdinalIgnoreCase)){throw 'FIXED_QA_MANIFEST_PATH'}
  $prefix=Join-Path (Join-Path $fixed.guestRoot 'results') ('native-preflight-r4-'+$m.runId)
  [pscustomobject]@{
    schemaVersion=1;task=$fixed.task;scope=$fixed.scope;runId=$m.runId
    candidatePinAuditReportSha256=$fixed.CandidatePinAuditReportSha256
    qaManifestPath=$manifestPath;qaManifestSha256=$digest;sourceRoot=$sourceRoot;files=$m.files
    taskName=('WB08-VM-NativePreflight-R4-'+$m.runId);taskPath='\'
    identity=$fixed.identity;userProfile=$fixed.userProfile;electron=$fixed.electron;powershell=$fixed.powershell
    arguments=@((Join-Path $sourceRoot 'main.mjs'),'--scope','r4-component','--qa-manifest',$manifestPath,'--qa-sha256',$digest)
    stdoutPath=($prefix+'.stdout.bin');stderrPath=($prefix+'.stderr.bin')
    workerPath=($prefix+'.worker.json');wrapperPath=($prefix+'.wrapper.json')
    claimPath=(Join-Path (Join-Path $fixed.guestRoot 'scratch') ('native-preflight-r4-scheduler-'+$m.runId+'.claim.json'))
    description=('WB08 R4 native preflight '+$m.runId+' '+$digest)
  }
}
function Assert-R4SourcePins([string]$Root,$Pins) {
  foreach($name in (Get-R4Fixed).sourceNames){
    $path=Join-Path $Root $name;Assert-R4PlainPath $path
    if(-not [IO.File]::Exists($path)){throw ('SOURCE_PIN_MISMATCH:'+ $name)}
    $stream=[IO.File]::OpenRead($path);$hash=[Security.Cryptography.SHA256]::Create()
    try{$digest=([BitConverter]::ToString($hash.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose();$stream.Dispose()}
    if($digest -cne $Pins.$name){throw ('SOURCE_PIN_MISMATCH:'+ $name)}
  }
}
function Write-R4AtomicJson([string]$Path,$Value,[switch]$NewFile) {
  $temporary=$Path+'.tmp-'+[guid]::NewGuid().ToString('N')
  $bytes=([Text.UTF8Encoding]::new($false)).GetBytes((ConvertTo-Json -InputObject $Value -Depth 40 -Compress)+[Environment]::NewLine)
  $s=[IO.FileStream]::new($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  try{$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
  if($NewFile -or -not [IO.File]::Exists($Path)){[IO.File]::Move($temporary,$Path)}
  else{[IO.File]::Replace($temporary,$Path,$null)}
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
function Invoke-R4CapturedProcess([string]$FilePath,[string[]]$Arguments,[string]$WorkingDirectory,[string]$StdoutPath,[string]$StderrPath,[scriptblock]$OnStarted={}) {
  $p=$null;$o=$null;$e=$null;$ot=$null;$et=$null;$started=$false
  $r=[ordered]@{pid=$null;exitCode=$null;naturalExit=$false;captureComplete=$false;streamsSettled=$false;stdoutBytes=0;stderrBytes=0}
  try{
    $o=[IO.FileStream]::new($StdoutPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    $e=[IO.FileStream]::new($StderrPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    $si=[Diagnostics.ProcessStartInfo]::new();$si.FileName=$FilePath;$si.WorkingDirectory=$WorkingDirectory
    $si.UseShellExecute=$false;$si.CreateNoWindow=$true;$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
    $si.Arguments=(@($Arguments|ForEach-Object{ConvertTo-WindowsArgument $_}) -join ' ')
    foreach($key in @($si.EnvironmentVariables.Keys)){if($key -match '^(NODE_|ELECTRON_|T011_|VITE_)'){$si.EnvironmentVariables.Remove($key)}}
    $si.EnvironmentVariables['ELECTRON_RUN_AS_NODE']='1'
    $p=[Diagnostics.Process]::new();$p.StartInfo=$si
    if(-not $p.Start()){throw 'PROCESS_START_FAILED'}
    $started=$true;$r.pid=$p.Id
    $ot=$p.StandardOutput.BaseStream.CopyToAsync($o);$et=$p.StandardError.BaseStream.CopyToAsync($e)
    & $OnStarted $p.Id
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
function Invoke-R4Worker($Plan) {
  $state=[ordered]@{schemaVersion=1;task=$Plan.task;scope=$Plan.scope;runId=$Plan.runId;qaManifestSha256=$Plan.qaManifestSha256;taskName=$Plan.taskName;candidatePinAuditReportSha256=$Plan.candidatePinAuditReportSha256
    state='STARTING';pid=$null;exitCode=$null;naturalExit=$false;captureComplete=$false;streamsSettled=$false;workerPid=$PID;startedAt=(Get-Date -Format o)}
  $exit=2;$created=$false
  try{
    if(-not (Get-R4Fixed).CandidatePinAuditAllConsistent){throw 'CANDIDATE_PIN_AUDIT_INCONSISTENT'}
    Assert-R4PlainPath $Plan.qaManifestPath
    $verified=New-R4SchedulerPlan -ManifestBytes ([IO.File]::ReadAllBytes($Plan.qaManifestPath)) -QaManifestPath $Plan.qaManifestPath -QaManifestSha256 $Plan.qaManifestSha256 -ScriptRoot $Plan.sourceRoot
    Assert-R4SourcePins -Root $verified.sourceRoot -Pins $verified.files
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $principal=[Security.Principal.WindowsPrincipal]::new($identity)
    $state.identity=$identity.Name;$state.sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId
    $state.isInRoleAdministrator=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    $state.userInteractive=[Environment]::UserInteractive
    if($state.identity -cne $Plan.identity -or $env:USERPROFILE -cne $Plan.userProfile -or $state.sessionId -ne 1 -or $state.isInRoleAdministrator -or -not $state.userInteractive){throw 'ORDINARY_DESKTOP_GUARD'}
    Write-R4AtomicJson -Path $Plan.workerPath -Value $state -NewFile;$created=$true
    $onStarted={param($childPid)$state.pid=$childPid;$state.state='RUNNING';Write-R4AtomicJson -Path $Plan.workerPath -Value $state}.GetNewClosure()
    $captured=Invoke-R4CapturedProcess -FilePath $Plan.electron -Arguments $Plan.arguments -WorkingDirectory $Plan.sourceRoot -StdoutPath $Plan.stdoutPath -StderrPath $Plan.stderrPath -OnStarted $onStarted
    foreach($key in $captured.PSObject.Properties.Name){$state[$key]=$captured.$key}
    if(-not $captured.naturalExit -or -not $captured.captureComplete -or $captured.PSObject.Properties.Name -contains 'error'){throw 'CHILD_OR_CAPTURE_FAILED'}
    $state.state='NATURAL_EXIT';$exit=[int]$captured.exitCode
  }catch{$state.state='WORKER_FAILED';$state.error=$_.Exception.Message;$state.failurePreserved=$true}
  finally{
    $state.finishedAt=(Get-Date -Format o)
    try{Write-R4AtomicJson -Path $Plan.workerPath -Value $state -NewFile:(!$created)}catch{$exit=2}
  }
  exit $exit
}
function Get-R4WorkerSource($Plan) {
  $names=@('Get-R4Fixed','Assert-R4ExactKeys','Assert-R4PlainPath','New-R4SchedulerPlan','Assert-R4SourcePins','Write-R4AtomicJson','ConvertTo-WindowsArgument','Invoke-R4CapturedProcess','Invoke-R4Worker')
  $parts=@('$ErrorActionPreference=''Stop''')
  foreach($name in $names){$parts+=('function '+$name+' {'+[Environment]::NewLine+(Get-Command $name -CommandType Function).ScriptBlock.ToString()+[Environment]::NewLine+'}')}
  $json=ConvertTo-Json -InputObject $Plan -Depth 20 -Compress
  $bytes=[Text.Encoding]::UTF8.GetBytes($json);$encoded=[Convert]::ToBase64String($bytes)
  $parts+=('$plan=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('''+$encoded+''')));Invoke-R4Worker -Plan $plan')
  $parts -join [Environment]::NewLine
}
function Get-R4TaskActionArguments($Plan) {
  $source=Get-R4WorkerSource -Plan $Plan
  $memory=[IO.MemoryStream]::new()
  $gzip=[IO.Compression.GZipStream]::new($memory,[IO.Compression.CompressionMode]::Compress,$true)
  $bytes=[Text.Encoding]::UTF8.GetBytes($source);$gzip.Write($bytes,0,$bytes.Length);$gzip.Dispose()
  $packed=[Convert]::ToBase64String($memory.ToArray());$memory.Dispose()
  $bootstrap='$m=[IO.MemoryStream]::new([Convert]::FromBase64String('''+$packed+'''));$g=[IO.Compression.GZipStream]::new($m,[IO.Compression.CompressionMode]::Decompress);$r=[IO.StreamReader]::new($g,[Text.Encoding]::UTF8);& ([scriptblock]::Create($r.ReadToEnd()))'
  $arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
  if(($Plan.powershell.Length+$arguments.Length+3) -ge 25000){throw 'TASK_COMMAND_TOO_LONG'}
  $arguments
}
function Register-R4ScheduledPlan($Plan) {
  if(-not (Get-R4Fixed).CandidatePinAuditAllConsistent){throw 'CANDIDATE_PIN_AUDIT_INCONSISTENT'}
  if(Get-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction SilentlyContinue){throw 'TASK_NAME_COLLISION'}
  $arguments=Get-R4TaskActionArguments -Plan $Plan
  $Plan|Add-Member -NotePropertyName expectedTaskArguments -NotePropertyValue $arguments -Force
  $principal=New-ScheduledTaskPrincipal -UserId $Plan.identity -LogonType Interactive -RunLevel Limited
  $action=New-ScheduledTaskAction -Execute $Plan.powershell -Argument $arguments -WorkingDirectory $Plan.sourceRoot
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DisallowHardTerminate
  $registered=Register-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -Principal $principal -Action $action -Settings $settings -Description $Plan.description -ErrorAction Stop
  # Capture the registered normalization, especially a UserId normalized to SID.
  # A changed task is retained rather than stopped, overwritten, or unregistered.
  $fingerprint=Get-R4TaskDefinitionFingerprint $registered
  if([Xml.XmlConvert]::ToTimeSpan([string]$registered.Settings.ExecutionTimeLimit).Ticks -ne 0 -or $registered.Settings.AllowHardTerminate -ne $false){throw 'TASK_SETTINGS_NOT_UNLIMITED'}
  foreach($key in @('MultipleInstances','DisallowStartIfOnBatteries','StopIfGoingOnBatteries')){
    if([string]$registered.Settings.$key -cne [string]$settings.$key){throw 'TASK_SETTINGS_CHANGED_AT_REGISTRATION'}
  }
  if([string]$registered.Principal.LogonType -cne [string]$principal.LogonType -or [string]$registered.Principal.RunLevel -cne [string]$principal.RunLevel){throw 'TASK_PRINCIPAL_CHANGED_AT_REGISTRATION'}
  $Plan|Add-Member -NotePropertyName expectedTaskDefinition -NotePropertyValue $fingerprint -Force
  Start-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction Stop
}
function Get-R4TaskDefinitionFingerprint($Task) {
  if(-not $Task.Principal.UserId -or -not $Task.Settings.ExecutionTimeLimit){throw 'TASK_DEFINITION_MISSING'}
  ConvertTo-Json -InputObject ([ordered]@{
    userId=[string]$Task.Principal.UserId;logonType=[string]$Task.Principal.LogonType;runLevel=[string]$Task.Principal.RunLevel
    executionTimeLimit=[string]$Task.Settings.ExecutionTimeLimit;allowHardTerminate=$Task.Settings.AllowHardTerminate
    multipleInstances=[string]$Task.Settings.MultipleInstances;disallowStartIfOnBatteries=$Task.Settings.DisallowStartIfOnBatteries
    stopIfGoingOnBatteries=$Task.Settings.StopIfGoingOnBatteries
  }) -Compress
}
function Get-R4TaskSnapshot($Plan) {
  $task=Get-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction Stop
  $actions=@($task.Actions)
  if($task.Description -cne $Plan.description -or $actions.Count -ne 1 -or $actions[0].Execute -cne $Plan.powershell -or $actions[0].Arguments -cne $Plan.expectedTaskArguments -or $actions[0].WorkingDirectory -cne $Plan.sourceRoot){throw 'TASK_OWNERSHIP_CHANGED'}
  if((Get-R4TaskDefinitionFingerprint $task) -cne $Plan.expectedTaskDefinition){throw 'TASK_OWNERSHIP_CHANGED'}
  $info=Get-ScheduledTaskInfo -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction Stop
  [pscustomobject]@{state=$task.State.ToString();lastTaskResult=$info.LastTaskResult;lastRunTime=$info.LastRunTime.ToString('o')}
}
function Read-R4WorkerRecord($Plan) {
  if(-not [IO.File]::Exists($Plan.workerPath)){return $null}
  Assert-R4PlainPath $Plan.workerPath
  if(([IO.FileInfo]$Plan.workerPath).Length -gt 1048576){throw 'WORKER_RECORD_TOO_LARGE'}
  $r=ConvertFrom-Json ([IO.File]::ReadAllText($Plan.workerPath,[Text.Encoding]::UTF8))
  if($r.schemaVersion -ne 1 -or $r.task -cne $Plan.task -or $r.scope -cne $Plan.scope -or $r.runId -cne $Plan.runId -or $r.qaManifestSha256 -cne $Plan.qaManifestSha256 -or $r.taskName -cne $Plan.taskName){throw 'WORKER_RECORD_IDENTITY'}
  $r
}
function Get-R4ElapsedSeconds($Clock) { $Clock.Elapsed.TotalSeconds }
function Wait-R4ScheduledResult($Plan) {
  $clock=[Diagnostics.Stopwatch]::StartNew()
  $result=[ordered]@{schemaVersion=1;task=$Plan.task;scope=$Plan.scope;runId=$Plan.runId;qaManifestSha256=$Plan.qaManifestSha256;taskName=$Plan.taskName;candidatePinAuditReportSha256=$Plan.candidatePinAuditReportSha256
    status='PENDING';passed=$false;cleanup=$false;pid=$null;observationLimitSeconds=900;retryPerformed=$false
    workerPath=$Plan.workerPath;stdoutPath=$Plan.stdoutPath;stderrPath=$Plan.stderrPath;failureEvidencePreserved=$true}
  $result.observeCommand="Get-ScheduledTask -TaskName '"+$Plan.taskName+"' -TaskPath '\'; Get-ScheduledTaskInfo -TaskName '"+$Plan.taskName+"' -TaskPath '\'; Get-Content -LiteralPath '"+$Plan.workerPath+"'; Get-Content -LiteralPath '"+$Plan.wrapperPath+"'"
  while($true){
    $elapsed=Get-R4ElapsedSeconds $clock
    $snapshot=Get-R4TaskSnapshot -Plan $Plan;$worker=Read-R4WorkerRecord -Plan $Plan
    $result.taskInfo=$snapshot;$result.elapsedSeconds=$elapsed
    if($null -ne $worker){$result.worker=$worker;$result.pid=$worker.pid}
    if($elapsed -ge 900){return [pscustomobject]$result}
    $terminal=($null -ne $worker -and $worker.state -in @('NATURAL_EXIT','WORKER_FAILED'))
    if($terminal -and $snapshot.state -eq 'Ready'){
      if($worker.state -eq 'NATURAL_EXIT' -and ($worker.pid -isnot [int] -or $worker.pid -le 0 -or $worker.exitCode -isnot [int])){throw 'CHILD_TERMINAL_NOT_PROVEN'}
      if($null -ne $worker.pid -and (-not $worker.naturalExit -or -not $worker.streamsSettled)){throw 'CHILD_TERMINAL_NOT_PROVEN'}
      $again=Get-R4TaskSnapshot -Plan $Plan
      if($again.state -ne 'Ready'){throw 'TASK_BECAME_ACTIVE'}
      Unregister-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -Confirm:$false -ErrorAction Stop
      if(Get-ScheduledTask -TaskName $Plan.taskName -TaskPath $Plan.taskPath -ErrorAction SilentlyContinue){throw 'TASK_CLEANUP_NOT_CONFIRMED'}
      $result.cleanup=$true;$result.status='COMPLETE'
      $result.passed=($worker.state -eq 'NATURAL_EXIT' -and $worker.naturalExit -and $worker.captureComplete -and $worker.exitCode -eq 0 -and $again.lastTaskResult -eq 0)
      return [pscustomobject]$result
    }
    Start-Sleep -Milliseconds 500
  }
}
function Invoke-R4Scheduler([string]$QaManifestPath,[string]$QaManifestSha256,[string]$ScriptRoot) {
  if(-not (Get-R4Fixed).CandidatePinAuditAllConsistent){throw 'CANDIDATE_PIN_AUDIT_INCONSISTENT'}
  Assert-R4PlainPath $QaManifestPath
  $plan=New-R4SchedulerPlan -ManifestBytes ([IO.File]::ReadAllBytes($QaManifestPath)) -QaManifestPath $QaManifestPath -QaManifestSha256 $QaManifestSha256 -ScriptRoot $ScriptRoot
  Assert-R4SourcePins -Root $plan.sourceRoot -Pins $plan.files
  foreach($path in @($plan.stdoutPath,$plan.stderrPath,$plan.workerPath,$plan.wrapperPath,$plan.claimPath)){if(Test-Path -LiteralPath $path){throw 'SCHEDULER_EVIDENCE_ALREADY_EXISTS'}}
  foreach($directory in @((Split-Path $plan.wrapperPath -Parent),(Split-Path $plan.claimPath -Parent))){[IO.Directory]::CreateDirectory($directory)|Out-Null;Assert-R4PlainPath $directory}
  Write-R4AtomicJson -Path $plan.claimPath -Value @{runId=$plan.runId;wrapperPid=$PID;qaManifestSha256=$plan.qaManifestSha256;createdAt=(Get-Date -Format o)} -NewFile
  $report=[pscustomobject]@{status='SCHEDULING';runId=$plan.runId;qaManifestSha256=$plan.qaManifestSha256;taskName=$plan.taskName;cleanup=$false;passed=$false}
  Write-R4AtomicJson -Path $plan.wrapperPath -Value $report -NewFile
  try{
    Register-R4ScheduledPlan -Plan $plan
    $report=Wait-R4ScheduledResult -Plan $plan
  }catch{
    $report=[pscustomobject]@{schemaVersion=1;status='FAILED';task=$plan.task;scope=$plan.scope;runId=$plan.runId;taskName=$plan.taskName;qaManifestSha256=$plan.qaManifestSha256
      error=$_.Exception.Message;cleanup=$false;passed=$false;failureEvidencePreserved=$true;retryPerformed=$false}
  }
  Write-R4AtomicJson -Path $plan.wrapperPath -Value $report
  $report
}
if($MyInvocation.InvocationName -ne '.'){
  $ErrorActionPreference='Stop'
  try{
    if(-not $QaManifestPath -or -not $QaManifestSha256){throw 'EXACT_QA_ARGUMENTS_REQUIRED'}
    $report=Invoke-R4Scheduler -QaManifestPath $QaManifestPath -QaManifestSha256 $QaManifestSha256 -ScriptRoot $PSScriptRoot
    ConvertTo-Json -InputObject $report -Depth 40 -Compress
    if($report.status -eq 'PENDING'){exit 3}
    if($report.status -eq 'COMPLETE' -and $report.passed){exit 0}
    exit 1
  }catch{[Console]::Error.WriteLine('R4_SCHEDULER_FAILED: '+$_.Exception.Message);exit 2}
}

