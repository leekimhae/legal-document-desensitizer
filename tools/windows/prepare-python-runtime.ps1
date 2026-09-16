[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-NormalizedRelativePath {
    param(
        [Parameter(Mandatory = $true)][string]$Root,
        [Parameter(Mandatory = $true)][string]$FullName
    )

    $resolvedRoot = [System.IO.Path]::GetFullPath($Root).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
    $resolvedFile = [System.IO.Path]::GetFullPath($FullName)
    $prefix = $resolvedRoot + [System.IO.Path]::DirectorySeparatorChar
    if (-not $resolvedFile.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Inventory file escaped the runtime root: $resolvedFile"
    }

    return $resolvedFile.Substring($prefix.Length).Replace('\', '/')
}

function Assert-NoReparsePoints {
    param([Parameter(Mandatory = $true)][string]$Root)

    $rootItem = Get-Item -LiteralPath $Root -Force
    if (($rootItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Runtime root cannot be a reparse point: $Root"
    }

    foreach ($item in Get-ChildItem -LiteralPath $Root -Force -Recurse) {
        if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Runtime inventory cannot contain a reparse point: $($item.FullName)"
        }
    }
}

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

function Get-RuntimeEntries {
    param([Parameter(Mandatory = $true)][string]$Root)

    Assert-NoReparsePoints -Root $Root
    $entries = [System.Collections.Generic.List[object]]::new()
    foreach ($file in Get-ChildItem -LiteralPath $Root -File -Force -Recurse) {
        $entries.Add(
            [pscustomobject][ordered]@{
                path = Get-NormalizedRelativePath -Root $Root -FullName $file.FullName
                bytes = [long]$file.Length
                sha256 = Get-Sha256 -Path $file.FullName
            }
        )
    }

    $ordinalComparison = [System.Comparison[object]]{
        param($left, $right)
        [string]::CompareOrdinal([string]$left.path, [string]$right.path)
    }
    $entries.Sort($ordinalComparison)
    return @($entries.ToArray())
}

function Assert-RuntimeEntries {
    param(
        [Parameter(Mandatory = $true)][object[]]$Expected,
        [Parameter(Mandatory = $true)][object[]]$Actual
    )

    if ($Expected.Count -ne $Actual.Count) {
        throw "Existing embedded runtime does not match the committed inventory: file count differs."
    }

    for ($index = 0; $index -lt $Expected.Count; $index += 1) {
        $expectedEntry = $Expected[$index]
        $actualEntry = $Actual[$index]
        if (
            [string]$expectedEntry.path -cne [string]$actualEntry.path -or
            [long]$expectedEntry.bytes -ne [long]$actualEntry.bytes -or
            [string]$expectedEntry.sha256 -cne [string]$actualEntry.sha256
        ) {
            throw "Existing embedded runtime does not match the committed inventory: $($actualEntry.path)"
        }
    }
}

function Assert-SafeZipEntries {
    param(
        [Parameter(Mandatory = $true)][string]$ArchivePath,
        [Parameter(Mandatory = $true)][string]$ExtractionRoot
    )

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($ArchivePath)
    try {
        $root = [System.IO.Path]::GetFullPath($ExtractionRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar)
        $prefix = $root + [System.IO.Path]::DirectorySeparatorChar

        foreach ($entry in $archive.Entries) {
            $entryPath = $entry.FullName.Replace('\', '/')
            $trimmedPath = $entryPath.TrimEnd('/')
            $segments = @($trimmedPath.Split('/'))
            $containsTraversal = $segments -contains '..'
            $containsDrive = $entryPath.Contains(':')
            $isRooted = $entryPath.StartsWith('/') -or [System.IO.Path]::IsPathRooted($entry.FullName)

            if ([string]::IsNullOrWhiteSpace($trimmedPath) -or $containsTraversal -or $containsDrive -or $isRooted) {
                throw "unsafe ZIP entry: $entryPath"
            }

            $nativePath = $entryPath.Replace('/', [System.IO.Path]::DirectorySeparatorChar)
            $destination = [System.IO.Path]::GetFullPath((Join-Path $root $nativePath))
            if (-not $destination.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                throw "unsafe ZIP entry: $entryPath"
            }
        }
    }
    finally {
        $archive.Dispose()
    }
}

function Write-Utf8JsonAtomically {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][object]$Value
    )

    $parent = Split-Path -Parent $Path
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
    $temporaryPath = Join-Path $parent ('.' + [System.IO.Path]::GetFileName($Path) + '.tmp-' + [guid]::NewGuid().ToString('N'))
    try {
        $json = $Value | ConvertTo-Json -Depth 8
        $encoding = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($temporaryPath, $json + [Environment]::NewLine, $encoding)
        Move-Item -LiteralPath $temporaryPath -Destination $Path -Force
    }
    finally {
        if (Test-Path -LiteralPath $temporaryPath) {
            Remove-Item -LiteralPath $temporaryPath -Force
        }
    }
}

$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$manifestPath = Join-Path $repositoryRoot 'references\runtime\python-3.12.10-embed-amd64.json'
$filesManifestPath = Join-Path $repositoryRoot 'references\runtime\python-3.12.10-embed-amd64.files.json'
$runtimeParent = Join-Path $repositoryRoot '.runtime'
$runtimePath = Join-Path $runtimeParent 'python'
$stagingRoot = Join-Path $runtimeParent 'staging'

if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "Embedded runtime manifest is missing: $manifestPath"
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if (
    [int]$manifest.schemaVersion -ne 1 -or
    [string]$manifest.artifact -cne 'python-3.12.10-embed-amd64.zip' -or
    [string]$manifest.version -cne '3.12.10' -or
    [string]$manifest.architecture -cne 'x64' -or
    [long]$manifest.bytes -ne 11133606 -or
    [string]$manifest.sha256 -cne '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'
) {
    throw 'Embedded runtime manifest identity does not match the approved T01.1 baseline.'
}

if (Test-Path -LiteralPath $runtimePath) {
    if (-not (Test-Path -LiteralPath $filesManifestPath -PathType Leaf)) {
        throw 'Existing embedded runtime does not match a committed inventory: inventory is missing.'
    }

    $expectedInventory = Get-Content -LiteralPath $filesManifestPath -Raw | ConvertFrom-Json
    $actualEntries = @(Get-RuntimeEntries -Root $runtimePath)
    Assert-RuntimeEntries -Expected @($expectedInventory.entries) -Actual $actualEntries
    [pscustomobject][ordered]@{
        status = 'ready'
        version = [string]$manifest.version
        artifactSha256 = [string]$manifest.sha256
        fileCount = $actualEntries.Count
    } | ConvertTo-Json -Compress
    exit 0
}

New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
$operationId = [guid]::NewGuid().ToString('N')
$archivePath = Join-Path $stagingRoot ("artifact-$operationId.zip")
$extractionPath = Join-Path $stagingRoot ("extract-$operationId")

try {
    Invoke-WebRequest -Uri ([string]$manifest.url) -OutFile $archivePath -UseBasicParsing

    $archiveItem = Get-Item -LiteralPath $archivePath
    if ([long]$archiveItem.Length -ne [long]$manifest.bytes) {
        throw "Embedded runtime archive byte count mismatch: $($archiveItem.Length)"
    }

    $archiveHash = Get-Sha256 -Path $archivePath
    if ($archiveHash -cne [string]$manifest.sha256) {
        throw "Embedded runtime archive SHA-256 mismatch: $archiveHash"
    }

    New-Item -ItemType Directory -Path $extractionPath | Out-Null
    Assert-SafeZipEntries -ArchivePath $archivePath -ExtractionRoot $extractionPath
    [System.IO.Compression.ZipFile]::ExtractToDirectory($archivePath, $extractionPath)

    foreach ($requiredFile in @('python.exe', 'python312._pth')) {
        if (-not (Test-Path -LiteralPath (Join-Path $extractionPath $requiredFile) -PathType Leaf)) {
            throw "Embedded runtime archive is missing $requiredFile"
        }
    }

    $actualEntries = @(Get-RuntimeEntries -Root $extractionPath)
    if (Test-Path -LiteralPath $filesManifestPath -PathType Leaf) {
        $expectedInventory = Get-Content -LiteralPath $filesManifestPath -Raw | ConvertFrom-Json
        Assert-RuntimeEntries -Expected @($expectedInventory.entries) -Actual $actualEntries
    }
    else {
        $inventoryDocument = [pscustomobject][ordered]@{
            schemaVersion = 1
            artifact = [string]$manifest.artifact
            version = [string]$manifest.version
            entries = $actualEntries
        }
        Write-Utf8JsonAtomically -Path $filesManifestPath -Value $inventoryDocument
    }

    if (Test-Path -LiteralPath $runtimePath) {
        throw 'Existing embedded runtime does not match the expected empty destination.'
    }
    Move-Item -LiteralPath $extractionPath -Destination $runtimePath

    [pscustomobject][ordered]@{
        status = 'prepared'
        version = [string]$manifest.version
        artifactSha256 = $archiveHash
        fileCount = $actualEntries.Count
    } | ConvertTo-Json -Compress
}
finally {
    if (Test-Path -LiteralPath $archivePath) {
        Remove-Item -LiteralPath $archivePath -Force
    }
    if (Test-Path -LiteralPath $extractionPath) {
        Remove-Item -LiteralPath $extractionPath -Recurse -Force
    }
}
