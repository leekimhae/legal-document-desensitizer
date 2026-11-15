[IO.Directory]::CreateDirectory('C:\Users\Public\Documents\WB08-Acceptance\results\paddle-model-diagnostic-20261115-02')|Out-Null
$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-model-diagnostic-20261115-02'
try{
$tokenPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1'
if((Get-FileHash -LiteralPath $tokenPath).Hash.ToLowerInvariant() -cne '50b6fb3bcfb5c4ec0eb130927d68c402ddb91722a315e3f8dac35a12cae3d7ba'){throw 'TOKEN_SHA'}
$token=& ([scriptblock]::Create([IO.File]::ReadAllText($tokenPath,[Text.Encoding]::UTF8))) -TargetPid $PID -Nonce 'paddle-diag-extract-02'
$token|Set-Content -LiteralPath (Join-Path $mirror 'deploy-token.json') -Encoding UTF8
$facts=$token|ConvertFrom-Json
if($facts.tokenElevation -ne $false -or $facts.tokenIntegrityRid -ne 8192 -or $facts.sessionId -ne 1){throw 'LIMITED_INTERACTIVE_TOKEN_REQUIRED'}
$path='C:\Users\Public\Documents\WB08-Acceptance\paddle-extract-diagnostic-02.ps1'
if((Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant() -cne 'acc3fca81aca3a3bf0c3470c4fecfcc535525c85d50953b98dad7a2a226db275'){throw 'DEPLOY_SHA'}
& ([scriptblock]::Create([IO.File]::ReadAllText($path,[Text.Encoding]::UTF8))) -PackageSha256 'cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23'
}catch{[ordered]@{error=$_.Exception.Message;details=($_|Out-String);stack=$_.ScriptStackTrace}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'deploy-dispatch-error.json') -Encoding UTF8;exit 1}