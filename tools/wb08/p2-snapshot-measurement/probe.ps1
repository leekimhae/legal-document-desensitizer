param(
 [string]$Root,
 [string]$ManifestSha256,
 [string]$AuthorizationSha256,
 [string]$StageNonce
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'

$script:P2SnapshotRun = 'p2-snapshot-measurement-20261119-03'
$script:P2SnapshotTask = 'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-03'
$script:P2SnapshotAccount = 'DESKTOP-NTBK127\小李'
$script:P2SnapshotRoot = 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\' + $script:P2SnapshotRun
$script:P2SnapshotPriorResult = 'a612ad9d33f820c9727026c6d75cbc1f9d524c585ab372016dca469bffdf0857'
$script:P2SnapshotPriorManifest = '3cf6c6ca970b7026e86235157e97216da7eb0d861641930f91dff598775c7713'
$script:P2SnapshotPriorCleanup = 'd91c50b92d0aa0117707fa748d09daa39bd3536f50e12eeed3189b455d9d23cf'
$script:P2SnapshotFixed = [ordered]@{
 'snapshot-measurement.ps1' = '12fce8f4064614bcc5feb66875091ba3feab7255ac6cbd6b9f46cb27c8711c5e'
 'recorder.ps1' = '13aa309991b4214f90a3a45acd000244b77e2bb00e81890471ddf6f961604b3a'
 'runner.ps1' = 'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e'
 'provider.ps1' = 'c926f90f71ae9549e1bf4396a3de455943109ae2caf29d041ab20e20445418f7'
 'query-pin.cs' = '99a7b62709d06ffbe394d4b98f45a62b33d5f1f0279711d43d6a2f45d815694e'
 'process-snapshot.cs' = 'f1db60b92a4071585863fff7a1bc3a2431c6dfc6ca75fefdb943e9230a7e6a03'
 'window-metadata.cs' = '4461e8efc27a9b7b09fb50f993196e31dfa75da63f9df1c7397bb82b19ae33ac'
}
$script:P2SnapshotReasons = @(
 'ROW_INVALID','KNOWN_IDENTITY_DRIFT','CAPTURE_DEADLINE','FRAME_LIMIT','POLL_LAGGED+ENTRY','CALL_LAGGED',
 'SNAPSHOT_INCOMPLETE','POLL_LAGGED+RETURN','CLOCK_INVALID','OTHER_UNPROVEN','NOT_REPRODUCED'
)
$script:P2SnapshotPhases = @('BASELINE','READY_REFRESH','CAPTURE')
$script:P2SnapshotChecks = @(
 'TICK_END','SOURCE_PRECHECK','SOURCE_RETURN','CALL_LIMIT','FRAME_ENTRY','ENTRY_GAP','FRAME_LIMIT',
 'RETURN_GAP','BOOKED','ROWS_START','ROWS_END','FRAME_END','READY_FRESHNESS'
)

function Assert-P2SnapshotShape($Value, [string[]]$Keys) {
 if ($Value -is [Collections.Specialized.OrderedDictionary]) {
  $actual = @($Value.Keys)
 } elseif ($Value -is [Management.Automation.PSCustomObject]) {
  $properties = @($Value.PSObject.Properties)
  if (@($properties | Where-Object { $_ -isnot [Management.Automation.PSNoteProperty] }).Count) {
   throw 'P2_SNAPSHOT_SCHEMA'
  }
  $actual = @($properties.Name)
 } else { throw 'P2_SNAPSHOT_SCHEMA' }
 if ($actual.Count -ne $Keys.Count -or @($actual | Where-Object { $_ -cnotin $Keys }).Count) {
  throw 'P2_SNAPSHOT_SCHEMA'
 }
}

function Assert-P2SnapshotInteger($Value, [long]$Min, [long]$Max, [switch]$Optional) {
 if ($Optional -and $null -eq $Value) { return }
 if (($Value -isnot [int] -and $Value -isnot [long]) -or $Value -lt $Min -or $Value -gt $Max) {
  throw 'P2_SNAPSHOT_SCALAR'
 }
}

function Test-P2SnapshotReason($Value, [switch]$Optional) {
 ($Optional -and $null -eq $Value) -or ($Value -is [string] -and $Value -cin $script:P2SnapshotReasons)
}

function Copy-P2SnapshotRow($Row, [bool]$Frame, [int]$MaxSequence) {
 $timeKeys = @('atMs','lastFrameMs','elapsedCaptureMs','sinceLastFrameMs')
 $keys = @('frameSequence','phase','check','reasonCode')
 if ($Frame) {
  $timeKeys = @('entryMs','previousLastFrameMs','entryGapMs','sourceStartedMs','sourceReturnedMs',
   'sourceElapsedMs','returnGapMs','bookedMs','rowStartMs','rowEndMs','rowFailureMs','frameEndMs')
  $keys = @('sequence','phase','baselineRowAllowanceMs','sourceCalled','sourceReturned','rowFailureIndex','reasonCode')
 }
 Assert-P2SnapshotShape $Row ($keys + $timeKeys)
 if ($Row.phase -isnot [string] -or $Row.phase -cnotin $script:P2SnapshotPhases -or
     !(Test-P2SnapshotReason $Row.reasonCode -Optional)) { throw 'P2_SNAPSHOT_ROW' }
 if ($Frame) {
  Assert-P2SnapshotInteger $Row.sequence 1 $MaxSequence
  Assert-P2SnapshotInteger $Row.baselineRowAllowanceMs 0 74
  Assert-P2SnapshotInteger $Row.rowFailureIndex 1 9007199254740991 -Optional
  if ($Row.sourceCalled -isnot [bool] -or $Row.sourceReturned -isnot [bool] -or
      $Row.sourceCalled -ne ($null -ne $Row.sourceStartedMs) -or
      ($Row.sourceReturned -and !$Row.sourceCalled) -or
      (!$Row.sourceReturned -and ($null -ne $Row.sourceReturnedMs -or $null -ne $Row.sourceElapsedMs))) {
   throw 'P2_SNAPSHOT_SOURCE_STATE'
  }
 } else {
  Assert-P2SnapshotInteger $Row.frameSequence 1 $MaxSequence -Optional
  Assert-P2SnapshotInteger $Row.atMs 0 9007199254740991
  if ($Row.check -isnot [string] -or $Row.check -cnotin $script:P2SnapshotChecks) { throw 'P2_SNAPSHOT_CHECK' }
 }
 foreach ($key in $timeKeys) { Assert-P2SnapshotInteger $Row.$key 0 9007199254740991 -Optional }
 $safe = [ordered]@{}
 foreach ($key in ($keys + $timeKeys)) { $safe[$key] = $Row.$key }
 [pscustomobject]$safe
}

function Copy-P2SnapshotReport($Report) {
 $keys = @('schemaVersion','reasonCode','captureStartMs','captureDeadlineMs','lastFrameMs',
  'productStarts','uiaSamples','cleanupVerified','frames','budgetChecks')
 Assert-P2SnapshotShape $Report $keys
 Assert-P2SnapshotInteger $Report.schemaVersion 1 1
 Assert-P2SnapshotInteger $Report.productStarts 0 0
 Assert-P2SnapshotInteger $Report.uiaSamples 0 0
 foreach ($key in @('captureStartMs','captureDeadlineMs','lastFrameMs')) {
  Assert-P2SnapshotInteger $Report.$key 0 9007199254740991 -Optional
 }
 if (!(Test-P2SnapshotReason $Report.reasonCode) -or $Report.cleanupVerified -isnot [bool] -or
     $Report.frames -isnot [array] -or $Report.frames.Count -gt 7 -or
     $Report.budgetChecks -isnot [array] -or $Report.budgetChecks.Count -gt 128 -or
     ($null -eq $Report.captureStartMs -and $null -ne $Report.captureDeadlineMs) -or
     ($null -ne $Report.captureStartMs -and $Report.captureDeadlineMs -ne ($Report.captureStartMs + 1500)) -or
     ($Report.reasonCode -ceq 'NOT_REPRODUCED' -and (!$Report.cleanupVerified -or $Report.frames.Count -ne 7))) {
  throw 'P2_SNAPSHOT_REPORT'
 }
 $frames = @(for ($i = 0; $i -lt $Report.frames.Count; $i++) {
  $frame = Copy-P2SnapshotRow $Report.frames[$i] $true $Report.frames.Count
  $phase = if ($i -lt 2) { 'BASELINE' } elseif ($i -eq 2) { 'READY_REFRESH' } else { 'CAPTURE' }
  if ($frame.sequence -ne ($i + 1) -or $frame.phase -cne $phase) { throw 'P2_SNAPSHOT_FRAME_ORDER' }
  $frame
 })
 $checks = @(foreach ($row in $Report.budgetChecks) {
  $check = Copy-P2SnapshotRow $row $false $frames.Count
  $check
 })
 [pscustomobject]@{
  schemaVersion = 1; reasonCode = $Report.reasonCode; captureStartMs = $Report.captureStartMs
  captureDeadlineMs = $Report.captureDeadlineMs; lastFrameMs = $Report.lastFrameMs
  productStarts = 0; uiaSamples = 0; cleanupVerified = $Report.cleanupVerified
  frames = $frames; budgetChecks = $checks
 }
}

function Get-P2SnapshotPlainItem([string]$LiteralPath) {
 $first = Get-Item -LiteralPath $LiteralPath -Force -ErrorAction Stop
 $item = $first
 while ($null -ne $item) {
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'P2_SNAPSHOT_REPARSE' }
  $item = if ($item.PSIsContainer) { $item.Parent } else { $item.Directory }
 }
 $first
}

