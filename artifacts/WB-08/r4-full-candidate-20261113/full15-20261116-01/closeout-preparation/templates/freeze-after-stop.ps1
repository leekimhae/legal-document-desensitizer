throw 'R15_UNBOUND_TEMPLATE_NOT_EXECUTABLE'
# CHECKED_COMMON_PRELUDE_TO_BIND
$destinationReport=Join-Path $RunDir 'protection-and-snapshot.json'
$snapshot=Join-Path $RunDir 'new-case-after-normal-close'
if((Test-Path -LiteralPath $destinationReport)-or(Test-Path -LiteralPath $snapshot)){throw 'EXISTING_PROTECTION_READ_ONLY_NO_REPLAY'}
$record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run='full15-20261116-01';round=15;pass=$false;remaining=@();directories=@();oldPinnedFiles=@();protectedEvidenceFiles=@();preservedCases=@();network=@();newCaseSnapshot=$null;businessRetried=$false;round16Started=$false;formalAcceptance='NOT_REEVALUATED';scope='Original preflight plus readonly-annex roots IDs/SDDL, four old pins, closed14/button case file sets and evidence pins; current bound positive case copy only; raw recovered mapping excluded.'}
try{
 $bound=Get-R15BoundState
 $close=[IO.File]::ReadAllText((Join-Path $RunDir 'normal-close.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
 $record.remaining=@(Get-R15CandidateProcesses)
 Assert-R15NaturalClose -Bound $bound -Close $close -Remaining $record.remaining
 $record.closeProof=[ordered]@{status='CLOSED';forceUsed=$false;before=$close.before;normalCloseRequested=$true;initialCloseStatus=$close.status;allCandidateProcessesAbsent=$true;observedBeforeCopy=[DateTime]::UtcNow.ToString('o')}
 $record.directories=@(foreach($entry in $bound.frozenDirectories){
  Assert-R15PlainPath $entry.path
  $id=((& fsutil file queryfileid $entry.path 2>&1)|Out-String).Trim()
  if($LASTEXITCODE-ne0){throw 'FROZEN_DIRECTORY_ID_READ_FAILED'}
  $sddl=(Get-Acl -LiteralPath $entry.path).Sddl
  [ordered]@{path=$entry.path;id=$id;sddl=$sddl;idMatch=($id-ceq$entry.id);sddlMatch=($sddl-ceq$entry.sddl)}
 })
 $record.oldPinnedFiles=@(foreach($entry in $bound.binding.oldPinnedFiles){Assert-R15PlainPath $entry.path;$sha=(Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash.ToLowerInvariant();[ordered]@{path=$entry.path;expectedSha256=$entry.expectedSha256;sha256=$sha;bytes=(Get-Item -LiteralPath $entry.path).Length;match=($sha-ceq$entry.expectedSha256)}})
 $record.protectedEvidenceFiles=@(foreach($entry in $bound.binding.protectedEvidenceFiles){Assert-R15PlainPath $entry.path;$sha=(Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash.ToLowerInvariant();$bytes=(Get-Item -LiteralPath $entry.path).Length;[ordered]@{path=$entry.path;expectedSha256=$entry.expectedSha256;sha256=$sha;bytes=$bytes;match=($sha-ceq$entry.expectedSha256-and($null-eq$entry.bytes-or$bytes-eq$entry.bytes))}})
 $record.preservedCases=@(Get-R15PreservedCaseProof $bound.binding)
 $record.network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
 if(@($record.directories|Where-Object{-not$_.idMatch-or-not$_.sddlMatch}).Count-ne0-or@($record.oldPinnedFiles|Where-Object{-not$_.match}).Count-ne0-or@($record.protectedEvidenceFiles|Where-Object{-not$_.match}).Count-ne0-or@($record.preservedCases|Where-Object{-not$_.pass}).Count-ne0-or$record.network.Count-eq0-or@($record.network|Where-Object Status -ne 'Disconnected').Count-ne0){throw 'PROTECTION_OR_OFFLINE_POSTCHECK_FAILED'}
 $sourceFiles=@(Get-R15PlainFiles $bound.caseRoot)
 if($sourceFiles.Count-eq0){throw 'BOUND_CASE_FILES_REQUIRED'}
 [void][IO.Directory]::CreateDirectory($snapshot)
 $excluded=@()
 $files=@(foreach($path in $sourceFiles){
  $relative=$path.Substring($bound.caseRoot.Length+1)
  if(Test-R15RecoveryPath $relative){$excluded+=@(Get-R15RecoveryMetadata $path $relative);continue}
  $destination=Join-Path $snapshot $relative
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
  $shaBefore=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  $size=(Get-Item -LiteralPath $path).Length
  $source=[IO.File]::OpenRead($path);$target=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  try{$source.CopyTo($target);$target.Flush($true)}finally{$target.Dispose();$source.Dispose()}
  $shaAfter=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant();$copySha=(Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
  if($shaBefore-cne$shaAfter-or$shaAfter-cne$copySha-or(Get-Item -LiteralPath $path).Length-ne$size){throw 'CLOSED_CASE_SNAPSHOT_CHANGED'}
  [ordered]@{relativePath=$relative.Replace('\','/');bytes=$size;sha256=$copySha;sourceStable=$true}
 })
 $record.newCaseSnapshot=[ordered]@{source=$bound.caseRoot;destination=$snapshot;files=$files;excludedSensitive=$excluded;sourceFilesNotRemoved=$true;rawRecoveredMappingCopied=$false}
 $record.remaining=@(Get-R15CandidateProcesses)
 $record.networkAfterCopy=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
 if($record.remaining.Count-ne0-or@($record.networkAfterCopy|Where-Object Status -ne 'Disconnected').Count-ne0){throw 'CLOSED_OFFLINE_CONTEXT_CHANGED_DURING_COPY'}
 $record.frozenDirectoryCount=$record.directories.Count
 $record.preflightFrozenDirectoryCount=$bound.preflight.frozenDirectoryCount;$record.annexFrozenDirectoryCount=@($bound.annex.frozenDirectories).Count
 $record.pass=$true
}catch{$record.error=[ordered]@{message=$_.Exception.Message;id=$_.FullyQualifiedErrorId;position=$_.InvocationInfo.PositionMessage}}
Write-R15CloseoutJsonNew $destinationReport $record
if(-not$record.pass){throw 'PROTECTION_SNAPSHOT_NOT_PASSED_READ_ORIGINAL_RESULT'}
