param([switch]$PlanOnly)
$ErrorActionPreference='Stop'
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-r4-12-20261115'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$script=Join-Path $PSScriptRoot 'preflight-binding.ps1'
$evidenceRoot=Split-Path -Parent $script
$out=Join-Path $session 'outbox\r13-preflight-archive-bound.ps1'
$guest='C:\Users\Public\Documents\WB08-Acceptance\r13-preflight-archive-bound.ps1'
$guestEvidence='C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01\preflight-binding.json'
$inbox=Join-Path $session 'inbox\r13-preflight-binding.json'
$sha=(Get-FileHash -LiteralPath $script -Algorithm SHA256).Hash.ToLowerInvariant()
$body='$p='''+$guest+''';if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() -cne '''+$sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))'
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
if($encoded.Length -ge 7000){throw 'VIX_COMMAND_BOUND'}
if($PlanOnly){
 [ordered]@{run='full13-20261115-01';round=13;broker=$broker;hostStage=$out;guestScript=$guest;guestEvidence=$guestEvidence;hostInbox=$inbox;hostEvidence=(Join-Path $evidenceRoot 'preflight-binding.json');sha256=$sha;encodedLength=$encoded.Length;businessCalls=0;productStarted=$false}|ConvertTo-Json
 return
}
function Save-R13TransportNew([string]$Path,[string]$Text){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes($Text)
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Invoke-R13Broker($Action,$Payload,$Name){
 $raw=& $broker -Action $Action -PayloadJson ($Payload|ConvertTo-Json -Depth 8 -Compress) -TimeoutSeconds 100
 Save-R13TransportNew -Path (Join-Path $evidenceRoot ($Name+'.json')) -Text ($raw|Out-String)
 $result=$raw|ConvertFrom-Json
 if(-not $result.ok -or ($Action -eq 'run-guest' -and $result.data.exitCode -ne 0)){throw 'BROKER_OR_GUEST_FAILURE'}
 $result
}
$claim=Join-Path $evidenceRoot 'preflight-transport.once.json'
foreach($path in @($claim,$out,$inbox,(Join-Path $evidenceRoot 'preflight-binding.json'))){if(Test-Path -LiteralPath $path){throw ('R13_PREFLIGHT_TRANSPORT_ALREADY_EXISTS '+$path)}}
Save-R13TransportNew -Path $claim -Text (([ordered]@{run='full13-20261115-01';round=13;sha256=$sha;utc=[DateTime]::UtcNow.ToString('o');businessCalls=0})|ConvertTo-Json)
[IO.File]::Copy($script,$out,$false)
$null=Invoke-R13Broker 'stage-file' @{hostPath=$out;guestPath=$guest} 'transport-r13-preflight-stage'
$null=Invoke-R13Broker 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} 'transport-r13-preflight-run'
$null=Invoke-R13Broker 'fetch-file' @{guestPath=$guestEvidence;hostPath=$inbox} 'transport-r13-preflight-fetch'
[IO.File]::Copy($inbox,(Join-Path $evidenceRoot 'preflight-binding.json'),$false)
$proof=[IO.File]::ReadAllText($inbox,[Text.Encoding]::UTF8)|ConvertFrom-Json
if($proof.run -cne 'full13-20261115-01' -or $proof.round -ne 13 -or $proof.status -cne 'PREFLIGHT_PASS_NO_PRODUCT_START'){throw 'R13_PREFLIGHT_RESULT_UNBOUND'}
$proof|Select-Object status,run,round,install,output,outputWasAbsent,networkDisconnected,frozenDirectoryCount,discoveryCounts,productStarted,businessCalls|ConvertTo-Json -Depth 5
