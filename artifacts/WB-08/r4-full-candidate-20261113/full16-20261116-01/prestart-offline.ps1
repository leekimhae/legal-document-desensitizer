$network=@(Get-NetAdapter|Select-Object Name,Status)
if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'}
if($network.Count-eq0-or@($network|Where-Object Status -ne 'Disconnected').Count){throw 'PHYSICAL_OFFLINE_REQUIRED'}
$processes=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\PaddleCandidate-05\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')})
if($processes.Count){throw 'PRODUCT_ALREADY_RUNNING'}
$output=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08虚拟机输出-R4-20261113-第16次'
if(Test-Path -LiteralPath $output){throw 'NEW_OUTPUT_ALREADY_EXISTS'}
if([Security.Principal.WindowsIdentity]::GetCurrent().Name-cne'DESKTOP-NTBK127\小李'-or(Get-Process -Id $PID).SessionId-ne1-or([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'ORDINARY_CONTEXT_REQUIRED'}
if($PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1-or[Threading.Thread]::CurrentThread.ApartmentState.ToString()-cne'STA'){throw 'PS51_STA_REQUIRED'}
$policy=Get-ExecutionPolicy;$policies=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}})
if($policy.ToString()-cne'Restricted'-or$env:PSExecutionPolicyPreference-or@($policies|Where-Object policy -ne 'Undefined').Count){throw 'POLICY_CONTEXT_CHANGED'}
[ordered]@{status='PRESTART_PASS';run='full16-20261116-01';utc=[DateTime]::UtcNow.ToString('o');network=$network;processes=$processes;output=$output;outputExists=$false;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=(Get-Process -Id $PID).SessionId;policy=$policy.ToString();policies=$policies;processPolicy=$env:PSExecutionPolicyPreference;productStarted=$false;businessCalls=0}
