param([Parameter(Mandatory=$true)][string]$SourceList)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$evidenceRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$sourcePath = [IO.Path]::GetFullPath((Join-Path $evidenceRoot $SourceList))
if (-not $sourcePath.StartsWith($evidenceRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Source list must remain in evidence directory' }
$sources = Get-Content -LiteralPath $sourcePath -Raw | ConvertFrom-Json
$recordPath = Join-Path $evidenceRoot 'download-records.json'
$records = @()
if (Test-Path -LiteralPath $recordPath) { $records = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json }
$client = New-Object Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(25)
$client.DefaultRequestHeaders.UserAgent.ParseAdd('WB-07-static-license-evidence/1.0')
$client.DefaultRequestHeaders.Accept.ParseAdd('application/vnd.github+json')
$utf8 = New-Object Text.UTF8Encoding($false)
$failures = 0
try {
    foreach ($source in $sources) {
        if ($source.name -notmatch '^[A-Za-z0-9._-]+$') { throw 'Invalid local capture name' }
        $uri = [Uri]$source.url
        if ($uri.Scheme -ne 'https') { throw 'Only HTTPS read requests are permitted' }
        $target = Join-Path $evidenceRoot $source.name
        if (Test-Path -LiteralPath $target) { throw "Capture already exists: $($source.name)" }
        $record = [ordered]@{requestedAt=[DateTime]::UtcNow.ToString('o'); url=$source.url; file=$source.name; route=$source.route}
        try {
            $response = $client.GetAsync($uri).GetAwaiter().GetResult()
            $rawBytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
            [IO.File]::WriteAllBytes($target, $rawBytes)
            $record.status = [int]$response.StatusCode
            $record.finalUrl = $response.RequestMessage.RequestUri.AbsoluteUri
            $record.headers = $response.Headers.ToString() + $response.Content.Headers.ToString()
            $record.bytes = $rawBytes.Length
            $record.sha256 = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
            $record.completedAt = [DateTime]::UtcNow.ToString('o')
            if ($record.status -ge 500) { $failures++ }
            $response.Dispose()
        } catch {
            $record.error = $_.Exception.ToString()
            $record.completedAt = [DateTime]::UtcNow.ToString('o')
            $failures++
        }
        $records += [pscustomobject]$record
        [IO.File]::WriteAllText($recordPath, (ConvertTo-Json -InputObject $records -Depth 8), $utf8)
        [pscustomobject]$record | Select-Object file,status,bytes,error | ConvertTo-Json -Compress
    }
} finally { $client.Dispose() }
if ($failures -gt 0) { exit 1 }
