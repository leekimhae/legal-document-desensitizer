$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$expectedRoot='C:\Users\Public\Documents\WB08-Acceptance\results\full15-20261116-01'
$expectedExe='C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe'
$expectedStart=[DateTime]::Parse('2026-11-16T07:34:10.1627833Z').ToUniversalTime()
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne$expectedRoot-or$Install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'){throw 'ONLY_CURRENT_R15_ROOT_ALLOWED'}
if([Security.Principal.WindowsIdentity]::GetCurrent().Name-cne'DESKTOP-NTBK127\小李'-or(Get-Process -Id $PID).SessionId-ne1-or([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'ORDINARY_R15_CLOSE_CONTEXT_REQUIRED'}
function Write-New([string]$Path,$Data){$b=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 12));$s=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}}
function Check-Process($p){if($p.Id-ne5804-or$p.Path-ine$expectedExe-or$p.SessionId-ne1-or[Math]::Abs(($p.StartTime.ToUniversalTime()-$expectedStart).TotalMilliseconds)-gt1-or$p.MainWindowHandle-eq[intptr]::Zero){throw 'ONLY_PID5804_TRUE_START_C5_WINDOW_ALLOWED'}}
$receipt=Join-Path $RunDir 'before-case-normal-close.json';$claim=Join-Path $RunDir 'before-case-normal-close.once.json'
if((Test-Path -LiteralPath $receipt)-or(Test-Path -LiteralPath $claim)){throw 'BEFORE_CASE_CLOSE_ALREADY_CLAIMED_READ_ONLY'}
$p=Get-Process -Id 5804 -ErrorAction Stop;Check-Process $p
$before=[ordered]@{pid=$p.Id;path=$p.Path;startedUtc=$p.StartTime.ToUniversalTime().ToString('o');session=$p.SessionId;title=$p.MainWindowTitle}
Write-New $claim ([ordered]@{run='full15-20261116-01';round=15;before=$before;claimedBeforeClose=$true;forceUsed=$false;caseNotCreated=$true})
$p.Refresh();Check-Process $p
$requested=$p.CloseMainWindow();$w=[Diagnostics.Stopwatch]::StartNew()
do{$remaining=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\PaddleCandidate-05\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath);if($remaining.Count-eq0){break};Start-Sleep -Milliseconds 300}while($w.Elapsed.TotalSeconds-lt25)
$record=[ordered]@{run='full15-20261116-01';round=15;utc=[DateTime]::UtcNow.ToString('o');before=$before;normalCloseRequested=$requested;forceUsed=$false;remaining=$remaining;status=$(if($remaining.Count){'UNKNOWN'}else{'CLOSED'});caseNotCreated=$true;workspaceId=$null;createCalls=0;imports=0;parsing=0;sensitiveScan=0;round16Started=$false;scope='Root observed host staging-name collision before any guest create RPC; this action only normally closes the exact new R15 process.'}
Write-New $receipt $record;$record
