param([ValidateSet('single','six')][string]$Phase)
$ErrorActionPreference='Stop'
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
$mirror=$guestRoot+'\results\paddle-retest-20261115-05'
function Broker($action,$payload,$tag){
 $result=& $broker -Action $action -PayloadJson ($payload|ConvertTo-Json -Depth 12 -Compress) -TimeoutSeconds 100
 $result|Set-Content -LiteralPath (Join-Path $PSScriptRoot ($tag+'.response.json')) -Encoding utf8
 $obj=$result|ConvertFrom-Json
 if(-not $obj.ok -or ($action -eq 'run-guest' -and $obj.data.exitCode -ne 0)){throw ('BROKER_'+$obj.error+'_EXIT_'+$obj.data.exitCode)}
}
$body=@'
$ErrorActionPreference='Stop'
$phase='__PHASE__'
$root='C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$report=Join-Path $root ($phase+'\report.json')
if(Test-Path -LiteralPath $report){
 $out=Join-Path $mirror ($phase+'-originals')
 if(-not(Test-Path -LiteralPath $out)){
  New-Item -ItemType Directory -Path $out|Out-Null
  Copy-Item -LiteralPath (Join-Path $root $phase) -Destination (Join-Path $out 'phase') -Recurse
  foreach($name in @('deployment.json','self-check.stdout.log','self-check.stderr.log',($phase+'.stdout.log'),($phase+'.stderr.log'))){Copy-Item -LiteralPath (Join-Path $root $name) -Destination (Join-Path $out $name)}
  Copy-Item -LiteralPath $report -Destination (Join-Path $mirror ($phase+'-report.json'))
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($out,(Join-Path $mirror ($phase+'-originals.zip')))
 }
}
$processes=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,KernelModeTime,UserModeTime)
$stdout=Join-Path $root ($phase+'.stdout.log')
$stderr=Join-Path $root ($phase+'.stderr.log')
$tails=@(foreach($path in @($stdout,$stderr)){if(Test-Path -LiteralPath $path){@{path=$path;lastLines=@(Get-Content -LiteralPath $path -Tail 12|ForEach-Object {[string]$_})}}})
$diag=Join-Path $root ($phase+'\workspaces\.mineru-runtime.logs')
if(Test-Path -LiteralPath $diag){$tails+=@(Get-ChildItem -LiteralPath $diag -File -Filter '*.stderr.log'|ForEach-Object {@{path=$_.FullName;lastLines=@(Get-Content -LiteralPath $_.FullName -Tail 12|ForEach-Object {[string]$_})}})}
@{utc=[DateTime]::UtcNow.ToString('o');phase=$phase;reportPresent=(Test-Path -LiteralPath $report);processes=$processes;tails=$tails}|ConvertTo-Json -Depth 9|Set-Content -LiteralPath (Join-Path $mirror ($phase+'-observation.json')) -Encoding UTF8
'@
$body=$body.Replace('__PHASE__',$Phase)
$local=Join-Path $PSScriptRoot ($Phase+'-collect.ps1')
[IO.File]::WriteAllText($local,$body,[Text.UTF8Encoding]::new($false))
$outbox=Join-Path $session ('outbox\paddle05-'+$Phase+'-collect.ps1')
Copy-Item -LiteralPath $local -Destination $outbox
$guest=$guestRoot+'\paddle05-'+$Phase+'-collect.ps1'
Broker 'stage-file' @{hostPath=$outbox;guestPath=$guest} ($Phase+'-collect-stage')
$sha=(Get-FileHash -LiteralPath $local).Hash.ToLowerInvariant()
$bootstrap='$p='''+$guest+''';if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant() -cne '''+$sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))'
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
if($encoded.Length -gt 7000){throw 'VIX_COMMAND_BOUND'}
Broker 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} ($Phase+'-collect')
$inbox=Join-Path $session ('inbox\paddle05-'+$Phase+'-observation.json')
Broker 'fetch-file' @{guestPath=($mirror+'\'+$Phase+'-observation.json');hostPath=$inbox} ($Phase+'-observation-fetch')
Copy-Item -LiteralPath $inbox -Destination (Join-Path $PSScriptRoot ($Phase+'-observation.json'))
$observation=[IO.File]::ReadAllText($inbox)|ConvertFrom-Json
if($observation.reportPresent){
 foreach($name in @(($Phase+'-report.json'),($Phase+'-originals.zip'))){
  $target=Join-Path $session ('inbox\paddle05-'+$name)
  Broker 'fetch-file' @{guestPath=($mirror+'\'+$name);hostPath=$target} ($name+'.fetch')
  Copy-Item -LiteralPath $target -Destination (Join-Path $PSScriptRoot $name)
 }
}
$observation|ConvertTo-Json -Depth 9
