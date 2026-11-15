$ErrorActionPreference='Stop'
$folder='C:\PaddleManual-20261115'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03'
try{
$archives=@(Get-ChildItem -LiteralPath $folder -File -Filter '*.zip')
if($archives.Count -ne 1){throw ('EXPECTED_ONE_ZIP_ACTUAL_'+$archives.Count)}
$file=$archives[0];$digest=(Get-FileHash -LiteralPath $file.FullName).Hash.ToLowerInvariant()
$report=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');folder=$folder;zip=$file.Name;bytes=$file.Length;sha256=$digest;expectedBytes=553916119;expectedSha256='cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23';pass=($file.Length -eq 553916119 -and $digest -ceq 'cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23');extractedRootExists=(Test-Path -LiteralPath (Join-Path $folder 'CaseRedactor-Paddle'));network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)}
$report|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $mirror 'manual-copy-verification.json') -Encoding UTF8
if(-not $report.pass){exit 1}
}catch{[ordered]@{error=$_.Exception.Message;detail=($_|Out-String)}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'manual-copy-error.json') -Encoding UTF8;exit 1}