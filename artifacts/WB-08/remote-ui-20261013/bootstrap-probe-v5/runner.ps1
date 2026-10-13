param([switch]$DefinitionsOnly, [string]$TestInstallRoot)
$ErrorActionPreference = 'Stop'

function Get-Wb08Hash([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose(); $algorithm.Dispose() }
}
function Assert-Wb08Path([string]$Path) {
    $current = [IO.Path]::GetFullPath($Path)
    while ($current) {
        if (Test-Path -LiteralPath $current) {
            if ((Get-Item -LiteralPath $current -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'REPARSE_REJECTED' }
        }
        $parent = [IO.Path]::GetDirectoryName($current.TrimEnd('\'))
        if ($parent -eq $current) { break }
        $current = $parent
    }
}
function Resolve-Wb08Child([string]$Root, [string]$Relative) {
    if ($Relative -notmatch '^[A-Za-z0-9_./-]+$' -or @($Relative.Split('/') | Where-Object { $_ -in @('', '.', '..') }).Count) { throw 'RELATIVE_REJECTED' }
    $parent = [IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
    $candidate = [IO.Path]::GetFullPath((Join-Path $Root $Relative.Replace('/', '\')))
    if (-not $candidate.StartsWith($parent, [StringComparison]::OrdinalIgnoreCase)) { throw 'PATH_ESCAPE' }
    Assert-Wb08Path $candidate
    return $candidate
}
function Copy-Wb08Runtime([string]$Source, [string]$Destination, [object[]]$Entries) {
    Assert-Wb08Path $Source; Assert-Wb08Path $Destination
    if (Test-Path -LiteralPath $Destination) { throw 'DESTINATION_EXISTS' }
    if ($Entries.Count -lt 1 -or $Entries.Count -gt 128) { throw 'INVENTORY_LIMIT' }
    $expected = @{}
    foreach ($entry in $Entries) {
        if ($entry.sha256 -notmatch '^[a-f0-9]{64}$' -or $entry.bytes -lt 0 -or $entry.bytes -gt 33554432 -or $expected.ContainsKey($entry.path)) { throw 'INVENTORY_INVALID' }
        $path = Resolve-Wb08Child $Source $entry.path
        if (-not (Test-Path -LiteralPath $path -PathType Leaf) -or (Get-Item -LiteralPath $path).Length -ne $entry.bytes -or (Get-Wb08Hash $path) -cne $entry.sha256) { throw 'SOURCE_INTEGRITY' }
        $expected[$entry.path] = $true
    }
    $queue = New-Object 'System.Collections.Generic.Queue[string]'
    $queue.Enqueue([IO.Path]::GetFullPath($Source)); $actualCount = 0; $directoryCount = 0
    while ($queue.Count) {
        if (++$directoryCount -gt 128) { throw 'DIRECTORY_LIMIT' }
        foreach ($item in Get-ChildItem -LiteralPath $queue.Dequeue() -Force) {
            Assert-Wb08Path $item.FullName
            if ($item.PSIsContainer) { $queue.Enqueue($item.FullName); continue }
            $relative = $item.FullName.Substring([IO.Path]::GetFullPath($Source).TrimEnd('\').Length + 1).Replace('\', '/')
            if (-not $expected.ContainsKey($relative) -or ++$actualCount -gt 128) { throw 'UNLISTED_FILE' }
        }
    }
    if ($actualCount -ne $Entries.Count) { throw 'INVENTORY_MISMATCH' }
    New-Item -ItemType Directory -Path $Destination | Out-Null
    $copies = @()
    foreach ($entry in $Entries) {
        $sourceFile = Resolve-Wb08Child $Source $entry.path
        $copy = Resolve-Wb08Child $Destination $entry.path
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copy)) | Out-Null
        Assert-Wb08Path $copy
        [IO.File]::Copy($sourceFile, $copy, $false)
        if ((Get-Item -LiteralPath $copy).Length -ne $entry.bytes -or (Get-Wb08Hash $copy) -cne $entry.sha256) { throw 'COPY_INTEGRITY' }
        $copies += [ordered]@{ path=$entry.path; bytes=$entry.bytes; sha256=$entry.sha256 }
    }
    return $copies
}
function Convert-Wb08Phase([string]$Raw) {
    if ($Raw.Length -gt 2048) { throw 'PHASE_LIMIT' }
    $value = $Raw | ConvertFrom-Json
    $keys = @('schemaVersion', 'purpose', 'ok', 'phase', 'error', 'errno', 'winerror')
    if (@($value.PSObject.Properties).Count -ne 7 -or @(Compare-Object $keys @($value.PSObject.Properties.Name)).Count -or
        $value.schemaVersion -ne 1 -or $value.purpose -cne 'WB08Bootstrap' -or $value.ok -isnot [bool] -or
        $value.phase -isnot [ValueType] -or $value.phase -lt 1 -or $value.phase -gt 14 -or $value.phase -ne [int]$value.phase -or
        $value.error -notin @('none', 'os', 'import', 'runtime', 'other')) { throw 'PHASE_SHAPE' }
    foreach ($key in @('errno', 'winerror')) {
        $code = $value.$key
        if ($null -ne $code -and ($code -isnot [ValueType] -or $code -lt -2147483648 -or $code -gt 4294967295 -or $code -ne [long]$code)) { throw 'PHASE_CODE' }
    }
    if (($value.ok -and ($value.phase -ne 14 -or $value.error -ne 'none')) -or (-not $value.ok -and $value.error -eq 'none')) { throw 'PHASE_STATUS' }
    return [ordered]@{ schemaVersion=1; purpose='WB08Bootstrap'; ok=$value.ok; phase=$value.phase; error=$value.error; errno=$value.errno; winerror=$value.winerror }
}
function Get-Wb08Outcome([bool]$PhaseOk, [int]$SelfCheckCode, [bool]$Denied, [int]$DenyCode) {
    if ($PhaseOk -and $SelfCheckCode -eq 0 -and $Denied -and $DenyCode -eq 13) { return 'bootstrap-passed' }
    return 'phase-failed'
}
function Get-Wb08OwnedProcessCount([object[]]$Rows, [string]$ExpectedExecutable, [int]$ParentId) {
    $count = 0
    foreach ($row in $Rows) {
        if ([string]::IsNullOrWhiteSpace($row.ExecutablePath)) {
            if ($row.ParentProcessId -eq $ParentId) { throw 'OWNED_PROCESS_PATH_UNKNOWN' }
            continue
        }
        try { $path = [IO.Path]::GetFullPath($row.ExecutablePath) }
        catch { if ($row.ParentProcessId -eq $ParentId) { throw 'OWNED_PROCESS_PATH_INVALID' }; continue }
        if ([StringComparer]::OrdinalIgnoreCase.Equals($path, $ExpectedExecutable)) { $count++ }
    }
    return $count
}
function Assert-Wb08OwnedTree([string]$Root) {
    Assert-Wb08Path $Root
    $queue = New-Object 'System.Collections.Generic.Queue[string]'
    $queue.Enqueue($Root); $count = 0
    while ($queue.Count) {
        foreach ($item in Get-ChildItem -LiteralPath $queue.Dequeue() -Force) {
            if (++$count -gt 256) { throw 'OWNED_TREE_LIMIT' }
            Assert-Wb08Path $item.FullName
            if ($item.PSIsContainer) { $queue.Enqueue($item.FullName) }
        }
    }
}
function Convert-Wb08Failure($Record) {
    $allowed = @('RuntimeException', 'MethodInvocationException', 'TargetInvocationException', 'AggregateException',
        'InvalidOperationException', 'UnauthorizedAccessException', 'IOException', 'FileNotFoundException',
        'DirectoryNotFoundException', 'Win32Exception', 'COMException', 'TimeoutException', 'ArgumentException',
        'TypeLoadException', 'BadImageFormatException', 'NotSupportedException', 'DllNotFoundException', 'EntryPointNotFoundException')
    $idKind = switch -Exact ($Record.FullyQualifiedErrorId) {
        'COMPILER_ERRORS,Microsoft.PowerShell.Commands.AddTypeCommand' { 'compiler'; break }
        'SOURCE_CODE_ERROR,Microsoft.PowerShell.Commands.AddTypeCommand' { 'compiler'; break }
        'TYPE_ALREADY_EXISTS,Microsoft.PowerShell.Commands.AddTypeCommand' { 'type-already-exists'; break }
        default { 'other' }
    }
    $nodes = @(); $queue = New-Object 'System.Collections.Generic.Queue[object]'
    $seen = New-Object 'System.Collections.Generic.HashSet[object]'
    if ($Record.Exception) { $queue.Enqueue([pscustomobject]@{ error=$Record.Exception; parent=-1; depth=0 }) }
    while ($queue.Count -and $nodes.Count -lt 16) {
        $next = $queue.Dequeue()
        if ($next.depth -gt 8 -or -not $seen.Add($next.error)) { continue }
        $kind = $next.error.GetType().Name
        if ($kind -notin $allowed) { $kind = 'other' }
        $native = $null
        if ($next.error -is [ComponentModel.Win32Exception]) { $native = [int]$next.error.NativeErrorCode }
        $index = $nodes.Count
        $nodes += [ordered]@{ parent=$next.parent; kind=$kind; hresult=[int]$next.error.HResult; nativeErrorCode=$native }
        if ($next.error.InnerException) { $queue.Enqueue([pscustomobject]@{ error=$next.error.InnerException; parent=$index; depth=$next.depth+1 }) }
        if ($next.error -is [AggregateException]) {
            foreach ($child in @($next.error.InnerExceptions | Select-Object -First 4)) {
                $queue.Enqueue([pscustomobject]@{ error=$child; parent=$index; depth=$next.depth+1 })
            }
        }
    }
    return [ordered]@{ errorIdKind=$idKind; category=[int]$Record.CategoryInfo.Category; exceptions=$nodes }
}
function Convert-Wb08Partial($Result) {
    foreach ($key in @('SelfCheckAttempted','SelfCheckReturned','DenyProbeAttempted','DenyProbeReturned','DenyProbeDenied','AclRestored','ProfileDeleted')) {
        if ($Result.$key -isnot [bool]) { throw 'PARTIAL_METADATA_INVALID' }
    }
    foreach ($pair in @(@('OperationStage',8),@('CleanupStage',4))) {
        $value=$Result.($pair[0])
        if (($value -isnot [int] -and $value -isnot [Enum]) -or [int]$value -lt 0 -or [int]$value -gt $pair[1]) { throw 'PARTIAL_METADATA_INVALID' }
    }
    if ($Result.CapabilitiesGranted -isnot [int] -or $Result.CapabilitiesGranted -ne 0 -or
        ($Result.SelfCheckReturned -and -not $Result.SelfCheckAttempted) -or ($Result.DenyProbeReturned -and -not $Result.DenyProbeAttempted)) { throw 'PARTIAL_METADATA_INVALID' }
    $selfExit=$null; $selfStderr=$null; $denyExit=$null; $denyStderr=$null; $denied=$null
    if ($Result.SelfCheckReturned) {
        if ($Result.SelfCheckExitCode -isnot [int] -or $Result.SelfCheckStderr -isnot [string]) { throw 'PARTIAL_METADATA_INVALID' }
        $selfExit=$Result.SelfCheckExitCode; $selfStderr=$Result.SelfCheckStderr.Length
    }
    if ($Result.DenyProbeReturned) {
        if ($Result.DenyProbeExitCode -isnot [int] -or $Result.DenyProbeStderr -isnot [string] -or $Result.DenyProbeDenied -ne ($Result.DenyProbeExitCode -eq 13)) { throw 'PARTIAL_METADATA_INVALID' }
        $denyExit=$Result.DenyProbeExitCode; $denyStderr=$Result.DenyProbeStderr.Length; $denied=$Result.DenyProbeDenied
    }
    return [ordered]@{ operationStage=[int]$Result.OperationStage; cleanupStage=[int]$Result.CleanupStage;
        selfCheckAttempted=$Result.SelfCheckAttempted; selfCheckReturned=$Result.SelfCheckReturned;
        denyProbeAttempted=$Result.DenyProbeAttempted; denyProbeReturned=$Result.DenyProbeReturned;
        selfCheckExitCode=$selfExit; selfCheckStderrCharacters=$selfStderr; denyProbeExitCode=$denyExit; denyProbeStderrCharacters=$denyStderr;
        denyProbeDenied=$denied; capabilitiesGranted=0; aclRestored=$Result.AclRestored; profileDeleted=$Result.ProfileDeleted }
}
function Get-Wb08Partial($Record, [string]$ExpectedProfile) {
    $output=[ordered]@{partialHarness=$null;phase=$null;operationFailureMetadata=$null;metadataFailureCode='PARTIAL_RESULT_NOT_AVAILABLE';phaseFailureCode=$null}
    $queue=New-Object 'System.Collections.Generic.Queue[object]'; $seen=New-Object 'System.Collections.Generic.HashSet[object]'
    if ($Record.Exception) { $queue.Enqueue([pscustomobject]@{error=$Record.Exception;depth=0}) }
    $visited=0
    while ($queue.Count -and $visited -lt 16) {
        $next=$queue.Dequeue(); if ($next.depth -gt 8 -or -not $seen.Add($next.error)) {continue}; $visited++
        if ($next.error.Data.Contains('WB08BootstrapResult')) {
            try {
                $result=$next.error.Data['WB08BootstrapResult']
                if ($null -eq $result -or $result.GetType().FullName -cne 'T011.SmokeResult' -or $result.ProfileName -cne $ExpectedProfile) {throw 'PARTIAL_METADATA_INVALID'}
                $partial=Convert-Wb08Partial $result
                $operation=$next.error.Data['WB08BootstrapOperationFailure']; $operationMetadata=$null
                if ($null -ne $operation) {
                    if ($operation -isnot [Exception]) {throw 'PARTIAL_METADATA_INVALID'}
                    $operationRecord=[Management.Automation.ErrorRecord]::new($operation,'WB08Operation',[Management.Automation.ErrorCategory]::NotSpecified,$null)
                    $operationMetadata=Convert-Wb08Failure $operationRecord
                }
                $output.partialHarness=$partial; $output.operationFailureMetadata=$operationMetadata; $output.metadataFailureCode=$null
                if ($partial.selfCheckReturned) {
                    try {$output.phase=Convert-Wb08Phase ([string]$result.SelfCheckJson)} catch {$output.phaseFailureCode='PHASE_METADATA_INVALID'}
                }
            } catch { $output=[ordered]@{partialHarness=$null;phase=$null;operationFailureMetadata=$null;metadataFailureCode='PARTIAL_METADATA_INVALID';phaseFailureCode=$null} }
            return $output
        }
        if ($next.error.InnerException) {$queue.Enqueue([pscustomobject]@{error=$next.error.InnerException;depth=$next.depth+1})}
        if ($next.error -is [AggregateException]) {
            foreach ($child in @($next.error.InnerExceptions | Select-Object -First 4)) {$queue.Enqueue([pscustomobject]@{error=$child;depth=$next.depth+1})}
        }
    }
    return $output
}
if ($DefinitionsOnly) { return }

$wb08Directory = [IO.Path]::GetFullPath($env:WB08_BOOTSTRAP_DIR)
$wb08RunId = [guid]::NewGuid().ToString('N')
$wb08OwnedRoot = Join-Path $wb08Directory ('owned-run-' + $wb08RunId)
$wb08ProfileName = 'T011-' + $wb08RunId
$wb08ReportPath = Join-Path $wb08Directory ('WB08-bootstrap-' + $wb08RunId + '.json')
$wb08IntentPath = Join-Path $wb08Directory ('WB08-bootstrap-intent-' + $wb08RunId + '.json')
$wb08Stage = 'PREFLIGHT'
$wb08Exit = 0
$wb08Report = [ordered]@{ schemaVersion=1; purpose='WB08Bootstrap'; diagnosticVersion='v5-partial-result'; runId=$wb08RunId; atUtc=[DateTime]::UtcNow.ToString('o');
    profileName=$wb08ProfileName; ownedRoot=$wb08OwnedRoot; status='not-completed'; failureCode=$null; failureMetadata=$null;
    localSynthetic=[bool]$TestInstallRoot; productImported=$false; caseAccessed=$false; originalRuntimeAclChanged=$false;
    functionalAcceptance=$false; cleanEnvironmentVerified=$false; distributionAllowed=$false; productionReady=$false;
    phase=$null; harness=$null; partialHarness=$null; operationFailureMetadata=$null; partialMetadataFailureCode=$null; phaseMetadataFailureCode=$null;
    copiedFiles=@(); ownedProcessCount=$null; ownedRootRemoved=$false; cleanupVerified=$false;
    limitation='Independent AppContainer bootstrap probe: stdin, environment, cwd and resource budget differ from the product host. A pass does not verify the original PDF request or functional chain.' }
try {
    Assert-Wb08Path $wb08Directory
    $contract = Get-Content -LiteralPath (Join-Path $wb08Directory 'asset-contract.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $assetNames = @('phase.py', 'AppContainerHarness.cs', 'deny-probe.py', 'runtime-manifest.json', 'target.json')
    if ($contract.schemaVersion -ne 1 -or @($contract.assets).Count -ne 5 -or @(Compare-Object $assetNames @($contract.assets.path)).Count) { throw 'ASSET_CONTRACT' }
    foreach ($asset in $contract.assets) {
        $assetPath = Resolve-Wb08Child $wb08Directory $asset.path
        if ((Get-Item -LiteralPath $assetPath).Length -ne $asset.bytes -or (Get-Wb08Hash $assetPath) -cne $asset.sha256) { throw 'ASSET_INTEGRITY' }
    }
    $target = Get-Content -LiteralPath (Join-Path $wb08Directory 'target.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($target.installRoot -cne 'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版') { throw 'TARGET_IDENTITY' }
    $installRoot = if ($TestInstallRoot) { [IO.Path]::GetFullPath($TestInstallRoot) } else { $target.installRoot }
    $wb08Report['sourceRuntime'] = Join-Path $installRoot '.runtime\python'
    Assert-Wb08Path $wb08Report.sourceRuntime
    $inventory = Get-Content -LiteralPath (Join-Path $wb08Directory 'runtime-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if (@($inventory.entries).Count -ne 35) { throw 'RUNTIME_IDENTITY' }
    $pythonEntry = @($inventory.entries | Where-Object path -eq 'python.exe')
    if ($pythonEntry.Count -ne 1 -or $pythonEntry[0].sha256 -cne '4d6f5f81a4bca11191c4c7c6b43632694d0a4ce74e068619d8fdc161d469859a') { throw 'PYTHON_IDENTITY' }
    $intent = [ordered]@{ schemaVersion=1; purpose='WB08Bootstrap'; runId=$wb08RunId; profileName=$wb08ProfileName; ownedRoot=$wb08OwnedRoot; status='intent'; cleanupVerified=$false }
    [IO.File]::WriteAllText($wb08IntentPath, ($intent | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
    New-Item -ItemType Directory -Path $wb08OwnedRoot | Out-Null
    $wb08Stage = 'COPY_RUNTIME'
    $ownedPythonRoot = Join-Path $wb08OwnedRoot 'runtime\python'
    New-Item -ItemType Directory -Path (Join-Path $wb08OwnedRoot 'runtime') | Out-Null
    $wb08Report.copiedFiles = @(Copy-Wb08Runtime $wb08Report.sourceRuntime $ownedPythonRoot @($inventory.entries))
    foreach ($name in @('phase.py', 'deny-probe.py')) {
        [IO.File]::Copy((Resolve-Wb08Child $wb08Directory $name), (Resolve-Wb08Child $wb08OwnedRoot $name), $false)
    }
    $sentinelRoot = Join-Path $wb08OwnedRoot 'outside-sentinel'
    New-Item -ItemType Directory -Path $sentinelRoot | Out-Null
    $sentinel = Join-Path $sentinelRoot 'sentinel.bin'
    [IO.File]::WriteAllBytes($sentinel, [byte[]](1, 3, 5, 7, 9, 11))
    $ownedPython = Join-Path $ownedPythonRoot 'python.exe'
    $wb08Stage = 'HARNESS_COMPILE'
    Add-Type -Path (Join-Path $wb08Directory 'AppContainerHarness.cs')
    $wb08Stage = 'HARNESS_REQUEST'
    $request = New-Object T011.SmokeRequest
    $request.ProfileName = $wb08ProfileName; $request.PythonPath = $ownedPython
    $request.CorePath = Join-Path $wb08OwnedRoot 'phase.py'; $request.ProbePath = Join-Path $wb08OwnedRoot 'deny-probe.py'; $request.SentinelPath = $sentinel
    $wb08Stage = 'HARNESS_RUN'
    $result = [T011.AppContainerHarness]::Run($request)
    $wb08Stage = 'HARNESS_RESULT'
    $wb08Report.harness = [ordered]@{ selfCheckExitCode=$result.SelfCheckExitCode; selfCheckStderrCharacters=([string]$result.SelfCheckStderr).Length;
        denyProbeExitCode=$result.DenyProbeExitCode; denyProbeDenied=$result.DenyProbeDenied; denyProbeStderrCharacters=([string]$result.DenyProbeStderr).Length;
        capabilitiesGranted=$result.CapabilitiesGranted; profileDeleted=$result.ProfileDeleted; aclRestored=$result.AclRestored }
    $wb08Stage = 'PHASE_METADATA'
    $wb08Report.phase = Convert-Wb08Phase ([string]$result.SelfCheckJson)
    $wb08Stage = 'PROCESS_CHECK'
    $rows = @(Get-CimInstance Win32_Process -Filter "Name = 'python.exe'")
    $wb08Report.ownedProcessCount = Get-Wb08OwnedProcessCount $rows $ownedPython $PID
    if ($wb08Report.ownedProcessCount -or -not $result.ProfileDeleted -or -not $result.AclRestored -or $result.CapabilitiesGranted -ne 0) { throw 'CLEANUP_UNVERIFIED' }
    $wb08Stage = 'SOURCE_RECHECK'
    foreach ($entry in $inventory.entries) {
        if ((Get-Wb08Hash (Resolve-Wb08Child $wb08Report.sourceRuntime $entry.path)) -cne $entry.sha256) { throw 'SOURCE_CHANGED' }
    }
    $wb08Stage = 'REMOVE_OWNED'
    $resolved = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $wb08OwnedRoot).Path)
    if (-not $resolved.StartsWith($wb08Directory.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($resolved) -cne ('owned-run-' + $wb08RunId)) { throw 'CLEANUP_BOUNDARY' }
    Assert-Wb08OwnedTree $resolved
    Remove-Item -LiteralPath $resolved -Recurse -Force
    $wb08Report.ownedRootRemoved = -not (Test-Path -LiteralPath $resolved)
    $wb08Report.cleanupVerified = $wb08Report.ownedRootRemoved
    $wb08Report.status = Get-Wb08Outcome $wb08Report.phase.ok $result.SelfCheckExitCode $result.DenyProbeDenied $result.DenyProbeExitCode
    $intent.status = 'finished'; $intent.cleanupVerified = $wb08Report.cleanupVerified
    [IO.File]::WriteAllText($wb08IntentPath, ($intent | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
} catch {
    $wb08Report.status = 'incomplete'; $wb08Report.failureCode = $wb08Stage + '_FAILED'; $wb08Exit = 1
    $wb08Report.failureMetadata = Convert-Wb08Failure $_
    if ($wb08Stage -ceq 'HARNESS_RUN') {
        $partial=Get-Wb08Partial $_ $wb08ProfileName
        $wb08Report.partialHarness=$partial.partialHarness; $wb08Report.phase=$partial.phase
        $wb08Report.operationFailureMetadata=$partial.operationFailureMetadata
        $wb08Report.partialMetadataFailureCode=$partial.metadataFailureCode; $wb08Report.phaseMetadataFailureCode=$partial.phaseFailureCode
    }
}
[IO.File]::WriteAllText($wb08ReportPath, ($wb08Report | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
Write-Output ('诊断报告已保存：' + [IO.Path]::GetFileName($wb08ReportPath))
Write-Output ('状态：' + $wb08Report.status + '；本次临时清理确认：' + $wb08Report.cleanupVerified)
Write-Output '请把 WB08-bootstrap-开头的报告和 intent 文件发回。不要重试 PDF。'
exit $wb08Exit
