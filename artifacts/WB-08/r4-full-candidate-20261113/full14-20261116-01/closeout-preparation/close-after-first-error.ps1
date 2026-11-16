$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$R14CommonPath=Join-Path $RunDir 'closeout-common.ps1'
if([IO.File]::GetAttributes($R14CommonPath)-band[IO.FileAttributes]::ReparsePoint){throw 'CLOSEOUT_COMMON_REPARSE_FORBIDDEN'}
$R14CommonBytes=[IO.File]::ReadAllBytes($R14CommonPath)
$R14CommonHasher=[Security.Cryptography.SHA256]::Create()
try{$R14CommonActual=([BitConverter]::ToString($R14CommonHasher.ComputeHash($R14CommonBytes))).Replace('-','').ToLowerInvariant()}finally{$R14CommonHasher.Dispose()}
if($R14CommonActual-cne'cfbbd774e79a27efd7d026a8048abf2ffca8ea6e8e13f2340c754786d8a036f6'){throw 'CLOSEOUT_COMMON_SHA256_DIFFERS'}
. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R14CommonBytes).TrimStart([char]0xfeff))) -ExpectedBindingSha256 '0030904ecf6fa6c0f7ad41bf24b1cda54f8a9f551f6f67a54d856dffde7111bb'
$bound=Get-R14BoundState
$closePath=Join-Path $RunDir 'normal-close.json'
$claimPath=Join-Path $RunDir 'normal-close.once.json'
if((Test-Path -LiteralPath $closePath)-or(Test-Path -LiteralPath $claimPath)){throw 'EXISTING_CLOSE_READ_ONLY_NO_REPLAY'}
$process=Get-Process -Id $bound.mainPid -ErrorAction Stop
$before=[ordered]@{pid=$process.Id;path=$process.Path;startedUtc=$process.StartTime.ToUniversalTime().ToString('o');session=$process.SessionId;windowHandle=$process.MainWindowHandle.ToInt64();title=$process.MainWindowTitle;utc=[DateTime]::UtcNow.ToString('o')}
Assert-R14MainProcess $bound ([pscustomobject]$before)
Write-R14CloseoutJsonNew $claimPath ([ordered]@{run=$bound.binding.run;round=$bound.binding.round;before=$before;claimedBeforeNormalClose=$true;forceUsed=$false})
$process.Refresh()
Assert-R14MainProcess $bound ([pscustomobject]@{pid=$process.Id;path=$process.Path;startedUtc=$process.StartTime.ToUniversalTime().ToString('o');session=$process.SessionId;windowHandle=$process.MainWindowHandle.ToInt64()})
$requested=$process.CloseMainWindow()
$timer=[Diagnostics.Stopwatch]::StartNew()
do{$remaining=@(Get-R14CandidateProcesses);if($remaining.Count-eq0){break};Start-Sleep -Milliseconds 300}while($timer.Elapsed.TotalSeconds-lt25)
$record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run=$bound.binding.run;round=$bound.binding.round;workspaceId=$bound.step01.workspace.workspaceId;before=$before;normalCloseRequested=$requested;forceUsed=$false;remaining=$remaining;status=$(if($remaining.Count){'UNKNOWN'}else{'CLOSED'});businessRetried=$false;round15Started=$false;scope='Normal close of the SHA-bound current main process only; no force and no R4 step acceptance claim.'}
Write-R14CloseoutJsonNew $closePath $record
[pscustomobject]$record
