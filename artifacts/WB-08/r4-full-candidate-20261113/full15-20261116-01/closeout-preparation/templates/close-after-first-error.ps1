throw 'R15_UNBOUND_TEMPLATE_NOT_EXECUTABLE'
# CHECKED_COMMON_PRELUDE_TO_BIND
$bound=Get-R15BoundState
$closePath=Join-Path $RunDir 'normal-close.json'
$claimPath=Join-Path $RunDir 'normal-close.once.json'
if((Test-Path -LiteralPath $closePath)-or(Test-Path -LiteralPath $claimPath)){throw 'EXISTING_CLOSE_READ_ONLY_NO_REPLAY'}
$process=Get-Process -Id $bound.mainPid -ErrorAction Stop
$before=[ordered]@{pid=$process.Id;path=$process.Path;startedUtc=$process.StartTime.ToUniversalTime().ToString('o');session=$process.SessionId;windowHandle=$process.MainWindowHandle.ToInt64();title=$process.MainWindowTitle;utc=[DateTime]::UtcNow.ToString('o')}
Assert-R15MainProcess $bound ([pscustomobject]$before)
Write-R15CloseoutJsonNew $claimPath ([ordered]@{run=$bound.binding.run;round=$bound.binding.round;before=$before;claimedBeforeNormalClose=$true;forceUsed=$false})
$process.Refresh()
Assert-R15MainProcess $bound ([pscustomobject]@{pid=$process.Id;path=$process.Path;startedUtc=$process.StartTime.ToUniversalTime().ToString('o');session=$process.SessionId;windowHandle=$process.MainWindowHandle.ToInt64()})
$requested=$process.CloseMainWindow()
$timer=[Diagnostics.Stopwatch]::StartNew()
do{$remaining=@(Get-R15CandidateProcesses);if($remaining.Count-eq0){break};Start-Sleep -Milliseconds 300}while($timer.Elapsed.TotalSeconds-lt25)
$record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run=$bound.binding.run;round=$bound.binding.round;workspaceId=$bound.step01.workspace.workspaceId;before=$before;normalCloseRequested=$requested;forceUsed=$false;remaining=$remaining;status=$(if($remaining.Count){'UNKNOWN'}else{'CLOSED'});businessRetried=$false;round16Started=$false;scope='Normal close of the SHA-bound current main process only; no force and no R4 step acceptance claim.'}
Write-R15CloseoutJsonNew $closePath $record
[pscustomobject]$record
