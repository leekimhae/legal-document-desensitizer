$ErrorActionPreference='Stop'
$zipPath='C:\Users\Public\Documents\WB08-Acceptance\PaddleModelDiagnosticFixture-20261115-02.zip'
$setup='C:\Users\Public\Documents\WB08-Acceptance\tools\paddle-model-diag-02'
if((Get-FileHash -LiteralPath $zipPath).Hash.ToLowerInvariant() -cne '2ebabfd56bb3f305a5a5cce8fe555ebc182728c1b9155962399412ac62817aad'){throw 'ZIP_SHA'}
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
if((Get-FileHash -LiteralPath (Join-Path $setup 'manifest.json')).Hash.ToLowerInvariant() -cne 'b86b0d05a3d097a38e6e3ff43ab0cc4501e013b0acedcb69fdbfdf00981f2651'){throw 'MANIFEST_SHA'}
if((Get-FileHash -LiteralPath (Join-Path $setup 'controller.mjs')).Hash.ToLowerInvariant() -cne 'f3bc944b5773b0c8595e704b62af730d653b3da778f5178fc16818542bbbb443'){throw 'CONTROLLER_SHA'}