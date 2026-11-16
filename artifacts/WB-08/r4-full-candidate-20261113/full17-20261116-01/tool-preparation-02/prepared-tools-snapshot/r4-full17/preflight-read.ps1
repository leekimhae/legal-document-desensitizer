# Read-only: no product launch, case creation, imports, parsing or rule writes.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'directory-identity.ps1'))))
$output=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08虚拟机输出-R4-20261113-第17次'
$windows=@(Get-Process -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowTitle -match '卷宗工作台|法律文书脱敏'}|Select-Object Id,ProcessName,MainWindowTitle,Path,StartTime,SessionId)
$electrons=@(Get-CimInstance Win32_Process -Filter "Name='electron.exe'"|ForEach-Object { $live=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue;[ordered]@{pid=$_.ProcessId;parentPid=$_.ParentProcessId;path=$_.ExecutablePath;created=$_.CreationDate;title=$live.MainWindowTitle;handle=$live.MainWindowHandle} })
$frozen=@(Get-R17FrozenDirectories)
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=(Get-Process -Id $PID).SessionId;run='full17-20261116-01';newOutputPath=$output;newOutputExists=(Test-Path -LiteralPath $output);install=$Install;installExists=(Test-Path -LiteralPath $Install);workbenchWindows=$windows;electronProcesses=$electrons;frozenDirectories=$frozen;productStarted=$false;businessCalls=0}
