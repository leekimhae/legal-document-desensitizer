param([ValidateSet('initial', 'inflection', 'frozen-inflection', 'tree-rest', 'normalize')][string]$Phase = 'initial')
$ErrorActionPreference = 'Stop'
$reviewRoot = $PSScriptRoot
$utf8 = New-Object Text.UTF8Encoding($false)
$resultsPath = Join-Path $reviewRoot 'download-results.json'
$results = @()
function Expand-DownloadRecords($Item) {
    if ($Item -is [array]) {
        foreach ($child in $Item) { Expand-DownloadRecords $child }
    } elseif ($Item.file) {
        $Item
    } elseif ($Item.value) {
        Expand-DownloadRecords $Item.value
    } else {
        throw 'Unexpected prior download record'
    }
}
if (Test-Path -LiteralPath $resultsPath) {
    $priorResults = Get-Content -LiteralPath $resultsPath -Raw | ConvertFrom-Json
    $results += @(Expand-DownloadRecords $priorResults)
}
function Get-Evidence([string]$Name, [string]$Url) {
    $target = Join-Path $reviewRoot $Name
    $record = [ordered]@{
        requestedAt = [DateTime]::UtcNow.ToString('o')
        url = $Url
        file = $Name
    }
    try {
        $response = Invoke-WebRequest -Uri $Url -Headers @{
            'User-Agent' = 'WB-07-license-evidence'
            Accept = 'application/vnd.github+json'
        } -UseBasicParsing -OutFile $target -PassThru
        $record.status = [int]$response.StatusCode
        $record.finalUrl = [string]$response.BaseResponse.RequestMessage.RequestUri
        if (-not $record.finalUrl) { $record.finalUrl = [string]$response.BaseResponse.ResponseUri }
        $record.bytes = (Get-Item -LiteralPath $target).Length
        $record.sha256 = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
    } catch {
        $record.error = $_.Exception.Message
        if ($_.Exception.Response) { $record.status = [int]$_.Exception.Response.StatusCode }
    }
    return [pscustomobject]$record
}
if ($Phase -eq 'initial') {
    $metadata = Get-Content -LiteralPath (Join-Path $reviewRoot 'pypi-cobble-0.1.4.json') -Raw | ConvertFrom-Json
    $wheel = @($metadata.urls | Where-Object { $_.packagetype -eq 'bdist_wheel' })
    if ($wheel.Count -ne 1 -or $wheel[0].filename -ne 'cobble-0.1.4-py3-none-any.whl') { throw 'Unexpected official wheel inventory' }
    $results += Get-Evidence $wheel[0].filename $wheel[0].url
    $commit = 'a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37'
    $results += Get-Evidence 'github-commit-a4f92a3.json' "https://api.github.com/repos/mwilliamson/python-cobble/commits/$commit"
    $results += Get-Evidence 'github-inflection-history.json' "https://api.github.com/repos/mwilliamson/python-cobble/commits?path=cobble%2Finflection.py&sha=$commit&per_page=100"
    $results += Get-Evidence 'github-license-history.json' "https://api.github.com/repos/mwilliamson/python-cobble/commits?path=LICENSE&sha=$commit&per_page=100"
    foreach ($path in @('README.rst', 'setup.py', 'cobble/__init__.py', 'cobble/inflection.py')) {
        $name = 'frozen-cobble-' + $path.Replace('/', '-')
        $results += Get-Evidence $name "https://raw.githubusercontent.com/mwilliamson/python-cobble/$commit/$path"
    }
} elseif ($Phase -eq 'inflection') {
    $results += Get-Evidence 'inflection-tags.json' 'https://api.github.com/repos/jpvanhal/inflection/tags?per_page=100'
    $results += Get-Evidence 'inflection-license-history.json' 'https://api.github.com/repos/jpvanhal/inflection/commits?path=LICENSE&until=2016-01-01T00:00:00Z&per_page=100'
} elseif ($Phase -eq 'frozen-inflection') {
    $inflectionRef = '663982efaa1a99f677e20c342a7a75dd9c041c8d'
    $results += Get-Evidence 'inflection-0.3.1-commit.json' "https://api.github.com/repos/jpvanhal/inflection/commits/$inflectionRef"
    foreach ($path in @('LICENSE', 'inflection.py', 'setup.py')) {
        $results += Get-Evidence ('frozen-inflection-0.3.1-' + $path) "https://raw.githubusercontent.com/jpvanhal/inflection/$inflectionRef/$path"
    }
    $results += Get-Evidence 'cobble-inflection-origin-commit.json' 'https://api.github.com/repos/mwilliamson/python-cobble/commits/652743bf5c74147abbd5608820916e8f33a35d8c'
    $results += Get-Evidence 'github-actual-tree-52ae76f.json' 'https://api.github.com/repos/mwilliamson/python-cobble/git/trees/52ae76fd7f112b5e9fc597ded2c37bb3cb096b5c?recursive=1'
} elseif ($Phase -eq 'tree-rest') {
    $commit = 'a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37'
    foreach ($path in @('.gitignore', 'makefile', 'test-requirements.txt', 'tests.py', 'tox.ini')) {
        $results += Get-Evidence ('frozen-cobble-' + $path) "https://raw.githubusercontent.com/mwilliamson/python-cobble/$commit/$path"
    }
    $results += Get-Evidence 'osi-bsd-2-clause-reference.html' 'https://opensource.org/license/bsd-2-clause'
}
[IO.File]::WriteAllText($resultsPath, (ConvertTo-Json -InputObject $results -Depth 6), $utf8)
$results | Select-Object file,status,bytes,sha256,error | Format-Table -AutoSize
