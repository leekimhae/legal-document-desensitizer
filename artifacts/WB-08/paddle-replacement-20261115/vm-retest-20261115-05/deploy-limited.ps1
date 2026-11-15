$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
try{
$tokenPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1'
if((Get-FileHash -LiteralPath $tokenPath).Hash.ToLowerInvariant() -cne '50b6fb3bcfb5c4ec0eb130927d68c402ddb91722a315e3f8dac35a12cae3d7ba'){throw 'TOKEN_SHA'}
$token=& ([scriptblock]::Create([IO.File]::ReadAllText($tokenPath,[Text.Encoding]::UTF8))) -TargetPid $PID -Nonce 'paddle-deploy-05c716c9ce78'
$token|Set-Content -LiteralPath (Join-Path $mirror 'deploy-token.json') -Encoding UTF8
$facts=$token|ConvertFrom-Json
if($facts.tokenElevation -ne $false -or $facts.tokenIntegrityRid -ne 8192 -or $facts.sessionId -ne 1){throw 'LIMITED_INTERACTIVE_TOKEN_REQUIRED'}
$path='C:\Users\Public\Documents\WB08-Acceptance\paddle05-deploy.ps1'
if((Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant() -cne '2fc552979cd0e056a1230a228ff6b1851918c85095ba75df6726b1266e755b51'){throw 'DEPLOY_SHA'}
& ([scriptblock]::Create([IO.File]::ReadAllText($path,[Text.Encoding]::UTF8))) -PackageSha256 '05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147'
}catch{[ordered]@{error=$_.Exception.Message;details=($_|Out-String);stack=$_.ScriptStackTrace}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'deploy-dispatch-error.json') -Encoding UTF8;exit 1}