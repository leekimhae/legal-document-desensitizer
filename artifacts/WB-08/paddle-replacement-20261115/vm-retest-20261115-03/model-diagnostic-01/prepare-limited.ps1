$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-model-diagnostic-20261115-01'
$setup='C:\Users\Public\Documents\WB08-Acceptance\tools\paddle-model-diag-01'
$install='C:\PaddleManual-20261115\Diagnostic-01\CaseRedactor-Paddle'
try{
$tokenPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1'
$raw=& ([scriptblock]::Create([IO.File]::ReadAllText($tokenPath,[Text.Encoding]::UTF8))) -TargetPid $PID -Nonce 'model-diag-prepare-01'
$raw|Set-Content -LiteralPath (Join-Path $mirror 'prepare-token.json') -Encoding UTF8
$facts=$raw|ConvertFrom-Json;if($facts.tokenElevation -ne $false -or $facts.tokenIntegrityRid -ne 8192 -or $facts.sessionId -ne 1){throw 'LIMITED_REQUIRED'}
if(@(Get-NetAdapter|Where-Object Status -eq 'Up').Count -ne 0){throw 'OFFLINE_REQUIRED'}
if((Get-FileHash -LiteralPath (Join-Path $setup 'manifest.json')).Hash.ToLowerInvariant() -cne '61293003ee4ab5caea363ee31b1f42a6fe48d08c93cd26b3d6741b7bed6e503a'){throw 'MANIFEST_SHA'}
if((Get-FileHash -LiteralPath (Join-Path $setup 'controller.mjs')).Hash.ToLowerInvariant() -cne 'f835210aa6f77d9497f16762f8ccbff8530221a26f4d2901753021de9c4a9bd9'){throw 'CONTROLLER_SHA'}
$env:ELECTRON_RUN_AS_NODE='1'
$p=Start-Process -FilePath (Join-Path $install 'runtime\electron\electron.exe') -ArgumentList @((Join-Path $setup 'controller.mjs'),'prepare') -WorkingDirectory $setup -WindowStyle Hidden -RedirectStandardOutput (Join-Path $mirror 'prepare.stdout.log') -RedirectStandardError (Join-Path $mirror 'prepare.stderr.log') -Wait -PassThru
$p.Refresh();[ordered]@{utc=[DateTime]::UtcNow.ToString('o');mode='prepare';pid=$p.Id;exitCode=$p.ExitCode}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'prepare-process.json') -Encoding UTF8
if($p.ExitCode -ne 0){throw 'PREPARE_EXIT'}
Copy-Item -LiteralPath 'C:\PaddleManual-20261115\Diagnostic-01\evidence\prepared.json' -Destination (Join-Path $mirror 'prepared.json')
}catch{[ordered]@{error=$_.Exception.Message;detail=($_|Out-String)}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'prepare-error.json') -Encoding UTF8;exit 1}