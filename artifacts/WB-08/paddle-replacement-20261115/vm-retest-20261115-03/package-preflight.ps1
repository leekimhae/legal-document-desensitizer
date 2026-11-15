$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03'
$archive='C:\Users\Public\Documents\WB08-Acceptance\PaddleOCR-offline-20261115-03.zip'
$expected='cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23'
$sha=(Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant();$bytes=(Get-Item -LiteralPath $archive).Length
$adapters=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
$report=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');machine=$env:COMPUTERNAME;sha256=$sha;bytes=$bytes;shaMatches=($sha -ceq $expected);newInstallRootExists=(Test-Path -LiteralPath 'C:\PaddleCandidate-03');newTestRootExists=(Test-Path -LiteralPath 'C:\Users\Public\Documents\PaddleProductTest-20261115-cb497133abba');adapters=$adapters}
$report|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $mirror 'package-preflight.json') -Encoding UTF8
if(-not $report.shaMatches -or $bytes -ne 553916119 -or $report.newInstallRootExists -or $report.newTestRootExists -or @($adapters|Where-Object Status -eq 'Up').Count -ne 0){exit 1}