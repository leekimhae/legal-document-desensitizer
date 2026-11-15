param([Parameter(Mandatory=$true)][string]$OutputPath)
# Host-only historical fixture adapter. Reads the sealed R12 ZIP and original
# manifest; writes one explicitly derived sample, never modifies original data.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root=Join-Path (Get-Location) 'artifacts\WB-08\r4-full-candidate-20261113\full12-20261115-01'
$zipPath=Join-Path $root 'r4-attempt12-evidence-20261115-02.zip'
$manifestPath=Join-Path $root 'protection-and-snapshot.json'
$archiveManifest=Get-Content -LiteralPath (Join-Path $root 'guest-evidence-manifest.json') -Raw|ConvertFrom-Json
$zipSha=(Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
if($zipSha -cne $archiveManifest.sha256){throw 'R12_SAMPLE_ARCHIVE_SHA_DIFFERS'}
$manifestBytes=[IO.File]::ReadAllBytes($manifestPath)
$manifest=[Text.Encoding]::UTF8.GetString($manifestBytes).TrimStart([char]0xfeff)|ConvertFrom-Json
$step01=Get-Content -LiteralPath (Join-Path $root 'step01-materials.json') -Raw|ConvertFrom-Json
if(!$manifest.pass -or $manifest.run -cne 'full12-20261115-01' -or $manifest.newCaseSnapshot.source -cne $step01.workspace.caseRoot){throw 'R12_SAMPLE_MANIFEST_BINDING'}
$zip=[IO.Compression.ZipFile]::OpenRead($zipPath)
function Read-SampleZipBytes([string]$Name){
 $matches=@($zip.Entries|Where-Object {$_.FullName -ceq $Name})
 if($matches.Count -ne 1){throw ('R12_SAMPLE_ZIP_ENTRY_COUNT '+$Name)}
 $stream=$matches[0].Open();$memory=[IO.MemoryStream]::new()
 try{$stream.CopyTo($memory);return ,$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}
}
function SampleSha([byte[]]$Bytes){$a=[Security.Cryptography.SHA256]::Create();try{[BitConverter]::ToString($a.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant()}finally{$a.Dispose()}}
try{
 if((SampleSha (Read-SampleZipBytes 'protection-and-snapshot.json')) -cne (SampleSha $manifestBytes)){throw 'R12_SAMPLE_MANIFEST_RAW_DIFFERS'}
 $caseEntries=@($zip.Entries|Where-Object {$_.FullName.StartsWith('new-case-after-normal-close/',[StringComparison]::Ordinal) -and !$_.FullName.EndsWith('/')})
 $files=@($manifest.newCaseSnapshot.files)
 if($caseEntries.Count -ne $files.Count -or @($files.relativePath|Select-Object -Unique).Count -ne $files.Count){throw 'R12_SAMPLE_FILE_CLOSURE_DIFFERS'}
 $sources=@(foreach($file in $files){
   if($file.sourceStable -ne $true){throw 'R12_SAMPLE_SOURCE_NOT_STABLE'}
   $relative=$file.relativePath.Replace('\','/')
   if($relative -match '(^|/)\.\.(/|$)' -or $relative.StartsWith('/')){throw 'R12_SAMPLE_BAD_RELATIVE_PATH'}
   $bytes=Read-SampleZipBytes ('new-case-after-normal-close/'+$relative)
   if($bytes.Length -ne $file.bytes -or (SampleSha $bytes) -cne $file.sha256){throw ('R12_SAMPLE_ORIGINAL_BYTES_DIFFERS '+$relative)}
   [ordered]@{path=Join-Path $step01.workspace.caseRoot $relative;bytes=$bytes.Length;sha256=$file.sha256;base64=[Convert]::ToBase64String($bytes);stable=$true;readComplete=$true}
 })
 $sample=[ordered]@{run='full12-20261115-01';workspaceId=$step01.workspace.workspaceId;caseRoot=$step01.workspace.caseRoot;publishRoot=$step01.workspace.publishRoot;
   complete=$true;errors=@();sources=$sources;compatibilityOnly=$true;derivedFromSavedSnapshot=$true;
   provenance=[ordered]@{archive=$zipPath;archiveSha256=$zipSha;manifest=$manifestPath;manifestSha256=SampleSha $manifestBytes;fileCount=$sources.Count};
   limits=@('Derived historical file-list adapter, not a live capture-review invocation or original IPC.','Original snapshot manifest and every selected ZIP byte were verified before creating this adapter.')}
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($sample|ConvertTo-Json -Depth 14))
 $stream=[IO.File]::Open([IO.Path]::GetFullPath($OutputPath),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 [ordered]@{status='DERIVED_COMPATIBILITY_SAMPLE_ONLY';output=[IO.Path]::GetFullPath($OutputPath);files=$sources.Count;sha256=SampleSha $bytes}|ConvertTo-Json
}finally{$zip.Dispose()}
