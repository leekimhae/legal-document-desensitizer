$ErrorActionPreference='Stop'
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\') -cne 'C:\Users\Public\Documents\WB08-Acceptance\results\full12-20261115-01'){throw 'ONLY_R12_EVIDENCE_ROOT'}
$protection=Join-Path $RunDir 'protection-and-snapshot.json'
if(![IO.File]::Exists($protection)){throw 'PROTECTION_SNAPSHOT_REQUIRED'}
$proof=[IO.File]::ReadAllText($protection)|ConvertFrom-Json
if(!$proof.pass -or $proof.remaining.Count -or !$proof.newCaseSnapshot.sourceFilesNotRemoved -or $proof.newCaseSnapshot.source -cne 'C:\Users\小李\AppData\Local\CaseRedactor\workspaces\112e6a88-979b-4051-b096-39d885ed4a1f'){throw 'CLOSED_CURRENT_CASE_PROOF_REQUIRED'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=Join-Path $RunDir 'r4-attempt12-evidence-20261115-02.zip'
$manifest=$archive+'.manifest.json'
if([IO.File]::Exists($archive) -or [IO.File]::Exists($manifest)){throw 'ARCHIVE_EXISTS_READ_ONLY_NO_REPLAY'}
$stack=[Collections.Generic.Stack[string]]::new();$stack.Push($RunDir)
$paths=@(while($stack.Count){
 $directory=$stack.Pop()
 if([IO.File]::GetAttributes($directory) -band [IO.FileAttributes]::ReparsePoint){throw 'EVIDENCE_REPARSE_FORBIDDEN'}
 foreach($path in [IO.Directory]::EnumerateFileSystemEntries($directory)){
  if(![IO.Path]::GetFullPath($path).StartsWith($RunDir+'\',[StringComparison]::Ordinal)){throw 'EVIDENCE_PATH_ESCAPE'}
  $attributes=[IO.File]::GetAttributes($path)
  if($attributes -band [IO.FileAttributes]::ReparsePoint){throw 'EVIDENCE_REPARSE_FORBIDDEN'}
  if($attributes -band [IO.FileAttributes]::Directory){$stack.Push($path)}else{$path}
 }
})
$stream=[IO.File]::Open($archive,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
$zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
try{
 $rows=@(foreach($path in $paths){
  $relative=$path.Substring($RunDir.Length+1).Replace('\','/')
  $before=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  $size=(Get-Item -LiteralPath $path).Length
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$path,$relative,[IO.Compression.CompressionLevel]::Optimal)
  $after=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
  if($before -cne $after -or (Get-Item -LiteralPath $path).Length -ne $size){throw 'EVIDENCE_SOURCE_CHANGED'}
  [ordered]@{path=$relative;bytes=$size;sha256=$after}
 })
}finally{$zip.Dispose();$stream.Dispose()}
$record=[ordered]@{run='full12-20261115-01';round=12;path=$archive;bytes=(Get-Item -LiteralPath $archive).Length;sha256=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant();files=$rows;caseSourceNotMoved=$true;businessRetried=$false;round13Started=$false}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 8))
$writer=[IO.File]::Open($manifest,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$writer.Write($bytes,0,$bytes.Length);$writer.Flush($true)}finally{$writer.Dispose()}
[ordered]@{path=$archive;manifest=$manifest;bytes=$record.bytes;sha256=$record.sha256;files=$rows.Count;sourceFilesNotRemoved=$true;businessAction=$false}
