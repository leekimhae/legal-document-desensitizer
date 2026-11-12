param([string]$Plan)
$ErrorActionPreference='Stop'
$p=Get-Content -LiteralPath $Plan -Raw|ConvertFrom-Json
function Assert-Plain([string]$Path) {
  $current=[IO.Path]::GetFullPath($Path)
  while($current -and $current -ne [IO.Path]::GetPathRoot($current)) {
    if(([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw "REPARSE_REFUSED $current"}
    $current=[IO.Path]::GetDirectoryName($current)
  }
}
$archives=@{};$indices=@{};$dupes=@{}
$utf8=[Text.UTF8Encoding]::new($false)
$log=[IO.StreamWriter]::new($p.resultFile,$false,$utf8)
$buffer=[byte[]]::new(1048576)
$count=0
try {
  Assert-Plain $p.outputRoot
  foreach($r in $p.rows) {
    if(-not$archives.ContainsKey($r.archive)) {
      Assert-Plain $r.archive
      $z=[IO.Compression.ZipFile]::OpenRead($r.archive)
      $archives[$r.archive]=$z
      $index=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
      $duplicates=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
      foreach($e in $z.Entries){if($index.ContainsKey($e.FullName)){[void]$duplicates.Add($e.FullName)}else{$index.Add($e.FullName,$e)}}
      $indices[$r.archive]=$index;$dupes[$r.archive]=$duplicates
    }
    if($dupes[$r.archive].Contains($r.member)){throw 'ZIP_DUPLICATE_MEMBER'}
    if(-not$indices[$r.archive].ContainsKey($r.member)){throw "ZIP_MEMBER_MISSING $($r.member)"}
    $e=$indices[$r.archive][$r.member]
    if($e.Length -ne $r.bytes){throw "CONTENT_BYTES_MISMATCH $($r.path)"}
    if(('{0:x8}' -f [uint32]$e.Crc32) -ne $r.crc32){throw "ZIP_CRC_PIN_MISMATCH $($r.path)"}
    if($e.IsEncrypted){throw 'ZIP_ENCRYPTED_MEMBER'}
    $dest=[IO.Path]::GetFullPath([IO.Path]::Combine($p.outputRoot,$r.path.Replace('/',[IO.Path]::DirectorySeparatorChar)))
    if(-not$dest.StartsWith($p.outputRoot+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'OUTPUT_SCOPE'}
    Assert-Plain ([IO.Path]::GetDirectoryName($dest))
    $input=$e.Open();$output=$null;$sha=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
    $bytes=0L
    try {
      $output=[IO.File]::Open($dest,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
      while(($n=$input.Read($buffer,0,$buffer.Length)) -gt 0){$sha.AppendData($buffer,0,$n);$output.Write($buffer,0,$n);$bytes+=$n}
      $digest=[Convert]::ToHexString($sha.GetHashAndReset()).ToLowerInvariant()
    } finally {$input.Dispose();if($output){$output.Dispose()};$sha.Dispose()}
    if($bytes -ne $r.bytes){throw "CONTENT_BYTES_MISMATCH $($r.path)"}
    if($digest -ne $r.sha256){throw "CONTENT_SHA_MISMATCH $($r.path)"}
    $log.WriteLine((@{path=$r.path;source=$r.archive;member=$r.member;kind='zip';bytes=$bytes;sha256=$digest}|ConvertTo-Json -Compress))
    $count++
    if($count % 1000 -eq 0){Write-Output "ZIP_FILES_VERIFIED=$count"}
  }
} finally {$log.Dispose();foreach($z in $archives.Values){$z.Dispose()}}
Write-Output "ZIP_FILES_VERIFIED=$count"
