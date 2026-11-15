$ErrorActionPreference='Stop'
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-r4-12-20261115'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$script=Join-Path $PSScriptRoot 'preflight-binding.ps1'
$out=Join-Path $session 'outbox\r12-preflight-archive-bound.ps1'
Copy-Item -LiteralPath $script -Destination $out
$guest='C:\Users\Public\Documents\WB08-Acceptance\r12-preflight-archive-bound.ps1'
function Invoke-Broker($action,$payload,$name){
 $raw=& $broker -Action $action -PayloadJson ($payload|ConvertTo-Json -Depth 8 -Compress) -TimeoutSeconds 100
 $raw|Set-Content -LiteralPath (Join-Path $PSScriptRoot ($name+'.json')) -Encoding utf8
 $result=$raw|ConvertFrom-Json
 if(-not $result.ok -or ($action -eq 'run-guest' -and $result.data.exitCode -ne 0)){throw 'BROKER_OR_GUEST_FAILURE'}
}
Invoke-Broker 'stage-file' @{hostPath=$out;guestPath=$guest} 'transport-archive-bound-stage'
$sha=(Get-FileHash -LiteralPath $script).Hash.ToLowerInvariant()
$body='$p='''+$guest+''';if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant() -cne '''+$sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))'
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
if($encoded.Length -gt 7000){throw 'VIX_COMMAND_BOUND'}
Invoke-Broker 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} 'transport-archive-bound-run'
$inbox=Join-Path $session 'inbox\r12-preflight-binding.json'
Invoke-Broker 'fetch-file' @{guestPath='C:\Users\Public\Documents\WB08-Acceptance\results\full12-20261115-01\preflight-binding.json';hostPath=$inbox} 'transport-archive-bound-fetch'
Copy-Item -LiteralPath $inbox -Destination (Join-Path $PSScriptRoot 'preflight-binding.json')
$proof=[IO.File]::ReadAllText($inbox)|ConvertFrom-Json
$proof|Select-Object status,install,output,outputWasAbsent,network,windows,@{N='frozenDirectories';E={$_.frozenDirectories.Count}}|ConvertTo-Json -Depth 5
