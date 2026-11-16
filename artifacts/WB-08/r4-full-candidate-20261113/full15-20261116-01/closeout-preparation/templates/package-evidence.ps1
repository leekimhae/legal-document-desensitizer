throw 'R15_UNBOUND_TEMPLATE_NOT_EXECUTABLE'
# CHECKED_COMMON_PRELUDE_TO_BIND
$bound=Get-R15BoundState
$proof=[IO.File]::ReadAllText((Join-Path $RunDir 'protection-and-snapshot.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
$expectedSnapshot=Join-Path $RunDir 'new-case-after-normal-close'
if($proof.run-cne$bound.binding.run-or$proof.round-ne$bound.binding.round-or-not$proof.pass-or$proof.remaining.Count-ne0-or$proof.closeProof.status-cne'CLOSED'-or$proof.closeProof.forceUsed-ne$false-or$proof.newCaseSnapshot.source-ine$bound.caseRoot-or$proof.newCaseSnapshot.destination-ine$expectedSnapshot-or$proof.newCaseSnapshot.sourceFilesNotRemoved-ne$true-or$proof.newCaseSnapshot.rawRecoveredMappingCopied-ne$false){throw 'CLOSED_CURRENT_CASE_PROOF_REQUIRED'}
Assert-R15MainProcess $bound $proof.closeProof.before
if($proof.closeProof.normalCloseRequested-ne$true-or$proof.closeProof.allCandidateProcessesAbsent-ne$true){throw 'NORMAL_NATURAL_CLOSE_PROOF_REQUIRED'}
if(@(Get-R15CandidateProcesses).Count-ne0){throw 'NATURAL_CLOSE_REQUIRED_BEFORE_ARCHIVE'}
if($proof.directories.Count-ne$bound.frozenDirectoryCount-or@($proof.directories|Where-Object{-not$_.idMatch-or-not$_.sddlMatch}).Count-ne0-or$proof.oldPinnedFiles.Count-ne4-or@($proof.oldPinnedFiles|Where-Object{-not$_.match}).Count-ne0-or$proof.protectedEvidenceFiles.Count-ne$bound.binding.protectedEvidenceFiles.Count-or@($proof.protectedEvidenceFiles|Where-Object{-not$_.match}).Count-ne0-or$proof.preservedCases.Count-ne$bound.binding.preservedCaseFileSets.Count-or@($proof.preservedCases|Where-Object{-not$_.pass}).Count-ne0){throw 'COMPLETE_PROTECTION_PROOF_REQUIRED'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=Join-Path $RunDir 'r4-attempt15-evidence-20261116.zip'
$manifest=$archive+'.manifest.json'
if((Test-Path -LiteralPath $archive)-or(Test-Path -LiteralPath $manifest)){throw 'ARCHIVE_EXISTS_READ_ONLY_NO_REPLAY'}
$paths=@(Get-R15PlainFiles $RunDir)
if(Test-Path -LiteralPath (Join-Path $RunDir 'frozen-directories-annex.json')){throw 'ANNEX_MEMBER_COLLISION'}
$paths+=@($bound.binding.annexGuestPath)
$excluded=@(foreach($entry in @($proof.newCaseSnapshot.excludedSensitive)){
 $row=Get-R15SafeRecoveryMetadata $entry;$row.relativePath='new-case-after-normal-close/'+$row.relativePath;$row
})
$eligible=@(foreach($path in $paths){$relative=if($path-ieq$bound.binding.annexGuestPath){'frozen-directories-annex.json'}else{$path.Substring($RunDir.Length+1)};if(Test-R15RecoveryPath $relative){$excluded+=@(Get-R15SafeRecoveryMetadata (Get-R15RecoveryMetadata $path $relative));continue};$path})
$stream=[IO.File]::Open($archive,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
$zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
try{
 $rows=@(foreach($path in $eligible){
  $relative=if($path-ieq$bound.binding.annexGuestPath){'frozen-directories-annex.json'}else{$path.Substring($RunDir.Length+1).Replace('\','/')}
  if(Test-R15RecoveryPath $relative){throw 'RAW_RECOVERED_MAPPING_ARCHIVE_FORBIDDEN'}
  $before=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant();$size=(Get-Item -LiteralPath $path).Length
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$path,$relative,[IO.Compression.CompressionLevel]::Optimal)
  $after=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  if($before-cne$after-or(Get-Item -LiteralPath $path).Length-ne$size){throw 'EVIDENCE_SOURCE_CHANGED'}
  [ordered]@{path=$relative;bytes=$size;sha256=$after}
 })
}finally{$zip.Dispose();$stream.Dispose()}
$record=[ordered]@{run=$bound.binding.run;round=$bound.binding.round;path=$archive;bytes=(Get-Item -LiteralPath $archive).Length;sha256=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant();files=$rows;excludedSensitive=$excluded;bindingSha256=$R15ExpectedBindingSha256;annexSha256=$bound.binding.annexSha256;externalMetadataSources=@(@{source=$bound.binding.annexGuestPath;member='frozen-directories-annex.json';sha256=$bound.binding.annexSha256;copiedToMainRunDir=$false});snapshotSourceNotMoved=$true;caseSourceNotMoved=$true;businessRetried=$false;round16Started=$false;rawRecoveredMappingArchived=$false;externalPublishRootArchived=$false;scope='Guest run evidence, readonly-annex metadata and bound positive-case snapshot; external publish-root content and unbound later cases are not archived. Future bridge receipts are preserved separately.'}
Write-R15CloseoutJsonNew $manifest $record
[pscustomobject]@{path=$archive;manifest=$manifest;bytes=$record.bytes;sha256=$record.sha256;files=$rows.Count;excludedSensitive=$excluded.Count;sourceFilesNotRemoved=$true;businessAction=$false}
