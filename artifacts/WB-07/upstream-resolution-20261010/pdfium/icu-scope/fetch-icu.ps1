param([string]$Stage = 'root')
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$pins = @(@{ version='7891'; revision='3859e64eed5d34544b27fbcab0ac1685ce83df3c' }, @{ version='7999'; revision='d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738' })
$paths = if ($Stage -eq 'root') { @('LICENSE','README.chromium','BUILD.gn','source/data/brkitr/?format=JSON','source/common/?format=JSON') } elseif ($Stage -eq 'data') { @('source/data/brkitr/lstm/?format=JSON','source/data/brkitr/dictionaries/?format=JSON','source/common/lstmbe.cpp','source.gni','icu.gni','filter/common.json','source/data/brkitr/root.txt','patches/lstm.patch') } elseif ($Stage -eq 'lstm') { @('source/data/brkitr/lstm/Burmese_codepoints_exclusive_model4_heavy.txt','source/data/brkitr/lstm/Thai_codepoints_exclusive_model5_heavy.txt','/?format=JSON') } elseif ($Stage -eq 'build') { @('sources.gni','config.gni','filters/common.json','source/data/brkitr/lstm/Burmese_graphclust_model5_heavy.txt','source/data/brkitr/lstm/Thai_graphclust_model4_heavy.txt','source/configure') } else { throw "Unknown stage $Stage" }
$receipts = @()
foreach ($pin in $pins) {
  foreach ($path in $paths) {
    $isJson = $path.Contains('?format=JSON')
    $sourcePath = $path -replace '\?format=JSON$',''
    $url = 'https://chromium.googlesource.com/chromium/deps/icu/+/' + $pin.revision + '/' + $sourcePath + $(if($isJson){'?format=JSON'}else{'?format=TEXT'})
    $safeName = $sourcePath.TrimEnd('/') -replace '[^a-zA-Z0-9._-]','_'
    $file = Join-Path $taskRoot ($pin.version + '-' + $safeName + $(if($isJson){'.json'}else{'.txt'}))
    $row = [ordered]@{version=$pin.version;revision=$pin.revision;path=$sourcePath;url=$url;retrievedAt=(Get-Date).ToUniversalTime().ToString('o');status=$null;file=$null;sha256=$null;bytes=$null;error=$null}
    try {
      $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 35
      $raw = $response.Content
      if ($raw -is [byte[]]) { $raw=[System.Text.Encoding]::UTF8.GetString($raw) }
      $contentBytes = if($isJson) { [System.Text.Encoding]::UTF8.GetBytes([string]$raw) } else { [Convert]::FromBase64String(([string]$raw).Trim()) }
      [IO.File]::WriteAllBytes($file,$contentBytes)
      $row.status=[int]$response.StatusCode; $row.file=Split-Path -Leaf $file; $row.sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower(); $row.bytes=$contentBytes.Length
    } catch { $row.status='failed'; $row.error=$_.Exception.Message }
    $receipts += [pscustomobject]$row
    Write-Output ($pin.version + ' ' + $sourcePath + ' ' + $row.status)
  }
}
$receiptFile=Join-Path $taskRoot ('fetch-' + $Stage + '-receipts.json')
$receipts | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $receiptFile -Encoding UTF8
