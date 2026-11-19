param(
 [Parameter(Mandatory=$true)][string]$Root,
 [Parameter(Mandatory=$true)][string]$ManifestSha256,
 [Parameter(Mandatory=$true)][string]$AuthorizationSha256,
 [Parameter(Mandatory=$true)][string]$StageNonce
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$script:P2ExitRun = 'p2-exit-measurement-20261119-03'
$script:P2ExitTask = 'WB08-P2-EXIT-MEASUREMENT-20261119-03'
$script:P2ExitAccount = 'DESKTOP-NTBK127\小李'
$script:P2ExitRoot = 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\' + $script:P2ExitRun
$script:P2ExitCommit = '4b2848b05a83c6e992fabaae12911f0b9d4ef3bb'
$script:P2ExitSources = [ordered]@{
 'recorder.ps1' = 'd56304b5a3d2f58da61ed158ded2b45a92f50c8bbe62945eddf2749328cdf924'
 'runner.ps1' = 'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e'
 'provider.ps1' = 'c195f08736de2bed65e1aff017e3c749caf7a0ed78ed9293c4349b82d1ad2430'
 'query-pin.cs' = 'f4bbfa076e673c4b8ad2ebb83daef19b9ac722c760da36107ae0f7659adacd10'
 'process-snapshot.cs' = 'f1db60b92a4071585863fff7a1bc3a2431c6dfc6ca75fefdb943e9230a7e6a03'
 'window-metadata.cs' = '4461e8efc27a9b7b09fb50f993196e31dfa75da63f9df1c7397bb82b19ae33ac'
}
$script:P2ExitPriorPins = [ordered]@{
 priorResultSha256 = '055b1d3de8063057a9677e4e9a3d454c688916d824512e31b3db7c5b29eb0711'
 priorManifestSha256 = 'f48f348047619757d7edcc05c129d4f9736c26d945749e41ccbd3a84cfbe3db3'
 priorCleanupSha256 = 'e82a1cab8f93d7cdabe2226867be9b88577b94fbdc2b7c52e3d848ed8c3437dc'
 priorManualCloseSha256 = '63cba035ea3a7c6bd1cf017531fa5e2136424362aba0f2b9f2cf3ef04e7ab644'
 firstExitResultSha256 = '544337f7ac2210019241962c396888555e9185a1bdf0a008ba7c10e7c60c43f1'
 firstExitClaimSha256 = 'ed455c29d443efc42fef2be575e88338fdfbfaf539f9743ddc8b0193916d8e8d'
 firstExitCleanupSha256 = 'e0a35aa8a4fb4c3e0ce5b57d0559ab29452263d4dd5ec7b2d19012deac6a4cf2'
 secondExitResultSha256 = '00350378a8618a6ba89f4f80108dc98d50530c9313302b9751c13e58b1704190'
 secondExitClaimSha256 = 'ad8749ce93f7f7f0016b026a4f36eb2cbcc505eb667aeff060d88efc59425002'
 secondExitCleanupSha256 = '3ab5477c7b00ab999d5370e3c190d4585a543a0b8541daf1465ff1bdfc1388d2'
}
$script:P2ExitWarmupFields = [ordered]@{
 AcquirePin = 'warmupAcquirePinMs'
 Query = 'warmupQueryMs'
 Owner = 'warmupOwnerMs'
 WindowApi = 'warmupWindowApiMs'
 ProviderMetadata = 'warmupProviderMetadataMs'
 ExitProof = 'warmupExitProofMs'
 ReleaseTemporaryPin = 'warmupReleaseTemporaryPinMs'
 Total = 'warmupInternalTotalMs'
}
$script:P2ExitReasons = @('SOURCE_EXCEPTION','WARMUP_LIMIT','FRAME_LIMIT','RECORD_ORDER','PROOF_INVALID','SAMPLE_TIMEOUT',
 'P2_PROVIDER_WARMUP_CLOCK_INVALID','P2_PROVIDER_WARMUP_SOURCE_LAGGED','P2_PROVIDER_WARMUP_TOTAL_LAGGED',
 'P2_PROVIDER_WARMUP_EXIT_UNPROVEN','P2_RECORDER_CLOCK_INVALID','P2_RECORDER_PROVIDER_CONTRACT','P2_RECORDER_CALL_LAGGED',
 'P2_RECORDER_CAPTURE_DEADLINE','P2_RECORDER_POLL_LAGGED','P2_RECORDER_CAPABILITY_UNPROVEN','P2_RECORDER_SNAPSHOT_INCOMPLETE',
 'P2_RECORDER_ROW_INVALID','P2_RECORDER_PIN_IDENTITY_INVALID','P2_RECORDER_FRAME_LIMIT','P2_RECORDER_RECORD_LIMIT',
 'P2_RECORDER_EXIT_UNAVAILABLE','P2_PROVIDER_EXIT_CLOCK_INVALID','P2_PROVIDER_EXIT_FUTURE','P2_PROVIDER_EXIT_UNAVAILABLE',
 'P2_PROVIDER_PIN_REQUIRED','P2_PROVIDER_METADATA_INVALID','P2_PROVIDER_BIRTH_RACED','P2_PROVIDER_ROW_RACED',
 'P2_PROVIDER_WINDOW_RACED','P2_PROVIDER_ARGUMENTS_UNAVAILABLE','P2_PROVIDER_ROLE_UNAPPROVED','P2_RECORDER_PROPERTY_UNAVAILABLE',
 'P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_SNAPSHOT_IDENTITY_RACED','P2_RECORDER_ROLE_INVALID')
$script:P2ExitSubstages = @('CALL_PRECHECK','PROVIDER_CALL','CALL_POSTCHECK','PIN_PROOF','WALL_BRACKET','PROOF_VALIDATE',
 'UTC_NOW','RECORD','FRAME_POSTCHECK','SOURCE_QUERY','SOURCE_OWNER','SOURCE_SCHEMA','SOURCE_WINDOW','PROPERTY_READ',
 'IDENTITY_BIND','ARGUMENT_ROLE','NODE_VALIDATE')
$script:P2ExitFields = @('PROVIDER','CLOCK','CALL_DURATION','CAPTURE_BUDGET','PIN','CHECKED','EXITED','BIRTH_UTC','CHECKED_UTC','EXIT_UTC','UTC_NOW','RECORD',
 'BEFORE_CLOCK','AFTER_CLOCK','CLOCK_REVERSED','BEFORE_UTC','AFTER_UTC','UTC_REVERSED','UTC_DURATION','CLOCK_DRIFT','CHECKED_AFTER_NOW',
 'CHECKED_BEFORE_BIRTH','EXIT_BEFORE_BIRTH','EXIT_AFTER_CHECK','QUERY_ROWS','OWNER_STATUS','OWNER_DOMAIN','OWNER_USER','PID','PARENT_PID',
 'SESSION','ACCOUNT','EXE','ARGUMENT_TEXT','HWND','VISIBLE','WINDOW_PID','DEPENDENCIES','IDENTITY','ROW_BINDING','WINDOW_API','ARGUMENT_KIND','ROLE')
$script:P2ExitNativeReasons = @('P2_QUERY_PIN_NOT_HELD','P2_QUERY_PIN_WAIT_FAILED','P2_QUERY_PIN_WAIT_UNEXPECTED','P2_QUERY_PIN_TIMES_FAILED',
 'P2_QUERY_PIN_IDENTITY_CHANGED','P2_QUERY_PIN_EXIT_INVALID','P2_QUERY_PIN_API_FAILED')

function Get-P2ExitPlainItem([string]$Path) {
 $first = Get-Item -LiteralPath $Path -Force
 for ($item = $first; $null -ne $item; $item = $(if ($item.PSIsContainer) {$item.Parent} else {$item.Directory})) {
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'EXIT_REPARSE' }
 }
 $first
}