function Open-P2SnapshotInput([string]$Directory, [string]$Name, $Locks) {
 $file = Get-P2SnapshotPlainItem (Join-Path $Directory $Name)
 if ($file.PSIsContainer) { throw 'P2_SNAPSHOT_FILE_REQUIRED' }
 # The native module reopens the fixed sources by path, so retain read-only handles through measurement.
 $stream = [IO.File]::Open($file.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
 $Locks.Add($stream)
 if ($stream.Length -le 0 -or $stream.Length -gt 1048576) { throw 'P2_SNAPSHOT_INPUT_SIZE' }
 $sha = [Security.Cryptography.SHA256]::Create()
 try { $digest = ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','').ToLowerInvariant() }
 finally { $sha.Dispose() }
 $stream.Position = 0
 [pscustomobject]@{ stream = $stream; sha256 = $digest; bytes = $stream.Length }
}

function Read-P2SnapshotText($InputFile) {
 $reader = [IO.StreamReader]::new($InputFile.stream, [Text.UTF8Encoding]::new($false,$true), $false, 4096, $true)
 try { $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Read-P2SnapshotInputs([string]$Directory, [string]$Digest, [string]$AuthDigest, [string]$Nonce, $Locks) {
 if ($Digest -cnotmatch '^[a-f0-9]{64}$' -or $AuthDigest -cnotmatch '^[a-f0-9]{64}$' -or
     $Nonce -cnotmatch '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') { throw 'P2_SNAPSHOT_BINDING' }
 $rootItem = Get-P2SnapshotPlainItem $Directory
 if (!$rootItem.PSIsContainer) { throw 'P2_SNAPSHOT_DIRECTORY_REQUIRED' }
 $toolNames = @('probe.ps1') + @($script:P2SnapshotFixed.Keys)
 $allowed = $toolNames + @('manifest.json','authorization.json','remote-root-proof.json')
 $items = @(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 if ($items.Count -ne $allowed.Count -or @($items | Where-Object { $_.PSIsContainer -or $_.Name -cnotin $allowed }).Count) {
  throw 'P2_SNAPSHOT_INITIAL_COLLISION'
 }
 $manifestFile = Open-P2SnapshotInput $Directory 'manifest.json' $Locks
 $authFile = Open-P2SnapshotInput $Directory 'authorization.json' $Locks
 if ($manifestFile.sha256 -cne $Digest -or $authFile.sha256 -cne $AuthDigest) { throw 'P2_SNAPSHOT_DOCUMENT_PIN' }
 $manifest = (Read-P2SnapshotText $manifestFile) | ConvertFrom-Json
 Assert-P2SnapshotShape $manifest @('schemaVersion','kind','run','task','files')
 Assert-P2SnapshotInteger $manifest.schemaVersion 1 1
 if ($manifest.kind -cne 'WB08_P2_SNAPSHOT_MEASUREMENT_MANIFEST' -or
     $manifest.run -cne $script:P2SnapshotRun -or $manifest.task -cne $script:P2SnapshotTask -or
     $manifest.files -isnot [array] -or $manifest.files.Count -ne $toolNames.Count) { throw 'P2_SNAPSHOT_MANIFEST' }
 $auth = (Read-P2SnapshotText $authFile) | ConvertFrom-Json
 Assert-P2SnapshotShape $auth @('schemaVersion','run','task','maxMeasurements','productStartsAllowed',
  'uiaSamplesAllowed','permitAllowed','manifestSha256','priorResultSha256','priorManifestSha256','priorCleanupSha256')
 Assert-P2SnapshotInteger $auth.schemaVersion 1 1
 Assert-P2SnapshotInteger $auth.maxMeasurements 1 1
 Assert-P2SnapshotInteger $auth.productStartsAllowed 0 0
 Assert-P2SnapshotInteger $auth.uiaSamplesAllowed 0 0
 if ($auth.run -cne $script:P2SnapshotRun -or $auth.task -cne $script:P2SnapshotTask -or
     $auth.permitAllowed -isnot [bool] -or $auth.permitAllowed -or $auth.manifestSha256 -cne $Digest -or
     $auth.priorResultSha256 -cne $script:P2SnapshotPriorResult -or
     $auth.priorManifestSha256 -cne $script:P2SnapshotPriorManifest -or
     $auth.priorCleanupSha256 -cne $script:P2SnapshotPriorCleanup) { throw 'P2_SNAPSHOT_AUTHORIZATION' }
 $proof = (Read-P2SnapshotText (Open-P2SnapshotInput $Directory 'remote-root-proof.json' $Locks)) | ConvertFrom-Json
 Assert-P2SnapshotShape $proof @('run','task','root','nonce','manifestSha256','authorizationSha256')
 if ($proof.run -cne $script:P2SnapshotRun -or $proof.task -cne $script:P2SnapshotTask -or
     $proof.root -cne $Directory -or $proof.nonce -cne $Nonce -or $proof.manifestSha256 -cne $Digest -or
     $proof.authorizationSha256 -cne $AuthDigest) { throw 'P2_SNAPSHOT_STAGE_PROOF' }
 $measurementSource = $null
 for ($i = 0; $i -lt $toolNames.Count; $i++) {
  $name = $toolNames[$i]
  $pin = $manifest.files[$i]
  Assert-P2SnapshotShape $pin @('name','bytes','sha256')
  Assert-P2SnapshotInteger $pin.bytes 1 1048576
  if ($pin.name -isnot [string] -or $pin.name -cne $name -or
      $pin.sha256 -isnot [string] -or $pin.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
      ($i -gt 0 -and $pin.sha256 -cne $script:P2SnapshotFixed[$name])) { throw 'P2_SNAPSHOT_SOURCE_PIN' }
  $file = Open-P2SnapshotInput $Directory $name $Locks
  if ($file.sha256 -cne $pin.sha256 -or $file.bytes -ne $pin.bytes) { throw 'P2_SNAPSHOT_SOURCE_DIGEST' }
  if ($name -ceq 'snapshot-measurement.ps1') { $measurementSource = Read-P2SnapshotText $file }
 }
 $measurementSource
}

function Get-P2SnapshotContext {
 $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
 $process = [Diagnostics.Process]::GetCurrentProcess()
 try {
  $principal = [Security.Principal.WindowsPrincipal]$identity
  [pscustomobject]@{
   identity = $identity.Name; session = $process.SessionId
   elevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
   version = $PSVersionTable.PSVersion; apartment = [Threading.Thread]::CurrentThread.GetApartmentState().ToString()
   policy = (Get-ExecutionPolicy).ToString(); processPolicy = $env:PSExecutionPolicyPreference
   scopes = @(Get-ExecutionPolicy -List); arguments = [Environment]::GetCommandLineArgs()
  }
 } finally { $process.Dispose(); $identity.Dispose() }
}

function Assert-P2SnapshotContext($Context) {
 if ($Context.identity -cne $script:P2SnapshotAccount -or $Context.session -isnot [int] -or $Context.session -ne 1 -or
     $Context.elevated -isnot [bool] -or $Context.elevated -or $Context.version -isnot [version] -or
     $Context.version.Major -ne 5 -or $Context.version.Minor -ne 1 -or $Context.apartment -cne 'STA' -or
     $Context.policy -cne 'Restricted' -or $null -ne $Context.processPolicy) { throw 'P2_SNAPSHOT_CONTEXT' }
 $scopes = @($Context.scopes)
 if ($scopes.Count -ne 5 -or @($scopes | Where-Object { [string]$_.ExecutionPolicy -cne 'Undefined' }).Count -or
     (@($scopes | ForEach-Object { [string]$_.Scope } | Sort-Object) -join ',') -cne 'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy') {
  throw 'P2_SNAPSHOT_POLICY_SCOPES'
 }
 $argsSeen = $Context.arguments
 if ($argsSeen -isnot [array] -or $argsSeen.Count -ne 8 -or
     ($argsSeen[1..6] -join ' ') -cne '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand' -or
     $argsSeen[7] -cnotmatch '^[A-Za-z0-9+/]+={0,2}$') { throw 'P2_SNAPSHOT_TASK_ARGUMENTS' }
}

function Assert-P2SnapshotOffline($Adapters) {
 if ($Adapters -isnot [array] -or !$Adapters.Count -or
     @($Adapters | Where-Object { [string]$_.Status -cne 'Disconnected' }).Count -or
     @($Adapters | Where-Object { $_.Name -ceq 'Ethernet0' }).Count -ne 1) { throw 'P2_SNAPSHOT_OFFLINE' }
}

function Write-P2SnapshotReceipt([string]$Directory, [string]$Name, $Value) {
 $null = Get-P2SnapshotPlainItem $Directory
 $bytes = [Text.UTF8Encoding]::new($false,$true).GetBytes(($Value | ConvertTo-Json -Depth 12))
 $stream = [IO.File]::Open((Join-Path $Directory $Name), [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
 try { $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
}

function Invoke-P2SnapshotOnce([string]$Directory, $Binding, $Operations) {
 if (Test-Path -LiteralPath (Join-Path $Directory 'result.json')) { throw 'P2_SNAPSHOT_RESULT_COLLISION' }
 $result = [ordered]@{
  schemaVersion = 1; kind = 'WB08_P2_SNAPSHOT_MEASUREMENT_RESULT'; run = $script:P2SnapshotRun; task = $script:P2SnapshotTask
  manifestSha256 = $Binding.manifestSha256; authorizationSha256 = $Binding.authorizationSha256; stageNonce = $Binding.stageNonce
  status = 'BLOCKED'; gateCode = 'CONTEXT_UNPROVEN'; measurements = 0; maxMeasurements = 1
  productStarts = 0; uiaSamples = 0; permits = 0; cleanupVerified = $false; measurement = $null; claimUtc = $null
 }
 try {
  Assert-P2SnapshotContext (& $Operations.Context)
  $result.gateCode = 'OFFLINE_UNPROVEN'
  Assert-P2SnapshotOffline @(& $Operations.Network)
  $result.gateCode = $null
 } catch {
  Write-P2SnapshotReceipt $Directory 'result.json' $result
  return
 }
 if (Test-Path -LiteralPath (Join-Path $Directory 'result.json')) { throw 'P2_SNAPSHOT_RESULT_COLLISION' }
 $utc = [DateTime]::UtcNow.ToString('o')
 Write-P2SnapshotReceipt $Directory 'measurement.claim.json' ([ordered]@{
  schemaVersion = 1; run = $result.run; task = $result.task; manifestSha256 = $result.manifestSha256
  authorizationSha256 = $result.authorizationSha256; stageNonce = $result.stageNonce
  maxMeasurements = 1; productStarts = 0; uiaSamples = 0; permits = 0; utc = $utc
 })
 $result.claimUtc = $utc
 $result.measurements = 1
 $result.status = 'CLEANUP_ERROR'
 $result.gateCode = 'MEASUREMENT_UNPROVEN'
 try {
  $result.measurement = Copy-P2SnapshotReport (& $Operations.Measure)
  $result.cleanupVerified = $result.measurement.cleanupVerified
  $result.gateCode = $null
  if ($result.cleanupVerified) { $result.status = 'OBSERVED' }
 } catch {}
 Write-P2SnapshotReceipt $Directory 'result.json' $result
}

function Invoke-P2SnapshotProbe([string]$Directory, [string]$Digest, [string]$AuthDigest, [string]$Nonce) {
 if ($Directory -cne $script:P2SnapshotRoot -or [IO.Path]::GetFullPath($Directory) -cne $Directory) {
  throw 'P2_SNAPSHOT_ROOT'
 }
 $locks = [Collections.Generic.List[IO.FileStream]]::new()
 try {
  $source = Read-P2SnapshotInputs $Directory $Digest $AuthDigest $Nonce $locks
  $binding = @{ manifestSha256 = $Digest; authorizationSha256 = $AuthDigest; stageNonce = $Nonce }
  $operations = @{
   Context = { Get-P2SnapshotContext }
   Network = { Get-NetAdapter -ErrorAction Stop }
   Measure = {
    . ([scriptblock]::Create($source))
    Invoke-P2RecorderNativeSnapshotMeasurement -Install 'C:\PaddleCandidate-05\CaseRedactor-Paddle' `
     -Account $script:P2SnapshotAccount -Session 1 -ModuleRoot $Directory
   }
  }
  Invoke-P2SnapshotOnce $Directory $binding $operations
 } finally { foreach ($lock in $locks) { $lock.Dispose() } }
}

try { Invoke-P2SnapshotProbe $Root $ManifestSha256 $AuthorizationSha256 $StageNonce }
catch { [Console]::Error.WriteLine('P2_SNAPSHOT_PROBE_BLOCKED'); exit 1 }
