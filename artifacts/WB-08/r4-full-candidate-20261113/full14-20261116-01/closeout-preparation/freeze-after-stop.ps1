$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$R14CommonPath=Join-Path $RunDir 'closeout-common.ps1'
if([IO.File]::GetAttributes($R14CommonPath)-band[IO.FileAttributes]::ReparsePoint){throw 'CLOSEOUT_COMMON_REPARSE_FORBIDDEN'}
$R14CommonBytes=[IO.File]::ReadAllBytes($R14CommonPath)
$R14CommonHasher=[Security.Cryptography.SHA256]::Create()
try{$R14CommonActual=([BitConverter]::ToString($R14CommonHasher.ComputeHash($R14CommonBytes))).Replace('-','').ToLowerInvariant()}finally{$R14CommonHasher.Dispose()}
if($R14CommonActual-cne'cfbbd774e79a27efd7d026a8048abf2ffca8ea6e8e13f2340c754786d8a036f6'){throw 'CLOSEOUT_COMMON_SHA256_DIFFERS'}
. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R14CommonBytes).TrimStart([char]0xfeff))) -ExpectedBindingSha256 '0030904ecf6fa6c0f7ad41bf24b1cda54f8a9f551f6f67a54d856dffde7111bb'
$destinationReport=Join-Path $RunDir 'protection-and-snapshot.json'
$snapshot=Join-Path $RunDir 'new-case-after-normal-close'
if((Test-Path -LiteralPath $destinationReport)-or(Test-Path -LiteralPath $snapshot)){throw 'EXISTING_PROTECTION_READ_ONLY_NO_REPLAY'}
$record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run='full14-20261116-01';round=14;pass=$false;remaining=@();directories=@();oldPinnedFiles=@();network=@();newCaseSnapshot=$null;businessRetried=$false;round15Started=$false;formalAcceptance='NOT_REEVALUATED';scope='Pinned preflight roots IDs/SDDL and four pinned old files; current bound case copy only; recovered mapping raw excluded; no full historical descendant audit.'}
try{
 $bound=Get-R14BoundState
 $close=[IO.File]::ReadAllText((Join-Path $RunDir 'normal-close.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
 $record.remaining=@(Get-R14CandidateProcesses)
 Assert-R14NaturalClose -Bound $bound -Close $close -Remaining $record.remaining
 $record.closeProof=[ordered]@{status='CLOSED';forceUsed=$false;before=$close.before;normalCloseRequested=$true;initialCloseStatus=$close.status;allCandidateProcessesAbsent=$true;observedBeforeCopy=[DateTime]::UtcNow.ToString('o')}
 $record.directories=@(foreach($entry in $bound.preflight.frozenDirectories){
  Assert-R14PlainPath $entry.path
  $id=((& fsutil file queryfileid $entry.path 2>&1)|Out-String).Trim()
  if($LASTEXITCODE-ne0){throw 'FROZEN_DIRECTORY_ID_READ_FAILED'}
  $sddl=(Get-Acl -LiteralPath $entry.path).Sddl
  [ordered]@{path=$entry.path;id=$id;sddl=$sddl;idMatch=($id-ceq$entry.id);sddlMatch=($sddl-ceq$entry.sddl)}
 })
 $record.oldPinnedFiles=@(foreach($entry in $bound.binding.oldPinnedFiles){Assert-R14PlainPath $entry.path;$sha=(Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash.ToLowerInvariant();[ordered]@{path=$entry.path;expectedSha256=$entry.expectedSha256;sha256=$sha;bytes=(Get-Item -LiteralPath $entry.path).Length;match=($sha-ceq$entry.expectedSha256)}})
 $record.network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
 if(@($record.directories|Where-Object{-not$_.idMatch-or-not$_.sddlMatch}).Count-ne0-or@($record.oldPinnedFiles|Where-Object{-not$_.match}).Count-ne0-or$record.network.Count-eq0-or@($record.network|Where-Object Status -ne 'Disconnected').Count-ne0){throw 'PROTECTION_OR_OFFLINE_POSTCHECK_FAILED'}
 $sourceFiles=@(Get-R14PlainFiles $bound.caseRoot)
 if($sourceFiles.Count-eq0){throw 'BOUND_CASE_FILES_REQUIRED'}
 [void][IO.Directory]::CreateDirectory($snapshot)
 $excluded=@()
 $files=@(foreach($path in $sourceFiles){
  $relative=$path.Substring($bound.caseRoot.Length+1)
  if(Test-R14RecoveryPath $relative){$excluded+=@(Get-R14RecoveryMetadata $path $relative);continue}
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
 $record.remaining=@(Get-R14CandidateProcesses)
 $record.networkAfterCopy=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
 if($record.remaining.Count-ne0-or@($record.networkAfterCopy|Where-Object Status -ne 'Disconnected').Count-ne0){throw 'CLOSED_OFFLINE_CONTEXT_CHANGED_DURING_COPY'}
 $record.frozenDirectoryCount=$record.directories.Count
 $record.pass=$true
}catch{$record.error=[ordered]@{message=$_.Exception.Message;id=$_.FullyQualifiedErrorId;position=$_.InvocationInfo.PositionMessage}}
Write-R14CloseoutJsonNew $destinationReport $record
if(-not$record.pass){throw 'PROTECTION_SNAPSHOT_NOT_PASSED_READ_ORIGINAL_RESULT'}
