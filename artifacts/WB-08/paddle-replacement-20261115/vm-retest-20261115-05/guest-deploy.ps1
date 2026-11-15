param([Parameter(Mandatory=$true)][string]$PackageSha256)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$archive='C:\Users\Public\Documents\WB08-Acceptance\PaddleOCR-offline-20261115-05.zip'
$base='C:\PaddleCandidate-05'
$install=Join-Path $base 'CaseRedactor-Paddle'
$testRoot='C:\Users\Public\Documents\PaddleProductTest-20261115-'+$PackageSha256.Substring(0,12)
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
function Save($status,$details){[ordered]@{status=$status;time=(Get-Date -Format o);machine=$env:COMPUTERNAME;user=[Security.Principal.WindowsIdentity]::GetCurrent().Name;packageSha256=$PackageSha256;install=$install;testRoot=$testRoot;details=$details}|ConvertTo-Json -Depth 10|Set-Content -LiteralPath (Join-Path $mirror 'deployment-status.json') -Encoding UTF8}
try{
 if($env:COMPUTERNAME -cne 'DESKTOP-NTBK127' -or $PackageSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'FIXED_VM_AND_SHA_REQUIRED'}
 if(Test-Path -LiteralPath $base){throw 'NEW_INSTALL_ROOT_REQUIRED'}
 if(Test-Path -LiteralPath $testRoot){throw 'NEW_TEST_ROOT_REQUIRED'}
 if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -cne $PackageSha256){throw 'ARCHIVE_SHA'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zip=[IO.Compression.ZipFile]::OpenRead($archive)
 try{
  $names=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  [long]$total=0
  foreach($entry in $zip.Entries){
   if(-not $entry.FullName.StartsWith('CaseRedactor-Paddle/',[StringComparison]::Ordinal) -or $entry.FullName.EndsWith('/')){throw 'ARCHIVE_ROOT'}
   foreach($part in $entry.FullName.Split('/')){if(-not $part -or $part -in @('.','..') -or $part -match '[\x00-\x1f\\:<>"|?*]|[. ]$' -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)'){throw 'ARCHIVE_PATH'}}
   if(-not $names.Add($entry.FullName)){throw 'ARCHIVE_DUPLICATE'}
   if((($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000){throw 'ARCHIVE_LINK'}
   $total+=$entry.Length
  }
  if($zip.Entries.Count -ne 20741 -or $total -gt 4GB){throw 'ARCHIVE_BOUNDS'}
  New-Item -ItemType Directory -Path $base,$testRoot|Out-Null
  Save 'EXTRACTING' @{entries=$zip.Entries.Count;unpackedBytes=$total}
  foreach($entry in $zip.Entries){
   $target=Join-Path $base $entry.FullName.Replace('/','\')
   $parent=[IO.Path]::GetDirectoryName($target);[IO.Directory]::CreateDirectory($parent)|Out-Null
   $entryInput=$entry.Open();$entryOutput=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
   try{$entryInput.CopyTo($entryOutput)}finally{$entryOutput.Dispose();$entryInput.Dispose()}
  }
 }finally{$zip.Dispose()}
 $manifest=Get-Content -LiteralPath (Join-Path $install '便携清单.json') -Raw -Encoding UTF8|ConvertFrom-Json
 $checked=0
 foreach($entry in $manifest.entries){
  $path=Join-Path $install $entry.path
  if((Get-Item -LiteralPath $path).Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry.sha256){throw ('PAYLOAD_SHA_'+$entry.path)}
  $checked++
 }
 [ordered]@{packageSha256=$PackageSha256;install=$install;entriesVerified=$checked;account=[Security.Principal.WindowsIdentity]::GetCurrent().Name;taskRunLevel='Limited';owner=(Get-Acl -LiteralPath $install).Owner;utc=(Get-Date -Format o)}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $testRoot 'deployment.json') -Encoding UTF8
 $env:ELECTRON_RUN_AS_NODE='1'
 $process=Start-Process -FilePath (Join-Path $install 'runtime\electron\electron.exe') -ArgumentList @((Join-Path $install 'tools\portable-start.mjs'),'--self-check') -WorkingDirectory $install -RedirectStandardOutput (Join-Path $testRoot 'self-check.stdout.log') -RedirectStandardError (Join-Path $testRoot 'self-check.stderr.log') -WindowStyle Hidden -Wait -PassThru
 if($process.ExitCode -ne 0){throw ('SELF_CHECK_EXIT_'+$process.ExitCode)}
 Save 'READY' @{entriesVerified=$checked;selfCheckExitCode=$process.ExitCode;owner=(Get-Acl -LiteralPath $install).Owner}
}catch{Save 'FAILED' @{message=$_.Exception.Message;stack=$_.ScriptStackTrace};exit 1}
