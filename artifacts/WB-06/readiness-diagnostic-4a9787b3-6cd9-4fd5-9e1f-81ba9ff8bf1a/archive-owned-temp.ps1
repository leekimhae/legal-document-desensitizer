$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath '.').Path
$evidence = Join-Path $repo 'artifacts/WB-06/readiness-diagnostic-4a9787b3-6cd9-4fd5-9e1f-81ba9ff8bf1a'
$receipt = Get-Content -LiteralPath (Join-Path $evidence 'diagnostic.isolated.json') -Raw | ConvertFrom-Json
$target = [IO.Path]::GetFullPath('C:\Users\29628\AppData\Local\Temp\wb05-final-temp-xEU65g')
$tempParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
if ($target -cne [IO.Path]::GetFullPath($receipt.tempRoot)) { throw 'owned receipt target mismatch' }
if ([IO.Path]::GetDirectoryName($target) -ine $tempParent) { throw 'owned target escapes Temp parent' }
$cache = [IO.Path]::GetFullPath($receipt.managedCacheRoot)
if ($cache -ine (Join-Path $target 'library-cache-3axFEp')) { throw 'owned cache mismatch' }
function Assert-NoNative {
  $native = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(SidecarHost|MineruHost|MarkItDownHost|PathBroker|AppContainerHarness|SecretPrompt)\.exe$' -or ($_.Name -eq 'python.exe' -and $_.CommandLine -match '2026案件脱敏软件|wb05-final-temp-') })
  if ($native.Count -ne 0) { throw 'native processes still present' }
}
Assert-NoNative
if (((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'root is reparse point' }
$top = @(Get-ChildItem -LiteralPath $target -Force)
if ($top.Count -ne 1 -or $top[0].FullName -ine $cache -or -not $top[0].PSIsContainer) { throw 'diagnostic root contains non-cache material requiring recovery' }
$queue = [Collections.Generic.Queue[string]]::new()
$queue.Enqueue($target)
$files = [Collections.Generic.List[object]]::new()
$entryCount = 0
while ($queue.Count -gt 0) {
  $directory = $queue.Dequeue()
  foreach ($entry in Get-ChildItem -LiteralPath $directory -Force) {
    $entryCount++
    if (($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'reparse point in owned tree' }
    $absolute = [IO.Path]::GetFullPath($entry.FullName)
    if (-not $absolute.StartsWith($target + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'entry escapes owned tree' }
    if ($entry.PSIsContainer) { $queue.Enqueue($absolute) }
    else {
      if ($entry.Name -match '\.sidecar\.json$|\.lease$') { throw 'unrecovered native journal or lease' }
      $files.Add([pscustomobject]@{path=$absolute.Substring($target.Length+1).Replace('\','/');bytes=$entry.Length;sha256=(Get-FileHash -LiteralPath $absolute -Algorithm SHA256).Hash.ToLowerInvariant()})
    }
  }
}
$manifest = @($files | Sort-Object path)
$zipPath = Join-Path $evidence 'diagnostic-owned-temp.zip'
if (Test-Path -LiteralPath $zipPath) { throw 'archive already exists; preserve existing evidence' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($target, $zipPath, [IO.Compression.CompressionLevel]::Optimal, $false)
$zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $zipFiles = @($zip.Entries | Where-Object { -not $_.FullName.EndsWith('/') })
  if ($zipFiles.Count -ne $manifest.Count) { throw 'archive file count mismatch' }
  foreach ($row in $manifest) {
    $item = $zip.GetEntry($row.path)
    if ($null -eq $item -or $item.Length -ne $row.bytes) { throw 'archive entry mismatch' }
    $stream = $item.Open()
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $digest = [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-','').ToLowerInvariant() }
    finally { $stream.Dispose(); $hasher.Dispose() }
    if ($digest -cne $row.sha256) { throw 'archive entry digest mismatch' }
  }
} finally { $zip.Dispose() }
$archiveHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $evidence 'diagnostic-owned-temp-manifest.json') -Encoding utf8
@{at=[DateTime]::UtcNow.ToString('o');root=$target;entries=$entryCount;files=$manifest.Count;bytes=($manifest | Measure-Object bytes -Sum).Sum;archiveSha256=$archiveHash;archiveBytes=(Get-Item -LiteralPath $zipPath).Length;archiveEntriesVerified=$true;reparseCount=0;journalsCount=0;nativeCount=0} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidence 'diagnostic-owned-temp-archive.json') -Encoding utf8
Assert-NoNative
if ((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $archiveHash) { throw 'archive changed before cleanup' }
if ([IO.Path]::GetFullPath($target) -cne [IO.Path]::GetFullPath($receipt.tempRoot) -or [IO.Path]::GetDirectoryName($target) -ine $tempParent) { throw 'final target containment mismatch' }
Remove-Item -LiteralPath $target -Recurse -Force
if ((Test-Path -LiteralPath $target) -or (Test-Path -LiteralPath $cache)) { throw 'owned tree still present' }
@{at=[DateTime]::UtcNow.ToString('o');resolvedTarget=$target;archiveSha256=$archiveHash;removed=$true;managedCacheRemoved=$true;entriesRemoved=$entryCount;scope='only own diagnostic Temp after journal/native/reparse=0; raw failure receipt unchanged'} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidence 'diagnostic-owned-temp-cleanup.json') -Encoding utf8
Write-Output ('owned diagnostic archive verified; files=' + $manifest.Count + '; cleanup=true')
