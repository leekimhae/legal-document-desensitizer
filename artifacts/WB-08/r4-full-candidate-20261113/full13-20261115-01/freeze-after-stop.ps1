$ErrorActionPreference='Stop'
$destinationReport=Join-Path $RunDir 'protection-and-snapshot.json'
if(Test-Path -LiteralPath $destinationReport){throw 'EXISTING_PROTECTION_READ_ONLY_NO_REPLAY'}
$before=Get-Content -LiteralPath (Join-Path $RunDir 'preflight-binding.json') -Raw -Encoding UTF8|ConvertFrom-Json
$case=Get-Content -LiteralPath (Join-Path $RunDir 'step01-materials.json') -Raw -Encoding UTF8|ConvertFrom-Json
$expected='C:\Users\小李\AppData\Local\CaseRedactor\workspaces\5e715ae0-5218-4628-b84b-b1f604951c9f'
if($case.workspace.caseRoot -ine $expected -or $case.workspace.workspaceId -cne '5e715ae0-5218-4628-b84b-b1f604951c9f'){throw 'ONLY_THIS_NEW_CASE_ALLOWED'}
$remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
if($remaining.Count){throw 'NATURAL_CLOSE_REQUIRED_BEFORE_SNAPSHOT'}
if(@($before.frozenDirectories).Count -ne 57 -or @($before.frozenDirectories.path|Select-Object -Unique).Count -ne 57){throw 'R13_EXPECT_ALL57_PREFLIGHT_FROZEN_PATHS'}
$directories=@(foreach($entry in $before.frozenDirectories){$id=((& fsutil file queryfileid $entry.path 2>&1)|Out-String).Trim();$sddl=(Get-Acl -LiteralPath $entry.path).Sddl;@{path=$entry.path;id=$id;sddl=$sddl;idMatch=($id -ceq $entry.id);sddlMatch=($sddl -ceq $entry.sddl)}})
$oldProof=Get-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05\final-postcheck.json' -Raw -Encoding UTF8|ConvertFrom-Json
$oldFiles=@(foreach($entry in $oldProof.preservedEvidence){$sha=(Get-FileHash -LiteralPath $entry.path).Hash.ToLowerInvariant();@{path=$entry.path;expectedSha256=$entry.expectedSha256;sha256=$sha;match=($sha -ceq $entry.expectedSha256)}})
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
$snapshot=Join-Path $RunDir 'new-case-after-normal-close'
if(Test-Path -LiteralPath $snapshot){throw 'SNAPSHOT_ALREADY_CAPTURED'}
[void][IO.Directory]::CreateDirectory($snapshot)
$stack=[Collections.Generic.Stack[string]]::new();$stack.Push($expected)
$files=@(while($stack.Count){
 $directory=$stack.Pop()
 $attributes=[IO.File]::GetAttributes($directory)
 if($attributes -band [IO.FileAttributes]::ReparsePoint){throw 'NEW_CASE_REPARSE_FORBIDDEN'}
 foreach($path in [IO.Directory]::EnumerateFileSystemEntries($directory)){
  if(-not [IO.Path]::GetFullPath($path).StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'SNAPSHOT_SOURCE_ESCAPE'}
  $attributes=[IO.File]::GetAttributes($path)
  if($attributes -band [IO.FileAttributes]::ReparsePoint){throw 'SNAPSHOT_REPARSE_FORBIDDEN'}
  if($attributes -band [IO.FileAttributes]::Directory){$stack.Push($path);continue}
  $relative=$path.Substring($expected.Length+1)
  $destination=Join-Path $snapshot $relative
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
  $shaBefore=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant()
  $source=[IO.File]::OpenRead($path);$target=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  try{$source.CopyTo($target)}finally{$target.Dispose();$source.Dispose()}
  $shaAfter=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant();$copySha=(Get-FileHash -LiteralPath $destination).Hash.ToLowerInvariant()
  if($shaBefore -cne $shaAfter -or $shaAfter -cne $copySha){throw 'CLOSED_CASE_SNAPSHOT_CHANGED'}
  @{relativePath=$relative.Replace('\','/');bytes=(Get-Item -LiteralPath $path).Length;sha256=$copySha;sourceStable=$true}
 }
})
$pass=@($directories|Where-Object {-not $_.idMatch -or -not $_.sddlMatch}).Count -eq 0 -and @($oldFiles|Where-Object {-not $_.match}).Count -eq 0 -and @($network|Where-Object Status -eq 'Up').Count -eq 0
$record=@{utc=[DateTime]::UtcNow.ToString('o');run='full13-20261115-01';pass=$pass;directories=$directories;oldPinnedFiles=$oldFiles;network=$network;remaining=$remaining;newCaseSnapshot=@{source=$expected;destination=$snapshot;files=$files;sourceFilesNotRemoved=$true};r4Attempt14Started=$false;laterStepsExecuted=$false;formalAcceptance='NOT_REEVALUATED';scope='57 listed old directory IDs/SDDL and four pinned old files; exact new case copied without move/rename/delete; no full historical descendant audit'}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 12))
$writer=[IO.File]::Open($destinationReport,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$writer.Write($bytes,0,$bytes.Length);$writer.Flush($true)}finally{$writer.Dispose()}

if(-not $pass){throw 'PROTECTION_OR_OFFLINE_POSTCHECK_FAILED'}
