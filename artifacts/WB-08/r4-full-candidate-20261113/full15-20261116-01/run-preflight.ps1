param([switch]$PlanOnly,[string]$EvidenceRoot=$PSScriptRoot)
$ErrorActionPreference='Stop'
if($PSVersionTable.PSVersion.Major-lt7){throw 'POWERSHELL7_HOST_REQUIRED'}
if([string]::IsNullOrWhiteSpace($EvidenceRoot)){throw 'EVIDENCE_ROOT_REQUIRED'}
$evidenceRoot=[IO.Path]::GetFullPath($EvidenceRoot)
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$script=Join-Path $evidenceRoot 'preflight-binding.ps1'
$out=Join-Path $session 'outbox\r15-preflight-archive-bound.ps1'
$guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
$guest=Join-Path $guestRoot 'r15-preflight-archive-bound.ps1'
$guestEvidence=Join-Path $guestRoot 'results\full15-20261116-01\preflight-binding.json'
$inbox=Join-Path $session 'inbox\r15-preflight-binding.json'
$sha=(Get-FileHash -LiteralPath $script -Algorithm SHA256).Hash.ToLowerInvariant()
$body='$ErrorActionPreference=''Stop'';$b=[IO.File]::ReadAllBytes('''+$guest+''');$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash($b))).Replace(''-'','''').ToLowerInvariant()}finally{$h.Dispose()};if($a-cne'''+$sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b).TrimStart([char]0xfeff)))'
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
if($encoded.Length-ge7000){throw 'VIX_COMMAND_BOUND'}
foreach($path in @($guest,$guestEvidence)){if(-not ([IO.Path]::GetFullPath($path)).StartsWith($guestRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'GUEST_ROOT_BINDING_DIFFERS'}}
$plan=[ordered]@{run='full15-20261116-01';round=15;previousRun='full14-20261116-01';previousRound=14;broker=$broker;allowedGuestRoot=$guestRoot;hostStage=$out;guestScript=$guest;guestEvidence=$guestEvidence;hostInbox=$inbox;hostEvidence=(Join-Path $evidenceRoot 'preflight-binding.json');sha256=$sha;encodedLength=$encoded.Length;businessCalls=0;productStarted=$false;outputCreated=$false}
if($PlanOnly){$plan|ConvertTo-Json;return}
function Save-R15TransportNew([string]$Path,[string]$Text){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes($Text)
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Invoke-R15Broker([string]$Action,$Payload,[string]$Name){
 Save-R15TransportNew -Path (Join-Path $evidenceRoot ($Name+'-request.json')) -Text (([ordered]@{action=$Action;payload=$Payload})|ConvertTo-Json -Depth 12)
 $raw=& $broker -Action $Action -PayloadJson ($Payload|ConvertTo-Json -Depth 8 -Compress) -TimeoutSeconds 100
 Save-R15TransportNew -Path (Join-Path $evidenceRoot ($Name+'.json')) -Text ($raw|Out-String)
 $result=$raw|ConvertFrom-Json
 if(-not $result.ok-or($Action-eq'run-guest'-and$result.data.exitCode-ne0)){throw 'BROKER_OR_GUEST_FAILURE'}
 $result
}
$claim=Join-Path $evidenceRoot 'preflight-transport.once.json'
foreach($path in @($claim,$out,$inbox,(Join-Path $evidenceRoot 'preflight-binding.json'))){if(Test-Path -LiteralPath $path){throw ('R15_PREFLIGHT_TRANSPORT_ALREADY_EXISTS '+$path)}}
$status=[IO.File]::ReadAllText((Join-Path $session 'status.json'))|ConvertFrom-Json
Save-R15TransportNew -Path (Join-Path $evidenceRoot 'preflight-connection-state.json') -Text ($status|ConvertTo-Json -Depth 12)
if($status.state-cne'READY'-or[DateTimeOffset]::Parse($status.details.expiresAt)-le[DateTimeOffset]::UtcNow){throw 'CURRENT_READY_CONNECTION_REQUIRED'}
Save-R15TransportNew -Path $claim -Text (([ordered]@{run='full15-20261116-01';round=15;previousRun='full14-20261116-01';previousRound=14;sha256=$sha;utc=[DateTime]::UtcNow.ToString('o');businessCalls=0;productStarted=$false;outputCreated=$false})|ConvertTo-Json)
[IO.File]::Copy($script,$out,$false)
if((Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()-cne$sha){throw 'HOST_STAGE_SHA_DIFFERS'}
$null=Invoke-R15Broker -Action 'stage-file' -Payload @{hostPath=$out;guestPath=$guest} -Name 'transport-r15-preflight-stage'
$null=Invoke-R15Broker -Action 'run-guest' -Payload @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} -Name 'transport-r15-preflight-run'
$null=Invoke-R15Broker -Action 'fetch-file' -Payload @{guestPath=$guestEvidence;hostPath=$inbox} -Name 'transport-r15-preflight-fetch'
[IO.File]::Copy($inbox,(Join-Path $evidenceRoot 'preflight-binding.json'),$false)
$proof=[IO.File]::ReadAllText($inbox,[Text.Encoding]::UTF8)|ConvertFrom-Json
if($proof.run-cne'full15-20261116-01'-or$proof.round-ne15-or$proof.freezeBaseline.run-cne'full14-20261116-01'-or$proof.status-cne'PREFLIGHT_PASS_NO_PRODUCT_START'){throw 'R15_PREFLIGHT_RESULT_UNBOUND'}
$proof|Select-Object status,run,round,install,output,outputWasAbsent,networkDisconnected,frozenDirectoryCount,discoveryCounts,freezeBaseline,guestContext,priorDirectoryIdentityPreserved,productStarted,businessCalls|ConvertTo-Json -Depth 7
