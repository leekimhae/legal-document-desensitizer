$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$R14CommonPath=Join-Path $RunDir 'closeout-common.ps1'
if([IO.File]::GetAttributes($R14CommonPath)-band[IO.FileAttributes]::ReparsePoint){throw 'CLOSEOUT_COMMON_REPARSE_FORBIDDEN'}
$R14CommonBytes=[IO.File]::ReadAllBytes($R14CommonPath)
$R14CommonHasher=[Security.Cryptography.SHA256]::Create()
try{$R14CommonActual=([BitConverter]::ToString($R14CommonHasher.ComputeHash($R14CommonBytes))).Replace('-','').ToLowerInvariant()}finally{$R14CommonHasher.Dispose()}
if($R14CommonActual-cne'cfbbd774e79a27efd7d026a8048abf2ffca8ea6e8e13f2340c754786d8a036f6'){throw 'CLOSEOUT_COMMON_SHA256_DIFFERS'}
. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R14CommonBytes).TrimStart([char]0xfeff))) -ExpectedBindingSha256 '0030904ecf6fa6c0f7ad41bf24b1cda54f8a9f551f6f67a54d856dffde7111bb'
$bound=Get-R14BoundState
$proof=[IO.File]::ReadAllText((Join-Path $RunDir 'protection-and-snapshot.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
$expectedSnapshot=Join-Path $RunDir 'new-case-after-normal-close'
if($proof.run-cne$bound.binding.run-or$proof.round-ne$bound.binding.round-or-not$proof.pass-or$proof.remaining.Count-ne0-or$proof.closeProof.status-cne'CLOSED'-or$proof.closeProof.forceUsed-ne$false-or$proof.newCaseSnapshot.source-ine$bound.caseRoot-or$proof.newCaseSnapshot.destination-ine$expectedSnapshot-or$proof.newCaseSnapshot.sourceFilesNotRemoved-ne$true-or$proof.newCaseSnapshot.rawRecoveredMappingCopied-ne$false){throw 'CLOSED_CURRENT_CASE_PROOF_REQUIRED'}
Assert-R14MainProcess $bound $proof.closeProof.before
if($proof.closeProof.normalCloseRequested-ne$true-or$proof.closeProof.allCandidateProcessesAbsent-ne$true){throw 'NORMAL_NATURAL_CLOSE_PROOF_REQUIRED'}
if(@(Get-R14CandidateProcesses).Count-ne0){throw 'NATURAL_CLOSE_REQUIRED_BEFORE_ARCHIVE'}
if($proof.directories.Count-ne$bound.preflight.frozenDirectoryCount-or@($proof.directories|Where-Object{-not$_.idMatch-or-not$_.sddlMatch}).Count-ne0-or$proof.oldPinnedFiles.Count-ne4-or@($proof.oldPinnedFiles|Where-Object{-not$_.match}).Count-ne0){throw 'COMPLETE_PROTECTION_PROOF_REQUIRED'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=Join-Path $RunDir 'r4-attempt14-evidence-20261116.zip'
$manifest=$archive+'.manifest.json'
if((Test-Path -LiteralPath $archive)-or(Test-Path -LiteralPath $manifest)){throw 'ARCHIVE_EXISTS_READ_ONLY_NO_REPLAY'}
$paths=@(Get-R14PlainFiles $RunDir)
$excluded=@(foreach($entry in @($proof.newCaseSnapshot.excludedSensitive)){
 $row=Get-R14SafeRecoveryMetadata $entry;$row.relativePath='new-case-after-normal-close/'+$row.relativePath;$row
})
$eligible=@(foreach($path in $paths){$relative=$path.Substring($RunDir.Length+1);if(Test-R14RecoveryPath $relative){$excluded+=@(Get-R14SafeRecoveryMetadata (Get-R14RecoveryMetadata $path $relative));continue};$path})
$stream=[IO.File]::Open($archive,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
$zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
try{
 $rows=@(foreach($path in $eligible){
  $relative=$path.Substring($RunDir.Length+1).Replace('\','/')
  if(Test-R14RecoveryPath $relative){throw 'RAW_RECOVERED_MAPPING_ARCHIVE_FORBIDDEN'}
  $before=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant();$size=(Get-Item -LiteralPath $path).Length
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$path,$relative,[IO.Compression.CompressionLevel]::Optimal)
  $after=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  if($before-cne$after-or(Get-Item -LiteralPath $path).Length-ne$size){throw 'EVIDENCE_SOURCE_CHANGED'}
  [ordered]@{path=$relative;bytes=$size;sha256=$after}
 })
}finally{$zip.Dispose();$stream.Dispose()}
$record=[ordered]@{run=$bound.binding.run;round=$bound.binding.round;path=$archive;bytes=(Get-Item -LiteralPath $archive).Length;sha256=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant();files=$rows;excludedSensitive=$excluded;bindingSha256=$R14ExpectedBindingSha256;snapshotSourceNotMoved=$true;caseSourceNotMoved=$true;businessRetried=$false;round15Started=$false;rawRecoveredMappingArchived=$false;externalPublishRootArchived=$false;scope='Guest run evidence plus the bound positive-case snapshot; no external desktop publish-root content. Future bridge receipts are preserved separately.'}
Write-R14CloseoutJsonNew $manifest $record
[pscustomobject]@{path=$archive;manifest=$manifest;bytes=$record.bytes;sha256=$record.sha256;files=$rows.Count;excludedSensitive=$excluded.Count;sourceFilesNotRemoved=$true;businessAction=$false}
