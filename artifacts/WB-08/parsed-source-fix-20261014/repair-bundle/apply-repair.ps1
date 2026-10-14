param([switch]$DefinitionsOnly, [string]$TestInstallRoot, [int]$TestFailureAfterWrite=0)
$ErrorActionPreference='Stop'
$repairPaths=@('out/main/index.js','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-BlMgRvh2.js','out/main/chunks/window-Bsmbn-rA.js','便携清单.json')
$prerequisitePaths=@('python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/stdio_runtime.py','out/native/SidecarHost.exe','out/native/MineruHost.exe')
$baseZipHash='70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'
$verificationScope='five-main-files-after-inherited-quiet-e51'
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
function Assert-RepairShape($Value,[string[]]$Names) {
 if($null-eq$Value-or$Value-isnot[pscustomobject]){throw 'CONTRACT_INVALID'}
 $actual=@($Value.PSObject.Properties|ForEach-Object{$_.Name})
 if($actual.Count-ne$Names.Count){throw 'CONTRACT_INVALID'}
 foreach($name in $actual){if($Names-cnotcontains$name){throw 'CONTRACT_INVALID'}}
}
function Assert-RepairFingerprint($Value) {
 Assert-RepairShape $Value @('bytes','sha256')
 if(($Value.bytes-isnot[int]-and$Value.bytes-isnot[long])-or$Value.bytes-lt0-or$Value.bytes-gt33554432-or$Value.sha256-isnot[string]-or$Value.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'CONTRACT_INVALID'}
}
function Get-RepairBase {
 return @{
  'out/main/index.js'=@{bytes=1958;sha256='b4b40b325563296982a2394636c776cd652e8fe0950b38a23fa51fd48ee478e7'}
  'out/main/chunks/acceptance-material-DlOrjlWm.js'=@{bytes=1675;sha256='7571c1ae91dbe8dd4d73e05a4b8e2482d0805b6678d2806be22a561c0719fc03'}
  'out/main/chunks/acceptance-ocr-BlMgRvh2.js'=@{bytes=5165;sha256='b7cfb8117ed3fc58f519ed10c38ba2335b55d0392083486c940288decf0391ac'}
  'out/main/chunks/window-Bsmbn-rA.js'=@{bytes=1291576;sha256='70eac71e69ca2ced36b58e56fa16aa9e8d1ee3e021e13d48f1d0b68cabf8874f'}
  '便携清单.json'=@{bytes=7230776;sha256='99b1b9a865b9ac2ebf4ae3f72f8b6667c6edf18fe7859f3eec38cbf7e058c7ad'}
 }
}
function Get-RepairPrerequisiteBase {
 return @{
  'python-core/desensitizer_core/sidecar_worker.py'=@{bytes=136453;sha256='f661210d16604856f5870a41b7dd209cc15c8e703d6cdd6d2ed5f55c84823acc'}
  'python-core/desensitizer_core/mineru_worker.py'=@{bytes=12203;sha256='a1948c957fd8da9114dabffffd3e8172b7e61dca87ce74ce9cc96318b18a129e'}
  'python-core/desensitizer_core/stdio_runtime.py'=@{bytes=2556;sha256='bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072'}
  'out/native/SidecarHost.exe'=@{bytes=77824;sha256='e52aa109d4d7d0f9994bf3a032df2c757c6d1ec6173bff8a56ae1a4ae678d406'}
  'out/native/MineruHost.exe'=@{bytes=66560;sha256='8685c37ae3c9cf343d92b8a91a13c4bd136eaaf6c4c865c40eaa6e4658f2b8ea'}
 }
}
function Assert-RepairContract($Contract,[bool]$Synthetic) {
 Assert-RepairShape $Contract @('schemaVersion','purpose','verificationScope','baseZipSha256','productSourceCommit','entries','prerequisites','functionalAcceptance','distributionAllowed','productionReady')
 if(($Contract.schemaVersion-isnot[int]-and$Contract.schemaVersion-isnot[long])-or$Contract.schemaVersion-ne1-or$Contract.purpose-cne'WB08ParsedSourceRepair'-or$Contract.verificationScope-cne$verificationScope-or$Contract.baseZipSha256-cne$baseZipHash-or$Contract.productSourceCommit-isnot[string]-or$Contract.productSourceCommit-cnotmatch'^[a-f0-9]{40}$'-or$Contract.entries-isnot[array]-or$Contract.prerequisites-isnot[array]-or$Contract.entries.Count-ne5-or$Contract.prerequisites.Count-ne5){throw 'CONTRACT_INVALID'}
 foreach($name in @('functionalAcceptance','distributionAllowed','productionReady')){if($Contract.$name-isnot[bool]-or$Contract.$name){throw 'CONTRACT_INVALID'}}
 $seen=@{}
 foreach($entry in $Contract.entries){
  Assert-RepairShape $entry @('path','old','next')
  if($entry.path-isnot[string]-or$repairPaths-cnotcontains$entry.path-or$seen.ContainsKey($entry.path)){throw 'CONTRACT_INVALID'};$seen[$entry.path]=$true
  Assert-RepairFingerprint $entry.next;Assert-RepairFingerprint $entry.old
 }
 $seen=@{}
 foreach($entry in $Contract.prerequisites){
  Assert-RepairShape $entry @('path','bytes','sha256')
  if($entry.path-isnot[string]-or$prerequisitePaths-cnotcontains$entry.path-or$seen.ContainsKey($entry.path)){throw 'CONTRACT_INVALID'};$seen[$entry.path]=$true
  Assert-RepairFingerprint ([pscustomobject]@{bytes=$entry.bytes;sha256=$entry.sha256})
 }
 if(-not$Synthetic){
  $base=Get-RepairBase;$prerequisites=Get-RepairPrerequisiteBase
  foreach($entry in $Contract.entries){if($entry.old.bytes-ne$base[$entry.path].bytes-or$entry.old.sha256-cne$base[$entry.path].sha256){throw 'BASE_IDENTITY'}}
  foreach($entry in $Contract.prerequisites){if($entry.bytes-ne$prerequisites[$entry.path].bytes-or$entry.sha256-cne$prerequisites[$entry.path].sha256){throw 'BASE_IDENTITY'}}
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
 try{$processes=@(Get-CimInstance Win32_Process -Filter "Name='electron.exe' OR Name='python.exe' OR Name='SidecarHost.exe' OR Name='MineruHost.exe' OR Name='PathBroker.exe' OR Name='SecretPrompt.exe'")}catch{throw 'PROCESS_UNVERIFIED'}
 foreach($process in $processes){
  if([string]::IsNullOrWhiteSpace($process.ExecutablePath)-or$process.ExecutablePath-notmatch'^[A-Za-z]:\\'){throw 'PROCESS_UNVERIFIED'}
  try{$full=[IO.Path]::GetFullPath($process.ExecutablePath)}catch{throw 'PROCESS_UNVERIFIED'}
  if($full.StartsWith($Target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'PROCESS_LIVE'}
 }
}
function Assert-RepairPrerequisites([string]$Root,$Entries,$Report) {
 foreach($entry in $Entries){
  try{Assert-RepairFile (Join-Path $Root $entry.path) $entry}catch{if($_.Exception.Message-ceq'PATH_REPARSE'){throw 'PATH_REPARSE'};throw 'PREREQUISITE_MISMATCH'}
  $Report.counts.prerequisitesVerified++
 }
}
function Get-RepairState([string]$Root,$Entries) {
 Assert-RepairRoot $Root;$oldCount=0;$nextCount=0
 foreach($entry in $Entries){
  $path=Join-Path $Root $entry.path;Assert-RepairPlain $path
  if(-not(Test-Path -LiteralPath $path -PathType Leaf)){throw 'FILE_MISSING'}
  $bytes=(Get-Item -LiteralPath $path).Length;$hash=Get-RepairHash $path
  $old=$bytes-eq$entry.old.bytes-and$hash-ceq$entry.old.sha256;$next=$bytes-eq$entry.next.bytes-and$hash-ceq$entry.next.sha256
  if(-not$old-and-not$next){throw 'HASH_MISMATCH'}
  if($old){$oldCount++};if($next){$nextCount++}
 }
 if($nextCount-eq5){return 'candidate'};if($oldCount-eq5){return 'original'};throw 'STATE_MIXED'
}
function Copy-RepairFile([string]$Source,[string]$Destination,$Fingerprint) {
 Assert-RepairFile $Source $Fingerprint;Assert-RepairPlain $Destination
 if(Test-Path -LiteralPath $Destination){throw 'STAGING_EXISTS'}
 $null=[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
 Assert-RepairPlain $Destination;[IO.File]::Copy($Source,$Destination,$false);Assert-RepairFile $Destination $Fingerprint
}
function Assert-RepairOriginal([string]$Root,$Entries) {
 Assert-RepairRoot $Root;foreach($entry in $Entries){Assert-RepairFile (Join-Path $Root $entry.path) $entry.old}
}
function Write-RepairJsonNew([string]$Path,$Value) {
 Assert-RepairPlain $Path;$raw=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 8))
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$stream.Write($raw,0,$raw.Length)}finally{$stream.Dispose()}
}
function Restore-RepairWrites([string]$Root,[string]$Backup,$Entries,$Written,$Report) {
 Assert-RepairRoot $Root;Assert-RepairProcesses $Root;Assert-RepairPlain $Backup
 for($i=$Written.Count-1;$i-ge0;$i--){
  $path=$Written[$i];$entry=@($Entries|Where-Object path -ceq $path)[0];$target=Join-Path $Root $path;Assert-RepairRoot $Root
  if(-not(Test-RepairFile $target $entry.old)){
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
$report=[ordered]@{schemaVersion=1;purpose='WB08ParsedSourceRepair';verificationScope=$verificationScope;runId=$runId;localSynthetic=$synthetic;stage='PREFLIGHT';code=$null;applied=$false;accountScopeVerified=$false;contractSha256=$null;productSourceCommit=$null;baseZipSha256=$baseZipHash;counts=[ordered]@{prerequisitesVerified=0;backedUp=0;staged=0;written=0;verified=0;rolledBack=0};rollbackAttempted=$false;rollbackComplete=$null;rollbackCode=$null;backupRetained=$false;hashes=@();functionalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$written=New-Object 'Collections.Generic.List[string]';$backup=$null;$contract=$null;$mutex=$null;$locked=$false;$exitCode=1
try{
 Assert-RepairRoot $helper
 if($synthetic){
  if($TestInstallRoot-notmatch'^[A-Za-z]:\\'){throw 'TEST_SCOPE'};$target=[IO.Path]::GetFullPath($TestInstallRoot).TrimEnd('\')
  if(-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($target),$helper)-or[IO.Path]::GetFileName($target)-cnotmatch'^owned-target-[a-f0-9]{32}$'){throw 'TEST_SCOPE'}
 }elseif($TestFailureAfterWrite-ne0){throw 'TEST_SCOPE'}
 if($TestFailureAfterWrite-lt0-or$TestFailureAfterWrite-gt5){throw 'TEST_SCOPE'}
 Assert-RepairAccount $helper $target $synthetic;$report.accountScopeVerified=$true;Assert-RepairRoot $target
 if(-not$synthetic-and($helper.StartsWith($target+'\',[StringComparison]::OrdinalIgnoreCase)-or[StringComparer]::OrdinalIgnoreCase.Equals($helper,$target))){throw 'HELPER_INSIDE_TARGET'}
 $contractPath=Join-Path $helper 'repair-contract.json';Assert-RepairPlain $contractPath
 if(-not(Test-Path -LiteralPath $contractPath -PathType Leaf)-or(Get-Item -LiteralPath $contractPath).Length-gt65536){throw 'CONTRACT_INVALID'}
 try{$contract=Get-Content -LiteralPath $contractPath -Raw -Encoding UTF8|ConvertFrom-Json}catch{throw 'CONTRACT_INVALID'}
 Assert-RepairContract $contract $synthetic;$report.contractSha256=Get-RepairHash $contractPath;$report.productSourceCommit=$contract.productSourceCommit
 $keyHash=[Security.Cryptography.SHA256]::Create();try{$key=[BitConverter]::ToString($keyHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($target.ToLowerInvariant()))).Replace('-','')}finally{$keyHash.Dispose()}
 # Share the earlier inherited-quiet repair lock so both appliers cannot race.
 $mutex=[Threading.Mutex]::new($false,('Local\WB08InheritedQuietRepair-'+$key));try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true};if(-not$locked){throw 'REPAIR_BUSY'}
 Assert-RepairProcesses $target;Assert-RepairPrerequisites $target $contract.prerequisites $report
 foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next}
 $state=Get-RepairState $target $contract.entries
 if($state-ceq'candidate'){
  $report.stage='VERIFY';Assert-RepairProcesses $target
  foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $target $entry.path) $entry.next;$report.counts.verified++;$report.hashes+=@{path=$entry.path;sha256=$entry.next.sha256}}
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  $report.applied=$true;$report.stage='DONE';$report.code='ALREADY_APPLIED';$exitCode=0
 }else{
  $report.stage='BACKUP';$backup=Join-Path $target ('.wb08-parsed-source-backup-'+$runId);Assert-RepairPlain $backup
  if(Test-Path -LiteralPath $backup){throw 'STAGING_EXISTS'};$null=New-Item -ItemType Directory -Path $backup;$report.backupRetained=$true
  Write-RepairJsonNew (Join-Path $backup 'intent.json') $report
  foreach($entry in $contract.entries){Assert-RepairRoot $target;Copy-RepairFile (Join-Path $target $entry.path) (Join-Path $backup ('old\'+$entry.path)) $entry.old;$report.counts.backedUp++}
  $report.stage='STAGING'
  foreach($entry in $contract.entries){Copy-RepairFile (Join-Path $helper ('payload\'+$entry.path)) (Join-Path $backup ('staging\'+$entry.path)) $entry.next;$report.counts.staged++}
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  Assert-RepairProcesses $target;Assert-RepairOriginal $target $contract.entries
  $report.stage='APPLY'
  foreach($path in $repairPaths){
   Assert-RepairRoot $target;Assert-RepairProcesses $target
   $entry=@($contract.entries|Where-Object path -ceq $path)[0];$destination=Join-Path $target $path;$staged=Join-Path $backup ('staging\'+$path)
   Assert-RepairFile $staged $entry.next;Assert-RepairFile $destination $entry.old;[IO.File]::Replace($staged,$destination,[NullString]::Value)
   $written.Add($path);$report.counts.written++;Assert-RepairFile $destination $entry.next
   if($TestFailureAfterWrite-ne0-and$report.counts.written-eq$TestFailureAfterWrite){throw 'TEST_FAILURE'}
  }
  $report.stage='VERIFY';Assert-RepairRoot $target;Assert-RepairProcesses $target
  if((Get-RepairHash $contractPath)-cne$report.contractSha256){throw 'SOURCE_CHANGED'}
  foreach($entry in $contract.entries){Assert-RepairFile (Join-Path $helper ('payload\'+$entry.path)) $entry.next;Assert-RepairFile (Join-Path $target $entry.path) $entry.next;$report.counts.verified++;$report.hashes+=@{path=$entry.path;sha256=$entry.next.sha256}}
  Assert-RepairRoot $target;$report.applied=$true;$report.stage='DONE';$report.code='APPLIED';$exitCode=0
 }
}catch{
 $known=@('PATH_REPARSE','FILE_MISSING','HASH_MISMATCH','CONTRACT_INVALID','BASE_IDENTITY','ACCOUNT_SCOPE_MISMATCH','TARGET_SCOPE','TEST_SCOPE','PROCESS_UNVERIFIED','PROCESS_LIVE','STAGING_EXISTS','REPAIR_BUSY','SOURCE_CHANGED','TEST_FAILURE','PREREQUISITE_MISMATCH','STATE_MIXED','HELPER_INSIDE_TARGET')
 $report.code=if($known-ccontains$_.Exception.Message){$_.Exception.Message}else{'FILE_OPERATION_FAILED'}
 if($written.Count){$report.rollbackAttempted=$true;try{Restore-RepairWrites $target $backup $contract.entries $written $report;$report.rollbackComplete=$true}catch{$report.rollbackComplete=$false;$report.rollbackCode='ROLLBACK_UNVERIFIED'}}
}finally{if($mutex){if($locked){try{$mutex.ReleaseMutex()}catch{}};$mutex.Dispose()}}
try{
 Assert-RepairRoot $helper;$reportFile=Join-Path $helper ('WB08-parsed-source-repair-'+$runId+'.json');Write-RepairJsonNew $reportFile $report
 if($backup){Assert-RepairPlain $backup;Write-RepairJsonNew (Join-Path $backup 'result.json') $report}
 Write-Output ('候选修复结果：'+$report.code+'；报告：'+[IO.Path]::GetFileName($reportFile))
 if($report.code-ceq'PROCESS_LIVE'){Write-Output '请正常关闭验收电脑上的卷宗工作台及其关联窗口，再运行一次修复入口。'}
}catch{Write-Output '候选修复结果保存失败，请保留工具和备份目录。';exit 2}
exit $exitCode
