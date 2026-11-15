param(
 [Parameter(Mandatory)][string]$BrokerRoot,
 [Parameter(Mandatory)][string]$TransferRoot,
 [Parameter(Mandatory)][string]$EvidenceRoot,
 [Parameter(Mandatory)][string]$GuestToolRoot
)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
if($GuestToolRoot -cnotmatch '^C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\step03-dependencies-[0-9-]+$'){throw 'ONLY_NEW_TOOL_CHECK_DIRECTORY_ALLOWED'}
$TransferRoot=[IO.Path]::GetFullPath($TransferRoot);$EvidenceRoot=[IO.Path]::GetFullPath($EvidenceRoot)
$manifestPath=Join-Path $TransferRoot 'manifest.json'
$manifest=[IO.File]::ReadAllText($manifestPath)|ConvertFrom-Json
if($manifest.kind -cne 'WB08_STEP03_TOOL_DEPENDENCIES' -or !$manifest.files.Count){throw 'TRANSFER_MANIFEST_REQUIRED'}
function Save-New([string]$Name,[string]$Text){$b=[Text.UTF8Encoding]::new($false).GetBytes($Text);$s=[IO.File]::Open((Join-Path $EvidenceRoot $Name),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}}
function Conn([string]$Label,[string]$Action,$Payload){
 $text=& (Join-Path $BrokerRoot 'Invoke-GuestConnection.ps1') -Action $Action -PayloadJson ($Payload|ConvertTo-Json -Compress -Depth 8) -TimeoutSeconds 90
 $response=$text|ConvertFrom-Json
 Save-New ('transport-'+$Label+'.json') ($response|ConvertTo-Json -Depth 20)
 if(!$response.ok -or ($Action -ceq 'run-guest' -and $response.data.exitCode -ne 0)){throw ('TRANSPORT_'+$Label+' '+$response.error)}
 return $response
}
function Enc([string]$Text){$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Text));if($encoded.Length -ge 7000){throw 'SHORT_BOOTSTRAP_LIMIT'};return $encoded}
function Quote([string]$Text){"'"+$Text.Replace("'","''")+"'"}
function Hash([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$guestQuote=Quote $GuestToolRoot
$init='$ErrorActionPreference=''Stop'';if(Test-Path -LiteralPath '+$guestQuote+'){throw ''TOOL_CHECK_DIRECTORY_ALREADY_EXISTS_NO_REPLAY''};[void][IO.Directory]::CreateDirectory('+$guestQuote+')'
$null=Conn 'init' 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',(Enc $init));wait=$true}
$token=[guid]::NewGuid().ToString('N')
foreach($name in (@($manifest.files|ForEach-Object {$_.name})+@('manifest.json'))){
 if($name -cnotmatch '^[a-z][a-z0-9-]*\.(ps1|json)$'){throw 'UNSAFE_TRANSFER_LEAF'}
 $outbox=Join-Path (Join-Path $BrokerRoot 'outbox') ($token+'-'+$name)
 [IO.File]::Copy((Join-Path $TransferRoot $name),$outbox,$false)
 $null=Conn ('stage-'+$name.Replace('.','-')) 'stage-file' @{hostPath=$outbox;guestPath=(Join-Path $GuestToolRoot $name)}
}
$manifestSha=Hash ([IO.File]::ReadAllBytes($manifestPath))
$probe=@'
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$root=__ROOT__
$manifestFile=Join-Path $root 'manifest.json'
function Sha([byte[]]$b){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$reports=@();$problem=$null
try{
 $bytes=[IO.File]::ReadAllBytes($manifestFile)
 if((Sha $bytes) -cne '__MANIFEST_SHA__'){throw 'MANIFEST_SHA256_DIFFERS'}
 $manifest=[Text.Encoding]::UTF8.GetString($bytes)|ConvertFrom-Json
 $checker=Join-Path $root 'verify-dependencies.ps1'
 $pin=@($manifest.files|Where-Object name -ceq 'verify-dependencies.ps1')
 if($pin.Count -ne 1 -or (Sha ([IO.File]::ReadAllBytes($checker))) -cne $pin[0].sha256){throw 'CHECKER_SHA256_DIFFERS'}
 & ([scriptblock]::Create([IO.File]::ReadAllText($checker))) -ToolRoot $root -ManifestPath $manifestFile | ForEach-Object {$reports+=@($_)}
}catch{$problem=$_.Exception.Message}
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
$products=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
$round13Runs=@(Get-ChildItem -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results' -Directory|Where-Object {$_.Name -like 'full13-*'}|ForEach-Object {$_.FullName})
$round13Outputs=@(Get-ChildItem -LiteralPath 'C:\Users\小李\Desktop' -Directory|Where-Object {$_.Name -like '*第13次*'}|ForEach-Object {$_.FullName})
$result=[ordered]@{utc=[datetime]::UtcNow.ToString('o');toolRoot=$root;manifestSha256='__MANIFEST_SHA__';status=$(if(!$problem -and $reports.Count -eq 1 -and $reports[0].status -ceq 'DEPENDENCIES_PASS'){'DEPENDENCIES_PASS'}else{'DEPENDENCIES_FAIL'});checks=$reports;error=$problem;network=$network;candidateProcesses=$products;round13RunDirectories=$round13Runs;round13OutputDirectories=$round13Outputs;loadedBusinessScripts=0;businessStarted=$false;productStarted=$false;round13Started=$false}
$b=[Text.UTF8Encoding]::new($false).GetBytes(($result|ConvertTo-Json -Depth 15))
$stream=[IO.File]::Open((Join-Path $root 'remote-dependency-check.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($b,0,$b.Length);$stream.Flush($true)}finally{$stream.Dispose()}
'@
$probe=$probe.Replace('__ROOT__',$guestQuote).Replace('__MANIFEST_SHA__',$manifestSha)
Save-New 'remote-check-probe.ps1' $probe
$probeOut=Join-Path (Join-Path $BrokerRoot 'outbox') ($token+'-remote-check-probe.ps1')
[IO.File]::Copy((Join-Path $EvidenceRoot 'remote-check-probe.ps1'),$probeOut,$false)
$null=Conn 'stage-probe' 'stage-file' @{hostPath=$probeOut;guestPath=(Join-Path $GuestToolRoot 'remote-check-probe.ps1')}
$probeSha=Hash ([IO.File]::ReadAllBytes($probeOut));$remoteProbe=Quote (Join-Path $GuestToolRoot 'remote-check-probe.ps1')
$bootstrap='$ErrorActionPreference=''Stop'';$p='+$remoteProbe+';$h=[Security.Cryptography.SHA256]::Create();try{$actual=([BitConverter]::ToString($h.ComputeHash([IO.File]::ReadAllBytes($p)))).Replace(''-'','''').ToLowerInvariant()}finally{$h.Dispose()};if($actual-cne'''+$probeSha+'''){throw ''PROBE_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p)))'
$null=Conn 'check' 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',(Enc $bootstrap));wait=$true}
$inbox=Join-Path (Join-Path $BrokerRoot 'inbox') ($token+'-remote-dependency-check.json')
$null=Conn 'fetch-check' 'fetch-file' @{guestPath=(Join-Path $GuestToolRoot 'remote-dependency-check.json');hostPath=$inbox}
[IO.File]::Copy($inbox,(Join-Path $EvidenceRoot 'remote-dependency-check.json'),$false)
$result=[IO.File]::ReadAllText($inbox)|ConvertFrom-Json
if($result.status -cne 'DEPENDENCIES_PASS'){throw 'REMOTE_DEPENDENCIES_FAILED_NO_BUSINESS'}
if(@($result.network|Where-Object Status -ceq 'Up').Count -or $result.candidateProcesses.Count -or $result.round13RunDirectories.Count -or $result.round13OutputDirectories.Count){throw 'OFFLINE_OR_NO13_POSTCONDITION_FAILED'}
$result|ConvertTo-Json -Depth 15
