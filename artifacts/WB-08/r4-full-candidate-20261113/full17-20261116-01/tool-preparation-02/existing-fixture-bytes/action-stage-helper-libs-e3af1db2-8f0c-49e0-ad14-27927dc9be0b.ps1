# Only extracts host-prepared definitions/config/read-only collectors; invokes none.
$ErrorActionPreference='Stop'
$archive=Join-Path $RunDir 'helper-libs.zip'
$expected=[IO.File]::ReadAllText((Join-Path $RunDir 'helper-libs-expected.json'))|ConvertFrom-Json
if($expected.run -cne 'full17-20261116-01' -or (Get-Item -LiteralPath $archive).Length -ne $expected.bytes -or (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -cne $expected.sha256){throw 'HELPER_ARCHIVE_BINDING_DIFFERS'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($archive)
try{
 $entry=$zip.GetEntry('helper-libs-manifest.json');if(!$entry){throw 'HELPER_MANIFEST_MISSING'}
 $reader=New-Object IO.StreamReader($entry.Open(),[Text.Encoding]::UTF8)
 try{$manifestText=$reader.ReadToEnd();$manifest=$manifestText|ConvertFrom-Json}finally{$reader.Dispose()}
 if($manifest.run -cne 'full17-20261116-01' -or $zip.Entries.Count -ne $expected.members -or $zip.Entries.Count -ne $manifest.members.Count+1){throw 'HELPER_SCOPE_OR_COUNT_DIFFERS'}
 $seen=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 $rows=@(foreach($item in $manifest.members){
  if($item.name -cnotmatch '^(?:run-config\.json|[a-z][a-z0-9-]*\.ps1)$' -or !$seen.Add($item.name) -or $item.kind -cnotin @('definition/config','read-only collector')){throw 'HELPER_MEMBER_NAME_OR_KIND'}
  $entry=$zip.GetEntry($item.name);if(!$entry -or $entry.Length -ne $item.bytes){throw 'HELPER_MEMBER_SIZE'}
  $target=Join-Path $RunDir $item.name
  $existing=[IO.File]::Exists($target)
  if(!$existing){[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target,$false)}
  $hash=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
  if((Get-Item -LiteralPath $target).Length -ne $item.bytes -or $hash -cne $item.sha256){throw ('HELPER_MEMBER_HASH '+$item.name)}
  [ordered]@{name=$item.name;bytes=$item.bytes;sha256=$hash;alreadyIdentical=$existing}
 })
 $configRow=@($rows|Where-Object {$_.name -ceq 'run-config.json'})
 if($configRow.Count -ne 1 -or $configRow[0].sha256 -cne $expected.sourceConfigurationSha256){throw 'HELPER_CONFIG_IDENTITY_DIFFERS'}
 $manifestTarget=Join-Path $RunDir 'helper-libs-manifest.json'
 if(![IO.File]::Exists($manifestTarget)){[IO.File]::WriteAllText($manifestTarget,$manifestText,[Text.UTF8Encoding]::new($false))}
 [ordered]@{status='STAGED';run='full17-20261116-01';members=$rows;archiveSha256=$expected.sha256;businessCalls=0;productStarted=$false}
}finally{$zip.Dispose()}
