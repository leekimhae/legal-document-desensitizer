$ErrorActionPreference='Stop'
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
if(!$network.Count -or @($network|Where-Object {$_.Status -ne 'Disconnected'}).Count){throw 'PHYSICAL_OFFLINE_REQUIRED_BEFORE_START'}
$processes=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,Name,ExecutablePath)
if($processes.Count){throw 'EXISTING_CANDIDATE_OBSERVE_WITHOUT_RELAUNCH'}
$output='C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第14次'
if(Test-Path -LiteralPath $output){throw 'NEW_OUTPUT_ROOT_REQUIRED_BEFORE_START'}
[ordered]@{status='OFFLINE_ZERO_PRODUCT_NEW_OUTPUT';run='full14-20261116-01';utc=[DateTime]::UtcNow.ToString('o');network=$network;candidateProcesses=$processes;output=$output;outputExists=$false;businessCalls=0;productStarted=$false}
