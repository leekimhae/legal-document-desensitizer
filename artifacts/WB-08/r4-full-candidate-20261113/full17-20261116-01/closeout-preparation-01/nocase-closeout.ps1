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
function Get-CloseoutProtection($Binding){
 $dirs=@(foreach($old in $Binding.directories){$null=Assert-Plain $old.path;$id=[Step03CloseoutDirectoryId]::Read($old.path);$sddl=(Get-Acl -LiteralPath $old.path -ErrorAction Stop).Sddl;if((Normalize-DirectoryId $id)-cne(Normalize-DirectoryId $old.id)-or$sddl-cne$old.sddl){throw ('CLOSEOUT_OLD_DIRECTORY_CHANGED '+$old.path)};[ordered]@{path=$old.path;id=$id;sddl=$sddl;idMatch=$true;sddlMatch=$true}})
 $pins=@(foreach($old in $Binding.protectedFiles){$v=Get-StableFile $old.path;if($v.bytes-ne$old.bytes-or$v.sha256-cne$old.sha256){throw ('CLOSEOUT_PROTECTED_FILE_CHANGED '+$old.path)};[ordered]@{path=$old.path;bytes=$v.bytes;sha256=$v.sha256;match=$true}})
 $install=@(foreach($old in $Binding.installPins){$v=Get-StableFile $old.path;if($v.bytes-ne$old.bytes-or$v.sha256-cne$old.sha256){throw ('CLOSEOUT_INSTALL_CHANGED '+$old.path)};[ordered]@{path=$old.path;bytes=$v.bytes;sha256=$v.sha256;match=$true}})
 $cases=@(foreach($old in $Binding.preservedCases){$tree=Get-PlainTree $old.source;if($tree.files.Count-ne$old.files.Count){throw 'CLOSEOUT_OLD_CASE_FILESET_CHANGED'};$rows=@(foreach($expected in $old.files){$entry=@($tree.files|Where-Object{$_.relativePath-ceq$expected.relativePath});if($entry.Count-ne1){throw 'CLOSEOUT_OLD_CASE_FILESET_CHANGED'};$v=Get-StableFile $entry[0].path;if($v.bytes-ne$expected.bytes-or$v.sha256-cne$expected.sha256){throw 'CLOSEOUT_OLD_CASE_BYTES_CHANGED'};[ordered]@{relativePath=$expected.relativePath;bytes=$v.bytes;sha256=$v.sha256;match=$true}});[ordered]@{source=$old.source;files=$rows;pass=$true}})
 $materials=@(foreach($m in $Binding.materials){$source=Get-StableFile $m.sourcePath;$stored=Get-StableFile $m.storedPath;if($source.bytes-ne$m.sourceBytes-or$stored.bytes-ne$m.sourceBytes-or$source.sha256-cne$m.sourceSha256-or$stored.sha256-cne$m.sourceSha256){throw 'CLOSEOUT_CURRENT_ORIGINAL_CHANGED'};[ordered]@{sourcePath=$m.sourcePath;storedPath=$m.storedPath;materialId=$m.materialId;source=$source;stored=$stored;match=$true}})
 [ordered]@{directories=$dirs;protectedFiles=$pins;installPins=$install;preservedCases=$cases;sourceMaterials=$materials}
}

