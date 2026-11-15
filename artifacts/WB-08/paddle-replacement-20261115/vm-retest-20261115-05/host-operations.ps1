param([ValidateSet('preflight','deploy','single','six','status')][string]$Step)
$ErrorActionPreference='Stop'
$base=$PSScriptRoot
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
$mirror=$guestRoot+'\results\paddle-retest-20261115-05'
$sha='05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147'
function Broker($action,$payload,$tag){
 $result=& $broker -Action $action -PayloadJson ($payload|ConvertTo-Json -Depth 12 -Compress) -TimeoutSeconds 100
 $result|Set-Content -LiteralPath (Join-Path $base ($tag+'.response.json')) -Encoding utf8
 $obj=$result|ConvertFrom-Json
 if(-not $obj.ok){throw ('BROKER_'+$obj.error)}
 if($action -eq 'run-guest' -and $obj.data.exitCode -ne 0){throw ('GUEST_EXIT_'+$obj.data.exitCode)}
 return $obj
}
function Invoke-Short($body,$tag){
 $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
 if($encoded.Length -gt 7000){throw 'VIX_COMMAND_BOUND'}
 Broker 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} $tag
}
function Stage($name,$text){
 $local=Join-Path $base $name
 [IO.File]::WriteAllText($local,$text,[Text.UTF8Encoding]::new($false))
 $outbox=Join-Path $session ('outbox\paddle05-'+$name)
 Copy-Item -LiteralPath $local -Destination $outbox
 $guest=$guestRoot+'\paddle05-'+$name
 $null=Broker 'stage-file' @{hostPath=$outbox;guestPath=$guest} ($name+'.stage')
 return @{path=$guest;sha=(Get-FileHash -LiteralPath $local).Hash.ToLowerInvariant()}
}
function Invoke-Staged($entry,$tag){
 $body='$p='''+$entry.path+''';if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant() -cne '''+$entry.sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))'
 Invoke-Short $body $tag
}
if($Step -eq 'preflight'){
 $body=@'
$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
if(Test-Path -LiteralPath $mirror){throw 'NEW_MIRROR_REQUIRED'}
$archive='C:\Users\Public\Documents\WB08-Acceptance\PaddleOCR-offline-20261115-05.zip'
$hash=(Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
$bytes=(Get-Item -LiteralPath $archive).Length
$net=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
if($hash -cne '05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147' -or $bytes -ne 553916301){throw 'GUEST_ARCHIVE_IDENTITY'}
if(@($net|Where-Object Status -eq 'Up').Count -ne 0){throw 'GUEST_OFFLINE_REQUIRED'}
if((Test-Path -LiteralPath 'C:\PaddleCandidate-05') -or (Test-Path -LiteralPath 'C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78')){throw 'NEW_ROOTS_REQUIRED'}
$prior=Get-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03\old-directories-before-03.json' -Raw -Encoding UTF8|ConvertFrom-Json
$paths=@($prior.directories.path)+@('C:\PaddleCandidate-03','C:\Users\Public\Documents\PaddleProductTest-20261115-cb497133abba','C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03','C:\PaddleManual-20261115','C:\PaddleManual-20261115\Diagnostic-01','C:\PaddleManual-20261115\Diagnostic-02')
$rows=@(foreach($path in $paths|Select-Object -Unique){[ordered]@{path=$path;id=((& fsutil file queryfileid $path 2>&1)|Out-String).Trim();sddl=(Get-Acl -LiteralPath $path).Sddl}})
New-Item -ItemType Directory -Path $mirror|Out-Null
$proof=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');packageSha256=$hash;packageBytes=$bytes;directories=$rows;network=$net;freshInstall=$true;freshTest=$true}
$proof|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $mirror 'preflight.json') -Encoding UTF8
[ordered]@{sha256=$hash;bytes=$bytes;frozenDirectories=$rows.Count;network=$net}|ConvertTo-Json -Depth 5 -Compress
'@
 $entry=Stage 'preflight.ps1' $body
 $result=Invoke-Staged $entry 'preflight'
 $result|ConvertTo-Json -Depth 10 -Compress
}elseif($Step -eq 'status'){
 $body='$m='''+$mirror+''';$files=@(''deployment-status.json'',''deploy-dispatch-error.json'',''single-process.json'',''single-dispatch-error.json'',''six-process.json'',''six-dispatch-error.json'');$rows=@(foreach($f in $files){$p=Join-Path $m $f;if(Test-Path -LiteralPath $p){@{file=$f;data=([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)|ConvertFrom-Json)}}});$tasks=@(Get-ScheduledTask -TaskName ''WB08-Paddle-*-05c716c9ce78'' -ErrorAction SilentlyContinue|ForEach-Object {$i=$_|Get-ScheduledTaskInfo;@{task=$_.TaskName;state=[string]$_.State;lastResult=$i.LastTaskResult}});@{files=$rows;tasks=$tasks;utc=[DateTime]::UtcNow.ToString(''o'')}|ConvertTo-Json -Depth 12|Set-Content -LiteralPath (Join-Path $m ''status-snapshot.json'') -Encoding UTF8'
 $null=Invoke-Short $body 'status'
 $inbox=Join-Path $session 'inbox\paddle05-status-snapshot.json'
 $null=Broker 'fetch-file' @{guestPath=($mirror+'\status-snapshot.json');hostPath=$inbox} 'status-fetch'
 Copy-Item -LiteralPath $inbox -Destination (Join-Path $base 'status-snapshot.json')
 [IO.File]::ReadAllText($inbox)
}else{
 if($Step -eq 'deploy'){
  $entry=Stage 'deploy.ps1' ([IO.File]::ReadAllText((Join-Path $base 'guest-deploy.ps1')))
  $wrapper=[IO.File]::ReadAllText((Join-Path (Split-Path $base -Parent) 'vm-retest-20261115-03\deploy-limited-03.ps1'))
  $wrapper=$wrapper.Replace('paddle-retest-20261115-03','paddle-retest-20261115-05').Replace('paddle-deploy-cb497133abba','paddle-deploy-05c716c9ce78').Replace('C:\Users\Public\Documents\WB08-Acceptance\paddle-guest-deploy-03.ps1',$entry.path).Replace('b1acdde07d138609f74fe3deee8dc89a0a5249a231532c0f99767b074ad4dad1',$entry.sha).Replace('cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23',$sha)
  $limited=Stage 'deploy-limited.ps1' $wrapper
  $bootstrap='$p='''+$limited.path+''';if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant() -cne '''+$limited.sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))'
 }else{
  $entry=Stage ($Step+'-runner.ps1') ([IO.File]::ReadAllText((Join-Path $base 'phase-runner.ps1')))
  $bootstrap='$p='''+$entry.path+''';if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant() -cne '''+$entry.sha+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8))) -Phase '''+$Step+''''
 }
 $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
 if($encoded.Length -gt 7000){throw 'VIX_COMMAND_BOUND'}
 $taskName='WB08-Paddle-'+$Step+'-05c716c9ce78'
 $dispatcher=@'
$ErrorActionPreference='Stop'
$taskName='__TASK__'
if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'TASK_ALREADY_EXISTS'}
$account=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$action=New-ScheduledTaskAction -Execute 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Argument '-NoProfile -NonInteractive -EncodedCommand __ENCODED__'
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$task=New-ScheduledTask -Action $action -Principal $principal -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew)
Register-ScheduledTask -TaskName $taskName -InputObject $task|Out-Null
Export-ScheduledTask -TaskName $taskName|Set-Content -LiteralPath '__MIRROR__\__STEP__-task.xml' -Encoding UTF8
Start-ScheduledTask -TaskName $taskName
[ordered]@{task=$taskName;account=$account;runLevel='Limited';started=$true}|ConvertTo-Json -Compress
'@
 $dispatcher=$dispatcher.Replace('__TASK__',$taskName).Replace('__ENCODED__',$encoded).Replace('__MIRROR__',$mirror).Replace('__STEP__',$Step)
 $dispatch=Stage ($Step+'-dispatch.ps1') $dispatcher
 (Invoke-Staged $dispatch ($Step+'-dispatch'))|ConvertTo-Json -Depth 10 -Compress
}
