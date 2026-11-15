$ErrorActionPreference='Stop'
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
$main=Get-R13Main
$process=Get-Process -Id $main.Current.ProcessId
$expected=Join-Path $Install 'runtime\electron\electron.exe'
if($process.Path -ine $expected){throw 'ONLY_CURRENT_ROUND_WINDOW_ALLOWED'}
$bound=[IO.File]::ReadAllText((Join-Path $RunDir 'step01-materials.json'))|ConvertFrom-Json
if($process.Id -ne $bound.product.mainPid -or $bound.workspace.workspaceId -cne '5e715ae0-5218-4628-b84b-b1f604951c9f'){throw 'ONLY_R13_BOUND_MAIN_WINDOW_ALLOWED'}
$before=[ordered]@{pid=$process.Id;title=$process.MainWindowTitle;path=$process.Path;utc=[DateTime]::UtcNow.ToString('o')}
$requested=$process.CloseMainWindow()
$timer=[Diagnostics.Stopwatch]::StartNew()
do{$remaining=@(Get-Process -ErrorAction SilentlyContinue|Where-Object {try{$_.Path -and $_.Path.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)}catch{$false}});if(!$remaining.Count){break};Start-Sleep -Milliseconds 300}while($timer.Elapsed.TotalSeconds -lt 25)
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');before=$before;normalCloseRequested=$requested;forceUsed=$false;remaining=@($remaining|Select-Object Id,ProcessName,MainWindowTitle);status=$(if($remaining.Count){'UNKNOWN'}else{'CLOSED'});r4Step09Executed=$false}
