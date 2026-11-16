param(
    [Parameter(Mandatory = $true)][string]$ToolRoot,
    [Parameter(Mandatory = $true)][string]$ManifestPath,
    [string]$EntryFile
)
$ErrorActionPreference = 'Stop'
$report = [ordered]@{ status = 'DEPENDENCIES_FAIL'; filesChecked = 0; missing = @(); mismatches = @(); parseErrors = @(); loadedToolScripts = 0; businessStarted = $false }
$leafPattern = '^[a-z][a-z0-9-]*\.(ps1|json)$'
function Assert-PlainPath([string]$Candidate) {
    $cursor = [IO.Path]::GetFullPath($Candidate)
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            if ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "reparse path rejected: $cursor" }
        }
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
}
try {
    if (-not [IO.Path]::IsPathRooted($ToolRoot)) { throw 'ToolRoot must be absolute' }
    $rootPath = [IO.Path]::GetFullPath($ToolRoot).TrimEnd('\', '/')
    if ($rootPath -eq [IO.Path]::GetPathRoot($rootPath).TrimEnd('\', '/')) { throw 'filesystem root rejected' }
    Assert-PlainPath $rootPath
    if (-not (Test-Path -LiteralPath $rootPath -PathType Container)) { throw 'ToolRoot directory missing' }
    $manifestFile = [IO.Path]::GetFullPath($ManifestPath)
    if ([IO.Path]::GetDirectoryName($manifestFile) -ine $rootPath -or [IO.Path]::GetFileName($manifestFile) -cnotmatch $leafPattern -or -not $manifestFile.EndsWith('.json')) { throw 'manifest must be a JSON leaf inside ToolRoot' }
    Assert-PlainPath $manifestFile
    $manifest = Get-Content -LiteralPath $manifestFile -Encoding UTF8 -Raw | ConvertFrom-Json
    if ($manifest.schemaVersion -isnot [int] -or $manifest.schemaVersion -ne 1 -or $manifest.kind -cne 'WB08_STEP03_TOOL_DEPENDENCIES' -or $manifest.files -isnot [array] -or $manifest.files.Count -eq 0 -or $manifest.entrypoints -isnot [array] -or $manifest.entrypoints.Count -eq 0) { throw 'invalid or empty dependency manifest' }
    $records = @{}
    foreach ($row in $manifest.files) {
        if ($row.name -isnot [string] -or $row.name -cnotmatch $leafPattern -or $row.name -ieq [IO.Path]::GetFileName($manifestFile)) { $report.mismatches += "invalid file name: $($row.name)"; continue }
        if ($records.ContainsKey($row.name)) { $report.mismatches += "duplicate file: $($row.name)"; continue }
        $records[$row.name] = $row
        if (($row.bytes -isnot [int] -and $row.bytes -isnot [long]) -or $row.bytes -lt 0 -or $row.sha256 -isnot [string] -or $row.sha256 -notmatch '^[0-9a-fA-F]{64}$' -or $row.dependencies -isnot [array]) { $report.mismatches += "invalid record: $($row.name)" }
    }
    $entries = @{}
    foreach ($entry in $manifest.entrypoints) {
        if ($entry -isnot [string] -or $entry -cnotmatch $leafPattern -or -not $entry.EndsWith('.ps1') -or -not $records.ContainsKey($entry)) { $report.mismatches += "invalid entrypoint: $entry"; continue }
        if ($entries.ContainsKey($entry)) { $report.mismatches += "duplicate entrypoint: $entry" }
        $entries[$entry] = $true
    }
    if ($PSBoundParameters.ContainsKey('EntryFile') -and (-not $EntryFile -or -not $entries.ContainsKey($EntryFile) -or $EntryFile -cnotmatch $leafPattern)) { $report.mismatches += "unknown entrypoint: $EntryFile" }
    foreach ($row in $manifest.files) {
        if ($row.name -isnot [string] -or $row.name -cnotmatch $leafPattern -or -not $records.ContainsKey($row.name)) { continue }
        foreach ($dependency in @($row.dependencies)) {
            if ($dependency -isnot [string] -or $dependency -cnotmatch $leafPattern -or -not $records.ContainsKey($dependency)) { $report.mismatches += "$($row.name) undeclared dependency: $dependency" }
        }
        $filePath = Join-Path $rootPath $row.name
        if (-not (Test-Path -LiteralPath $filePath)) { $report.missing += $row.name; continue }
        try {
            Assert-PlainPath $filePath
            $item = Get-Item -LiteralPath $filePath -Force
            if ($item.PSIsContainer) { throw 'file is a directory' }
            $report.filesChecked++
            if ($item.Length -ne $row.bytes) { $report.mismatches += "$($row.name) bytes mismatch" }
            $hasher = [Security.Cryptography.SHA256]::Create()
            try { $actualHash = [BitConverter]::ToString($hasher.ComputeHash([IO.File]::ReadAllBytes($filePath))).Replace('-', '') } finally { $hasher.Dispose() }
            if ($actualHash -ine $row.sha256) { $report.mismatches += "$($row.name) sha256 mismatch" }
            if ($row.name.EndsWith('.ps1')) {
                $tokens = $null; $parseProblems = $null
                $null = [Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($filePath), [ref]$tokens, [ref]$parseProblems)
                foreach ($problem in $parseProblems) { $report.parseErrors += "$($row.name): $($problem.Message)" }
            }
        } catch { $report.mismatches += "$($row.name): $($_.Exception.Message)" }
    }
} catch { $report.mismatches += "manifest/root: $($_.Exception.Message)" }
if ($report.missing.Count -or $report.mismatches.Count -or $report.parseErrors.Count) {
    [pscustomobject]$report
    throw "WB08 dependencies failed; missing=[$($report.missing -join ', ')]; mismatches=[$($report.mismatches -join '; ')]; parseErrors=[$($report.parseErrors -join '; ')]"
}
$report.status = 'DEPENDENCIES_PASS'
[pscustomobject]$report
