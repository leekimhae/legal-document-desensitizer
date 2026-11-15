param([string]$Artifact)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
foreach($pair in @(@('step03-transfer','R13-step03-tools-01.zip'),@('helper-libs-staging','helper-libs.zip'))){
 $destination=Join-Path $Artifact $pair[1];if(Test-Path -LiteralPath $destination){throw 'ZIP_EXISTS'}
 $stream=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 $zip=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
 try{foreach($file in (Get-ChildItem -LiteralPath (Join-Path $Artifact $pair[0]) -File|Sort-Object Name)){[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$file.Name,[IO.Compression.CompressionLevel]::Optimal)}}finally{$zip.Dispose();$stream.Dispose()}
}
