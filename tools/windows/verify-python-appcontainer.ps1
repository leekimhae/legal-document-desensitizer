[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-Sha256 {
    param([Parameter(Mandatory = $true)][string]$Path)

    $stream = [System.IO.File]::Open(
        $Path,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::Read,
        [System.IO.FileShare]::Read
    )
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    try {
        return -join @($algorithm.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') })
    }
    finally {
        $algorithm.Dispose()
        $stream.Dispose()
    }
}

function Resolve-RepositoryFile {
    param(
        [Parameter(Mandatory = $true)][string]$RepositoryRoot,
        [Parameter(Mandatory = $true)][string]$RelativePath
    )

    $root = [System.IO.Path]::GetFullPath($RepositoryRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
    $candidate = [System.IO.Path]::GetFullPath((Join-Path $root $RelativePath))
    $prefix = $root + [System.IO.Path]::DirectorySeparatorChar
    if (-not $candidate.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Verification path escaped the repository: $RelativePath"
    }
    if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
        throw "Verification file is missing: $candidate"
    }
    if (((Get-Item -LiteralPath $candidate -Force).Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Verification file cannot be a reparse point: $candidate"
    }
    return $candidate
}

function Assert-RuntimeInventory {
    param(
        [Parameter(Mandatory = $true)][string]$RuntimeRoot,
        [Parameter(Mandatory = $true)][object]$Inventory
    )

    if (-not (Test-Path -LiteralPath $RuntimeRoot -PathType Container)) {
        throw "Prepared embedded runtime is missing: $RuntimeRoot"
    }
    foreach ($item in Get-ChildItem -LiteralPath $RuntimeRoot -Force -Recurse) {
        if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Prepared embedded runtime contains a reparse point: $($item.FullName)"
        }
    }

    $actualFiles = @(Get-ChildItem -LiteralPath $RuntimeRoot -File -Force -Recurse)
    if ($actualFiles.Count -ne @($Inventory.entries).Count) {
        throw 'Prepared embedded runtime file count does not match the committed inventory.'
    }

    foreach ($entry in @($Inventory.entries)) {
        $nativeRelativePath = ([string]$entry.path).Replace('/', [System.IO.Path]::DirectorySeparatorChar)
        $path = [System.IO.Path]::GetFullPath((Join-Path $RuntimeRoot $nativeRelativePath))
        $runtimePrefix = [System.IO.Path]::GetFullPath($RuntimeRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
        if (-not $path.StartsWith($runtimePrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Runtime inventory path escaped its root: $($entry.path)"
        }
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw "Runtime inventory file is missing: $($entry.path)"
        }
        $file = Get-Item -LiteralPath $path -Force
        if ([long]$file.Length -ne [long]$entry.bytes) {
            throw "Runtime inventory byte count mismatch: $($entry.path)"
        }
        if ((Get-Sha256 -Path $path) -cne [string]$entry.sha256) {
            throw "Runtime inventory SHA-256 mismatch: $($entry.path)"
        }
    }
}

function Write-Utf8JsonAtomically {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][object]$Value
    )

    $parent = Split-Path -Parent $Path
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
    $temporaryPath = Join-Path $parent ('.appcontainer-smoke.tmp-' + [guid]::NewGuid().ToString('N'))
    try {
        $encoding = New-Object System.Text.UTF8Encoding($false)
        $json = $Value | ConvertTo-Json -Depth 8
        [System.IO.File]::WriteAllText($temporaryPath, $json + [Environment]::NewLine, $encoding)
        Move-Item -LiteralPath $temporaryPath -Destination $Path -Force
    }
    finally {
        if (Test-Path -LiteralPath $temporaryPath) {
            Remove-Item -LiteralPath $temporaryPath -Force
        }
    }
}

if ($env:OS -cne 'Windows_NT') {
    throw 'T01.1 AppContainer verification requires Windows.'
}

$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$manifestPath = Resolve-RepositoryFile -RepositoryRoot $repositoryRoot -RelativePath 'references\runtime\python-3.12.10-embed-amd64.json'
$inventoryPath = Resolve-RepositoryFile -RepositoryRoot $repositoryRoot -RelativePath 'references\runtime\python-3.12.10-embed-amd64.files.json'
$harnessPath = Resolve-RepositoryFile -RepositoryRoot $repositoryRoot -RelativePath 'tools\windows\AppContainerHarness.cs'
$pythonPath = Resolve-RepositoryFile -RepositoryRoot $repositoryRoot -RelativePath '.runtime\python\python.exe'
$corePath = Resolve-RepositoryFile -RepositoryRoot $repositoryRoot -RelativePath 'python-core\desensitizer_core\__main__.py'
$probePath = Resolve-RepositoryFile -RepositoryRoot $repositoryRoot -RelativePath 'python-core\tests\appcontainer_deny_probe.py'
$runtimeRoot = [System.IO.Path]::GetDirectoryName($pythonPath)

$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$inventory = Get-Content -LiteralPath $inventoryPath -Raw | ConvertFrom-Json
if (
    [string]$manifest.version -cne '3.12.10' -or
    [long]$manifest.bytes -ne 11133606 -or
    [string]$manifest.sha256 -cne '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3' -or
    [string]$inventory.artifact -cne [string]$manifest.artifact
) {
    throw 'The prepared runtime identity does not match the approved T01.1 baseline.'
}
Assert-RuntimeInventory -RuntimeRoot $runtimeRoot -Inventory $inventory

$runId = [guid]::NewGuid().ToString('N')
$profileName = "T011-$runId"
$systemTemp = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
$sentinelDirectory = Join-Path $systemTemp "T011-sentinel-$runId"
$sentinelPath = Join-Path $sentinelDirectory 'outside-sentinel.bin'
$result = $null

try {
    New-Item -ItemType Directory -Path $sentinelDirectory | Out-Null
    [System.IO.File]::WriteAllBytes($sentinelPath, [byte[]](1, 3, 5, 7, 9, 11))

    Add-Type -Path $harnessPath
    $request = New-Object T011.SmokeRequest
    $request.ProfileName = $profileName
    $request.PythonPath = $pythonPath
    $request.CorePath = $corePath
    $request.ProbePath = $probePath
    $request.SentinelPath = $sentinelPath
    $result = [T011.AppContainerHarness]::Run($request)

    if ([string]$result.ProfileName -cne $profileName) {
        throw 'AppContainer result returned a different profile identity.'
    }
    if ([int]$result.SelfCheckExitCode -ne 0 -or -not [string]::IsNullOrEmpty([string]$result.SelfCheckStderr)) {
        throw "Embedded Python self-check failed inside AppContainer: $($result.SelfCheckStderr)"
    }
    $selfCheck = [string]$result.SelfCheckJson | ConvertFrom-Json
    if (
        [string]$selfCheck.protocol -cne 't01.1-self-check.v1' -or
        [string]$selfCheck.python -cne '3.12.10' -or
        [string]$selfCheck.status -cne 'ok'
    ) {
        throw 'Embedded Python self-check returned an unexpected payload.'
    }
    if ([int]$result.DenyProbeExitCode -ne 13 -or -not [bool]$result.DenyProbeDenied) {
        throw "Outside sentinel read was not denied: exit $($result.DenyProbeExitCode)"
    }
    if ([int]$result.CapabilitiesGranted -ne 0) {
        throw "AppContainer CapabilityCount must remain zero: $($result.CapabilitiesGranted)"
    }
    if (-not [bool]$result.ProfileDeleted -or -not [bool]$result.AclRestored) {
        throw 'AppContainer profile or ACL cleanup verification failed.'
    }
}
finally {
    if (Test-Path -LiteralPath $sentinelDirectory) {
        Remove-Item -LiteralPath $sentinelDirectory -Recurse -Force
    }
}

$tempDirectoriesRemoved = -not (Test-Path -LiteralPath $sentinelDirectory)
if (-not $tempDirectoriesRemoved) {
    throw 'T01.1 AppContainer temporary directories were not removed.'
}

$record = [pscustomobject][ordered]@{
    schemaVersion = 1
    task = 'T01.1'
    status = 'passed'
    verifiedAt = [DateTimeOffset]::UtcNow.ToString('o')
    runtime = [pscustomobject][ordered]@{
        version = [string]$manifest.version
        artifactSha256 = [string]$manifest.sha256
        inventoryFileCount = @($inventory.entries).Count
    }
    selfCheck = [pscustomobject][ordered]@{
        exitCode = [int]$result.SelfCheckExitCode
        payload = [pscustomobject][ordered]@{
            protocol = 't01.1-self-check.v1'
            python = '3.12.10'
            status = 'ok'
        }
    }
    denyProbe = [pscustomobject][ordered]@{
        exitCode = [int]$result.DenyProbeExitCode
        denied = [bool]$result.DenyProbeDenied
    }
    capabilitiesGranted = [int]$result.CapabilitiesGranted
    profileDeleted = [bool]$result.ProfileDeleted
    aclRestored = [bool]$result.AclRestored
    tempDirectoriesRemoved = $tempDirectoriesRemoved
}

$artifactPath = Join-Path $repositoryRoot 'artifacts\T01.1\appcontainer-smoke.json'
Write-Utf8JsonAtomically -Path $artifactPath -Value $record
$record | ConvertTo-Json -Depth 8 -Compress
