$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$root='C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78'
$post=Get-Content -LiteralPath (Join-Path $mirror 'final-postcheck.json') -Raw -Encoding UTF8|ConvertFrom-Json
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
$remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
$singleSha=(Get-FileHash -LiteralPath (Join-Path $root 'single\report.json')).Hash.ToLowerInvariant()
$sixSha=(Get-FileHash -LiteralPath (Join-Path $root 'six\report.json')).Hash.ToLowerInvariant()
$pass=@($network|Where-Object Status -eq 'Up').Count -eq 0 -and $remaining.Count -eq 0 -and $singleSha -ceq $post.singleReportSha256 -and $sixSha -ceq $post.sixReportSha256
@{utc=[DateTime]::UtcNow.ToString('o');pass=$pass;network=$network;remaining=$remaining;singleReportSha256=$singleSha;sixReportSha256=$sixSha;reportsUnchanged=($singleSha -ceq $post.singleReportSha256 -and $sixSha -ceq $post.sixReportSha256);r4Attempt11StartedByTask=$false}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $mirror 'handoff-state.json') -Encoding UTF8
if(-not $pass){throw 'HANDOFF_STATE_FAILED'}
