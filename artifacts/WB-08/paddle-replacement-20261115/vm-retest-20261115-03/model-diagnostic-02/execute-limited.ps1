$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-model-diagnostic-20261115-02'
$setup='C:\Users\Public\Documents\WB08-Acceptance\tools\paddle-model-diag-02'
$install='C:\PaddleManual-20261115\Diagnostic-02\CaseRedactor-Paddle'
$evidence='C:\PaddleManual-20261115\Diagnostic-02\evidence'
try{
$token=& ([scriptblock]::Create([IO.File]::ReadAllText('C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1',[Text.Encoding]::UTF8))) -TargetPid $PID -Nonce 'model-diag-02'
$token|Set-Content -LiteralPath (Join-Path $mirror 'token.json') -Encoding UTF8
$t=$token|ConvertFrom-Json;if($t.tokenElevation -ne $false -or $t.tokenIntegrityRid -ne 8192 -or $t.sessionId -ne 1){throw 'LIMITED_REQUIRED'}
if(@(Get-NetAdapter|Where-Object Status -eq 'Up').Count -ne 0){throw 'OFFLINE_REQUIRED'}
$deployment=Get-Content -LiteralPath (Join-Path $mirror 'deployment-status.json') -Raw -Encoding UTF8|ConvertFrom-Json
if($deployment.status -cne 'READY_FOR_DIAGNOSTIC_FIXTURE' -or $deployment.details.entriesVerified -ne 20740){throw 'COPY_NOT_VERIFIED'}
if((Get-FileHash -LiteralPath (Join-Path $setup 'manifest.json')).Hash.ToLowerInvariant() -cne 'b86b0d05a3d097a38e6e3ff43ab0cc4501e013b0acedcb69fdbfdf00981f2651'){throw 'MANIFEST_SHA'}
if((Get-FileHash -LiteralPath (Join-Path $setup 'controller.mjs')).Hash.ToLowerInvariant() -cne 'f3bc944b5773b0c8595e704b62af730d653b3da778f5178fc16818542bbbb443'){throw 'CONTROLLER_SHA'}
$env:ELECTRON_RUN_AS_NODE='1'
foreach($mode in @('prepare','run')){
if($mode -eq 'run'){
$p=Get-Content -LiteralPath (Join-Path $evidence 'prepared.json') -Raw -Encoding UTF8|ConvertFrom-Json
if($p.hostSourceSha256 -cne 'f5ea19cb80e838f94ab07df0142d86fe5e2f925b18c432a3674a15065c5669a2' -or $p.originalPackageSha256 -cne 'cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23' -or $p.modelsExecuted -ne $false -or $p.runtimeUnchanged -ne $true -or $p.fixtureOnly -ne $true){throw 'PREPARED_BINDING'}
Copy-Item -LiteralPath (Join-Path $evidence 'prepared.json') -Destination (Join-Path $mirror 'prepared.json')
}
$p=Start-Process -FilePath (Join-Path $install 'runtime\electron\electron.exe') -ArgumentList @((Join-Path $setup 'controller.mjs'),$mode) -WorkingDirectory $setup -WindowStyle Hidden -RedirectStandardOutput (Join-Path $mirror ($mode+'.stdout.log')) -RedirectStandardError (Join-Path $mirror ($mode+'.stderr.log')) -Wait -PassThru
$p.Refresh();[ordered]@{mode=$mode;pid=$p.Id;exitCode=$p.ExitCode;utc=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror ($mode+'-process.json')) -Encoding UTF8
if($p.ExitCode -ne 0){throw ($mode+'_EXIT')}
}
Copy-Item -LiteralPath (Join-Path $evidence 'result.json') -Destination (Join-Path $mirror 'result.json')
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($evidence,(Join-Path $mirror 'diagnostic-evidence.zip'))
}catch{[ordered]@{error=$_.Exception.Message;detail=($_|Out-String)}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'execution-error.json') -Encoding UTF8;exit 1}