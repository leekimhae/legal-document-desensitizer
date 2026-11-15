$ErrorActionPreference='Stop'
$zipPath='C:\Users\Public\Documents\WB08-Acceptance\PaddleModelDiagnosticFixture-20261115-01.zip'
$setup='C:\Users\Public\Documents\WB08-Acceptance\tools\paddle-model-diag-01'
if((Get-FileHash -LiteralPath $zipPath).Hash.ToLowerInvariant() -cne 'a0861c0a0486a401c6be206f6bddb2ea6e4cfc5d3fb364de83bf2c954ce18c39'){throw 'ZIP_SHA'}
if(Test-Path -LiteralPath $setup){throw 'FRESH_SETUP_REQUIRED'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($zipPath)
try{
$allowed=@('controller_test.mjs','controller.mjs','diagnostic_worker.py','fixture_test.py','manifest.json','native-host-event-wait.mjs','SidecarHost.cs','validation.json')
if($z.Entries.Count -ne 8){throw 'ENTRY_COUNT'}
foreach($entry in $z.Entries){if($entry.FullName -cnotin $allowed){throw 'FIXED_ENTRIES_ONLY'}}
[IO.Directory]::CreateDirectory($setup)|Out-Null
foreach($entry in $z.Entries){$input=$entry.Open();$output=[IO.File]::Open((Join-Path $setup $entry.FullName),[IO.FileMode]::CreateNew);try{$input.CopyTo($output)}finally{$output.Dispose();$input.Dispose()}}
}finally{$z.Dispose()}
if((Get-FileHash -LiteralPath (Join-Path $setup 'manifest.json')).Hash.ToLowerInvariant() -cne '61293003ee4ab5caea363ee31b1f42a6fe48d08c93cd26b3d6741b7bed6e503a'){throw 'MANIFEST_SHA'}
if((Get-FileHash -LiteralPath (Join-Path $setup 'controller.mjs')).Hash.ToLowerInvariant() -cne 'f835210aa6f77d9497f16762f8ccbff8530221a26f4d2901753021de9c4a9bd9'){throw 'CONTROLLER_SHA'}