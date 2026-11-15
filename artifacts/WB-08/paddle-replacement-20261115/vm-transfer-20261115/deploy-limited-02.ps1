$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-replacement-20261115'
try {
$tokenPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1'
try { & $tokenPath -TargetPid $PID -Nonce 'initial-command-reproduction' } catch { $_|Out-String|Set-Content -LiteralPath (Join-Path $mirror 'deploy-first-error.txt') -Encoding UTF8 }
if((Get-FileHash -LiteralPath $tokenPath).Hash.ToLowerInvariant() -cne '50b6fb3bcfb5c4ec0eb130927d68c402ddb91722a315e3f8dac35a12cae3d7ba'){throw 'TOKEN_PROBE_SHA'}
$identity=& ([scriptblock]::Create([IO.File]::ReadAllText($tokenPath,[Text.Encoding]::UTF8))) -TargetPid $PID -Nonce 'paddle-deploy-20261115-02'
$identity|Set-Content -LiteralPath (Join-Path $mirror 'deploy-token.json') -Encoding UTF8
$facts=$identity|ConvertFrom-Json
if($facts.tokenElevation -ne $false -or $facts.tokenIntegrityRid -ne 8192 -or $facts.sessionId -ne 1){throw 'LIMITED_INTERACTIVE_TOKEN_REQUIRED'}
$deployPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-product-deploy-20261115.ps1'
if((Get-FileHash -LiteralPath $deployPath).Hash.ToLowerInvariant() -cne '49b1b6e14271d8743701d5466982b1d74ae84df927011715f02a343b52edbbe4'){throw 'DEPLOY_SCRIPT_SHA'}
& ([scriptblock]::Create([IO.File]::ReadAllText($deployPath,[Text.Encoding]::UTF8))) -PackageSha256 '42e1e6eced0c485c605e5bf68d11f099627da9ab5fb97478296bf848a5df7495'
} catch { [ordered]@{error=$_.Exception.Message;detail=($_|Out-String);stack=$_.ScriptStackTrace}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'deploy-dispatch-error.json') -Encoding UTF8; exit 1 }