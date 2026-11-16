param([string]$BindingPath,[switch]$DefinitionsOnly)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
function Assert-Plain([string]$Path){
 $info=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($info.Attributes -band [IO.FileAttributes]::ReparsePoint){throw ('CLOSEOUT_REPARSE '+$Path)}
 $info
}
function Get-StreamHash($Stream){
 $Stream.Position=0;$hasher=[Security.Cryptography.SHA256]::Create()
 try{([BitConverter]::ToString($hasher.ComputeHash($Stream))).Replace('-','').ToLowerInvariant()}finally{$hasher.Dispose()}
}
function Get-StableFile([string]$Path){
 $info=Assert-Plain $Path;if($info.PSIsContainer){throw 'CLOSEOUT_FILE_REQUIRED'}
 $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
 try{$size=$stream.Length;$hash=Get-StreamHash $stream;$second=Get-StreamHash $stream;$after=Get-Item -LiteralPath $Path -Force
  if($size-ne$stream.Length-or$size-ne$after.Length-or$hash-cne$second-or$info.LastWriteTimeUtc.Ticks-ne$after.LastWriteTimeUtc.Ticks){throw ('CLOSEOUT_SOURCE_UNSTABLE '+$Path)}
  [ordered]@{bytes=$size;sha256=$hash}
 }finally{$stream.Dispose()}
}
function Copy-StableFile([string]$Source,[string]$Destination,[string]$ArchivePath,[string]$Role){
 if([IO.Path]::GetFileName($Source)-ieq'recovered-mapping.json'){throw 'CLOSEOUT_RECOVERED_MAPPING_FORBIDDEN'}
 $info=Assert-Plain $Source
 [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
 $input=[IO.File]::Open($Source,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
 try{
  $before=[ordered]@{bytes=$input.Length;sha256=(Get-StreamHash $input)};$input.Position=0
  $output=[IO.File]::Open($Destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  try{$input.CopyTo($output);$output.Flush($true)}finally{$output.Dispose()}
  $copied=Get-StableFile $Destination;$after=[ordered]@{bytes=$input.Length;sha256=(Get-StreamHash $input)};$last=Get-Item -LiteralPath $Source -Force
  if($before.bytes-ne$after.bytes-or$before.bytes-ne$copied.bytes-or$before.bytes-ne$last.Length-or$before.sha256-cne$after.sha256-or$before.sha256-cne$copied.sha256-or$info.LastWriteTimeUtc.Ticks-ne$last.LastWriteTimeUtc.Ticks){throw ('CLOSEOUT_COPY_UNSTABLE '+$Source)}
  [ordered]@{archivePath=$ArchivePath;source=$Source;role=$Role;before=$before;copied=$copied;after=$after;stable=$true}
 }finally{$input.Dispose()}
}
function Get-PlainTree([string]$Root,[string]$ExcludedRoot=''){
 $null=Assert-Plain $Root;$files=New-Object 'Collections.Generic.List[object]';$directories=New-Object 'Collections.Generic.List[object]';$stack=New-Object 'Collections.Generic.Stack[string]';$stack.Push($Root)
 while($stack.Count){$current=$stack.Pop();$null=Assert-Plain $current;$rel=$current.Substring($Root.Length).TrimStart('\').Replace('\','/');$directories.Add([ordered]@{path=$current;relativePath=$rel})
  foreach($item in @(Get-ChildItem -LiteralPath $current -Force -ErrorAction Stop)){
   if($ExcludedRoot-and($item.FullName-ieq$ExcludedRoot-or$item.FullName.StartsWith($ExcludedRoot+'\',[StringComparison]::OrdinalIgnoreCase))){continue}
   $null=Assert-Plain $item.FullName
   if($item.PSIsContainer){$stack.Push($item.FullName)}else{
    if($item.Name-ieq'recovered-mapping.json'){throw 'CLOSEOUT_RECOVERED_MAPPING_FORBIDDEN'}
    $files.Add([ordered]@{path=$item.FullName;relativePath=$item.FullName.Substring($Root.Length+1).Replace('\','/')})
   }
  }
 }
 [ordered]@{files=@($files.ToArray()|Sort-Object relativePath);directories=@($directories.ToArray()|Sort-Object relativePath)}
}
function Write-NewJson([string]$Path,$Value){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 64));$stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Initialize-CloseoutDirectoryId {
 if('R16CloseoutDirectoryId'-as[type]){return}
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class R16CloseoutDirectoryId {
 [StructLayout(LayoutKind.Sequential)] struct IdInfo { public ulong Volume; [MarshalAs(UnmanagedType.ByValArray, SizeConst=16)] public byte[] Id; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int c,out IdInfo info,uint size);
 public static string Read(string path) { using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();IdInfo i;if(!GetFileInformationByHandleEx(h,18,out i,24))throw new System.ComponentModel.Win32Exception();Array.Reverse(i.Id);return "0x"+BitConverter.ToString(i.Id).Replace("-","").ToLowerInvariant();} }
}
'@
}
function Normalize-DirectoryId([string]$Id){
 if($Id-match'0x([0-9a-fA-F]{32})'){return $Matches[1].ToLowerInvariant()}
 if($Id-match'^[0-9a-fA-F]{8}:([0-9a-fA-F]{16})$'){return ('0'*16)+$Matches[1].ToLowerInvariant()}
 throw ('CLOSEOUT_DIRECTORY_ID_FORMAT '+$Id)
}
function Get-CandidateProcesses([string]$Install){
 $filter="ExecutablePath LIKE '"+$Install.Replace('\','\\').Replace("'","''")+"\\%'"
 @(Get-CimInstance -ClassName Win32_Process -Filter $filter -ErrorAction Stop|Select-Object ProcessId,ParentProcessId,ExecutablePath)
}
if($DefinitionsOnly){return}
if(!$BindingPath){throw 'CLOSEOUT_BINDING_PATH_REQUIRED'}
$bindingBytes=[IO.File]::ReadAllBytes($BindingPath);$bindingHasher=[Security.Cryptography.SHA256]::Create()
try{$bindingSha=([BitConverter]::ToString($bindingHasher.ComputeHash($bindingBytes))).Replace('-','').ToLowerInvariant()}finally{$bindingHasher.Dispose()}
if($bindingSha-cne'9300c9293867b39e72f71c89a833fbab00a6f07e75a0cd771ad48a48c37f2c7f'){throw 'CLOSEOUT_BINDING_SHA256_DIFFERS'}
$binding=[Text.Encoding]::UTF8.GetString($bindingBytes)|ConvertFrom-Json
if($binding.run-cne'full16-20261116-01'-or$binding.round-ne16-or$binding.workspaceId-cne'a4f94565-49f9-4d87-8a9a-4e688e3c9a85'-or$binding.product.pid-ne5872-or$binding.product.startedUtc-cne'2026-11-16T09:23:23.5616994Z'-or$binding.allowProductStart-ne$false-or$binding.allowBusinessReplay-ne$false){throw 'CLOSEOUT_ROUND_BINDING'}
$expectedChild=Join-Path $binding.runDir 'closeout-20261116-01'
if([IO.Path]::GetFullPath($binding.closeoutRoot).TrimEnd('\')-ine$expectedChild-or[IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($BindingPath))-ine$expectedChild){throw 'CLOSEOUT_CHILD_BINDING'}
$root=$binding.closeoutRoot
$null=Assert-Plain $root
try{
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;$session=(Get-Process -Id $PID).SessionId;$elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 $line=(Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop).CommandLine
 $scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}})
 $policy=[ordered]@{effective=(Get-ExecutionPolicy).ToString();scopes=$scopes;processEnvironment=$env:PSExecutionPolicyPreference;psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();identity=$identity;session=$session;elevated=$elevated;commandLine=$line;noBypass=($line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')}
 if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'-or$identity-cne'DESKTOP-NTBK127\小李'-or$session-ne1-or$elevated-or$PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1-or$policy.apartment-cne'STA'-or$policy.effective-cne'Restricted'-or$null-ne$env:PSExecutionPolicyPreference-or$scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or!$policy.noBypass-or$line-notmatch'(?i)-STA\b'-or$line-notmatch'(?i)-NoProfile\b'-or$line-notmatch'(?i)-NonInteractive\b'){throw 'CLOSEOUT_ORDINARY_ORIGINAL_CONTEXT_REQUIRED'}
 if($binding.normalClose.status-cne'CLOSED'-or$binding.normalClose.before.pid-ne5872-or$binding.normalClose.before.path-ine$binding.product.path-or$binding.normalClose.normalCloseRequested-ne$true-or$binding.normalClose.forceUsed-ne$false-or$binding.normalClose.remaining.Count){throw 'CLOSEOUT_REAL_NORMAL_CLOSE_REQUIRED'}
 $processes=@(Get-CandidateProcesses $binding.install);if($processes.Count){throw 'CLOSEOUT_PRODUCT_PROCESSES_REMAIN'}
 $network=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status,InterfaceDescription)
 if(!$network.Count-or@($network|Where-Object{$_.Status-eq'Up'}).Count){throw 'CLOSEOUT_NETWORK_NOT_DISCONNECTED'}
 if([IO.Path]::GetFileName($binding.caseRoot)-cne$binding.workspaceId-or[IO.Path]::GetDirectoryName($binding.outputRoot)-ine[Environment]::GetFolderPath('DesktopDirectory')){throw 'CLOSEOUT_CASE_OR_OUTPUT_ROOT'}
 foreach($key in @('runDir','caseRoot','outputRoot')){$null=Assert-Plain $binding.$key}
 $forbidden=@(Get-ChildItem -LiteralPath $binding.runDir -File -Force|Where-Object{$_.Name-match'^(step03-initial-groups\.intent\.json|step03-group-preparation\.json|negative-(?:case|materials|.*intent)\.json|step(?:04|05|06|07|08|09|10)-.*\.intent\.json)$'}|ForEach-Object{$_.FullName})
 $resolve=Join-Path $binding.caseRoot '04_审计与恢复\state-v2\resolve'
 if([IO.Directory]::Exists($resolve)){$resolveTree=Get-PlainTree $resolve;$forbidden+=@($resolveTree.files|Where-Object{$_.relativePath-match'^(successors/next-.*\.json|objects/.*/container\.json)$'}|ForEach-Object{$_.path})}
 if($forbidden.Count){throw 'CLOSEOUT_UNEXPECTED_LATER_BUSINESS_EVIDENCE'}
 foreach($name in @('step01-materials.json','step03-current-scan-valid.json','preflight-binding.json')){$pin=@($binding.hostEvidence|Where-Object{$_.name-ceq$name})[0];if(!$pin){throw 'CLOSEOUT_HOST_PIN_MISSING'};$actual=Get-StableFile (Join-Path $binding.runDir $name);if($actual.bytes-ne$pin.bytes-or$actual.sha256-cne$pin.sha256){throw ('CLOSEOUT_RUNTIME_PIN_DIFFERS '+$name)}}
 $scanRoot=Join-Path $binding.caseRoot '04_审计与恢复\state-v2\scan';$heads=@(Get-ChildItem -LiteralPath (Join-Path $scanRoot 'successors') -File -Filter 'next-*.json'|ForEach-Object{[IO.File]::ReadAllText($_.FullName)|ConvertFrom-Json}|Sort-Object sequence)
 if(!$heads.Count){throw 'CLOSEOUT_CURRENT_SCAN_MISSING'};$head=$heads[-1];$container=Join-Path $scanRoot ('objects\'+$head.object.generationId+'\container.json');$scan=Get-StableFile $container
 if($scan.sha256-cne$binding.scanProof.scanContainerSha256-or$scan.sha256-cne$head.object.sha256-or$scan.bytes-ne$head.object.bytes){throw 'CLOSEOUT_CURRENT_SCAN_DIFFERS'}
 $materials=@(foreach($material in $binding.materials){$source=Get-StableFile $material.sourcePath;$stored=Get-StableFile $material.storedPath;$match=$source.bytes-eq$material.sourceBytes-and$stored.bytes-eq$material.sourceBytes-and$source.sha256-ceq$material.sourceSha256-and$stored.sha256-ceq$material.sourceSha256;if(!$match){throw 'CLOSEOUT_SIX_ORIGINALS_CHANGED'};[ordered]@{sourcePath=$material.sourcePath;storedPath=$material.storedPath;materialId=$material.materialId;expectedSha256=$material.sourceSha256;expectedBytes=$material.sourceBytes;source=$source;stored=$stored;match=$match}})
 Initialize-CloseoutDirectoryId
 $directories=@(foreach($old in $binding.directories){$null=Assert-Plain $old.path;$id=[R16CloseoutDirectoryId]::Read($old.path);$sddl=(Get-Acl -LiteralPath $old.path -ErrorAction Stop).Sddl;$idMatch=(Normalize-DirectoryId $id)-ceq(Normalize-DirectoryId $old.id);$sddlMatch=$sddl-ceq$old.sddl;if(!$idMatch-or!$sddlMatch){throw ('CLOSEOUT_OLD_DIRECTORY_CHANGED '+$old.path)};[ordered]@{path=$old.path;id=$id;sddl=$sddl;expectedId=$old.id;expectedSddl=$old.sddl;idMatch=$idMatch;sddlMatch=$sddlMatch}})
 $oldPins=@(foreach($old in $binding.oldPinnedFiles){$actual=Get-StableFile $old.path;$match=$actual.sha256-ceq$old.expectedSha256;if(!$match){throw 'CLOSEOUT_OLD_PIN_CHANGED'};[ordered]@{path=$old.path;bytes=$actual.bytes;sha256=$actual.sha256;expectedSha256=$old.expectedSha256;match=$match}})
 $evidence=@(foreach($old in $binding.protectedEvidenceFiles){$actual=Get-StableFile $old.path;$match=$actual.sha256-ceq$old.expectedSha256-and$actual.bytes-eq$old.expectedBytes;if(!$match){throw 'CLOSEOUT_PROTECTED_EVIDENCE_CHANGED'};[ordered]@{path=$old.path;bytes=$actual.bytes;sha256=$actual.sha256;expectedSha256=$old.expectedSha256;expectedBytes=$old.expectedBytes;match=$match}})
 $preserved=@(foreach($old in $binding.preservedCases){$tree=Get-PlainTree $old.source;if($tree.files.Count-ne$old.expectedFiles){throw 'CLOSEOUT_OLD_CASE_FILESET_CHANGED'};$rows=@(foreach($expected in $old.files){$entry=@($tree.files|Where-Object{$_.relativePath-ceq$expected.relativePath});if($entry.Count-ne1){throw 'CLOSEOUT_OLD_CASE_FILESET_CHANGED'};$actual=Get-StableFile $entry[0].path;$match=$actual.bytes-eq$expected.bytes-and$actual.sha256-ceq$expected.sha256;if(!$match){throw 'CLOSEOUT_OLD_CASE_BYTES_CHANGED'};[ordered]@{relativePath=$expected.relativePath;bytes=$actual.bytes;sha256=$actual.sha256;match=$match}});[ordered]@{source=$old.source;expectedFiles=$old.expectedFiles;actualFiles=$tree.files.Count;files=$rows;pass=$true}})
 $critical=@(foreach($pin in $binding.criticalPins){$actual=Get-StableFile (Join-Path $binding.install $pin.path);if($actual.sha256-cne$pin.sha256-or$actual.bytes-ne$pin.bytes){throw 'CLOSEOUT_PRODUCT_PIN_CHANGED'};[ordered]@{path=$pin.path;bytes=$actual.bytes;sha256=$actual.sha256;match=$true}})
 $trees=@([ordered]@{role='runtime';prefix='runtime';root=$binding.runDir;tree=(Get-PlainTree $binding.runDir $root)},[ordered]@{role='newcase';prefix='new-case-after-normal-close';root=$binding.caseRoot;tree=(Get-PlainTree $binding.caseRoot)},[ordered]@{role='output';prefix='output';root=$binding.outputRoot;tree=(Get-PlainTree $binding.outputRoot)})
 $claim=[IO.File]::Open((Join-Path $root 'collection.once.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$claimBytes=[Text.UTF8Encoding]::new($false).GetBytes($bindingSha);$claim.Write($claimBytes,0,$claimBytes.Length);$claim.Flush($true)}finally{$claim.Dispose()}
 $sources=New-Object 'Collections.Generic.List[object]';$zipDirectories=New-Object 'Collections.Generic.List[object]';$payload=Join-Path $root 'payload'
 foreach($set in $trees){foreach($directory in $set.tree.directories){$name=$set.prefix+'/'+$(if($directory.relativePath){$directory.relativePath+'/'}else{''});[void][IO.Directory]::CreateDirectory((Join-Path $payload $name));$zipDirectories.Add([ordered]@{archivePath=$name;source=$directory.path;role=$set.role})};foreach($file in $set.tree.files){$name=$set.prefix+'/'+$file.relativePath;$sources.Add((Copy-StableFile $file.path (Join-Path $payload $name) $name $set.role))}}
 $normalClose=($binding.normalClose|ConvertTo-Json -Depth 12)|ConvertFrom-Json;$normalClose|Add-Member -NotePropertyName sourceReceiptSha256 -NotePropertyValue $binding.normalCloseReceiptSha256
 $networkAfter=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status,InterfaceDescription);if(@($networkAfter|Where-Object{$_.Status-eq'Up'}).Count){throw 'CLOSEOUT_NETWORK_CHANGED'}
 if((Get-ExecutionPolicy).ToString()-cne'Restricted'-or$null-ne$env:PSExecutionPolicyPreference-or@(Get-ExecutionPolicy -List|Where-Object{$_.ExecutionPolicy.ToString()-cne'Undefined'}).Count){throw 'CLOSEOUT_POLICY_CHANGED'}
 foreach($set in $trees){$again=if($set.role-ceq'runtime'){Get-PlainTree $set.root $root}else{Get-PlainTree $set.root};if(($again.files.relativePath-join"`n")-cne($set.tree.files.relativePath-join"`n")-or($again.directories.relativePath-join"`n")-cne($set.tree.directories.relativePath-join"`n")){throw 'CLOSEOUT_SOURCE_FILESET_CHANGED'}}
 $protection=[ordered]@{schemaVersion=1;run=$binding.run;round=16;workspaceId=$binding.workspaceId;normalClose=$normalClose;processes=$processes;network=$network;networkAfter=$networkAfter;networkDisconnected=$true;executionPolicy=$policy;sourceMaterials=$materials;directories=$directories;oldPinnedFiles=$oldPins;protectedEvidenceFiles=$evidence;preservedCases=$preserved;criticalPins=$critical;forbiddenBusinessEvidence=$forbidden;recoveredMappingAbsent=$true;steps=$binding.steps;oldCasesNotCopied=$true;sourceFilesNotMoved=$true;caseContentCopied=$true;step09Executed=$false;step10Executed=$false;round17Started=$false;outputFileCount=@($sources|Where-Object{$_.role-eq'output'}).Count}
 $manifest=[ordered]@{schemaVersion=1;kind='WB08_R16_STOP_CLOSEOUT';run=$binding.run;round=16;workspaceId=$binding.workspaceId;createdUtc=[datetime]::UtcNow.ToString('o');sources=@($sources.ToArray());directories=@($zipDirectories.ToArray());excluded=@($root);steps=$binding.steps;businessReplayed=$false;oldCasesCopied=$false;recoveredMappingAbsent=$true;sourceFilesNotMoved=$true}
 Write-NewJson (Join-Path $root 'collection-manifest.json') $manifest;Write-NewJson (Join-Path $root 'protection-after-stop.json') $protection
 Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zipPath=Join-Path $root 'r4-attempt16-stopped-evidence-20261116.zip';$zipStream=[IO.File]::Open($zipPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None);$zip=New-Object IO.Compression.ZipArchive($zipStream,[IO.Compression.ZipArchiveMode]::Create,$false)
 try{
  foreach($directory in $zipDirectories){$null=$zip.CreateEntry($directory.archivePath)}
  foreach($source in $sources){$entry=$zip.CreateEntry($source.archivePath,[IO.Compression.CompressionLevel]::Optimal);$input=[IO.File]::Open((Join-Path $payload $source.archivePath),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$output=$entry.Open();try{$input.CopyTo($output)}finally{$output.Dispose();$input.Dispose()}}
  foreach($name in @('collection-manifest.json','protection-after-stop.json','closeout-binding.json')){$entry=$zip.CreateEntry($name,[IO.Compression.CompressionLevel]::Optimal);$input=[IO.File]::OpenRead((Join-Path $root $name));$output=$entry.Open();try{$input.CopyTo($output)}finally{$output.Dispose();$input.Dispose()}}
 }finally{$zip.Dispose();$zipStream.Dispose()}
 if(@(Get-CandidateProcesses $binding.install).Count){throw 'CLOSEOUT_PRODUCT_STARTED_DURING_COLLECTION'}
 foreach($source in $sources){$after=Get-StableFile $source.source;if($after.bytes-ne$source.after.bytes-or$after.sha256-cne$source.after.sha256){throw 'CLOSEOUT_SOURCE_CHANGED_AFTER_SNAPSHOT'}}
 $zipInfo=Get-StableFile $zipPath;$result=[ordered]@{status='COLLECTED_STOPPED_R16_EVIDENCE';run=$binding.run;round=16;path=$zipPath;bytes=$zipInfo.bytes;sha256=$zipInfo.sha256;files=$sources.Count;directories=$zipDirectories.Count;metadataFiles=3;businessReplayed=$false;productStarted=$false;steps=$binding.steps;limits=@('Collection and protection checks do not pass failed step3 or unexecuted steps4-10.','No source deletion, move, rename, business retry or product start.')}
 Write-NewJson (Join-Path $root 'result.json') $result;$result
}catch{
 $failure=[ordered]@{status='CLOSEOUT_FAILED_CLOSED';run=$binding.run;round=16;utc=[datetime]::UtcNow.ToString('o');error=$_.Exception.Message;position=$_.InvocationInfo.PositionMessage;businessReplayed=$false;productStarted=$false}
 if([IO.Directory]::Exists($root)-and![IO.File]::Exists((Join-Path $root 'failure.json'))){Write-NewJson (Join-Path $root 'failure.json') $failure}
 throw
}
