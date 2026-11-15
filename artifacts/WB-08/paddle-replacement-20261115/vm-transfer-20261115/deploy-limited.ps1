$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-replacement-20261115'
$identity=& 'C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1' -TargetPid $PID -Nonce 'paddle-deploy-20261115'
$identity|Set-Content -LiteralPath (Join-Path $mirror 'deploy-token.json') -Encoding UTF8
$facts=$identity|ConvertFrom-Json
if($facts.tokenElevation -ne $false -or $facts.tokenIntegrityRid -ne 8192 -or $facts.sessionId -ne 1){throw 'LIMITED_INTERACTIVE_TOKEN_REQUIRED'}
& 'C:\Users\Public\Documents\WB08-Acceptance\paddle-product-deploy-20261115.ps1' -PackageSha256 '42e1e6eced0c485c605e5bf68d11f099627da9ab5fb97478296bf848a5df7495'