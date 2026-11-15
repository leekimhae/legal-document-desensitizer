$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
if(Test-Path -LiteralPath $mirror){throw 'NEW_MIRROR_REQUIRED'}
$archive='C:\Users\Public\Documents\WB08-Acceptance\PaddleOCR-offline-20261115-05.zip'
$hash=(Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
$bytes=(Get-Item -LiteralPath $archive).Length
$net=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
if($hash -cne '05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147' -or $bytes -ne 553916301){throw 'GUEST_ARCHIVE_IDENTITY'}
if(@($net|Where-Object Status -eq 'Up').Count -ne 0){throw 'GUEST_OFFLINE_REQUIRED'}
if((Test-Path -LiteralPath 'C:\PaddleCandidate-05') -or (Test-Path -LiteralPath 'C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78')){throw 'NEW_ROOTS_REQUIRED'}
$prior=Get-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03\old-directories-before-03.json' -Raw -Encoding UTF8|ConvertFrom-Json
$paths=@($prior.directories.path)+@('C:\PaddleCandidate-03','C:\Users\Public\Documents\PaddleProductTest-20261115-cb497133abba','C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03','C:\PaddleManual-20261115','C:\PaddleManual-20261115\Diagnostic-01','C:\PaddleManual-20261115\Diagnostic-02')
$rows=@(foreach($path in $paths|Select-Object -Unique){[ordered]@{path=$path;id=((& fsutil file queryfileid $path 2>&1)|Out-String).Trim();sddl=(Get-Acl -LiteralPath $path).Sddl}})
New-Item -ItemType Directory -Path $mirror|Out-Null
$proof=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');packageSha256=$hash;packageBytes=$bytes;directories=$rows;network=$net;freshInstall=$true;freshTest=$true}
$proof|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'preflight.json') -Encoding UTF8
[ordered]@{sha256=$hash;bytes=$bytes;frozenDirectories=$rows.Count;network=$net}|ConvertTo-Json -Depth 5 -Compress