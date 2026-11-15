param([Parameter(Mandatory)][string]$ArchivePath,[Parameter(Mandatory)][string]$ArchiveSha256,[Parameter(Mandatory)][string]$ManifestSha256,[Parameter(Mandatory)][string]$ExistingInventoryPath,[Parameter(Mandatory)][string]$ExistingInventorySha256)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$target='C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01'
function Sha([byte[]]$b){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$inventoryBytes=[IO.File]::ReadAllBytes($ExistingInventoryPath)
if($ExistingInventorySha256 -cnotmatch '^[a-f0-9]{64}$' -or (Sha $inventoryBytes) -cne $ExistingInventorySha256){throw 'R13_EXISTING_INVENTORY_SHA_DIFFERS'}
$inventory=[Text.Encoding]::UTF8.GetString($inventoryBytes)|ConvertFrom-Json
if($inventory.kind -cne 'R13_PREPARATION_ONLY_EXACT_EXISTING_FILES' -or $inventory.run -cne 'full13-20261115-01' -or $inventory.files.Count -ne 35 -or $inventory.businessStarted -isnot [bool] -or $inventory.businessStarted -or $inventory.productStarted -isnot [bool] -or $inventory.productStarted){throw 'R13_EXISTING_INVENTORY_SCOPE'}
$allowed=@{}
foreach($row in $inventory.files){if($row.name -cnotmatch '^[a-z][a-z0-9.-]*\.(ps1|json|zip)$' -or $row.name.Contains('..') -or $allowed.ContainsKey($row.name) -or $row.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'R13_EXISTING_INVENTORY_LEAF'};$allowed[$row.name]=$row}
if(Test-Path -LiteralPath $target){
 $existing=@(Get-ChildItem -LiteralPath $target -Force -ErrorAction Stop)
 foreach($item in $existing){
  if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'R13_EXISTING_RUN_REPARSE'}
  if($item.Name -ceq 'dumps' -and $item.PSIsContainer){if(@(Get-ChildItem -LiteralPath $item.FullName -Force -ErrorAction Stop).Count){throw 'R13_DUMPS_MUST_BE_EMPTY'}}
  elseif($item.PSIsContainer -or !$allowed.ContainsKey($item.Name)){throw ('R13_RUN_NOT_VERIFIED_PREPARATION_ONLY '+$item.Name)}
  else{$row=$allowed[$item.Name];if($item.Length -ne $row.bytes -or (Sha ([IO.File]::ReadAllBytes($item.FullName))) -cne $row.sha256){throw ('R13_EXISTING_PREPARATION_BYTES_DIFFERS '+$item.Name)}}
 }
 foreach($name in $allowed.Keys){if(![IO.File]::Exists((Join-Path $target $name))){throw ('R13_VERIFIED_PREPARATION_FILE_MISSING '+$name)}}
 $preflightPath=Join-Path $target 'preflight-binding.json';if(![IO.File]::Exists($preflightPath)){throw 'R13_EXISTING_RUN_REQUIRES_PREFLIGHT'}
 $preflight=[IO.File]::ReadAllText($preflightPath)|ConvertFrom-Json
 if($preflight.run -cne 'full13-20261115-01' -or $preflight.round -ne 13 -or $preflight.status -cne 'PREFLIGHT_PASS_NO_PRODUCT_START' -or $preflight.install -cne 'C:\PaddleCandidate-05\CaseRedactor-Paddle' -or $preflight.outputWasAbsent -isnot [bool] -or !$preflight.outputWasAbsent){throw 'R13_PREFLIGHT_BINDING_DIFFERS'}
}
if($ArchiveSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Sha ([IO.File]::ReadAllBytes($ArchivePath))) -cne $ArchiveSha256){throw 'R13_ARCHIVE_SHA_DIFFERS'}
$products=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,Name,ExecutablePath)
if($products.Count){throw 'R13_PRODUCT_ALREADY_RUNNING'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($ArchivePath)
try{
 $entries=@($zip.Entries);$names=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 foreach($entry in $entries){if($entry.FullName -cnotmatch '^[a-z][a-z0-9-]*\.(ps1|json)$' -or !$names.Add($entry.FullName)){throw 'R13_UNSAFE_OR_DUPLICATE_ZIP_MEMBER'}}
 $manifestEntry=$zip.GetEntry('manifest.json');if(!$manifestEntry -or $entries.Count -ne 22){throw 'R13_EXPECTED_21_TOOLS_PLUS_MANIFEST'}
 $memory=New-Object IO.MemoryStream;$input=$manifestEntry.Open();try{$input.CopyTo($memory);$manifestBytes=$memory.ToArray()}finally{$input.Dispose();$memory.Dispose()}
 if($ManifestSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Sha $manifestBytes) -cne $ManifestSha256){throw 'R13_MANIFEST_SHA_DIFFERS'}
 $manifest=[Text.Encoding]::UTF8.GetString($manifestBytes)|ConvertFrom-Json
 if($manifest.kind -cne 'WB08_STEP03_TOOL_DEPENDENCIES' -or $manifest.files.Count -ne 21 -or $manifest.entrypoints.Count -ne 15){throw 'R13_MANIFEST_COUNTS'}
 foreach($row in $manifest.files){$entry=$zip.GetEntry($row.name);if(!$entry -or $entry.Length -ne $row.bytes){throw 'R13_MEMBER_SIZE_OR_MISSING'}}
 [void][IO.Directory]::CreateDirectory($target)
 $alreadyIdentical=@()
 foreach($entry in $entries){
  $destination=Join-Path $target $entry.FullName
  if([IO.File]::Exists($destination)){
   $pin=@($manifest.files|Where-Object name -ceq $entry.FullName)
   if($entry.FullName -ceq 'manifest.json' -or $pin.Count -ne 1 -or (Get-Item -LiteralPath $destination).Length -ne $pin[0].bytes -or (Sha ([IO.File]::ReadAllBytes($destination))) -cne $pin[0].sha256){throw ('R13_EXISTING_21_MEMBER_DIFFERS '+$entry.FullName)}
   $alreadyIdentical+=@($entry.FullName);continue
  }
  $stream=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);$input=$entry.Open();try{$input.CopyTo($stream);$stream.Flush($true)}finally{$input.Dispose();$stream.Dispose()}
 }
}finally{$zip.Dispose()}
$checker=Join-Path $target 'verify-dependencies.ps1';$pin=@($manifest.files|Where-Object name -ceq 'verify-dependencies.ps1')
if($pin.Count -ne 1 -or (Sha ([IO.File]::ReadAllBytes($checker))) -cne $pin[0].sha256){throw 'R13_CHECKER_SHA_DIFFERS'}
$checks=@(& ([scriptblock]::Create([IO.File]::ReadAllText($checker))) -ToolRoot $target -ManifestPath (Join-Path $target 'manifest.json'))
if($checks.Count -ne 1 -or $checks[0].status -cne 'DEPENDENCIES_PASS' -or $checks[0].filesChecked -ne 21 -or $checks[0].loadedToolScripts -ne 0){throw 'R13_REMOTE_21_DEPENDENCIES_FAILED'}
[void][IO.Directory]::CreateDirectory((Join-Path $target 'dumps'))
$report=[ordered]@{status='REMOTE_21_DEPENDENCIES_PASS';run='full13-20261115-01';toolRoot=$target;archiveSha256=$ArchiveSha256;manifestSha256=$ManifestSha256;existingInventorySha256=$ExistingInventorySha256;existingPreparationFilesVerified=$allowed.Count;alreadyIdentical21Members=$alreadyIdentical;checks=$checks;candidateProcessesBefore=$products;utc=[DateTime]::UtcNow.ToString('o');loadedBusinessScripts=0;businessStarted=$false;productStarted=$false;dumps='EMPTY_EVIDENCE_PLACEHOLDER_NO_WER_CHANGE'}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 15));$stream=[IO.File]::Open((Join-Path $target 'remote-21-dependency-check.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
$report|ConvertTo-Json -Depth 15
