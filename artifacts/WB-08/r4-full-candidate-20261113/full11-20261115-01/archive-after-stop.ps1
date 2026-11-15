$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$source='C:\Users\Public\Documents\WB08-Acceptance\results\full11-20261115-01'
$archive='C:\Users\Public\Documents\WB08-Acceptance\r4-attempt11-evidence-20261115.zip'
if(Test-Path -LiteralPath $archive){throw 'ARCHIVE_ALREADY_CAPTURED'}
[IO.Compression.ZipFile]::CreateFromDirectory($source,$archive)
@{run='full11-20261115-01';utc=[DateTime]::UtcNow.ToString('o');archive=$archive;bytes=(Get-Item -LiteralPath $archive).Length;sha256=(Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant();sourceDirectoryKept=$true;oldDirectoriesIncluded=$false}|ConvertTo-Json|Set-Content -LiteralPath ($archive+'.manifest.json') -Encoding UTF8
