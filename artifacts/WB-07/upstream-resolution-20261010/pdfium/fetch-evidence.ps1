param([Parameter(Mandatory=$true)][string]$SpecFile)
$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
$taskSpec = Get-Content -LiteralPath $SpecFile -Raw | ConvertFrom-Json
$taskReceipts = @()
foreach ($taskItem in $taskSpec) {
  $taskPath = Join-Path $taskRoot $taskItem.file
  $taskResolved = [System.IO.Path]::GetFullPath($taskPath)
  if (-not $taskResolved.StartsWith([System.IO.Path]::GetFullPath($taskRoot) + [System.IO.Path]::DirectorySeparatorChar)) { throw 'Evidence path escaped task directory' }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $taskPath) | Out-Null
  $taskTime = [DateTime]::UtcNow.ToString('o')
  try {
    $taskResponse = Invoke-WebRequest -Uri $taskItem.url -OutFile $taskPath -PassThru -UseBasicParsing -Headers @{ 'User-Agent'='WB07-static-evidence-review' } -TimeoutSec 45
    $taskReceipts += [pscustomobject]@{url=$taskItem.url;file=$taskItem.file;retrievedAt=$taskTime;status=[int]$taskResponse.StatusCode;bytes=(Get-Item -LiteralPath $taskPath).Length;sha256=(Get-FileHash -LiteralPath $taskPath -Algorithm SHA256).Hash.ToLowerInvariant();rateLimitRemaining=($taskResponse.Headers['X-RateLimit-Remaining'] -join ',');rateLimitReset=($taskResponse.Headers['X-RateLimit-Reset'] -join ','); error=$null}
    Write-Output "$($taskItem.file): $($taskResponse.StatusCode)"
  } catch {
    $taskReceipts += [pscustomobject]@{url=$taskItem.url;file=$taskItem.file;retrievedAt=$taskTime;status=if ($_.Exception.Response) {[int]$_.Exception.Response.StatusCode} else {$null};bytes=$null;sha256=$null;error=$_.Exception.Message;errorResponseBody=$_.ErrorDetails.Message}
    Write-Output "$($taskItem.file): ERROR $($_.Exception.Message)"
  }
}
$taskReceiptPath = Join-Path $taskRoot (([System.IO.Path]::GetFileNameWithoutExtension($SpecFile)) + '-receipts.json')
$taskReceipts | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $taskReceiptPath -Encoding utf8
if (@($taskReceipts | Where-Object { $_.error }).Count) { exit 1 }
