param([switch]$DefinitionsOnly, [string]$TestInstallRoot, [int]$TestFailureAfterWrite=0)
$ErrorActionPreference='Stop'
$repairPaths=@('python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/stdio_runtime.py','out/native/SidecarHost.exe','out/native/MineruHost.exe','便携清单.json')
$baseZipHash='70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'
function Assert-RepairPlain([string]$Path) {
 $full=[IO.Path]::GetFullPath($Path)
 while($full){if(Test-Path -LiteralPath $full){if((Get-Item -LiteralPath $full -Force).Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'PATH_REPARSE'}};$parent=[IO.Path]::GetDirectoryName($full);if($parent-eq$full){break};$full=$parent}
}
function Get-RepairHash([string]$Path) {
 $stream=[IO.File]::OpenRead($Path);$hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose();$stream.Dispose()}
}
function Assert-RepairFile([string]$Path,$Fingerprint) {
 Assert-RepairPlain $Path
 if(-not(Test-Path -LiteralPath $Path -PathType Leaf)){throw 'FILE_MISSING'}
 if((Get-Item -LiteralPath $Path).Length-ne$Fingerprint.bytes-or(Get-RepairHash $Path)-cne$Fingerprint.sha256){throw 'HASH_MISMATCH'}
}
function Test-RepairFile([string]$Path,$Fingerprint) {
 Assert-RepairPlain $Path
 return (Test-Path -LiteralPath $Path -PathType Leaf)-and(Get-Item -LiteralPath $Path).Length-eq$Fingerprint.bytes-and(Get-RepairHash $Path)-ceq$Fingerprint.sha256
}
function Assert-RepairFingerprint($Value) {
 if($null-eq$Value-or($Value.bytes-isnot[int]-and$Value.bytes-isnot[long])-or$Value.bytes-lt0-or$Value.bytes-gt268435456-or$Value.sha256-isnot[string]-or$Value.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'CONTRACT_INVALID'}
}
function Assert-RepairContract($Contract,[bool]$Synthetic) {
 if(($Contract.schemaVersion-isnot[int]-and$Contract.schemaVersion-isnot[long])-or$Contract.schemaVersion-ne1-or$Contract.purpose-cne'WB08InheritedQuietRepair'-or$Contract.baseZipSha256-cne$baseZipHash-or$Contract.productSourceCommit-isnot[string]-or$Contract.productSourceCommit-cnotmatch'^[a-f0-9]{40}$'-or@($Contract.entries).Count-ne6){throw 'CONTRACT_INVALID'}
 $seen=@{}
 foreach($entry in $Contract.entries){
  if($entry.path-isnot[string]-or$repairPaths-cnotcontains$entry.path-or$seen.ContainsKey($entry.path)){throw 'CONTRACT_INVALID'};$seen[$entry.path]=$true
  Assert-RepairFingerprint $entry.next
  if($entry.path-ceq$repairPaths[2]){if($null-ne$entry.old){throw 'CONTRACT_INVALID'}}else{Assert-RepairFingerprint $entry.old}
 }
 if(-not$Synthetic){
  $base=@{}
  $base[$repairPaths[0]]=@{bytes=136825;sha256='5991da79906cbd97c7f4be525405bc09f073c5d6d1bf8977ea080e508c6681b9'}
  $base[$repairPaths[1]]=@{bytes=12621;sha256='411f5bccbbe71acc6beb42c0e48bf95d26682021665bde4be0c7c089d6e1dc70'}
  $base[$repairPaths[3]]=@{bytes=76800;sha256='d9d1bc44a518744cb2bd8dd9b296dbf9e6b425b6a88f59032543a6f332d61d93'}
  $base[$repairPaths[4]]=@{bytes=65536;sha256='be39a11179f44b7ace9d2e4371ee108ad958fccc41d8c43a5fe43d2be7272f25'}
  $base[$repairPaths[5]]=@{bytes=7230570;sha256='5dcf14701305fddc4af6f3ab4ca2686c90274043ae85c1b5eeebdb1ca9bb12b5'}
  foreach($entry in $Contract.entries){if($null-ne$entry.old-and($entry.old.bytes-ne$base[$entry.path].bytes-or$entry.old.sha256-cne$base[$entry.path].sha256)){throw 'BASE_IDENTITY'}}
 }
}
function Get-RepairCurrentProfile {
 $identity=$null;$base=$null;$key=$null
 try{
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
  $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
  $key=$base.OpenSubKey(('SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\'+$identity.User.Value),$false)
  if($null-eq$key){throw 'ACCOUNT_SCOPE_MISMATCH'}
  $profile=$key.GetValue('ProfileImagePath',$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if($profile-isnot[string]){throw 'ACCOUNT_SCOPE_MISMATCH'}
  $profile=[Environment]::ExpandEnvironmentVariables($profile)
  if($profile-notmatch'^[A-Za-z]:\\'){throw 'ACCOUNT_SCOPE_MISMATCH'}
  return [IO.Path]::GetFullPath($profile).TrimEnd('\')
 }catch{throw 'ACCOUNT_SCOPE_MISMATCH'}finally{if($key){$key.Dispose()};if($base){$base.Dispose()};if($identity){$identity.Dispose()}}
}
function Assert-RepairAccount([string]$Helper,[string]$Target,[bool]$Synthetic) {
 $current=Get-RepairCurrentProfile;$expected=if($Synthetic){$current}else{'C:\Users\T'}
 $local=Join-Path $expected 'AppData\Local';$systemLocal=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
 foreach($path in @($env:LOCALAPPDATA,$systemLocal)){if($path-notmatch'^[A-Za-z]:\\'-or-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($path).TrimEnd('\'),$local)){throw 'ACCOUNT_SCOPE_MISMATCH'}}
 if(-not[StringComparer]::OrdinalIgnoreCase.Equals($current,$expected)-or-not$Target.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'ACCOUNT_SCOPE_MISMATCH'}
 if($Synthetic-and-not$Helper.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'ACCOUNT_SCOPE_MISMATCH'}
 Assert-RepairPlain $expected;Assert-RepairPlain $local
}
function Assert-RepairRoot([string]$Root) {
 Assert-RepairPlain $Root
 if(-not(Test-Path -LiteralPath $Root -PathType Container)-or-not[StringComparer]::OrdinalIgnoreCase.Equals((Resolve-Path -LiteralPath $Root).Path,$Root)){throw 'TARGET_SCOPE'}
}
function Assert-RepairProcesses([string]$Target) {
 $processes=@(Get-CimInstance Win32_Process -Filter "Name='electron.exe' OR Name='python.exe' OR Name='SidecarHost.exe' OR Name='MineruHost.exe' OR Name='PathBroker.exe' OR Name='SecretPrompt.exe'")
 foreach($process in $processes){
  if([string]::IsNullOrWhiteSpace($process.ExecutablePath)-or$process.ExecutablePath-notmatch'^[A-Za-z]:\\'){throw 'PROCESS_UNVERIFIED'}
  try{$full=[IO.Path]::GetFullPath($process.ExecutablePath)}catch{throw 'PROCESS_UNVERIFIED'}
  if($full.StartsWith($Target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'PROCESS_LIVE'}
 }
}
function Copy-RepairFile([string]$Source,[string]$Destination,$Fingerprint) {
 Assert-RepairFile $Source $Fingerprint;Assert-RepairPlain $Destination
 if(Test-Path -LiteralPath $Destination){throw 'STAGING_EXISTS'}
 $null=[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
 Assert-RepairPlain $Destination;[IO.File]::Copy($Source,$Destination,$false);Assert-RepairFile $Destination $Fingerprint
}
function Assert-RepairOriginal([string]$Root,$Entries) {
 Assert-RepairRoot $Root
 foreach($entry in $Entries){$path=Join-Path $Root $entry.path;if($null-eq$entry.old){Assert-RepairPlain $path;if(Test-Path -LiteralPath $path){throw 'NEW_MODULE_EXISTS'}}else{Assert-RepairFile $path $entry.old}}
}
function Restore-RepairWrites([string]$Root,[string]$Backup,$Entries,$Written,$Report) {
 Assert-RepairRoot $Root;Assert-RepairProcesses $Root;Assert-RepairPlain $Backup
 for($i=$Written.Count-1;$i-ge0;$i--){
  $path=$Written[$i];$entry=@($Entries|Where-Object path -ceq $path)[0];$target=Join-Path $Root $path
  Assert-RepairRoot $Root
  if($null-eq$entry.old){
   if(Test-Path -LiteralPath $target){Assert-RepairFile $target $entry.next;[IO.File]::Delete($target);$Report.counts.rolledBack++}
  }elseif(-not(Test-RepairFile $target $entry.old)){
   Assert-RepairFile $target $entry.next
   $restore=Join-Path $Backup ('rollback\'+$path);Copy-RepairFile (Join-Path $Backup ('old\'+$path)) $restore $entry.old
   Assert-RepairPlain $target;[IO.File]::Replace($restore,$target,[NullString]::Value);Assert-RepairFile $target $entry.old;$Report.counts.rolledBack++
  }
 }
 Assert-RepairOriginal $Root $Entries
}
if($DefinitionsOnly){return}

$helperDirectory=if($env:WB08_REPAIR_DIR){$env:WB08_REPAIR_DIR}else{$PSScriptRoot}
$helper=[IO.Path]::GetFullPath($helperDirectory).TrimEnd('\')
$synthetic=[bool]$TestInstallRoot;$runId=[Guid]::NewGuid().ToString('N')
$target='C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版'
$report=[ordered]@{schemaVersion=1;purpose='WB08InheritedQuietRepair';runId=$runId;localSynthetic=$synthetic;stage='PREFLIGHT';code=$null;applied=$false;accountScopeVerified=$false;contractSha256=$null;productSourceCommit=$null;baseZipSha256=$baseZipHash;counts=[ordered]@{backedUp=0;staged=0;written=0;verified=0;rolledBack=0};rollbackAttempted=$false;rollbackComplete=$null;rollbackCode=$null;backupRetained=$false;hashes=@();functionalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$written=New-Object 'Collections.Generic.List[string]';$backup=$null;$contract=$null;$mutex=$null;$locked=$false;$exitCode=1
try{
 Assert-RepairRoot $helper
 if($synthetic){
  if($TestInstallRoot-notmatch'^[A-Za-z]:\\'){throw 'TEST_SCOPE'};$target=[IO.Path]::GetFullPath($TestInstallRoot).TrimEnd('\')
  if(-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($target),$helper)-or[IO.Path]::GetFileName($target)-cnotmatch'^owned-target-[a-f0-9]{32}$'){throw 'TEST_SCOPE'}
 }elseif($TestFailureAfterWrite-ne0){throw 'TEST_SCOPE'}
 if($TestFailureAfterWrite-lt0-or$TestFailureAfterWrite-gt6){throw 'TEST_SCOPE'}
 Assert-RepairAccount $helper $target $synthetic;$report.accountScopeVerified=$true;Assert-RepairRoot $target
 $contractPath=Join-Path $helper 'repair-contract.json';Assert-RepairPlain $contractPath
 if(-not(Test-Path -LiteralPath $contractPath -PathType Leaf)-or(Get-Item -LiteralPath $contractPath).Length-gt65536){throw 'CONTRACT_INVALID'}
 try{$contract=Get-Content -LiteralPath $contractPath -Raw -Encoding UTF8|ConvertFrom-Json}catch{throw 'CONTRACT_INVALID'}
 Assert-RepairContract $contract $synthetic;$report.contractSha256=Get-RepairHash $contractPath;$report.productSourceCommit=$contract.productSourceCommit
 $keyHash=[Security.Cryptography.SHA256]::Create();try{$key=[BitConverter]::ToString($keyHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($target.ToLowerInvariant()))).Replace('-','')}finally{$keyHash.Dispose()}
 $mutex=[Threading.Mutex]::new($false,('Local\WB08InheritedQuietRepair-'+$key));try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true};if(-not$locked){throw 'REPAIR_BUSY'}
 Assert-RepairProcesses $target;Assert-RepairOriginal $target $contract.entries
 foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next}
 $report.stage='BACKUP';$backup=Join-Path $target ('.wb08-repair-backup-'+$runId);Assert-RepairPlain $backup
 if(Test-Path -LiteralPath $backup){throw 'STAGING_EXISTS'};$null=New-Item -ItemType Directory -Path $backup;$report.backupRetained=$true
 [IO.File]::WriteAllText((Join-Path $backup 'intent.json'),($report|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
 foreach($entry in $contract.entries){if($null-ne$entry.old){Assert-RepairRoot $target;Copy-RepairFile (Join-Path $target $entry.path) (Join-Path $backup ('old\'+$entry.path)) $entry.old;$report.counts.backedUp++}}
 $report.stage='STAGING'
 foreach($entry in $contract.entries){Copy-RepairFile (Join-Path $helper ('payload\'+$entry.path)) (Join-Path $backup ('staging\'+$entry.path)) $entry.next;$report.counts.staged++}
 if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
 Assert-RepairProcesses $target;Assert-RepairOriginal $target $contract.entries
 $report.stage='APPLY'
 foreach($path in $repairPaths){
  Assert-RepairRoot $target;Assert-RepairProcesses $target
  $entry=@($contract.entries|Where-Object path -ceq $path)[0];$destination=Join-Path $target $path;$staged=Join-Path $backup ('staging\'+$path)
  Assert-RepairFile $staged $entry.next
  if($null-eq$entry.old){Assert-RepairPlain $destination;if(Test-Path -LiteralPath $destination){throw 'NEW_MODULE_EXISTS'};[IO.File]::Move($staged,$destination)}else{Assert-RepairFile $destination $entry.old;[IO.File]::Replace($staged,$destination,[NullString]::Value)}
  $written.Add($path);$report.counts.written++;Assert-RepairFile $destination $entry.next
  if($TestFailureAfterWrite-ne0-and$report.counts.written-eq$TestFailureAfterWrite){throw 'TEST_FAILURE'}
 }
 $report.stage='VERIFY';Assert-RepairRoot $target;Assert-RepairProcesses $target
 if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
 foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next;Assert-RepairFile (Join-Path $target $entry.path) $entry.next;$report.counts.verified++;$report.hashes+=@{path=$entry.path;sha256=$entry.next.sha256}}
 Assert-RepairRoot $target;$report.applied=$true;$report.stage='DONE';$report.code='APPLIED';$exitCode=0
}catch{
 $known=@('PATH_REPARSE','FILE_MISSING','HASH_MISMATCH','CONTRACT_INVALID','BASE_IDENTITY','ACCOUNT_SCOPE_MISMATCH','TARGET_SCOPE','TEST_SCOPE','PROCESS_UNVERIFIED','PROCESS_LIVE','STAGING_EXISTS','NEW_MODULE_EXISTS','REPAIR_BUSY','SOURCE_CHANGED','TEST_FAILURE')
 $report.code=if($known-ccontains$_.Exception.Message){$_.Exception.Message}else{'FILE_OPERATION_FAILED'}
 if($written.Count){$report.rollbackAttempted=$true;try{Restore-RepairWrites $target $backup $contract.entries $written $report;$report.rollbackComplete=$true}catch{$report.rollbackComplete=$false;$report.rollbackCode='ROLLBACK_UNVERIFIED'}}
}finally{if($mutex){if($locked){try{$mutex.ReleaseMutex()}catch{}};$mutex.Dispose()}}
try{
 Assert-RepairRoot $helper;$reportFile=Join-Path $helper ('WB08-repair-'+$runId+'.json');Assert-RepairPlain $reportFile
 [IO.File]::WriteAllText($reportFile,($report|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
 if($backup){Assert-RepairPlain $backup;[IO.File]::WriteAllText((Join-Path $backup 'result.json'),($report|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))}
 Write-Output ('候选修复结果：'+$report.code+'；报告：'+[IO.Path]::GetFileName($reportFile))
}catch{Write-Output '候选修复结果保存失败，请保留工具和备份目录。';exit 2}
exit $exitCode