function Get-P2ExitDigest($InputObject) {
 $hash = [Security.Cryptography.SHA256]::Create()
 try { ([BitConverter]::ToString($hash.ComputeHash($InputObject))).Replace('-','').ToLowerInvariant() }
 finally { $hash.Dispose() }
}

function Open-P2ExitInput([string]$Directory,[string]$Name,$Locks) {
 $file = Get-P2ExitPlainItem (Join-Path $Directory $Name)
 if ($file.PSIsContainer) { throw 'EXIT_INPUT_FILE' }
 $stream = [IO.File]::Open($file.FullName,'Open','Read','Read')
 $Locks.Add($stream)
 if ($stream.Length -lt 1 -or $stream.Length -gt 1048576) { throw 'EXIT_INPUT_SIZE' }
 $digest = Get-P2ExitDigest $stream
 $stream.Position = 0
 [pscustomobject]@{stream=$stream;sha256=$digest;bytes=$stream.Length}
}

function Read-P2ExitText($File) {
 $reader = [IO.StreamReader]::new($File.stream,[Text.UTF8Encoding]::new($false,$true),$false,4096,$true)
 try { $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Assert-P2ExitKeys($Value,[string[]]$Keys) {
 if ($Value -isnot [pscustomobject]) { throw 'EXIT_INPUT_OBJECT' }
 $props = @($Value.PSObject.Properties)
 if ($props.Count -ne $Keys.Count -or @($props | Where-Object { $_.Name -cnotin $Keys }).Count) { throw 'EXIT_INPUT_KEYS' }
}

function Assert-P2ExitValues($Value,$Expected,[string[]]$Extra=@()) {
 Assert-P2ExitKeys $Value (@($Expected.Keys)+$Extra)
 foreach ($key in $Expected.Keys) {
  $actual = $Value.PSObject.Properties[$key].Value
  if ($null -eq $actual -or $actual.GetType() -ne $Expected[$key].GetType() -or $actual -cne $Expected[$key]) {
   throw 'EXIT_INPUT_VALUE'
  }
 }
}

function Read-P2ExitInputs([string]$Directory,$Binding,$Locks) {
 $toolNames = @('probe.ps1') + @($script:P2ExitSources.Keys)
 $allowed = $toolNames + @('manifest.json','authorization.json','stage.claim.json','dispatch.claim.json')
 $items = @(Get-ChildItem -LiteralPath $Directory -Force)
 if ($items.Count -ne $allowed.Count -or @($items | Where-Object {$_.PSIsContainer -or $_.Name -cnotin $allowed}).Count) {
  throw 'EXIT_INITIAL_COLLISION'
 }
 $manifestFile = Open-P2ExitInput $Directory 'manifest.json' $Locks
 $authFile = Open-P2ExitInput $Directory 'authorization.json' $Locks
 if ($manifestFile.sha256 -cne $Binding.manifestSha256 -or $authFile.sha256 -cne $Binding.authorizationSha256) { throw 'EXIT_DOCUMENT_PIN' }
 $manifest = (Read-P2ExitText $manifestFile) | ConvertFrom-Json
 $identity = @{schemaVersion=1;run=$script:P2ExitRun;task=$script:P2ExitTask}
 Assert-P2ExitValues $manifest ($identity + @{kind='WB08_P2_EXIT_MEASUREMENT_MANIFEST';reviewedCommit=$script:P2ExitCommit}) @('files')
 if ($manifest.files -isnot [array] -or $manifest.files.Count -ne $toolNames.Count) { throw 'EXIT_MANIFEST_FILES' }
 $auth = (Read-P2ExitText $authFile) | ConvertFrom-Json
 $expectedAuth = $identity + @{maxMeasurements=1;productStartsAllowed=0;uiaSamplesAllowed=0;permitAllowed=$false;manifestSha256=$Binding.manifestSha256}
 foreach ($key in $script:P2ExitPriorPins.Keys) { $expectedAuth[$key] = $script:P2ExitPriorPins[$key] }
 Assert-P2ExitValues $auth $expectedAuth
 $pins = $identity + @{manifestSha256=$Binding.manifestSha256;authorizationSha256=$Binding.authorizationSha256}
 $stage = (Read-P2ExitText (Open-P2ExitInput $Directory 'stage.claim.json' $Locks)) | ConvertFrom-Json
 Assert-P2ExitValues $stage ($pins + @{root=$Directory;nonce=$Binding.stageNonce})
 $dispatch = (Read-P2ExitText (Open-P2ExitInput $Directory 'dispatch.claim.json' $Locks)) | ConvertFrom-Json
 Assert-P2ExitValues $dispatch ($pins + @{stageNonce=$Binding.stageNonce;taskArgumentSha256=$Binding.taskArgumentSha256})
 $sources = @{}
 for ($i=0; $i -lt $toolNames.Count; $i++) {
  $name = $toolNames[$i]
  $pin = $manifest.files[$i]
  Assert-P2ExitKeys $pin @('name','bytes','sha256')
  if ($pin.name -isnot [string] -or $pin.name -cne $name -or $pin.bytes -isnot [int] -or
      $pin.sha256 -isnot [string] -or $pin.sha256 -cnotmatch '^[a-f0-9]{64}\z' -or
      ($i -gt 0 -and $pin.sha256 -cne $script:P2ExitSources[$name])) { throw 'EXIT_SOURCE_PIN' }
  $file = Open-P2ExitInput $Directory $name $Locks
  if ($file.sha256 -cne $pin.sha256 -or $file.bytes -ne $pin.bytes) { throw 'EXIT_SOURCE_DIGEST' }
  if ($name -cin @('recorder.ps1','provider.ps1')) { $sources[$name] = Read-P2ExitText $file }
 }
 $sources
}

function Get-P2ExitContext {
 $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
 $process = [Diagnostics.Process]::GetCurrentProcess()
 try {
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  [pscustomobject]@{
   identity=$identity.Name;session=$process.SessionId;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
   version=$PSVersionTable.PSVersion;apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString()
   policy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List)
   arguments=[Environment]::GetCommandLineArgs()
  }
 } finally { $process.Dispose();$identity.Dispose() }
}

function Assert-P2ExitContext($Context) {
 if ($Context.identity -cne $script:P2ExitAccount -or $Context.session -isnot [int] -or $Context.session -ne 1 -or
     $Context.elevated -isnot [bool] -or $Context.elevated -or $Context.version -isnot [version] -or
     $Context.version.Major -ne 5 -or $Context.version.Minor -ne 1 -or $Context.apartment -cne 'STA' -or
     $Context.policy -cne 'Restricted' -or $null -ne $Context.processPolicy) { throw 'EXIT_CONTEXT' }
 $scopes = @($Context.scopes)
 if ($scopes.Count -ne 5 -or @($scopes | Where-Object {[string]$_.ExecutionPolicy -cne 'Undefined'}).Count -or
     (@($scopes | ForEach-Object {[string]$_.Scope} | Sort-Object) -join ',') -cne 'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy') {
  throw 'EXIT_POLICY_SCOPES'
 }
 $argv = $Context.arguments
 if ($argv -isnot [string[]] -or $argv.Count -ne 8 -or ($argv[1..6] -join ' ') -cne '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand' -or
     $argv[7] -cnotmatch '^[A-Za-z0-9+/]+={0,2}\z') { throw 'EXIT_TASK_ARGUMENTS' }
}

function Assert-P2ExitOffline($Adapters) {
 if ($Adapters -isnot [array] -or @($Adapters | Where-Object {$_.Name -ceq 'Ethernet0'}).Count -ne 1 -or
     @($Adapters | Where-Object {[string]$_.Status -cne 'Disconnected'}).Count) { throw 'EXIT_OFFLINE' }
}

function Write-P2ExitReceipt([string]$Directory,[string]$Name,$Value) {
 $null = Get-P2ExitPlainItem $Directory
 $bytes = [Text.UTF8Encoding]::new($false,$true).GetBytes(($Value | ConvertTo-Json -Compress))
 $stream = [IO.File]::Open((Join-Path $Directory $Name),'CreateNew','Write','None')
 try { $stream.Write($bytes,0,$bytes.Length);$stream.Flush($true) } finally { $stream.Dispose() }
}

function Read-P2ExitUtc([string]$Value) {
 if ($Value -cnotmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z\z') { throw 'PROOF_INVALID' }
 $utc = [DateTime]::ParseExact($Value,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
 if ($utc.Kind -ne [DateTimeKind]::Utc) { throw 'PROOF_INVALID' }
 $utc
}

function Set-P2ExitMeasurementFailure($Result,[string]$Code,[string]$Stage,$Record,$Native) {
 $Result.errorCode = $Code
 if ($Stage -cin @('BASELINE','SNAPSHOT','PIN','METADATA','EXIT','PROBE')) {
  $stageFromRecorder = $Native.stage
  if ($stageFromRecorder -cin @('SNAPSHOT','PIN','METADATA','EXIT')) { $Stage = $stageFromRecorder }
  elseif ($Stage -ceq 'PROBE') { $Stage = 'BASELINE' }
 }
 $Result.errorStage = $Stage
 $reason = $Native.reasonCode
 $substage = if ($Stage -ceq 'EXIT') {$Native.exitSubstage} elseif ($Stage -ceq 'METADATA') {$Native.metadataSubstage}
 if ($reason -cnotin $script:P2ExitReasons) { $reason = $Record.Exception.Message }
 $Result.reasonCode = if ($reason -cin $script:P2ExitReasons) {$reason} else {'SOURCE_EXCEPTION'}
 if ($substage -cin $script:P2ExitSubstages) { $Result.substageCode = $substage }
 if ($Stage -ceq 'EXIT' -and $Native.exitOperation -cin @('EXIT_PROOF','UTC_NOW')) { $Result.operationCode = $Native.exitOperation }
 if ($Native.fieldCode -cin $script:P2ExitFields) { $Result.fieldCode = $Native.fieldCode }
 if ($Result.operationCode -ceq 'EXIT_PROOF' -and $Result.substageCode -ceq 'PIN_PROOF' -and $Native.nativeReasonCode -cin $script:P2ExitNativeReasons) {
  $Result.nativeReasonCode = $Native.nativeReasonCode
 }
}

function Invoke-P2ExitMeasurement([string]$ModuleRoot,$Sources,$Context,$Result) {
 $fixture = Join-Path ([IO.Path]::GetTempPath()) ('wb08-p2-exit-sample-'+[guid]::NewGuid().ToString('N'))
 $fixtureScript = Join-Path $fixture 'start-portable.cmd'
 $provider=$state=$child=$inputPipe=$outputPipe=$null
 $fixtureLocks=[Collections.Generic.List[IO.FileStream]]::new()
 $fixtureCreated=$fixtureFileCreated=$stdinClosed=$false
 $stage='SETUP';$code='NATIVE_SETUP_UNPROVEN'
 $observe=@{pid=0;phase='BASELINE';timing=@{}}
 try {
  . ([scriptblock]::Create($Sources['recorder.ps1']))
  . ([scriptblock]::Create($Sources['provider.ps1']))
  $null = Get-P2ExitPlainItem ([IO.Path]::GetDirectoryName($fixture))
  $null = New-Item -ItemType Directory -Path $fixture
  $fixtureCreated = $true
  $fixtureFile = [IO.File]::Open($fixtureScript,'CreateNew','Write','None')
  $fixtureFileCreated = $true
  try {
   $bytes = [Text.Encoding]::ASCII.GetBytes("@echo off`r`necho READY`r`nset /p fixture=`r`nexit /b 0`r`n")
   $fixtureFile.Write($bytes,0,$bytes.Length)
  } finally { $fixtureFile.Dispose() }
  $lockedFixture = Open-P2ExitInput $fixture 'start-portable.cmd' $fixtureLocks
  if ($lockedFixture.sha256 -cne (Get-P2ExitDigest $bytes)) { throw 'PROOF_INVALID' }
  $startInfo = [Diagnostics.ProcessStartInfo]::new((Join-Path $env:SystemRoot 'System32\cmd.exe'),'/d /c start-portable.cmd')
  $startInfo.WorkingDirectory=$fixture;$startInfo.UseShellExecute=$false;$startInfo.CreateNoWindow=$true
  $startInfo.RedirectStandardInput=$true;$startInfo.RedirectStandardOutput=$true
  $child=[Diagnostics.Process]::new();$child.StartInfo=$startInfo
  $config = @{install=$fixture;account=$Context.identity;session=$Context.session;pollMs=20;maxGapMs=100;maxCallMs=100
   maxCaptureMs=1500;maxFrames=3;maxPins=1;maxRecords=16}
  $state = New-P2RecorderState $config
  $provider = New-P2NativeProvider $config -ModuleRoot $ModuleRoot

  $stage='WARMUP';$code='WARMUP_UNPROVEN';$timing=$null
  $watch=[Diagnostics.Stopwatch]::StartNew()
  try { $warmed = & $provider.MetadataWarmup ([ref]$timing) }
  finally {
   $Result.warmupMs = [Math]::Round($watch.Elapsed.TotalMilliseconds,3)
   if ($timing -is [Collections.Specialized.OrderedDictionary]) {
    foreach ($segment in $script:P2ExitWarmupFields.Keys) {
     $ms=$timing[$segment]
     if ($ms -is [double] -and ![double]::IsNaN($ms) -and $ms -ge 0 -and $ms -le 600000) {
      $Result[$script:P2ExitWarmupFields[$segment]] = [Math]::Round($ms,3)
     }
    }
   }
  }
  if ($warmed -isnot [bool] -or !$warmed -or
      @($script:P2ExitWarmupFields.Values | Where-Object {$null -eq $Result[$_]}).Count) { throw 'PROOF_INVALID' }
  if ($Result.warmupMs -gt 300) { throw 'WARMUP_LIMIT' }

  # Keep real Toolhelp rows and audits. Only this process can be admitted as a candidate.
  foreach ($method in @('Snapshot','Pin','Metadata','Exit','UtcNow')) {
   $native = $provider[$method]
   $provider[$method] = {
    $watch=[Diagnostics.Stopwatch]::StartNew()
    try {
     $value = & $native @args
     if ($method -ceq 'Snapshot') {
      foreach ($row in $value.rows) {
       if ($row.pid -ne $observe.pid -and $row.name -in @('cmd.exe','electron.exe')) { $row.name='fixture-excluded.exe' }
      }
     }
     $value
    } finally { $observe.timing[$observe.phase+$method] = [Math]::Round($watch.Elapsed.TotalMilliseconds,3) }
   }.GetNewClosure()
  }
  $stage='BASELINE';$code='READINESS_UNPROVEN'
  Initialize-P2Recorder $state $provider
  $Result.baselineFrames = $state.frameCount
  if ($state.status -cne 'READY' -or $state.frameCount -ne 2 -or $state.pins.Count -or
      ($state.records.kind -join ',') -cne 'PROBE,SNAPSHOT,SNAPSHOT,READY') { throw 'RECORD_ORDER' }
  $Result.baselineReady = $true

  $stage='SAMPLE_START';$code='SAMPLE_START_UNPROVEN'
  if (!$child.Start()) { throw 'PROOF_INVALID' }
  $Result.sampleStarts=1;$observe.pid=$child.Id
  $inputPipe=$child.StandardInput;$outputPipe=$child.StandardOutput
  $ready=$outputPipe.ReadLineAsync()
  if (!$ready.Wait(3000)) { throw 'SAMPLE_TIMEOUT' }
  if ($ready.Result -cne 'READY') { throw 'PROOF_INVALID' }

  # Begin the fresh first capture frame at this controlled entry, as in the native fixture.
  $state=New-P2RecorderState $config
  $stage='SNAPSHOT';$code='CAPTURE_UNPROVEN';$observe.phase='LIVE'
  $state.captureStart = & $provider.Clock
  $watch=[Diagnostics.Stopwatch]::StartNew()
  try {
   Read-P2RecorderFrame $state $provider
   Update-P2RecorderExits $state $provider
   Assert-P2RecorderBudget $state (Read-P2RecorderClock $state $provider)
  } catch {
   Set-P2RecorderFailure $state 'CAPTURE_UNPROVEN' $state.stage $_ $state.activePid
   throw
  } finally {
   $Result.frameMs=[Math]::Round($watch.Elapsed.TotalMilliseconds,3)
   $Result.captureFrames=$state.frameCount
   if ($null -ne $state.lastFrame) { $Result.frameGuardMs=$state.lastClock-$state.lastFrame }
  }
  $stage='EXIT';$code='LIVE_PROOF_UNPROVEN'
  if ($state.nodes.Count -ne 1 -or $state.pins.Count -ne 1 -or ($state.records.kind -join ',') -cne 'SNAPSHOT,PIN,METADATA,EXIT_CHECK') { throw 'RECORD_ORDER' }
  $node=$state.nodes[0]
  if ($node.mainPid -ne $observe.pid -or $node.role -cne 'CMD' -or $node.exited -isnot [bool] -or
      $node.exitSource -cne 'RETAINED_QUERY_PIN_EXIT_CONTRACT') { throw 'PROOF_INVALID' }
  $liveUtc=Read-P2ExitUtc $node.exitCheckedUtc
  $Result.liveChecked=$true;$Result.liveExited=$node.exited;$Result.liveCheckedUtc=$node.exitCheckedUtc
  if ($node.exited -or $null -ne $node.exitUtc) { throw 'PROOF_INVALID' }

  $stage='STDIN';$code='SAMPLE_EXIT_UNPROVEN';$watch=[Diagnostics.Stopwatch]::StartNew()
  try {
   $inputPipe.Close();$stdinClosed=$true
   if (!$child.WaitForExit(3000) -or !$child.HasExited) { throw 'SAMPLE_TIMEOUT' }
   $Result.sampleExited=$true
   if ($child.ExitCode -ne 0) { throw 'PROOF_INVALID' }
  } finally { $Result.stdinCloseWaitMs=[Math]::Round($watch.Elapsed.TotalMilliseconds,3) }

  $stage='EXIT';$code='EXIT_PROOF_UNPROVEN';$observe.phase='EXITED'
  try { Update-P2RecorderExits $state $provider }
  catch { Set-P2RecorderFailure $state 'CAPTURE_UNPROVEN' $state.stage $_ $state.activePid;throw }
  if (($state.records.kind -join ',') -cne 'SNAPSHOT,PIN,METADATA,EXIT_CHECK,EXIT_CHECK' -or
      $node.exited -isnot [bool] -or $node.exitSource -cne 'RETAINED_QUERY_PIN_EXIT_CONTRACT') { throw 'PROOF_INVALID' }
  $checkedUtc=Read-P2ExitUtc $node.exitCheckedUtc
  if ($checkedUtc -lt $liveUtc) { throw 'PROOF_INVALID' }
  if ($node.exited) {
   $exitUtc=Read-P2ExitUtc $node.exitUtc
   if ($exitUtc -lt $liveUtc -or $exitUtc -gt $checkedUtc) { throw 'PROOF_INVALID' }
   $Result.exitUtc=$node.exitUtc
  }
  $Result.exitChecked=$true;$Result.exited=$node.exited;$Result.checkedUtc=$node.exitCheckedUtc
  if (!$node.exited -or $exitUtc.ToFileTimeUtc() -ne $child.ExitTime.ToUniversalTime().ToFileTimeUtc()) { throw 'PROOF_INVALID' }
  $Result.exactFiletimeUtc=$true
  if (@($observe.timing.Values | Where-Object {$_ -gt 100}).Count -or $Result.frameGuardMs -gt 100) { throw 'FRAME_LIMIT' }
  $Result.outcome='PASS'
 } catch {
  Set-P2ExitMeasurementFailure $Result $code $stage $_ $state.failure
 } finally {
  $Result.snapshotMs=$observe.timing.LIVESnapshot;$Result.pinMs=$observe.timing.LIVEPin;$Result.metadataMs=$observe.timing.LIVEMetadata
  $Result.liveExitMs=$observe.timing.LIVEExit;$Result.liveUtcNowMs=$observe.timing.LIVEUtcNow
  $Result.exitedExitMs=$observe.timing.EXITEDEXit;$Result.exitedUtcNowMs=$observe.timing.EXITEDUtcNow
  $clean=$true
  if ($null -ne $provider) {
   try {
    Stop-P2Recorder $state $provider
    if ($state.cleanup.checked) { $Result.remainingHandles=$state.cleanup.remaining.Count }
    if (!$state.cleanup.verified) { $clean=$false }
   } catch { $clean=$false }
  } else { $Result.remainingHandles=0 }
  if ($Result.sampleStarts) {
   try {
    if (!$stdinClosed) { $child.StandardInput.Close();$stdinClosed=$true }
    if (!$Result.sampleExited) { $Result.sampleExited=$child.WaitForExit(3000) -and $child.HasExited }
    if (!$Result.sampleExited) { $clean=$false }
   } catch { $clean=$false }
  }
  try { if ($null -ne $outputPipe) { $outputPipe.Dispose() } } catch { $clean=$false;$Result.remainingHandles=$null }
  try { if ($null -ne $child) { $child.Dispose() } } catch { $clean=$false;$Result.remainingHandles=$null }
  foreach ($lock in $fixtureLocks) {
   try { $lock.Dispose() } catch { $clean=$false;$Result.remainingHandles=$null }
  }
  if ($fixtureCreated) {
   try {
    if ($fixtureFileCreated) { [IO.File]::Delete($fixtureScript) }
    [IO.Directory]::Delete($fixture)
   } catch { $clean=$false }
  }
  $Result.cleanupVerified=$clean
  if (!$clean) {
   $Result.outcome='FAIL'
   if (!$Result.errorCode) { $Result.errorCode='CLEANUP_UNPROVEN';$Result.errorStage='CLEANUP';$Result.reasonCode='SOURCE_EXCEPTION' }
  }
 }
}

function Invoke-P2ExitProbe([string]$Directory,[string]$Digest,[string]$AuthDigest,[string]$Nonce) {
 if ($Directory -cne $script:P2ExitRoot -or [IO.Path]::GetFullPath($Directory) -cne $Directory -or
     $Digest -cnotmatch '^[a-f0-9]{64}\z' -or $AuthDigest -cnotmatch '^[a-f0-9]{64}\z' -or
     $Nonce -cnotmatch '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\z') { throw 'EXIT_ENTRY_BINDING' }
 $rootItem=Get-P2ExitPlainItem $Directory
 if (!$rootItem.PSIsContainer -or (Test-Path -LiteralPath (Join-Path $Directory 'measurement.claim.json')) -or
     (Test-Path -LiteralPath (Join-Path $Directory 'result.json'))) { throw 'EXIT_REPLAY' }
 $result=[ordered]@{
  schemaVersion=1;kind='WB08_P2_EXIT_MEASUREMENT_RESULT';run=$script:P2ExitRun;task=$script:P2ExitTask
  manifestSha256=$Digest;authorizationSha256=$AuthDigest;stageNonce=$Nonce
  status='BLOCKED';outcome=$null;measurements=0;maxMeasurements=1;sampleStarts=0;productStarts=0;uiaSamples=0;permits=0
  claimUtc=$null;warmupMs=$null;baselineFrames=0;baselineReady=$false;captureFrames=0
  snapshotMs=$null;pinMs=$null;metadataMs=$null;liveExitMs=$null;liveUtcNowMs=$null;frameMs=$null;frameGuardMs=$null
  liveChecked=$false;liveExited=$false;liveCheckedUtc=$null;stdinCloseWaitMs=$null;exitedExitMs=$null;exitedUtcNowMs=$null
  exitChecked=$false;exited=$false;exitUtc=$null;checkedUtc=$null;exactFiletimeUtc=$false
  sampleExited=$false;cleanupVerified=$false;remainingHandles=$null;errorCode='CONTEXT_UNPROVEN';errorStage='PREFLIGHT'
  reasonCode=$null;substageCode=$null;operationCode=$null;fieldCode=$null;nativeReasonCode=$null
 }
 foreach ($field in $script:P2ExitWarmupFields.Values) { $result[$field]=$null }
 try {
  $context=Get-P2ExitContext
  Assert-P2ExitContext $context
  $result.errorCode='OFFLINE_UNPROVEN'
  Assert-P2ExitOffline @(Get-NetAdapter -ErrorAction Stop)
 } catch { Write-P2ExitReceipt $Directory 'result.json' $result;return }
 $binding=@{manifestSha256=$Digest;authorizationSha256=$AuthDigest;stageNonce=$Nonce
  taskArgumentSha256=(Get-P2ExitDigest ([Text.Encoding]::UTF8.GetBytes(($context.arguments[1..7] -join ' '))))}
 $locks=[Collections.Generic.List[IO.FileStream]]::new()
 try {
  $sources=Read-P2ExitInputs $Directory $binding $locks
  $utc=[DateTime]::UtcNow.ToString('o',[Globalization.CultureInfo]::InvariantCulture)
  Write-P2ExitReceipt $Directory 'measurement.claim.json' ([ordered]@{
   schemaVersion=1;run=$result.run;task=$result.task;manifestSha256=$Digest;authorizationSha256=$AuthDigest;stageNonce=$Nonce
   maxMeasurements=1;productStarts=0;uiaSamples=0;permits=0;utc=$utc
  })
  $result.claimUtc=$utc;$result.measurements=1;$result.outcome='FAIL';$result.errorCode=$result.errorStage=$null
  Invoke-P2ExitMeasurement $Directory $sources $context $result
 } finally { foreach ($lock in $locks) { $lock.Dispose() } }
 $result.status=if ($result.cleanupVerified) {'OBSERVED'} else {'CLEANUP_ERROR'}
 Write-P2ExitReceipt $Directory 'result.json' $result
}

try { Invoke-P2ExitProbe $Root $ManifestSha256 $AuthorizationSha256 $StageNonce }
catch { [Console]::Error.WriteLine('P2_EXIT_PROBE_BLOCKED');exit 1 }