function Assert-NoCaseRuntimePaths([string[]]$Paths){
 $allowed=@('start-product','initial-casefield-readiness-observe-01','r17-control-close-after-failure','prestart-offline','stage-helper-libs','stage-external-tools','r4-full17-preflight-read')
 foreach($relative in $Paths){
  $leaf=[IO.Path]::GetFileName($relative.Replace('/','\'))
  if($leaf-imatch'^bridge-(.+)\.json$'){if($Matches[1]-notin$allowed){throw ('NOCASE_BUSINESS_BRIDGE_OR_UNKNOWN '+$relative)}}
  if($leaf-imatch'^(.+)\.claim\.json$'){if($Matches[1]-notin$allowed){throw ('NOCASE_BUSINESS_CLAIM_OR_UNKNOWN '+$relative)}}
  if($leaf-imatch'\.intent\.json$'-and$leaf-cne'product-launch.intent.json'){throw ('NOCASE_BUSINESS_INTENT '+$relative)}
  if($leaf-imatch'^(?:create-intent|parent-intent|positive-case|negative-case|import-intent|parse-proof|step0[1-9][-_].*|step10[-_].*)\.json$'){throw ('NOCASE_BUSINESS_DATA '+$relative)}
 }
}
function Assert-EmptyRound17Output([string]$Root){
 $tree=Get-PlainTree $Root;$names=@($tree.directories.relativePath|Sort-Object);$expected=@('','正例','负例')|Sort-Object
 if($tree.files.Count-ne0-or$names.Count-ne3-or($names-join'|')-cne($expected-join'|')){throw 'NOCASE_OUTPUT_NOT_TWO_EMPTY_PARENTS'}
 [ordered]@{path=$Root;empty=$true;files=0;directories=$names}
}
function Get-NoCaseProtection($Binding){
 $base=Get-CloseoutProtection $Binding
 $extra=@(foreach($root in $Binding.additionalRoots){
  $tree=Get-PlainTree $root;$expectedDirs=@($Binding.directories|Where-Object{$_.path-ieq$root-or$_.path.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)}|ForEach-Object{$_.path}|Sort-Object)
  $actualDirs=@($tree.directories.path|Sort-Object)
  if(($expectedDirs-join"`n")-cne($actualDirs-join"`n")){throw ('NOCASE_EXTRA_DIRECTORY_SET_DIFFERS '+$root)}
  $expectedFiles=@($Binding.additionalFrozenFiles|Where-Object{$_.path.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)}|Sort-Object path)
  if($tree.files.Count-ne$expectedFiles.Count-or(@($expectedFiles.path)-join"`n")-cne(@($tree.files.path|Sort-Object)-join"`n")){throw ('NOCASE_EXTRA_FILE_SET_DIFFERS '+$root)}
  $pins=@(foreach($row in $expectedFiles){$v=Get-StableFile $row.path;if($v.bytes-ne$row.bytes-or$v.sha256-cne$row.sha256){throw ('NOCASE_EXTRA_FILE_BYTES_DIFFERS '+$row.path)};[ordered]@{path=$row.path;bytes=$v.bytes;sha256=$v.sha256;match=$true}})
  [ordered]@{root=$root;directories=$actualDirs;files=$pins;exactSetMatch=$true}
 })
 [ordered]@{baseline=$base;additional=$extra}
}
function Get-NoCasePostStopState($Binding){
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;$session=(Get-Process -Id $PID).SessionId;$elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 $line=(Get-CimInstance Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop).CommandLine;$scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}})
 $context=[ordered]@{identity=$identity;session=$session;elevated=$elevated;psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=$scopes;commandLine=$line}
 if($identity-cne$Binding.product.identity-or$session-ne1-or$elevated-or$context.psVersion-notmatch'^5\.1\.'-or$context.apartment-cne'STA'-or$context.effectivePolicy-cne'Restricted'-or$null-ne$context.processPolicy-or$scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'-or$line-notmatch'(?i)-NoProfile\b'-or$line-notmatch'(?i)-NonInteractive\b'-or$line-notmatch'(?i)-STA\b'-or$line-notmatch'(?i)-WindowStyle\s+Hidden\b'-or$line-match'(?i)-(?:ExecutionPolicy|ep)\s+Bypass'){throw 'NOCASE_ORIGINAL_ORDINARY_CONTEXT_REQUIRED'}
 $processes=@(Get-CandidateProcesses $Binding.install);if($processes.Count){throw 'NOCASE_PRODUCT_PROCESSES_REMAIN'}
 $network=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status|Sort-Object Name);$expected=@($Binding.originalContext.network|Select-Object Name,Status|Sort-Object Name)
 if(!$network.Count-or@($network|Where-Object{$_.Status-cne'Disconnected'}).Count-or($network|ConvertTo-Json -Compress)-cne($expected|ConvertTo-Json -Compress)){throw 'NOCASE_ORIGINAL_NETWORK_DIFFERS'}
 [ordered]@{context=$context;network=$network;processes=$processes}
}
function Assert-NoCaseRuntimePins($Binding){foreach($pin in $Binding.runtimePins){$v=Get-StableFile (Join-Path $Binding.runDir $pin.name);if($v.bytes-ne$pin.bytes-or$v.sha256-cne$pin.sha256){throw ('NOCASE_RUNTIME_PIN_CHANGED '+$pin.name)}}}
function Assert-NoCaseSourceStable($Binding,$Tree,$Sources){
 $again=Get-PlainTree $Binding.runDir
 if((@($again.files.relativePath)-join"`n")-cne(@($Tree.files.relativePath)-join"`n")-or(@($again.directories.relativePath)-join"`n")-cne(@($Tree.directories.relativePath)-join"`n")){throw 'NOCASE_RUNTIME_SET_CHANGED'}
 Assert-NoCaseRuntimePaths @($again.files.relativePath)
 foreach($row in $Sources){$v=Get-StableFile $row.source;if($v.bytes-ne$row.after.bytes-or$v.sha256-cne$row.after.sha256){throw 'NOCASE_RUNTIME_BYTES_CHANGED'}}
 Assert-NoCaseRuntimePins $Binding
}
if($DefinitionsOnly){return}
if(!$BindingPath){throw 'NOCASE_BINDING_REQUIRED'}
$bindingBytes=[IO.File]::ReadAllBytes($BindingPath);$stream=[IO.MemoryStream]::new($bindingBytes);try{$bindingSha=Get-StreamHash $stream}finally{$stream.Dispose()}
if($bindingSha-cne'691e8ef3ac4f259c07f7851e18084d3b40476f21ff5ba79cc976a03cc963c13b'){throw 'NOCASE_BINDING_SHA_DIFFERS'}
$b=[Text.Encoding]::UTF8.GetString($bindingBytes)|ConvertFrom-Json
if($b.schemaVersion-ne1-or$b.kind-cne'WB08_R17_NOCASE_CLOSEOUT_BINDING'-or$b.run-cne'full17-20261116-01'-or$b.round-ne17-or$b.product.mainPid-ne3884-or$b.product.startedUtc-cne'2026-11-16T14:44:23.7573710Z'-or$b.businessReplayed-ne$false-or$b.caseCreated-ne$false-or$b.fullR4PassClaimed-ne$false-or$b.nextRoundAllowed-ne$false){throw 'NOCASE_EXACT_BINDING_REQUIRED'}
if($b.runDir-cne'C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01'-or$b.closeoutRoot-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r17-nocase-closeout-20261116-01'-or$b.outputRoot-cne'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次'-or$b.install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'-or[IO.Path]::GetFullPath($BindingPath)-cne(Join-Path $b.closeoutRoot 'closeout-binding.json')){throw 'NOCASE_EXACT_ROOTS_REQUIRED'}
if($b.directories.Count-ne197-or$b.protectedFiles.Count-ne12-or$b.installPins.Count-ne5-or$b.preservedCases.Count-ne3-or$b.additionalFrozenFiles.Count-ne651-or$b.additionalRoots.Count-ne3){throw 'NOCASE_PROTECTION_COUNTS'}
$root=$b.closeoutRoot;$null=Assert-Plain $root
try{
 if($b.normalClose.status-cne'CLOSED'-or$b.normalClose.before.pid-ne3884-or$b.normalClose.before.path-cne$b.product.exe-or$b.normalClose.normalCloseRequested-ne$true-or$b.normalClose.forceUsed-ne$false-or$b.normalClose.remaining.Count-or$b.normalClose.r4Step09Executed-ne$false){throw 'NOCASE_REAL_NORMAL_CLOSE_REQUIRED'}
 $state=Get-NoCasePostStopState $b;Assert-NoCaseRuntimePins $b;Initialize-CloseoutDirectoryId;$before=Get-NoCaseProtection $b;$output=Assert-EmptyRound17Output $b.outputRoot
 foreach($original in $b.hostOriginals){$v=Get-StableFile (Join-Path $root $original.name);if($v.bytes-ne$original.bytes-or$v.sha256-cne$original.sha256-or$original.provenance-cne'HOST_ONLY_ORIGINAL_NOT_GUEST_ORIGIN'){throw 'NOCASE_HOST_ORIGINAL_CHANGED'}}
 $tree=Get-PlainTree $b.runDir;Assert-NoCaseRuntimePaths @($tree.files.relativePath)
 Write-NewJson (Join-Path $root 'collection.claim.json') ([ordered]@{run=$b.run;bindingSha256=$bindingSha;businessReplayed=$false})
 $sources=New-Object 'Collections.Generic.List[object]';$dirs=New-Object 'Collections.Generic.List[object]';$payload=Join-Path $root 'payload'
 foreach($d in $tree.directories){$name='runtime/'+$(if($d.relativePath){$d.relativePath+'/'}else{''});[void][IO.Directory]::CreateDirectory((Join-Path $payload $name));$dirs.Add([ordered]@{archivePath=$name;source=$d.path;role='runtime'})}
 foreach($file in $tree.files){$name='runtime/'+$file.relativePath;$sources.Add((Copy-StableFile $file.path (Join-Path $payload $name) $name 'runtime'))}
 Assert-NoCaseSourceStable $b $tree $sources.ToArray();$after=Get-NoCaseProtection $b
 if(($before|ConvertTo-Json -Depth 64 -Compress)-cne($after|ConvertTo-Json -Depth 64 -Compress)){throw 'NOCASE_OLD_PROTECTION_CHANGED_DURING_COPY'}
 $outputAfter=Assert-EmptyRound17Output $b.outputRoot;$stateAfter=Get-NoCasePostStopState $b
 $protection=[ordered]@{schemaVersion=1;kind='WB08_R17_NOCASE_PROTECTION';run=$b.run;product=$b.product;normalClose=$b.normalClose;normalCloseReceiptSha256=$b.normalCloseReceiptSha256;firstStop=$b.firstStop;before=$before;after=$after;state=$state;stateAfter=$stateAfter;output=$outputAfter;stable=$true;caseCreated=$false;businessReplayed=$false;oldCasesCopied=$false;fullR4PassClaimed=$false}
 $manifest=[ordered]@{schemaVersion=1;kind='WB08_R17_NOCASE_COLLECTION';run=$b.run;createdUtc=[DateTime]::UtcNow.ToString('o');sources=@($sources.ToArray());directories=@($dirs.ToArray());hostOriginals=$b.hostOriginals;runtimeRoot=$b.runDir;excluded=@();sourceFilesNotMoved=$true;caseCreated=$false;businessReplayed=$false;oldCasesCopied=$false;fullR4PassClaimed=$false}
 Write-NewJson (Join-Path $root 'collection-manifest.json') $manifest;Write-NewJson (Join-Path $root 'protection-after-stop.json') $protection
 Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zipPath=Join-Path $root 'round17-nocase-evidence.zip';$stream=[IO.File]::Open($zipPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None);$zip=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
 try{
  foreach($d in $dirs){$null=$zip.CreateEntry($d.archivePath)};$null=$zip.CreateEntry('host-originals/')
  foreach($source in $sources){$entry=$zip.CreateEntry($source.archivePath,[IO.Compression.CompressionLevel]::Optimal);$input=[IO.File]::OpenRead((Join-Path $payload $source.archivePath));$out=$entry.Open();try{$input.CopyTo($out)}finally{$out.Dispose();$input.Dispose()}}
  foreach($name in @('collection-manifest.json','protection-after-stop.json','closeout-binding.json','host-originals/r4-start.once.json','host-originals/first-stop.json')){$entry=$zip.CreateEntry($name,[IO.Compression.CompressionLevel]::Optimal);$input=[IO.File]::OpenRead((Join-Path $root $name));$out=$entry.Open();try{$input.CopyTo($out)}finally{$out.Dispose();$input.Dispose()}}
 }finally{$zip.Dispose();$stream.Dispose()}
 Assert-NoCaseSourceStable $b $tree $sources.ToArray();$final=Get-NoCaseProtection $b
 if(($after|ConvertTo-Json -Depth 64 -Compress)-cne($final|ConvertTo-Json -Depth 64 -Compress)){throw 'NOCASE_OLD_PROTECTION_CHANGED_AFTER_ZIP'}
 $null=Assert-EmptyRound17Output $b.outputRoot;$finalState=Get-NoCasePostStopState $b
 foreach($original in $b.hostOriginals){$v=Get-StableFile (Join-Path $root $original.name);if($v.bytes-ne$original.bytes-or$v.sha256-cne$original.sha256){throw 'NOCASE_HOST_ORIGINAL_CHANGED_AFTER_ZIP'}}
 $v=Get-StableFile $zipPath;$result=[ordered]@{schemaVersion=1;status='COLLECTED_R17_NOCASE_EVIDENCE';run=$b.run;path=$zipPath;bytes=$v.bytes;sha256=$v.sha256;files=$sources.Count;directories=$dirs.Count;metadataFiles=5;metadataDirectories=1;sourceStableAfterZip=$true;protectionStableAfterZip=$true;stateAfter=$finalState;outputEmptyAfterZip=$true;businessReplayed=$false;productStarted=$false;caseCreated=$false;oldCasesCopied=$false;fullR4PassClaimed=$false;crcValidation='HOST_VERIFIER_REQUIRED';businessResult='ORIGINAL_FIRST_STEP_FAIL_RETAINED'}
 Write-NewJson (Join-Path $root 'result.json') $result;$result
}catch{if([IO.Directory]::Exists($root)-and![IO.File]::Exists((Join-Path $root 'failure.json'))){Write-NewJson (Join-Path $root 'failure.json') ([ordered]@{status='NOCASE_CLOSEOUT_FAILED_CLOSED';run=$b.run;error=$_.Exception.Message;position=$_.InvocationInfo.PositionMessage;businessReplayed=$false;productStarted=$false;caseCreated=$false;fullR4PassClaimed=$false})};throw}
