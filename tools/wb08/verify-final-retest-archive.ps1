param(
    [Parameter(Mandatory = $true)][string]$Archive,
    [Parameter(Mandatory = $true)][string]$Expected,
    [Parameter(Mandatory = $true)][string]$Report
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName System.IO.Compression
$rows = Get-Content -LiteralPath $Expected -Raw -Encoding UTF8 | ConvertFrom-Json
$pins = [Collections.Generic.Dictionary[string, object]]::new([StringComparer]::Ordinal)
$seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($row in $rows) {
    if ($row.name -match '(^/|\\|:|(^|/)\.\.?(/|$))' -or -not $seen.Add($row.name)) {
        throw 'EXPECTED_PATH_INVALID'
    }
    if ([long]$row.bytes -lt 0 -or $row.sha256 -cnotmatch '^[0-9a-f]{64}$') { throw 'EXPECTED_PIN_INVALID' }
    $pins.Add($row.name, $row)
}
if ($pins.Count -eq 0) { throw 'EXPECTED_EMPTY' }
if (Test-Path -LiteralPath $Report) { throw 'REPORT_EXISTS' }
$seen.Clear()
$archiveInput = [IO.File]::Open($Archive, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
$zip = $null
$hash = [Security.Cryptography.SHA256]::Create()
$failures = [Collections.Generic.List[object]]::new()
$verified = 0
$total = [long]0
try {
    $zip = [IO.Compression.ZipArchive]::new($archiveInput, [IO.Compression.ZipArchiveMode]::Read, $true, [Text.Encoding]::UTF8)
    foreach ($entry in $zip.Entries) {
        if (-not $seen.Add($entry.FullName) -or -not $pins.ContainsKey($entry.FullName)) {
            $failures.Add(@{ name = $entry.FullName; reason = 'UNEXPECTED_OR_DUPLICATE' }); continue
        }
        $pin = $pins[$entry.FullName]
        if ($entry.Length -ne [long]$pin.bytes) {
            $failures.Add(@{ name = $entry.FullName; reason = 'LENGTH'; actual = $entry.Length }); continue
        }
        $stream = $entry.Open()
        try { $actual = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
        finally { $stream.Dispose() }
        if ($actual -cne $pin.sha256) { $failures.Add(@{ name = $entry.FullName; reason = 'SHA256'; actual = $actual }) }
        else { $verified++; $total += $entry.Length }
    }
    foreach ($name in $pins.Keys) {
        if (-not $seen.Contains($name)) { $failures.Add(@{ name = $name; reason = 'MISSING' }) }
    }
    $hash.Initialize()
    $archiveInput.Position = 0
    $archiveSha = [BitConverter]::ToString($hash.ComputeHash($archiveInput)).Replace('-', '').ToLowerInvariant()
    $reportObject = [ordered]@{
        status = $(if ($failures.Count -eq 0 -and $verified -eq $pins.Count) { 'PASS_ARCHIVE_BYTES_ONLY' } else { 'FAIL' })
        reader = '.NET System.IO.Compression.ZipArchive independent streaming SHA256'
        archive = [IO.Path]::GetFullPath($Archive); bytes = $archiveInput.Length; sha256 = $archiveSha
        expectedEntries = $pins.Count; actualEntries = $zip.Entries.Count; verifiedEntries = $verified
        uncompressedBytes = $total; failures = @($failures.ToArray())
        targetBusinessAcceptance = $false; offlineAcceptance = $false; formalAcceptance = $false
    }
    $json = $reportObject | ConvertTo-Json -Depth 6
    [IO.File]::WriteAllText($Report, $json + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
    if ($reportObject.status -ne 'PASS_ARCHIVE_BYTES_ONLY') { exit 1 }
    Write-Output "PASS: $verified entries, $total uncompressed bytes, SHA256 $archiveSha"
} finally {
    if ($null -ne $zip) { $zip.Dispose() }
    $hash.Dispose(); $archiveInput.Dispose()
}
