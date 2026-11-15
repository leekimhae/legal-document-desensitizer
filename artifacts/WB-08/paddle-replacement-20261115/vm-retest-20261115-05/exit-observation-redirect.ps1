$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$tokenPath='C:\Users\Public\Documents\WB08-Acceptance\paddle-token-proof-20261115.ps1'
$token=& ([scriptblock]::Create([IO.File]::ReadAllText($tokenPath,[Text.Encoding]::UTF8))) -TargetPid $PID -Nonce 'exit-observation-exact-order'
$facts=$token|ConvertFrom-Json
if($facts.tokenElevation -ne $false -or $facts.tokenIntegrityRid -ne 8192 -or $facts.sessionId -ne 1){throw 'LIMITED_REQUIRED'}
$env:ELECTRON_RUN_AS_NODE='1'
$exe='C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe'
$rows=@(foreach($retain in @($false,$true)){foreach($expected in @(0,7)){
 $process=Start-Process -FilePath $exe -ArgumentList @('-e',('process.exit('+$expected+')')) -WindowStyle Hidden -RedirectStandardOutput (Join-Path $mirror ('exit-probe-'+$retain+'-'+$expected+'.stdout.log')) -RedirectStandardError (Join-Path $mirror ('exit-probe-'+$retain+'-'+$expected+'.stderr.log')) -PassThru
 $handle=$null
 if($retain){$handle=$process.Handle}
 $process.WaitForExit();$process.Refresh();$first=$process.ExitCode
 [ordered]@{retainedHandle=$retain;expected=$expected;pid=$process.Id;firstExitCode=$first;hasExited=$process.HasExited;exitCode=$process.ExitCode;handleRetained=($null -ne $handle);pass=($process.ExitCode -eq $expected)}
 $process.Dispose()
}})
$pass=@($rows|Where-Object {$_.retainedHandle -and -not $_.pass}).Count -eq 0
@{utc=[DateTime]::UtcNow.ToString('o');token=$facts;cases=$rows;retainedHandlePass=$pass;ocrExecuted=$false;oldSingleReexecuted=$false}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'exit-observation-redirect.json') -Encoding UTF8
if(-not $pass){exit 1}
