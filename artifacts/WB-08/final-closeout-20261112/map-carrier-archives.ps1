param([string[]]$ExtraArchives = @(), [switch]$Resume)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSCommandPath
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $taskRoot '../../..')).Path
$auditZip = Join-Path $repoRoot 'artifacts/WB-08/readonly-r2-audit-20261112/package/WB08-只读版本核对-20261112.zip'
$preflightPath = Join-Path $taskRoot 'carrier-path-preflight.json'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Security.Cryptography;
public sealed class CarrierDigest {
  public long Bytes;
  public uint Crc32;
  public string Sha256;
}
public static class CarrierArchiveHash {
  private static readonly uint[] Table = MakeTable();
  private static uint[] MakeTable() {
    var table = new uint[256];
    for(uint n=0;n<256;n++) { uint c=n; for(int k=0;k<8;k++) c=(c&1)!=0 ? 0xedb88320U^(c>>1) : c>>1; table[n]=c; }
    return table;
  }
  public static CarrierDigest Read(Stream stream) {
    using(var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256)) {
      byte[] buf=new byte[1024*1024]; long bytes=0; uint crc=0xffffffffU; int n;
      while((n=stream.Read(buf,0,buf.Length))>0) {
        hash.AppendData(buf,0,n); bytes+=n;
        for(int i=0;i<n;i++) crc=Table[(crc^buf[i])&255]^(crc>>8);
      }
      return new CarrierDigest {Bytes=bytes,Crc32=crc^0xffffffffU,Sha256=Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant()};
    }
  }
}
'@
$audit = [IO.Compression.ZipFile]::OpenRead($auditZip)
try {
  $member = @($audit.Entries | Where-Object FullName -Match '/trusted-r2-manifest.json$')
  if($member.Count -ne 1){throw 'TRUSTED_MANIFEST_MEMBER_NOT_UNIQUE'}
  $stream=$member[0].Open()
  try {$memory=[IO.MemoryStream]::new();$stream.CopyTo($memory);$manifestRaw=$memory.ToArray()} finally {$stream.Dispose();if($memory){$memory.Dispose()}}
  $manifestSha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($manifestRaw)).ToLowerInvariant()
  if($manifestSha -ne '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b'){throw 'TRUSTED_MANIFEST_SHA_MISMATCH'}
  $manifest=[Text.Encoding]::UTF8.GetString($manifestRaw)|ConvertFrom-Json
} finally {$audit.Dispose()}
$expected=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
foreach($row in $manifest.entries){$expected.Add($row.path,$row)}
$preflight=Get-Content -LiteralPath $preflightPath -Raw|ConvertFrom-Json
$targets=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
foreach($item in $preflight.absent){
  if(-not$expected.ContainsKey($item.path) -or $expected[$item.path].bytes -ne $item.bytes){throw "MISSING_LIST_NOT_IN_MANIFEST $($item.path)"}
  $targets.Add($item.path,$expected[$item.path])
}
if($targets.Count -ne 4224){throw 'UNEXPECTED_MISSING_COUNT'}
$mainNonRuntime=[Collections.Generic.List[object]]::new()
foreach($t in $manifest.entries){
  if($t.role -eq 'runtime'){continue}
  $mainPath=Join-Path $repoRoot $t.path
  if(-not(Test-Path -LiteralPath $mainPath -PathType Leaf)){
    $mainNonRuntime.Add(@{path=$t.path;role=$t.role;expectedBytes=$t.bytes;actualBytes=$null;expectedSha256=$t.sha256;actualSha256=$null;verifiedMain=$false;status='MISSING_AT_DIRECT_MAIN_PATH'})
    if(-not$targets.ContainsKey($t.path)){$targets.Add($t.path,$t)}
    continue
  }
  $f=Get-Item -LiteralPath $mainPath
  $sha=if($f.Length -eq $t.bytes){(Get-FileHash -LiteralPath $mainPath -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null}
  $ok=($f.Length -eq $t.bytes -and $sha -eq $t.sha256)
  $mainNonRuntime.Add(@{path=$t.path;role=$t.role;expectedBytes=$t.bytes;actualBytes=$f.Length;expectedSha256=$t.sha256;actualSha256=$sha;verifiedMain=$ok})
  if(-not$ok -and -not$targets.ContainsKey($t.path)){$targets.Add($t.path,$t)}
}
$archives=@('releases/portable/WB08-UI-20261023-software-only.zip','releases/portable/WB07-MINIMAL-20261023.zip','WB08-CM17-TXT修复包-R2-20261111.zip') + $ExtraArchives
$matches=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$summaries=[Collections.Generic.List[object]]::new()
$rejected=[Collections.Generic.List[object]]::new()
$cache=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
if($Resume){
  $prior=Get-Content -LiteralPath (Join-Path $taskRoot 'carrier-archive-map.json') -Raw|ConvertFrom-Json
  if($prior.trustedManifest.sha256 -ne $manifestSha){throw 'RESUME_MANIFEST_MISMATCH'}
  if($prior.preflight.sha256 -ne (Get-FileHash -LiteralPath $preflightPath -Algorithm SHA256).Hash.ToLowerInvariant()){throw 'RESUME_PREFLIGHT_MISMATCH'}
  foreach($a in $prior.archives){
    if($a.archiveSizeMtimeUnchanged){$now=Get-Item -LiteralPath $a.archive;if($now.Length -ne $a.archiveBytes -or $now.LastWriteTimeUtc -ne ([datetime]$a.archiveLastWriteUtc).ToUniversalTime()){throw 'RESUME_SOURCE_CHANGED'}}
    $summaries.Add($a)
  }
  foreach($r in $prior.rows){if($r.verified){if($r.bytes -ne $targets[$r.path].bytes -or $r.sha256 -ne $targets[$r.path].sha256){throw 'RESUME_ROW_MISMATCH'};$matches.Add($r.path,$r)}}
}
foreach($archiveRel in $archives){
  $path=if([IO.Path]::IsPathRooted($archiveRel)){$archiveRel}else{Join-Path $repoRoot $archiveRel}
  if(-not(Test-Path -LiteralPath $path)){$summaries.Add(@{archive=$path;status='NOT_FOUND'});continue}
  $before=Get-Item -LiteralPath $path
  $record=[ordered]@{archive=$before.FullName;archiveBytes=$before.Length;archiveLastWriteUtc=$before.LastWriteTimeUtc.ToString('o');searchPass=if($Resume){'resume-and-hash-by-size'}else{'path-and-hash'};wholeArchiveSha256Recomputed=$false;memberCount=0;missingPathsByNameAndSize=0;newlyVerified=0;alreadyVerifiedSkipped=0;shaMismatch=0;verifiedBytes=0;crcSizeShaVerified=$true}
  $pendingBySize=[Collections.Generic.Dictionary[long,object]]::new()
  foreach($t in $targets.Values){if(-not$matches.ContainsKey($t.path)){if(-not$pendingBySize.ContainsKey([long]$t.bytes)){$pendingBySize.Add([long]$t.bytes,[Collections.Generic.List[object]]::new())};$pendingBySize[[long]$t.bytes].Add($t)}}
  $zip=[IO.Compression.ZipFile]::OpenRead($before.FullName)
  try {
    $record.memberCount=$zip.Entries.Count
    $counts=[Collections.Generic.Dictionary[string,int]]::new([StringComparer]::Ordinal)
    foreach($e in $zip.Entries){if($counts.ContainsKey($e.FullName)){$counts[$e.FullName]++}else{$counts.Add($e.FullName,1)}}
    foreach($entry in $zip.Entries){
      if($entry.Name.Length -eq 0){continue}
      $suffix=$entry.FullName.Replace('\','/')
      $target=$null
      while($suffix.Length -gt 0){if($targets.ContainsKey($suffix)){$target=$targets[$suffix];break};$slash=$suffix.IndexOf('/');if($slash -lt 0){break};$suffix=$suffix.Substring($slash+1)}
      if($null -ne $target -and $entry.Length -eq $target.bytes){$record.missingPathsByNameAndSize++;if($matches.ContainsKey($target.path)){$record.alreadyVerifiedSkipped++;continue}}
      if(-not$pendingBySize.ContainsKey([long]$entry.Length)){continue}
      $candidates=@($pendingBySize[[long]$entry.Length]|Where-Object{-not$matches.ContainsKey($_.path)})
      if($candidates.Count -eq 0){continue}
      if($counts[$entry.FullName] -ne 1){$rejected.Add(@{archive=$before.FullName;member=$entry.FullName;path=$target.path;reason='DUPLICATE_MEMBER_NAME'});continue}
      $stream=$entry.Open()
      try{$digest=[CarrierArchiveHash]::Read($stream)}finally{$stream.Dispose()}
      if($digest.Bytes -ne $entry.Length -or $digest.Crc32 -ne $entry.Crc32){throw "ZIP_CRC_OR_SIZE_MISMATCH $($entry.FullName)"}
      $hit=@($candidates|Where-Object{$_.sha256 -eq $digest.Sha256})
      if($hit.Count -eq 0){$record.shaMismatch++;if($null -ne $target){$rejected.Add(@{path=$target.path;archive=$before.FullName;member=$entry.FullName;expectedSha256=$target.sha256;actualSha256=$digest.Sha256;reason='SHA_MISMATCH'})};continue}
      foreach($targetHit in $hit){
        $match=[ordered]@{path=$targetHit.path;bytes=[long]$targetHit.bytes;sha256=$targetHit.sha256;verifiedZip=$before.FullName;archiveBytes=$before.Length;member=$entry.FullName;memberCompressedBytes=$entry.CompressedLength;memberCrc32=('{0:x8}' -f $entry.Crc32);verifiedCrc32=('{0:x8}' -f $digest.Crc32);verifiedBytes=$digest.Bytes;verifiedSha256=$digest.Sha256;verified=$true;matchBy=if($targetHit.path -eq $suffix){'path-size-sha'}else{'renamed-member-size-sha'}}
        $matches.Add($targetHit.path,$match);$record.newlyVerified++;$record.verifiedBytes+=$digest.Bytes
      }
    }
  } finally {$zip.Dispose()}
  $after=Get-Item -LiteralPath $path
  if($before.Length -ne $after.Length -or $before.LastWriteTimeUtc -ne $after.LastWriteTimeUtc){throw "CARRIER_CHANGED_DURING_READ $path"}
  $record.archiveSizeMtimeUnchanged=$true
  $summaries.Add($record)
  [Console]::WriteLine(($record|ConvertTo-Json -Compress))
}
$rows=@(foreach($target in $targets.Values){if($matches.ContainsKey($target.path)){$matches[$target.path]}else{[ordered]@{path=$target.path;bytes=[long]$target.bytes;sha256=$target.sha256;verified=$false;status='NO_HASH_MATCHING_ARCHIVE_MEMBER_FOUND'}}})
$remaining=@($rows|Where-Object{-not$_.verified})
$verifiedTotal=0L;$remainingTotal=0L;foreach($r in $rows){if($r.verified){$verifiedTotal+=$r.bytes}else{$remainingTotal+=$r.bytes}}
$result=[ordered]@{schemaVersion=1;task='WB08-FINAL-CLOSEOUT-20261112';createdAt=(Get-Date).ToString('o');scope='original missing paths plus Main nonruntime mismatches or missing direct paths; metadata and selected missing member content read; existing Main large MinerU model not read; missing MarkItDown Magika ONNX and bundled tiny ONNX fixtures included in verified missing payload; no product extraction or execution';trustedManifest=@{archive=$auditZip;member=$member[0].FullName;bytes=$manifestRaw.Length;sha256=$manifestSha;entries=$manifest.entries.Count};preflight=@{path=$preflightPath;sha256=(Get-FileHash -LiteralPath $preflightPath -Algorithm SHA256).Hash.ToLowerInvariant();originalMissingCount=4224;missingCount=$targets.Count;missingBytes=($targets.Values|Measure-Object bytes -Sum).Sum};mainNonRuntimeChecks=$mainNonRuntime.ToArray();archives=$summaries.ToArray();verifiedCount=$matches.Count;verifiedBytes=$verifiedTotal;missingCount=$remaining.Count;missingBytes=$remainingTotal;missing=$remaining;rejected=$rejected.ToArray();rows=$rows;allMissingResolved=($remaining.Count -eq 0);productExecuted=$false;sourceOrRuntimeChanged=$false;archiveExtracted=$false}
$output=Join-Path $taskRoot 'carrier-archive-map.json'
$result|ConvertTo-Json -Depth 8|Set-Content -LiteralPath $output -Encoding utf8
[Console]::WriteLine((@{output=$output;verified=$matches.Count;missing=$remaining.Count;missingBytes=$result.missingBytes;rejected=$rejected.Count}|ConvertTo-Json -Compress))
