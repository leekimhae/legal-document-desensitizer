param([string]$BindingPath,[switch]$DefinitionsOnly)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
function Assert-Plain([string]$Path){
 $first=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;$item=$first
 while($item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw ('CLOSEOUT_REPARSE '+$item.FullName)};$item=if($item.PSIsContainer){$item.Parent}else{$item.Directory}}
 $first
}
function Get-StreamHash($Stream){$Stream.Position=0;$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Stream))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function Get-StableFile([string]$Path){
 $info=Assert-Plain $Path;if($info.PSIsContainer){throw 'CLOSEOUT_FILE_REQUIRED'}
 $f=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
 try{$size=$f.Length;$hash=Get-StreamHash $f;$second=Get-StreamHash $f;$after=Get-Item -LiteralPath $Path -Force
  if($size-ne$f.Length-or$size-ne$after.Length-or$hash-cne$second-or$info.LastWriteTimeUtc.Ticks-ne$after.LastWriteTimeUtc.Ticks){throw ('CLOSEOUT_SOURCE_UNSTABLE '+$Path)}
  [ordered]@{bytes=$size;sha256=$hash}
 }finally{$f.Dispose()}
}
function Copy-StableFile([string]$Source,[string]$Destination,[string]$ArchivePath,[string]$Role){
 if([IO.Path]::GetFileName($Source)-imatch'^recovered[-_]?mapping(?:[.-].*)?$'){throw 'CLOSEOUT_RECOVERED_MAPPING_FORBIDDEN'}
 $info=Assert-Plain $Source;[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
 $input=[IO.File]::Open($Source,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
 try{$before=[ordered]@{bytes=$input.Length;sha256=(Get-StreamHash $input)};$input.Position=0
  $out=[IO.File]::Open($Destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  try{$input.CopyTo($out);$out.Flush($true)}finally{$out.Dispose()}
  $copied=Get-StableFile $Destination;$after=[ordered]@{bytes=$input.Length;sha256=(Get-StreamHash $input)};$last=Get-Item -LiteralPath $Source -Force
  if($before.bytes-ne$after.bytes-or$before.bytes-ne$copied.bytes-or$before.bytes-ne$last.Length-or$before.sha256-cne$after.sha256-or$before.sha256-cne$copied.sha256-or$info.LastWriteTimeUtc.Ticks-ne$last.LastWriteTimeUtc.Ticks){throw ('CLOSEOUT_COPY_UNSTABLE '+$Source)}
  [ordered]@{archivePath=$ArchivePath;source=$Source;role=$Role;before=$before;copied=$copied;after=$after;stable=$true}
 }finally{$input.Dispose()}
}
function Get-PlainTree([string]$Root,[string]$ExcludedRoot=''){
 $null=Assert-Plain $Root;$files=New-Object 'Collections.Generic.List[object]';$dirs=New-Object 'Collections.Generic.List[object]';$stack=New-Object 'Collections.Generic.Stack[string]';$stack.Push($Root)
 while($stack.Count){$current=$stack.Pop();$null=Assert-Plain $current;$rel=$current.Substring($Root.Length).TrimStart('\').Replace('\','/');$dirs.Add([ordered]@{path=$current;relativePath=$rel})
  foreach($item in @(Get-ChildItem -LiteralPath $current -Force -ErrorAction Stop)){
   if($ExcludedRoot-and($item.FullName-ieq$ExcludedRoot-or$item.FullName.StartsWith($ExcludedRoot+'\',[StringComparison]::OrdinalIgnoreCase))){continue}
   $null=Assert-Plain $item.FullName
   if($item.PSIsContainer){$stack.Push($item.FullName)}else{if($item.Name-imatch'^recovered[-_]?mapping(?:[.-].*)?$'){throw 'CLOSEOUT_RECOVERED_MAPPING_FORBIDDEN'};$files.Add([ordered]@{path=$item.FullName;relativePath=$item.FullName.Substring($Root.Length+1).Replace('\','/')})}
  }
 }
 [ordered]@{files=@($files.ToArray()|Sort-Object relativePath);directories=@($dirs.ToArray()|Sort-Object relativePath)}
}
function Write-NewJson([string]$Path,$Value){$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 64));$f=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}}
function Initialize-CloseoutDirectoryId {
 if('Step03CloseoutDirectoryId'-as[type]){return}
 Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class Step03CloseoutDirectoryId {
 [StructLayout(LayoutKind.Sequential)] struct IdInfo { public ulong Volume; [MarshalAs(UnmanagedType.ByValArray, SizeConst=16)] public byte[] Id; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int c,out IdInfo info,uint size);
 public static string Read(string path) { using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();IdInfo i;if(!GetFileInformationByHandleEx(h,18,out i,24))throw new System.ComponentModel.Win32Exception();Array.Reverse(i.Id);return "0x"+BitConverter.ToString(i.Id).Replace("-","").ToLowerInvariant();} }
}
'@
}
function Normalize-DirectoryId([string]$Id){if($Id-match'0x([0-9a-fA-F]{32})'){return $Matches[1].ToLowerInvariant()};throw 'CLOSEOUT_DIRECTORY_ID_FORMAT'}
function Get-CandidateProcesses([string]$Install){$filter="ExecutablePath LIKE '"+$Install.Replace('\','\\').Replace("'","''")+"\\%'";@(Get-CimInstance -ClassName Win32_Process -Filter $filter -ErrorAction Stop|Select-Object ProcessId,ParentProcessId,ExecutablePath)}
function Get-OutputInitialization($Binding){
 $expected=$Binding.outputInitializer;$relative='positive/02_Agent脱敏材料/publication-format.v2.json';$publish=Join-Path $Binding.outputRoot 'positive\02_Agent脱敏材料'
 if($expected.classification-cne'INITIALIZATION_MARKER_ONLY'-or$expected.relativePath-cne$relative-or$expected.path-cne(Join-Path $publish 'publication-format.v2.json')-or$expected.bytes-ne209-or$expected.sha256-cne'0a738a7f77a7c735f6e5f19d6e69699dc223ffead8c994d6d7d609b425a44fb6'-or$expected.caseManifest.path-cne(Join-Path $Binding.caseRoot '00_任务配置\versions\00000001.json')){throw 'CLOSEOUT_OUTPUT_INITIALIZER_BINDING'}
 $tree=Get-PlainTree $Binding.outputRoot
 if($tree.files.Count-ne1-or$tree.files[0].relativePath-cne$relative-or$tree.files[0].path-cne$expected.path){throw 'CLOSEOUT_OUTPUT_INITIALIZER_FILESET'}
 $actual=Get-StableFile $expected.path;if($actual.bytes-ne$expected.bytes-or$actual.sha256-cne$expected.sha256){throw 'CLOSEOUT_OUTPUT_INITIALIZER_BYTES'}
 $bytes=[IO.File]::ReadAllBytes($expected.path);$stream=[IO.MemoryStream]::new($bytes);try{if((Get-StreamHash $stream)-cne$expected.sha256){throw 'CLOSEOUT_OUTPUT_INITIALIZER_BYTES'}}finally{$stream.Dispose()}
 $format=([Text.UTF8Encoding]::new($false,$true)).GetString($bytes)|ConvertFrom-Json
 $keys=(@($format.PSObject.Properties.Name|Sort-Object)-join',')
 if($keys-cne'epochId,protocol,resourceKeys,rootRole,schemaVersion,workspaceId'-or$format.schemaVersion-ne2-or$format.protocol-cne'wb05-activation-v2'-or$format.workspaceId-cne$Binding.workspaceId-or$format.rootRole-cne'publication'-or$format.resourceKeys-isnot[array]-or$format.resourceKeys.Count-ne1-or$format.resourceKeys[0]-cne'publication'-or$format.epochId-cne$expected.format.epochId){throw 'CLOSEOUT_OUTPUT_INITIALIZER_SCHEMA'}
 $manifest=Get-StableFile $expected.caseManifest.path;if($manifest.sha256-cne$expected.caseManifest.sha256){throw 'CLOSEOUT_OUTPUT_CASE_MANIFEST_BYTES'}
 $manifestBytes=[IO.File]::ReadAllBytes($expected.caseManifest.path);$stream=[IO.MemoryStream]::new($manifestBytes);try{if((Get-StreamHash $stream)-cne$manifest.sha256){throw 'CLOSEOUT_OUTPUT_CASE_MANIFEST_BYTES'}}finally{$stream.Dispose()}
 $case=([Text.UTF8Encoding]::new($false,$true)).GetString($manifestBytes)|ConvertFrom-Json
 if($case.schemaVersion-ne2-or$case.workspaceId-cne$Binding.workspaceId-or$case.publishRoot-cne$publish-or$case.storage.protocol-cne'wb05-activation-v2'-or$case.storage.publication.formatSha256-cne$actual.sha256-or$case.storage.publication.epochId-cne$format.epochId-or$case.storage.case.epochId-ceq$format.epochId){throw 'CLOSEOUT_OUTPUT_CASE_PUBLICATION_BINDING'}
 [ordered]@{classification='INITIALIZATION_MARKER_ONLY';relativePath=$relative;path=$expected.path;bytes=$actual.bytes;sha256=$actual.sha256;format=$format;caseManifest=[ordered]@{path=$expected.caseManifest.path;sha256=$manifest.sha256}}
}
function Get-CloseoutProtection($Binding){
 $dirs=@(foreach($old in $Binding.directories){$null=Assert-Plain $old.path;$id=[Step03CloseoutDirectoryId]::Read($old.path);$sddl=(Get-Acl -LiteralPath $old.path -ErrorAction Stop).Sddl;if((Normalize-DirectoryId $id)-cne(Normalize-DirectoryId $old.id)-or$sddl-cne$old.sddl){throw ('CLOSEOUT_OLD_DIRECTORY_CHANGED '+$old.path)};[ordered]@{path=$old.path;id=$id;sddl=$sddl;idMatch=$true;sddlMatch=$true}})
 $pins=@(foreach($old in $Binding.protectedFiles){$v=Get-StableFile $old.path;if($v.bytes-ne$old.bytes-or$v.sha256-cne$old.sha256){throw ('CLOSEOUT_PROTECTED_FILE_CHANGED '+$old.path)};[ordered]@{path=$old.path;bytes=$v.bytes;sha256=$v.sha256;match=$true}})
 $install=@(foreach($old in $Binding.installPins){$v=Get-StableFile $old.path;if($v.bytes-ne$old.bytes-or$v.sha256-cne$old.sha256){throw ('CLOSEOUT_INSTALL_CHANGED '+$old.path)};[ordered]@{path=$old.path;bytes=$v.bytes;sha256=$v.sha256;match=$true}})
 $cases=@(foreach($old in $Binding.preservedCases){$tree=Get-PlainTree $old.source;if($tree.files.Count-ne$old.files.Count){throw 'CLOSEOUT_OLD_CASE_FILESET_CHANGED'};$rows=@(foreach($expected in $old.files){$entry=@($tree.files|Where-Object{$_.relativePath-ceq$expected.relativePath});if($entry.Count-ne1){throw 'CLOSEOUT_OLD_CASE_FILESET_CHANGED'};$v=Get-StableFile $entry[0].path;if($v.bytes-ne$expected.bytes-or$v.sha256-cne$expected.sha256){throw 'CLOSEOUT_OLD_CASE_BYTES_CHANGED'};[ordered]@{relativePath=$expected.relativePath;bytes=$v.bytes;sha256=$v.sha256;match=$true}});[ordered]@{source=$old.source;files=$rows;pass=$true}})
 $materials=@(foreach($m in $Binding.materials){$source=Get-StableFile $m.sourcePath;$stored=Get-StableFile $m.storedPath;if($source.bytes-ne$m.sourceBytes-or$stored.bytes-ne$m.sourceBytes-or$source.sha256-cne$m.sourceSha256-or$stored.sha256-cne$m.sourceSha256){throw 'CLOSEOUT_CURRENT_ORIGINAL_CHANGED'};[ordered]@{sourcePath=$m.sourcePath;storedPath=$m.storedPath;materialId=$m.materialId;source=$source;stored=$stored;match=$true}})
 [ordered]@{directories=$dirs;protectedFiles=$pins;installPins=$install;preservedCases=$cases;sourceMaterials=$materials}
}
function Assert-SourceTreesStable($Trees,[string]$ExcludedRoot){foreach($set in $Trees){$again=if($set.role-ceq'runtime'){Get-PlainTree $set.root $ExcludedRoot}else{Get-PlainTree $set.root};if(($again.files.relativePath-join"`n")-cne($set.tree.files.relativePath-join"`n")-or($again.directories.relativePath-join"`n")-cne($set.tree.directories.relativePath-join"`n")){throw 'CLOSEOUT_SOURCE_FILESET_CHANGED'}}}
if($DefinitionsOnly){return}
if(!$BindingPath){throw 'CLOSEOUT_BINDING_REQUIRED'}
$bindingBytes=[IO.File]::ReadAllBytes($BindingPath);$stream=[IO.MemoryStream]::new($bindingBytes);try{$bindingSha=Get-StreamHash $stream}finally{$stream.Dispose()}
if($bindingSha-cne'b1aea1fe444a496b0064ca42c6067693d4741be90a7c06ef8325f441cdc080a6'){throw 'CLOSEOUT_BINDING_SHA_DIFFERS'}
$b=[Text.Encoding]::UTF8.GetString($bindingBytes)|ConvertFrom-Json
if($b.schemaVersion-ne2-or$b.closeoutRevision-cne'02'-or$b.kind-cne'WB08_STEP03_SPECIAL_CLOSEOUT_BINDING'-or$b.run-cne'step03-chain-20261116-01'-or$b.workspaceId-cne'ad1f03b6-77b0-4e0e-b9db-6cb4fba95176'-or$b.product.mainPid-ne6100-or$b.product.startedUtc-cne'2026-11-16T11:51:26.6100727Z'-or$b.allowProductStart-ne$false-or$b.allowBusinessReplay-ne$false-or$b.fullR4Allowed-ne$false-or$b.step04Allowed-ne$false-or$b.step03PassClaimed-ne$false){throw 'CLOSEOUT_SPECIAL_BINDING'}
if($b.runDir-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-chain-20261116-01'-or$b.caseRoot-cne'C:\Users\小李\AppData\Local\CaseRedactor\workspaces\ad1f03b6-77b0-4e0e-b9db-6cb4fba95176'-or$b.outputRoot-cne'C:\Users\小李\Desktop\WB08-Step03Chain-20261116-01'-or$b.install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'-or$b.closeoutRoot-cne(Join-Path $b.runDir 'closeout-20261116-02')-or[IO.Path]::GetFullPath($BindingPath)-cne(Join-Path $b.closeoutRoot 'closeout-binding.json')){throw 'CLOSEOUT_EXACT_ROOTS_REQUIRED'}
$root=$b.closeoutRoot;$null=Assert-Plain $root
try{
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;$session=(Get-Process -Id $PID).SessionId;$elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 $line=(Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop).CommandLine;$scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}})
 $policy=[ordered]@{effective=(Get-ExecutionPolicy).ToString();scopes=$scopes;processEnvironment=$env:PSExecutionPolicyPreference;psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();identity=$identity;session=$session;elevated=$elevated;commandLine=$line;noBypass=($line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')}
 if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'-or$identity-cne'DESKTOP-NTBK127\小李'-or$session-ne1-or$elevated-or$PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1-or$policy.apartment-cne'STA'-or$policy.effective-cne'Restricted'-or$null-ne$env:PSExecutionPolicyPreference-or$scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or!$policy.noBypass-or$line-notmatch'(?i)-STA\b'-or$line-notmatch'(?i)-NoProfile\b'-or$line-notmatch'(?i)-NonInteractive\b'){throw 'CLOSEOUT_ORIGINAL_ORDINARY_CONTEXT_REQUIRED'}
 if($b.normalClose.status-cne'CLOSED'-or$b.normalClose.product.mainPid-ne$b.product.mainPid-or$b.normalClose.product.startedUtc-cne$b.product.startedUtc-or$b.normalClose.product.exe-cne$b.product.exe-or$b.normalClose.normalCloseRequested-ne$true-or$b.normalClose.forceUsed-ne$false-or$b.normalClose.remaining.Count){throw 'CLOSEOUT_REAL_NORMAL_CLOSE_REQUIRED'}
 $processes=@(Get-CandidateProcesses $b.install);if($processes.Count){throw 'CLOSEOUT_PRODUCT_PROCESSES_REMAIN'}
 $network=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status);if(!$network.Count-or@($network|Where-Object{$_.Status-cne'Disconnected'}).Count){throw 'CLOSEOUT_NETWORK_NOT_DISCONNECTED'}
 foreach($key in @('runDir','caseRoot','outputRoot')){$null=Assert-Plain $b.$key}
 foreach($pin in $b.hostEvidence){$actual=Get-StableFile (Join-Path $b.runDir $pin.name);if($actual.bytes-ne$pin.bytes-or$actual.sha256-cne$pin.sha256){throw ('CLOSEOUT_RUNTIME_PIN_CHANGED '+$pin.name)}}
 if($b.directories.Count-ne95-or$b.protectedFiles.Count-ne12-or$b.installPins.Count-ne5-or$b.preservedCases.Count-ne3-or((@($b.preservedCases|ForEach-Object{$_.files.Count})-join',')-cne'31,13,34')){throw 'CLOSEOUT_PROTECTION_COUNTS'}
 Initialize-CloseoutDirectoryId;$before=Get-CloseoutProtection $b;$outputInitialization=Get-OutputInitialization $b
 $trees=@([ordered]@{role='runtime';prefix='runtime';root=$b.runDir;tree=(Get-PlainTree $b.runDir $root)},[ordered]@{role='newcase';prefix='new-case-after-normal-close';root=$b.caseRoot;tree=(Get-PlainTree $b.caseRoot)},[ordered]@{role='output';prefix='output';root=$b.outputRoot;tree=(Get-PlainTree $b.outputRoot)})
 $forbidden=@($trees[0].tree.files|Where-Object{[IO.Path]::GetFileName($_.path)-imatch'^(?:step(?:0?[4-9]|10)[-_.].*\.intent\.json|step03-name-split.*\.json|negative-.*\.intent\.json)$'}|ForEach-Object{$_.path})
 if($forbidden.Count){throw 'CLOSEOUT_OUT_OF_SCOPE_BUSINESS_EVIDENCE'}
 $claim=[IO.File]::Open((Join-Path $root 'collection.claim.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$bytes=[Text.UTF8Encoding]::new($false).GetBytes($bindingSha);$claim.Write($bytes,0,$bytes.Length);$claim.Flush($true)}finally{$claim.Dispose()}
 $sources=New-Object 'Collections.Generic.List[object]';$dirs=New-Object 'Collections.Generic.List[object]';$payload=Join-Path $root 'payload'
 foreach($set in $trees){foreach($d in $set.tree.directories){$name=$set.prefix+'/'+$(if($d.relativePath){$d.relativePath+'/'}else{''});[void][IO.Directory]::CreateDirectory((Join-Path $payload $name));$dirs.Add([ordered]@{archivePath=$name;source=$d.path;role=$set.role})};foreach($file in $set.tree.files){$name=$set.prefix+'/'+$file.relativePath;$sources.Add((Copy-StableFile $file.path (Join-Path $payload $name) $name $set.role))}}
 Assert-SourceTreesStable $trees $root;$after=Get-CloseoutProtection $b
 if(($before|ConvertTo-Json -Depth 64 -Compress)-cne($after|ConvertTo-Json -Depth 64 -Compress)){throw 'CLOSEOUT_PROTECTION_CHANGED_DURING_COPY'}
 $outputAfter=Get-OutputInitialization $b;if(($outputAfter|ConvertTo-Json -Depth 16 -Compress)-cne($outputInitialization|ConvertTo-Json -Depth 16 -Compress)){throw 'CLOSEOUT_OUTPUT_INITIALIZER_CHANGED'}
 $normalClose=($b.normalClose|ConvertTo-Json -Depth 16)|ConvertFrom-Json;$normalClose|Add-Member -NotePropertyName sourceReceiptSha256 -NotePropertyValue $b.normalCloseReceiptSha256
 $protection=[ordered]@{schemaVersion=2;closeoutRevision='02';run=$b.run;workspaceId=$b.workspaceId;normalClose=$normalClose;processes=$processes;network=$network;executionPolicy=$policy;before=$before;after=$after;stable=$true;outputInitialization=$outputAfter;forbiddenBusinessEvidence=$forbidden;recoveredMappingAbsent=$true;oldCasesNotCopied=$true;outputFileCount=1;releasedArtifactCount=0;step03PassClaimed=$false;fullR4Allowed=$false}
 $manifest=[ordered]@{schemaVersion=2;closeoutRevision='02';kind='WB08_STEP03_SPECIAL_CLOSEOUT';run=$b.run;workspaceId=$b.workspaceId;createdUtc=[datetime]::UtcNow.ToString('o');sources=@($sources.ToArray());directories=@($dirs.ToArray());excluded=@($root);businessReplayed=$false;oldCasesCopied=$false;recoveredMappingAbsent=$true;sourceFilesNotMoved=$true;step03PassClaimed=$false}
 Write-NewJson (Join-Path $root 'collection-manifest.json') $manifest;Write-NewJson (Join-Path $root 'protection-after-stop.json') $protection
 Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zipPath=Join-Path $root 'step03-special-evidence-20261116.zip';$stream=[IO.File]::Open($zipPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None);$zip=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
 try{foreach($d in $dirs){$null=$zip.CreateEntry($d.archivePath)};foreach($source in $sources){$entry=$zip.CreateEntry($source.archivePath,[IO.Compression.CompressionLevel]::Optimal);$input=[IO.File]::OpenRead((Join-Path $payload $source.archivePath));$out=$entry.Open();try{$input.CopyTo($out)}finally{$out.Dispose();$input.Dispose()}};foreach($name in @('collection-manifest.json','protection-after-stop.json','closeout-binding.json')){$entry=$zip.CreateEntry($name,[IO.Compression.CompressionLevel]::Optimal);$input=[IO.File]::OpenRead((Join-Path $root $name));$out=$entry.Open();try{$input.CopyTo($out)}finally{$out.Dispose();$input.Dispose()}}}finally{$zip.Dispose();$stream.Dispose()}
 Assert-SourceTreesStable $trees $root;foreach($source in $sources){$v=Get-StableFile $source.source;if($v.bytes-ne$source.after.bytes-or$v.sha256-cne$source.after.sha256){throw 'CLOSEOUT_SOURCE_CHANGED_AFTER_ZIP'}}
 $finalProtection=Get-CloseoutProtection $b;if(($after|ConvertTo-Json -Depth 64 -Compress)-cne($finalProtection|ConvertTo-Json -Depth 64 -Compress)){throw 'CLOSEOUT_PROTECTION_CHANGED_AFTER_ZIP'}
 $outputFinal=Get-OutputInitialization $b;if(($outputAfter|ConvertTo-Json -Depth 16 -Compress)-cne($outputFinal|ConvertTo-Json -Depth 16 -Compress)){throw 'CLOSEOUT_OUTPUT_INITIALIZER_CHANGED_AFTER_ZIP'}
 $networkAfter=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status);if(!$networkAfter.Count-or@($networkAfter|Where-Object{$_.Status-cne'Disconnected'}).Count-or@(Get-CandidateProcesses $b.install).Count){throw 'CLOSEOUT_OFFLINE_OR_IDLE_CHANGED'}
 if((Get-ExecutionPolicy).ToString()-cne'Restricted'-or$null-ne$env:PSExecutionPolicyPreference-or@(Get-ExecutionPolicy -List|Where-Object{$_.ExecutionPolicy.ToString()-cne'Undefined'}).Count){throw 'CLOSEOUT_POLICY_CHANGED'}
 $v=Get-StableFile $zipPath;$result=[ordered]@{status='COLLECTED_STEP03_SPECIAL_EVIDENCE';closeoutRevision='02';run=$b.run;workspaceId=$b.workspaceId;path=$zipPath;bytes=$v.bytes;sha256=$v.sha256;files=$sources.Count;directories=$dirs.Count;metadataFiles=3;sourceStableAfterZip=$true;protectionStableAfterZip=$true;outputInitializerStableAfterZip=$true;networkAfter=$networkAfter;productProcessesAfter=@();businessReplayed=$false;productStarted=$false;step03PassClaimed=$false;crcValidation='HOST_VERIFIER_REQUIRED';businessResult='NOT_ASSERTED_BY_COLLECTION'}
 Write-NewJson (Join-Path $root 'result.json') $result;$result
}catch{if([IO.Directory]::Exists($root)-and![IO.File]::Exists((Join-Path $root 'failure.json'))){Write-NewJson (Join-Path $root 'failure.json') ([ordered]@{status='CLOSEOUT_FAILED_CLOSED';run=$b.run;error=$_.Exception.Message;position=$_.InvocationInfo.PositionMessage;businessReplayed=$false;productStarted=$false;step03PassClaimed=$false})};throw}
