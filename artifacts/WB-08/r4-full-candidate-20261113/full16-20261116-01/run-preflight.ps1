param([switch]$PlanOnly,[string]$EvidenceRoot=$PSScriptRoot,[string]$BridgeRoot)
$ErrorActionPreference='Stop'
if($PSVersionTable.PSVersion.Major-lt7){throw 'POWERSHELL7_HOST_REQUIRED'}
if([string]::IsNullOrWhiteSpace($EvidenceRoot)){throw 'EVIDENCE_ROOT_REQUIRED'}
$evidenceRoot=[IO.Path]::GetFullPath($EvidenceRoot)
# Read-only complete call-table preflight must finish before credentials, claims, staging or RPC.
$repoRoot=[IO.Path]::GetFullPath((Join-Path $evidenceRoot '..\..\..\..'))
if([string]::IsNullOrWhiteSpace($BridgeRoot)){$BridgeRoot=Join-Path $repoRoot '.task-work\r16-preparation'}
$bridgeRoot=[IO.Path]::GetFullPath($BridgeRoot)
$bridge=Join-Path $bridgeRoot 'bridge.mjs'
$tablePath=Join-Path $bridgeRoot 'call-table.json'
$bindingPath=Join-Path $bridgeRoot 'binding.json'
$table=[IO.File]::ReadAllText($tablePath,[Text.Encoding]::UTF8)|ConvertFrom-Json
$binding=[IO.File]::ReadAllText($bindingPath,[Text.Encoding]::UTF8)|ConvertFrom-Json
$sourceManifest=Join-Path $evidenceRoot 'tool-preparation\prepared-tools-manifest.json'
$sourceSha=(Get-FileHash -LiteralPath $sourceManifest -Algorithm SHA256).Hash.ToLowerInvariant()
if($table.executionScope-cne'ROUND_BOUND'-or$table.run-cne'full16-20261116-01'-or$table.round-ne16-or$table.sourceManifestSha256-cne$sourceSha-or$binding.run-cne$table.run-or$binding.round-ne16-or$binding.sourceManifestSha256-cne$sourceSha){throw 'R16_COMPLETE_TABLE_BINDING_REQUIRED'}
$rawTable=& node $bridge --root $bridgeRoot --preflight
if($LASTEXITCODE-ne0){throw 'R16_COMPLETE_TABLE_PREFLIGHT_FAILED'}
$tableProof=($rawTable|Out-String)|ConvertFrom-Json
$tableSha=(Get-FileHash -LiteralPath $tablePath -Algorithm SHA256).Hash.ToLowerInvariant()
if($tableProof.status-cne'PREFLIGHT_PASS'-or$tableProof.tableSha256-cne$tableSha-or$tableProof.calls-ne@($table.calls).Count-or$binding.callTableSha256-cne$tableSha){throw 'R16_COMPLETE_TABLE_PROOF_REQUIRED'}
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$script=Join-Path $evidenceRoot 'preflight-binding.ps1'
$out=Join-Path $session 'outbox\r16-preflight-archive-bound.ps1'
$guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
$guest=Join-Path $guestRoot 'r16-preflight-archive-bound.ps1'
$guestEvidence=Join-Path $guestRoot 'results\full16-20261116-01\preflight-binding.json'
$inbox=Join-Path $session 'inbox\r16-preflight-binding.json'
$sha=(Get-FileHash -LiteralPath $script -Algorithm SHA256).Hash.ToLowerInvariant()
$body='$ErrorActionPreference=''Stop'';$b=[IO.File]::ReadAllBytes('''+$guest+''');$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash($b))).Replace(''-'','''').ToLowerInvariant()}finally{$h.Dispose()};if($a-cne'''+$sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b).TrimStart([char]0xfeff)))'
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
if($encoded.Length-ge7000){throw 'VIX_COMMAND_BOUND'}
foreach($path in @($guest,$guestEvidence)){if(-not ([IO.Path]::GetFullPath($path)).StartsWith($guestRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'GUEST_ROOT_BINDING_DIFFERS'}}
$plan=[ordered]@{tablePreflight=$tableProof.status;tableSha256=$tableSha;callCount=$tableProof.calls;sourceManifestSha256=$sourceSha;bridgeRoot=$bridgeRoot;run='full16-20261116-01';round=16;previousRun='full15-20261116-01';previousRound=15;broker=$broker;allowedGuestRoot=$guestRoot;hostStage=$out;guestScript=$guest;guestEvidence=$guestEvidence;hostInbox=$inbox;hostEvidence=(Join-Path $evidenceRoot 'preflight-binding.json');sha256=$sha;encodedLength=$encoded.Length;businessCalls=0;productStarted=$false;outputCreated=$false}
if($PlanOnly){$plan|ConvertTo-Json;return}
function Save-R16TransportNew([string]$Path,[string]$Text){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes($Text)
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Invoke-R16Broker([string]$Action,$Payload,[string]$Name){
 Save-R16TransportNew -Path (Join-Path $evidenceRoot ($Name+'-request.json')) -Text (([ordered]@{action=$Action;payload=$Payload})|ConvertTo-Json -Depth 12)
 $raw=& $broker -Action $Action -PayloadJson ($Payload|ConvertTo-Json -Depth 8 -Compress) -TimeoutSeconds 100
 Save-R16TransportNew -Path (Join-Path $evidenceRoot ($Name+'.json')) -Text ($raw|Out-String)
 $result=$raw|ConvertFrom-Json
 if(-not $result.ok-or($Action-eq'run-guest'-and$result.data.exitCode-ne0)){throw 'BROKER_OR_GUEST_FAILURE'}
 $result
}
$claim=Join-Path $evidenceRoot 'preflight-transport.once.json'
foreach($path in @($claim,$out,$inbox,(Join-Path $evidenceRoot 'preflight-binding.json'))){if(Test-Path -LiteralPath $path){throw ('R16_PREFLIGHT_TRANSPORT_ALREADY_EXISTS '+$path)}}
$status=[IO.File]::ReadAllText((Join-Path $session 'status.json'))|ConvertFrom-Json
Save-R16TransportNew -Path (Join-Path $evidenceRoot 'preflight-connection-state.json') -Text ($status|ConvertTo-Json -Depth 12)
if($status.state-cne'READY'-or[DateTimeOffset]::Parse($status.details.expiresAt)-le[DateTimeOffset]::UtcNow){throw 'CURRENT_READY_CONNECTION_REQUIRED'}
Save-R16TransportNew -Path $claim -Text (([ordered]@{run='full16-20261116-01';round=16;previousRun='full15-20261116-01';previousRound=15;sha256=$sha;utc=[DateTime]::UtcNow.ToString('o');businessCalls=0;productStarted=$false;outputCreated=$false})|ConvertTo-Json)
[IO.File]::Copy($script,$out,$false)
if((Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()-cne$sha){throw 'HOST_STAGE_SHA_DIFFERS'}
$null=Invoke-R16Broker -Action 'stage-file' -Payload @{hostPath=$out;guestPath=$guest} -Name 'transport-r16-preflight-stage'
$null=Invoke-R16Broker -Action 'run-guest' -Payload @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} -Name 'transport-r16-preflight-run'
$null=Invoke-R16Broker -Action 'fetch-file' -Payload @{guestPath=$guestEvidence;hostPath=$inbox} -Name 'transport-r16-preflight-fetch'
[IO.File]::Copy($inbox,(Join-Path $evidenceRoot 'preflight-binding.json'),$false)
$proof=[IO.File]::ReadAllText($inbox,[Text.Encoding]::UTF8)|ConvertFrom-Json
if($proof.run-cne'full16-20261116-01'-or$proof.round-ne16-or$proof.freezeBaseline.run-cne'full15-20261116-01'-or$proof.status-cne'PREFLIGHT_PASS_NO_PRODUCT_START'){throw 'R16_PREFLIGHT_RESULT_UNBOUND'}
$proof|Select-Object status,run,round,install,output,outputWasAbsent,networkDisconnected,frozenDirectoryCount,discoveryCounts,freezeBaseline,guestContext,priorDirectoryIdentityPreserved,productStarted,businessCalls|ConvertTo-Json -Depth 7
