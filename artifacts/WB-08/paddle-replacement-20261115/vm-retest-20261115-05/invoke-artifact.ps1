param([Parameter(Mandatory=$true)][string]$Script,[Parameter(Mandatory=$true)][string]$Tag,[switch]$Limited)
$ErrorActionPreference='Stop'
if($Tag -cnotmatch '^[a-z0-9-]+$'){throw 'FIXED_TAG_REQUIRED'}
$session='C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113'
$broker=Join-Path $session 'Invoke-GuestConnection.ps1'
$guestRoot='C:\Users\Public\Documents\WB08-Acceptance'
$mirror=$guestRoot+'\results\paddle-retest-20261115-05'
function Broker($action,$payload,$suffix){
 $r=& $broker -Action $action -PayloadJson ($payload|ConvertTo-Json -Depth 8 -Compress) -TimeoutSeconds 100
 $r|Set-Content -LiteralPath (Join-Path $PSScriptRoot ($Tag+'-'+$suffix+'.response.json')) -Encoding utf8
 $o=$r|ConvertFrom-Json
 if(-not $o.ok -or ($action -eq 'run-guest' -and $o.data.exitCode -ne 0)){throw ('BROKER_'+$o.error+'_EXIT_'+$o.data.exitCode)}
}
function Stage($file,$name){
 $out=Join-Path $session ('outbox\paddle05-'+$name+'.ps1')
 Copy-Item -LiteralPath $file -Destination $out
 $guest=$guestRoot+'\paddle05-'+$name+'.ps1'
 Broker 'stage-file' @{hostPath=$out;guestPath=$guest} ($name+'-stage')
 $hash=(Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant()
 return '$p='''+$guest+''';if((Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant() -cne '''+$hash+'''){throw ''SCRIPT_SHA''};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))'
}
$bootstrap=Stage $Script $Tag
if($Limited){
 $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
 $body=@'
$ErrorActionPreference='Stop'
$name='WB08-Paddle-__TAG__-05c716c9ce78'
if(Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue){throw 'TASK_ALREADY_EXISTS'}
$account=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$action=New-ScheduledTaskAction -Execute 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Argument '-NoProfile -NonInteractive -EncodedCommand __ENCODED__'
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$task=New-ScheduledTask -Action $action -Principal $principal -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew)
Register-ScheduledTask -TaskName $name -InputObject $task|Out-Null
Export-ScheduledTask -TaskName $name|Set-Content -LiteralPath '__MIRROR__\__TAG__-task.xml' -Encoding UTF8
Start-ScheduledTask -TaskName $name
'@
 $body=$body.Replace('__TAG__',$Tag).Replace('__ENCODED__',$encoded).Replace('__MIRROR__',$mirror)
 $dispatch=Join-Path $PSScriptRoot ($Tag+'-dispatch.ps1')
 [IO.File]::WriteAllText($dispatch,$body,[Text.UTF8Encoding]::new($false))
 $bootstrap=Stage $dispatch ($Tag+'-dispatch')
}
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
if($encoded.Length -gt 7000){throw 'VIX_COMMAND_BOUND'}
Broker 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true} 'run'
