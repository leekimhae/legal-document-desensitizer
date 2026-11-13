$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Digest($s){$s.Position=0;$h=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$entryManifestStream=[IO.FileStream]::new('E:\CodexData\Projects\2026案件脱敏软件\artifacts\WB-08\r4-full-candidate-20261113\full-readback\entries.json',[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
$zip=$null;$archive=$null;$report=$null;$exitCode=1
try{
 if((Digest $entryManifestStream) -cne '99d10ba1ab5a8bc1552e96c65954d267ee87d0b1cbe5b10f9fce8675c4e47c94'){throw 'ENTRY_MANIFEST_PIN'}
 $entryManifestStream.Position=0;$reader=[IO.StreamReader]::new($entryManifestStream,[Text.Encoding]::UTF8,$true,4096,$true)
 try{$rows=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}
 $expected=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
 foreach($row in $rows){$expected.Add($row.name,$row)}
 $zip=[IO.FileStream]::new('E:\CodexData\Projects\2026案件脱敏软件\releases\portable\WB08-完整复测-R4原生一致性修复-20261113.zip',[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 $archive=[IO.Compression.ZipArchive]::new($zip,[IO.Compression.ZipArchiveMode]::Read,$true)
 if($archive.Entries.Count -ne $rows.Count){throw 'READBACK_MEMBER_COUNT'}
 $total=[long]0;$count=0
 foreach($entry in $archive.Entries){
  if(-not $expected.ContainsKey($entry.FullName)){throw 'READBACK_EXTRA_OR_DUPLICATE'}
  $row=$expected[$entry.FullName];if($entry.Length -ne $row.bytes){throw 'READBACK_LENGTH'}
  $s=$entry.Open();$h=[Security.Cryptography.SHA256]::Create()
  try{$digest=([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose();$s.Dispose()}
  if($digest -cne $row.sha256){throw ('READBACK_MEMBER_SHA '+$entry.FullName)}
  [void]$expected.Remove($entry.FullName);$total+=$entry.Length;$count++
 }
 if($expected.Count){throw 'READBACK_MISSING'}
 $archive.Dispose();$archive=$null;$digest=Digest $zip
 $report=[ordered]@{schemaVersion=1;status='R4_FULL_CARRIER_READBACK_PASS_NOT_ACCEPTANCE';path='E:\CodexData\Projects\2026案件脱敏软件\releases\portable\WB08-完整复测-R4原生一致性修复-20261113.zip';bytes=$zip.Length;sha256=$digest;members=$count;uncompressedBytes=$total;entryManifestSha256='99d10ba1ab5a8bc1552e96c65954d267ee87d0b1cbe5b10f9fce8675c4e47c94';independentReader='.NET ZipArchive streaming SHA256';functionalAcceptance=$false;formalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
 $output=[IO.FileStream]::new('E:\CodexData\Projects\2026案件脱敏软件\artifacts\WB-08\r4-full-candidate-20261113\full-readback\readback.json',[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 $writer=[IO.StreamWriter]::new($output,[Text.UTF8Encoding]::new($false))
 try{$text=$report|ConvertTo-Json -Depth 8;$writer.Write($text);$writer.Flush();$output.Flush($true)}finally{$writer.Dispose()}
 Write-Output ($report|ConvertTo-Json -Depth 8 -Compress);$exitCode=0
}finally{if($archive){$archive.Dispose()};if($zip){$zip.Dispose()};$entryManifestStream.Dispose()}
exit $exitCode
