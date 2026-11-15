param([ValidateSet('single','six')][string]$Phase)
$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$install='C:\PaddleCandidate-05\CaseRedactor-Paddle'
$testRoot='C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78'
$packageSha='05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147'
try {
$deployment=Get-Content -LiteralPath (Join-Path $mirror 'deployment-status.json') -Raw -Encoding UTF8|ConvertFrom-Json
if($deployment.status -cne 'READY' -or $deployment.packageSha256 -cne $packageSha){throw 'DEPLOYMENT_NOT_READY'}
if(Test-Path -LiteralPath (Join-Path $testRoot $Phase)){throw 'PHASE_ALREADY_STARTED'}
if($Phase -ceq 'six'){$single=Get-Content -LiteralPath (Join-Path $testRoot 'single\report.json') -Raw -Encoding UTF8|ConvertFrom-Json;if($single.status -cne 'PASS' -or $single.packageSha256 -cne $packageSha){throw 'SINGLE_REQUIRED'}}
$tokenPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1'
$tokenBlock=[scriptblock]::Create([IO.File]::ReadAllText($tokenPath,[Text.Encoding]::UTF8))
$tokenRaw=& $tokenBlock -TargetPid $PID -Nonce ('paddle-'+$Phase)
$tokenRaw|Set-Content -LiteralPath (Join-Path $mirror ($Phase+'-parent-token.json')) -Encoding UTF8
$token=$tokenRaw|ConvertFrom-Json
if($token.tokenElevation -ne $false -or $token.tokenIntegrityRid -ne 8192 -or $token.sessionId -ne 1){throw 'LIMITED_TOKEN_REQUIRED'}
$adapters=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState,InterfaceDescription)
$reachable=$false;$httpError=$null
try{$response=Invoke-WebRequest -Uri 'https://www.python.org/' -UseBasicParsing -TimeoutSec 5;$reachable=$true}catch{$httpError=$_.Exception.Message}
$proof=[ordered]@{machine=$env:COMPUTERNAME;utc=[DateTime]::UtcNow.ToString('o');connectedAdapters=@($adapters|Where-Object Status -eq 'Up').Count;httpReachable=$reachable;httpError=$httpError;adapters=$adapters;phase=$Phase;vmwareCable='user disconnected; guest media state confirms'}
$proof|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $testRoot 'network-offline.json') -Encoding UTF8
$proof|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $mirror ($Phase+'-network-offline.json')) -Encoding UTF8
if($proof.connectedAdapters -ne 0 -or $proof.httpReachable -ne $false){throw 'OFFLINE_REQUIRED'}
foreach($key in @('PYTHONHOME','PYTHONPATH','NODE_OPTIONS','ELECTRON_ENABLE_LOGGING','CASE_REDACTOR_INSTALL_ROOT')){[Environment]::SetEnvironmentVariable($key,$null,'Process')}
$env:ELECTRON_RUN_AS_NODE='1'
$exe=Join-Path $install 'runtime\electron\electron.exe'
$entry=Join-Path $install 'out\main\paddle-smoke.js'
$launch=[ordered]@{phase=$Phase;utc=[DateTime]::UtcNow.ToString('o');exe=$exe;arguments=@($entry,$Phase,$packageSha);workingDirectory=$install;user=$token.identity;parentPid=$PID;mode='Electron Node mode, bundled production import/parse services; not UI or R4';packageSha256=$packageSha;entrySha256=(Get-FileHash -LiteralPath $entry).Hash.ToLowerInvariant()}
$timer=[Diagnostics.Stopwatch]::StartNew()
$process=Start-Process -FilePath $exe -ArgumentList @($entry,$Phase,$packageSha) -WorkingDirectory $install -WindowStyle Hidden -RedirectStandardOutput (Join-Path $testRoot ($Phase+'.stdout.log')) -RedirectStandardError (Join-Path $testRoot ($Phase+'.stderr.log')) -PassThru
$retainedProcessHandle=$process.Handle
$launch.childPid=$process.Id
$childToken=& $tokenBlock -TargetPid $process.Id -Nonce ('paddle-'+$Phase+'-child')
$childToken|Set-Content -LiteralPath (Join-Path $mirror ($Phase+'-child-token.json')) -Encoding UTF8
$launch|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $mirror ($Phase+'-launch.json')) -Encoding UTF8
$process.WaitForExit();$exitCode=$process.ExitCode;$timer.Stop()
[ordered]@{phase=$Phase;utc=[DateTime]::UtcNow.ToString('o');pid=$process.Id;exitCode=$exitCode;retainedHandle=($null -ne $retainedProcessHandle);durationMs=$timer.Elapsed.TotalMilliseconds}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror ($Phase+'-process.json')) -Encoding UTF8
if($null -eq $exitCode){throw 'PROCESS_EXIT_UNOBSERVED'}
if($exitCode -ne 0){throw ('PROCESS_EXIT_'+$exitCode)}
} catch { [ordered]@{phase=$Phase;error=$_.Exception.Message;detail=($_|Out-String);stack=$_.ScriptStackTrace}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror ($Phase+'-dispatch-error.json')) -Encoding UTF8; exit 1 }
