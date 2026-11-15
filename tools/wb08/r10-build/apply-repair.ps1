param(
 [Parameter(Mandatory=$true)][string]$Install,
 [Parameter(Mandatory=$true)][string]$Package,
 [Parameter(Mandatory=$true)][string]$ExpectedPackageSha256,
 [Parameter(Mandatory=$true)][string]$EvidenceDir
)
$ErrorActionPreference='Stop'
function FileHash([string]$Path){$stream=[IO.File]::OpenRead($Path);$algorithm=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$algorithm.Dispose();$stream.Dispose()}}
function Require($Condition,[string]$Message){if(!$Condition){throw $Message}}
function ReadZipBytes($Entry){$stream=$Entry.Open();$memory=New-Object IO.MemoryStream;try{$stream.CopyTo($memory);return ,$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}}
function WriteJson([string]$Path,$Data){[IO.File]::WriteAllText($Path,($Data|ConvertTo-Json -Depth 40),[Text.UTF8Encoding]::new($false))}
$Install=[IO.Path]::GetFullPath($Install).TrimEnd('\')
$Package=[IO.Path]::GetFullPath($Package)
$EvidenceDir=[IO.Path]::GetFullPath($EvidenceDir).TrimEnd('\')
$parentName='WB08-R4'+[char]0x7b2c+'10'+[char]0x6b21+'-20261115'
Require ((Split-Path (Split-Path $Install -Parent) -Leaf) -ceq $parentName) 'ONLY_NEW_R10_INSTALL_ALLOWED'
Require ([IO.Directory]::Exists($Install)) 'INSTALL_MISSING'
Require (![IO.Directory]::Exists($EvidenceDir)) 'EVIDENCE_DIRECTORY_ALREADY_EXISTS'
Require (!$EvidenceDir.Equals($Install,[StringComparison]::OrdinalIgnoreCase) -and !$EvidenceDir.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)) 'EVIDENCE_MUST_BE_OUTSIDE_INSTALL'
Require ((FileHash $Package) -ceq $ExpectedPackageSha256) 'PACKAGE_SHA256_MISMATCH'
$manifestName=[string][char]0x4fbf+[char]0x643a+[char]0x6e05+[char]0x5355+'.json'
$manifestPath=Join-Path $Install $manifestName
$baseSha='93fe50d480b0d62ba7fc3592b21d32032e513182b6c4bf41c45365e4a7493ffa'
Require ((FileHash $manifestPath) -ceq $baseSha) 'DEPLOYED_BASE_MANIFEST_CHANGED'
$active=@(Get-Process -ErrorAction SilentlyContinue|Where-Object {try{$_.Path -and $_.Path.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)}catch{$false}})
Require ($active.Count -eq 0) 'NEW_INSTALL_HAS_RUNNING_PROCESS'
$base=[IO.File]::ReadAllText($manifestPath,[Text.Encoding]::UTF8)|ConvertFrom-Json
$baseByPath=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
foreach($item in $base.entries){Require (!$baseByPath.ContainsKey([string]$item.path)) 'DUPLICATE_BASE_MANIFEST_ENTRY';$baseByPath.Add([string]$item.path,$item)}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($Package)
try{
 $names=@($zip.Entries|ForEach-Object {$_.FullName})
 Require (@($names|Select-Object -Unique).Count -eq $names.Count) 'DUPLICATE_ZIP_MEMBERS'
 $patch=[Text.Encoding]::UTF8.GetString((ReadZipBytes ($zip.GetEntry('patch-manifest.json'))))|ConvertFrom-Json
 Require ($patch.scope -ceq 'WB08-R4-10-overlap-diagnostic' -and $patch.baseManifestSha256 -ceq $baseSha) 'PATCH_SCOPE_OR_BASE'
 Require ($patch.sourcePinsChecked -eq 70) 'EXPECTED_70_SOURCE_PINS'
 $expectedNames=@('patch-manifest.json',('payload/'+$manifestName))+@($patch.files|ForEach-Object {'payload/'+$_.path})
 Require ($names.Count -eq $expectedNames.Count -and @($names|Where-Object {$_ -cnotin $expectedNames}).Count -eq 0) 'UNEXPECTED_ZIP_MEMBERS'
 $newManifestBytes=ReadZipBytes ($zip.GetEntry('payload/'+$manifestName))
 $shaTool=[Security.Cryptography.SHA256]::Create()
 try{$newManifestSha=([BitConverter]::ToString($shaTool.ComputeHash($newManifestBytes))).Replace('-','').ToLowerInvariant()}finally{$shaTool.Dispose()}
 Require ($newManifestSha -ceq $patch.portableManifest.sha256 -and $newManifestBytes.Length -eq $patch.portableManifest.bytes) 'NEW_MANIFEST_IDENTITY'
 $next=[Text.Encoding]::UTF8.GetString($newManifestBytes)|ConvertFrom-Json
 Require ($next.declaredEntries -eq $next.entries.Count+1) 'NEW_MANIFEST_ENTRY_TOTAL'
 Require ($next.declaredBytes -eq ([long](($next.entries|Measure-Object bytes -Sum).Sum)+$newManifestBytes.Length)) 'NEW_MANIFEST_BYTE_TOTAL'
 $nextByPath=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
 foreach($item in $next.entries){Require (!$nextByPath.ContainsKey([string]$item.path)) 'DUPLICATE_NEW_MANIFEST_ENTRY';$nextByPath.Add([string]$item.path,$item)}
 $patchByPath=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
 foreach($item in $patch.files){Require (!$patchByPath.ContainsKey([string]$item.path)) 'DUPLICATE_PATCH_PATH';$patchByPath.Add([string]$item.path,$item)}
 $prepared=@();$index=0
 foreach($file in $patch.files){
  Require ($file.path -cmatch '^(out/main/index\.js|out/renderer/index\.html|out/renderer/assets/[A-Za-z0-9_-]+\.(js|css))$' -and !$file.path.Contains('..') -and !$file.path.Contains('\') -and !$file.path.Contains(':')) 'ONLY_MAIN_RENDERER_PAYLOAD_ALLOWED'
  $target=Join-Path $Install $file.path
  if($null -ne $file.previous){Require ([IO.File]::Exists($target) -and (FileHash $target) -ceq $file.previous.sha256 -and (Get-Item -LiteralPath $target).Length -eq $file.previous.bytes) ('OLD_FILE_CHANGED '+$file.path)}else{Require (![IO.File]::Exists($target)) ('NEW_FILE_ALREADY_EXISTS '+$file.path)}
  Require ($nextByPath.ContainsKey([string]$file.path)) ('NEW_MANIFEST_PAYLOAD_MISSING '+$file.path)
  $nextEntry=$nextByPath[[string]$file.path]
  Require ($nextEntry.sha256 -ceq $file.sha256 -and $nextEntry.bytes -eq $file.bytes) ('NEW_MANIFEST_PAYLOAD_MISMATCH '+$file.path)
 }
 # Validate every old source pin against this target before any file write.
 foreach($group in $patch.newSourcePins){foreach($pin in $group.pins){
  Require ($baseByPath.ContainsKey([string]$pin.path)) ('BASE_SOURCE_PIN_MISSING '+$pin.path)
  Require ($pin.sha256 -ceq $baseByPath[[string]$pin.path].sha256 -and $nextByPath[[string]$pin.path].sha256 -ceq $pin.sha256) ('SOURCE_PINS_MUST_REMAIN_R9 '+$pin.path)
  Require ((FileHash (Join-Path $Install $pin.path)) -ceq $baseByPath[[string]$pin.path].sha256) ('BASE_SOURCE_PIN_CHANGED '+$pin.path)
 }}
 $nativeEntries=@($base.entries|Where-Object {$_.path.StartsWith('out/native/',[StringComparison]::Ordinal)})
 Require (@($patch.preservedNative).Count -eq $nativeEntries.Count) 'PRESERVED_NATIVE_COUNT'
 foreach($entry in $nativeEntries){
  Require ((FileHash (Join-Path $Install $entry.path)) -ceq $entry.sha256) ('PRESERVED_NATIVE_CHANGED '+$entry.path)
  Require (@($patch.preservedNative|Where-Object {$_.path -ceq $entry.path -and $_.sha256 -ceq $entry.sha256 -and $_.bytes -eq $entry.bytes}).Count -eq 1) ('PRESERVED_NATIVE_METADATA '+$entry.path)
 }
 Require ((FileHash (Join-Path $Install 'out/preload/index.js')) -ceq $patch.preservedPreload.sha256 -and $patch.preservedPreload.sha256 -ceq $baseByPath['out/preload/index.js'].sha256) 'PRELOAD_CHANGED'
 foreach($oldEntry in $base.entries){
  Require ($nextByPath.ContainsKey([string]$oldEntry.path)) ('OLD_ENTRY_REMOVED '+$oldEntry.path)
  $newEntry=$nextByPath[[string]$oldEntry.path]
  if(!$patchByPath.ContainsKey([string]$oldEntry.path)){Require ($newEntry.sha256 -ceq $oldEntry.sha256 -and $newEntry.bytes -eq $oldEntry.bytes -and $newEntry.role -ceq $oldEntry.role) ('UNRELATED_MANIFEST_ENTRY_CHANGED '+$oldEntry.path)}
 }
 foreach($entry in $next.entries){if(!$baseByPath.ContainsKey([string]$entry.path)){Require ($patchByPath.ContainsKey([string]$entry.path)) ('UNRELATED_NEW_ENTRY '+$entry.path)}}
 [void][IO.Directory]::CreateDirectory($EvidenceDir)
 [IO.File]::Copy($manifestPath,(Join-Path $EvidenceDir 'base-manifest.json'),$false)
 foreach($file in $patch.files){
  $entry=$zip.GetEntry('payload/'+$file.path);Require ($null -ne $entry -and $entry.Length -eq $file.bytes) 'PAYLOAD_ZIP_LENGTH'
  $stage=Join-Path $EvidenceDir ('payload-'+$index+'.new');[IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$stage,$false)
  Require ((FileHash $stage) -ceq $file.sha256) ('PAYLOAD_SHA256 '+$file.path)
  $target=Join-Path $Install $file.path
  if([IO.File]::Exists($target)){[IO.File]::Copy($target,(Join-Path $EvidenceDir ('payload-'+$index+'.old')),$false)}
  $prepared+=@([pscustomobject]@{file=$file;stage=$stage;target=$target});$index++
 }
 [IO.File]::WriteAllBytes((Join-Path $EvidenceDir 'new-manifest.json'),$newManifestBytes)
 WriteJson (Join-Path $EvidenceDir 'prepared.json') ([ordered]@{install=$Install;packageSha256=$ExpectedPackageSha256;baseManifestSha256=$baseSha;newManifestSha256=$newManifestSha;files=$patch.files})
 # All identities and every member were checked before the first target write.
 foreach($item in $prepared){[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($item.target));[IO.File]::Copy($item.stage,$item.target,$true)}
 [IO.File]::WriteAllBytes($manifestPath,$newManifestBytes)
 $receipts=@(foreach($file in $patch.files){$target=Join-Path $Install $file.path;$actual=FileHash $target;Require ($actual -ceq $file.sha256) ('POST_COPY_SHA '+$file.path);[ordered]@{path=$file.path;bytes=(Get-Item -LiteralPath $target).Length;sha256=$actual}})
 $checked=0;foreach($group in $patch.newSourcePins){foreach($pin in $group.pins){Require ((FileHash (Join-Path $Install $pin.path)) -ceq $pin.sha256) ('NEW_SOURCE_PIN_MISMATCH '+$pin.path);$checked++}}
 Require ($checked -eq 70) 'POST_COPY_SOURCE_PIN_COUNT'
 foreach($entry in $nativeEntries){Require ((FileHash (Join-Path $Install $entry.path)) -ceq $entry.sha256) ('PRESERVED_NATIVE_CHANGED '+$entry.path)}
 Require ((FileHash (Join-Path $Install 'out/preload/index.js')) -ceq $patch.preservedPreload.sha256) 'PRELOAD_CHANGED'
 Require ((FileHash $manifestPath) -ceq $newManifestSha) 'FINAL_MANIFEST_SHA'
 $receipt=[ordered]@{state='APPLIED_AND_STATICALLY_VERIFIED';install=$Install;packageSha256=$ExpectedPackageSha256;manifestSha256=$newManifestSha;files=$receipts;sourcePinsChecked=$checked;preloadSha256=$patch.preservedPreload.sha256;declaredEntries=$next.declaredEntries;declaredBytes=$next.declaredBytes;businessStarted=$false;previousInstallTouched=$false}
 WriteJson (Join-Path $EvidenceDir 'applied.json') $receipt
 $receipt|ConvertTo-Json -Depth 30
}finally{$zip.Dispose()}
