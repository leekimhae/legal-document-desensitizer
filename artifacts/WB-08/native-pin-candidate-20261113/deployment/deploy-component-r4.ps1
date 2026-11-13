# One fixed Interactive/Limited R4 environment deployment. Not a product installer.
param()
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$Scope=@{
 GuestRoot='C:\Users\Public\Documents\WB08-Acceptance'
 ToolRoot='C:\Users\Public\Documents\WB08-Acceptance\tools\component-r4-20261113'
 NewRoot='C:\WB08独立验收-R4-20261113'
 Outer='WB08终测-20261112'
 Identity='DESKTOP-NTBK127\小李'
 Sid='S-1-5-21-2495684262-3924623351-999977332-1001'
 Profile='C:\Users\小李'
 ManifestSha='7ff815b18515ec9895c8ab44335e318b3db8a5d1c8499386629ed8eabcc262d6'; ManifestBytes=4242
 ZipSha='a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a'
 ZipBytes=[long]2352511633; ZipCount=30475; ExpandedBytes=[long]3848920094
 SoftwareFiles=30448; SoftwareBytes=[long]3848758592
}
$Scope.ZipPath=Join-Path $Scope.GuestRoot 'manual-inbox\WB08-完整复测-20261112.zip'
$Scope.OverlayRoot=Join-Path $Scope.ToolRoot 'overlay'
$Scope.SoftwareRoot=Join-Path $Scope.NewRoot ($Scope.Outer+'\软件\法律文书脱敏助手-便携版')
$Scope.ReportPath=Join-Path $Scope.GuestRoot 'results\component-deployment-r4-20261113.json'
$Scope.StdoutPath=Join-Path $Scope.GuestRoot 'results\component-deployment-r4-20261113.stdout.log'
$Scope.StderrPath=Join-Path $Scope.GuestRoot 'results\component-deployment-r4-20261113.stderr.log'
function Get-TokenFacts {
$native=@"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class WB08TokenReader {
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,int bytes,out int needed);
 [DllImport("advapi32.dll",SetLastError=true)] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
 [DllImport("advapi32.dll",SetLastError=true)] static extern IntPtr GetSidSubAuthority(IntPtr sid,uint index);
 static IntPtr ReadBuffer(IntPtr token,int kind) {
  int needed; GetTokenInformation(token,kind,IntPtr.Zero,0,out needed);
  if(needed<=0) throw new Win32Exception(Marshal.GetLastWin32Error());
  IntPtr p=Marshal.AllocHGlobal(needed);
  if(!GetTokenInformation(token,kind,p,needed,out needed)){int e=Marshal.GetLastWin32Error();Marshal.FreeHGlobal(p);throw new Win32Exception(e);}
  return p;
 }
 static int ReadDword(IntPtr token,int kind) {IntPtr p=ReadBuffer(token,kind);try{return Marshal.ReadInt32(p);}finally{Marshal.FreeHGlobal(p);}}
 static int ReadIntegrity(IntPtr token) {
  IntPtr p=ReadBuffer(token,25);
  try {
   IntPtr sid=Marshal.ReadIntPtr(p), countPtr=GetSidSubAuthorityCount(sid);
   if(countPtr==IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
   byte count=Marshal.ReadByte(countPtr);
   if(count==0) throw new InvalidOperationException("EMPTY_INTEGRITY_SID");
   IntPtr rid=GetSidSubAuthority(sid,(uint)(count-1));
   if(rid==IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
   return Marshal.ReadInt32(rid);
  } finally{Marshal.FreeHGlobal(p);}
 }
 public static int[] Read() {
  IntPtr token;
  if(!OpenProcessToken(GetCurrentProcess(),0x0008,out token)) throw new Win32Exception(Marshal.GetLastWin32Error());
  try{return new int[]{ReadDword(token,20),ReadDword(token,18),ReadIntegrity(token)};}
  finally{CloseHandle(token);}
 }
}
"@
 Add-Type -TypeDefinition $native -Language CSharp -ErrorAction Stop
 $token=[WB08TokenReader]::Read()
 $id=[Security.Principal.WindowsIdentity]::GetCurrent()
 $p=[Security.Principal.WindowsPrincipal]::new($id)
 return [pscustomobject]@{identity=$id.Name;userProfile=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile);pid=$PID;sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId;isInRoleAdministrator=$p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);tokenElevation=($token[0] -ne 0);tokenElevationType=$token[1];tokenIntegrityRid=$token[2];userInteractive=[Environment]::UserInteractive}
}
function ConvertTo-WindowsArgument([string]$Value) {
 $b=[Text.StringBuilder]::new();[void]$b.Append('"');$slashes=0
 foreach($ch in $Value.ToCharArray()){
  if($ch -eq [char]92){$slashes++;continue}
  if($ch -eq [char]34){[void]$b.Append([char]92,($slashes*2+1));[void]$b.Append($ch);$slashes=0;continue}
  if($slashes){[void]$b.Append([char]92,$slashes);$slashes=0}
  [void]$b.Append($ch)
 }
 if($slashes){[void]$b.Append([char]92,($slashes*2))}
 [void]$b.Append('"');return $b.ToString()
}
function Read-PackageCheck([string]$StdoutPath,[int]$ExitCode) {
 $answer=[ordered]@{passed=$false;markerCount=0;parsed=$false;checks=$null;report=$null}
 try{
  $marker='T09.3-SELF-CHECK '
  $lines=@([IO.File]::ReadAllLines($StdoutPath,[Text.Encoding]::UTF8)|Where-Object{$_.StartsWith($marker,[StringComparison]::Ordinal)})
  $answer.markerCount=$lines.Count;if($lines.Count -ne 1){return [pscustomobject]$answer}
  $r=$lines[0].Substring($marker.Length)|ConvertFrom-Json -ErrorAction Stop
  $answer.parsed=$true;$answer.report=$r
  $checks=[ordered]@{
   exitZero=($ExitCode -eq 0);okMarker=($r.conclusion -ceq 'PORTABLE-SELF-CHECK-OK')
   noProblems=($null -ne $r.problems -and @($r.problems).Count -eq 0)
   noMissing=($r.counts.missingEntries -eq 0);noMismatch=($r.counts.mismatchedEntries -eq 0);verifiedPositive=($r.counts.verifiedEntries -gt 0)
   electron=($r.runtime.electron.status -eq 0 -and $r.runtime.electron.insideRoot -eq $true)
   python=($r.runtime.python.status -eq 0 -and $r.runtime.python.insideRoot -eq $true)
   engine=($r.engine.status -eq 0 -and $r.engine.coreInsideRoot -eq $true -and $r.engine.report.findingCount -eq 1 -and (@($r.engine.report.categoriesFound) -join ',') -ceq 'email')
   launchInside=($r.rootIsLauncherParent -eq $true -and $r.launch.programInsideRoot -eq $true -and $r.launch.argumentsInsideRoot -eq $true -and $r.launch.applicationManifestPresent -eq $true)
  }
  $answer.checks=$checks;$answer.passed=(@($checks.Values|Where-Object{$_ -ne $true}).Count -eq 0)
 }catch{$answer.errorCode='SELF_CHECK_JSON_INVALID'}
 return [pscustomobject]$answer
}
$Pinned=@'
[{"path":"out/native/MineruHost.exe","before":{"bytes":71680,"sha256":"f8c0963720ebe8d03e2b8e7107fe28ce351cd5a51acd196174e41e694b10ad8e"},"after":{"bytes":71680,"sha256":"4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789"},"payload":"software-overlay/out/native/MineruHost.exe"},{"path":"references/mineru/ocr-policy.json","before":{"bytes":341,"sha256":"bbb3184e1699223fcf89f365fa46859a234a1baa113becd52094fc46da80b8cb"},"after":{"bytes":415,"sha256":"88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6"},"payload":"software-overlay/references/mineru/ocr-policy.json"},{"path":"使用说明.txt","before":{"bytes":2405,"sha256":"415466a03069657a1627cf5bdb9c4e0d64c24835443b13aeac8f25e06fe79265"},"after":{"bytes":2405,"sha256":"4e57c338e3719dab59930f1e9de990104f18791369d5af49f26a4bca96f8b274"},"payload":"software-overlay/使用说明.txt"},{"path":"便携清单.json","before":{"bytes":7230805,"sha256":"893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4"},"after":{"bytes":7230805,"sha256":"8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997"},"payload":"software-overlay/便携清单.json"}]
'@ | ConvertFrom-Json

function Assert-PlainChain([string]$Path) {
 $cursor=[IO.Path]::GetFullPath($Path)
 while($cursor){
  try { $attributes=[IO.File]::GetAttributes($cursor) }
  catch [IO.FileNotFoundException] { $attributes=$null }
  catch [IO.DirectoryNotFoundException] { $attributes=$null }
  if($null -ne $attributes -and ($attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'REPARSE_POINT_REJECTED'}
  $parent=[IO.Path]::GetDirectoryName($cursor); if($parent -eq $cursor){break};$cursor=$parent
 }
}
function Get-StreamSha([IO.Stream]$Stream) {
 $Stream.Position=0;$h=[Security.Cryptography.SHA256]::Create()
 try{$value=([BitConverter]::ToString($h.ComputeHash($Stream))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
 $Stream.Position=0;return $value
}
function Assert-StreamPin([IO.Stream]$Stream,$Pin,[string]$Label) {
 if($Stream.Length -ne [long]$Pin.bytes -or (Get-StreamSha $Stream) -cne [string]$Pin.sha256){throw ($Label+'_PIN_MISMATCH')}
}
function Open-PinnedRead([string]$Path,$Pin,[string]$Label) {
 Assert-PlainChain $Path
 $stream=[IO.FileStream]::new($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{Assert-StreamPin $stream $Pin $Label;return $stream}catch{$stream.Dispose();throw}
}
function Assert-Identity($Facts) {
 if($Facts.identity -cne $Scope.Identity -or $Facts.sid -cne $Scope.Sid -or $Facts.userProfile -ine $Scope.Profile -or
  $Facts.sessionId -ne 1 -or $Facts.userInteractive -ne $true -or $Facts.tokenElevation -ne $false -or
  $Facts.isInRoleAdministrator -ne $false -or $Facts.tokenIntegrityRid -ne 8192){throw 'FIXED_ORDINARY_INTERACTIVE_IDENTITY_REQUIRED'}
}
function Assert-RootAcl([string]$OwnerSid,$Rules,[string[]]$GroupSids) {
 if($OwnerSid -cne $Scope.Sid){throw 'NEW_ROOT_OWNER_SID_REQUIRED'}
 $modify=[Security.AccessControl.FileSystemRights]::Modify;$allow=$false
 foreach($rule in $Rules){
  $sid=[string]$rule.IdentityReference.Value
  if($rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and $sid -ceq $Scope.Sid -and
   (($rule.FileSystemRights -band $modify) -eq $modify)){$allow=$true}
  if($rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Deny -and
   ($sid -ceq $Scope.Sid -or $sid -eq 'S-1-1-0' -or $GroupSids -contains $sid) -and
   (($rule.FileSystemRights -band $modify) -ne 0)){throw 'NEW_ROOT_MODIFY_DENIED'}
 }
 if(-not $allow){throw 'NEW_ROOT_EXPLICIT_USER_MODIFY_REQUIRED'}
}
function Assert-NewRoot {
 Assert-PlainChain $Scope.NewRoot
 if(-not [IO.Directory]::Exists($Scope.NewRoot)){throw 'PRECREATED_NEW_ROOT_REQUIRED'}
 if(@([IO.Directory]::EnumerateFileSystemEntries($Scope.NewRoot)).Count -ne 0){throw 'EMPTY_NEW_ROOT_REQUIRED'}
 $acl=[IO.Directory]::GetAccessControl($Scope.NewRoot)
 $id=[Security.Principal.WindowsIdentity]::GetCurrent()
 $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
 Assert-RootAcl $owner @($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) @($id.Groups|ForEach-Object{$_.Value})
}
function Get-ZipDestination([string]$Name) {
 if(-not $Name -or $Name.Contains('\') -or $Name -match '[<>:"|?*]' -or -not $Name.StartsWith(($Scope.Outer+'/'),[StringComparison]::Ordinal)){throw 'ZIP_UNSAFE_PATH'}
 foreach($ch in $Name.ToCharArray()){if([int]$ch -lt 32 -or [int]$ch -eq 127){throw 'ZIP_UNSAFE_PATH'}}
 foreach($part in $Name.Split('/')){
  if(-not $part -or $part -eq '.' -or $part -eq '..' -or $part.EndsWith('.') -or $part.EndsWith(' ') -or
   $part -match '^(?i:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)'){throw 'ZIP_UNSAFE_PATH'}
 }
 $destination=[IO.Path]::GetFullPath((Join-Path $Scope.NewRoot $Name.Replace('/','\')))
 if(-not $destination.StartsWith(($Scope.NewRoot+'\'),[StringComparison]::OrdinalIgnoreCase)){throw 'ZIP_PATH_ESCAPE'}
 return $destination
}
function Get-ZipPlan($Archive) {
 if($Archive.Entries.Count -ne $Scope.ZipCount){throw 'ZIP_ENTRY_COUNT_MISMATCH'}
 $names=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 $plan=New-Object System.Collections.Generic.List[object];$total=[long]0
 foreach($entry in $Archive.Entries){
  $destination=Get-ZipDestination $entry.FullName
  $kind=($entry.ExternalAttributes -shr 16) -band 61440
  if(($kind -ne 0 -and $kind -ne 32768) -or ($entry.ExternalAttributes -band 16)){throw 'ZIP_NONREGULAR_ENTRY'}
  if(-not $names.Add($entry.FullName)){throw 'ZIP_DUPLICATE_PATH'}
  $total+=$entry.Length;if($total -gt $Scope.ExpandedBytes){throw 'ZIP_EXPANDED_BYTES_MISMATCH'}
  $plan.Add([pscustomobject]@{entry=$entry;destination=$destination})
 }
 foreach($name in $names){$prefix=$name;while($prefix.Contains('/')){$prefix=$prefix.Substring(0,$prefix.LastIndexOf('/'));if($names.Contains($prefix)){throw 'ZIP_FILE_DIRECTORY_COLLISION'}}}
 if($total -ne $Scope.ExpandedBytes){throw 'ZIP_EXPANDED_BYTES_MISMATCH'}
 return ,$plan.ToArray()
}
function Expand-PinnedArchive($Archive) {
 $plan=Get-ZipPlan $Archive;$count=0
 foreach($item in $plan){
  Assert-PlainChain $item.destination
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($item.destination));Assert-PlainChain $item.destination
  $target=[IO.FileStream]::new($item.destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  $source=$null
  try{$source=$item.entry.Open();$source.CopyTo($target,65536);$target.Flush($true);if($target.Length -ne $item.entry.Length){throw 'ZIP_EXTRACTED_LENGTH_MISMATCH'}}
  finally{if($source){$source.Dispose()};$target.Dispose()}
  $count++
  if(($count % 1000) -eq 0){$script:Report.extractedFiles=$count;Write-DeploymentReport}
 }
 return $count
}
function Assert-ComponentManifest($Manifest) {
 if($Manifest.task -cne 'WB08-NATIVE-NOMODEL-COMPONENT-20261113' -or $Manifest.entries.Count -ne 4 -or
  $Manifest.softwareFiles -ne 30448 -or $Manifest.softwareBytes -ne 3848758592 -or
  $Manifest.instructions.completeCandidate -ne $false -or $Manifest.productionReady -ne $false){throw 'COMPONENT_SCOPE_MISMATCH'}
 for($i=0;$i -lt 4;$i++){
  $actual=$Manifest.entries[$i];$expected=$Pinned[$i]
  if($actual.path -cne $expected.path -or $actual.payload -cne ('software-overlay/'+$expected.path) -or
   $actual.before.bytes -ne $expected.before.bytes -or $actual.before.sha256 -cne $expected.before.sha256 -or
   $actual.after.bytes -ne $expected.after.bytes -or $actual.after.sha256 -cne $expected.after.sha256){throw 'COMPONENT_ENTRY_PIN_MISMATCH'}
 }
}
function Assert-OverlayMembers {
 Assert-PlainChain $Scope.OverlayRoot
 $expected=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 $directories=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 foreach($entry in $Pinned){
  [void]$expected.Add($entry.path);$prefix=$entry.path
  while($prefix.Contains('/')){$prefix=$prefix.Substring(0,$prefix.LastIndexOf('/'));[void]$directories.Add($prefix)}
 }
 $stack=[Collections.Generic.Stack[string]]::new();$stack.Push($Scope.OverlayRoot);$count=0
 while($stack.Count){
  foreach($path in [IO.Directory]::EnumerateFileSystemEntries($stack.Pop())){
   Assert-PlainChain $path;$relative=$path.Substring($Scope.OverlayRoot.Length+1).Replace('\','/')
   if(([IO.File]::GetAttributes($path)) -band [IO.FileAttributes]::Directory){
    if(-not $directories.Contains($relative)){throw 'OVERLAY_DIRECTORY_SET_MISMATCH'};$stack.Push($path)
   }else{if(-not $expected.Remove($relative)){throw 'OVERLAY_FILE_SET_MISMATCH'};$count++}
  }
 }
 if($count -ne 4 -or $expected.Count -ne 0){throw 'OVERLAY_FILE_SET_MISMATCH'}
}
function Open-OverlaySources {
 Assert-OverlayMembers
 $sources=New-Object System.Collections.Generic.List[object]
 try{foreach($entry in $Pinned){$sources.Add((Open-PinnedRead (Join-Path $Scope.OverlayRoot $entry.path.Replace('/','\')) $entry.after 'OVERLAY_SOURCE'))}}
 catch{foreach($stream in $sources){$stream.Dispose()};throw}
 return ,$sources.ToArray()
}
function Apply-FixedOverlay($LockedSources=$null) {
 $sources=New-Object System.Collections.Generic.List[object];$targets=New-Object System.Collections.Generic.List[object]
 $ownsSources=($null -eq $LockedSources)
 try{
  if($ownsSources){$LockedSources=Open-OverlaySources}
  if($LockedSources.Count -ne 4){throw 'OVERLAY_LOCK_COUNT_MISMATCH'}
  # Validate and lock ALL four sources and original targets before the first write.
  for($i=0;$i -lt 4;$i++){
   $entry=$Pinned[$i];$source=$LockedSources[$i];Assert-StreamPin $source $entry.after 'OVERLAY_SOURCE';$sources.Add($source)
   $path=Join-Path $Scope.SoftwareRoot $entry.path.Replace('/','\');Assert-PlainChain $path
   $target=[IO.FileStream]::new($path,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None);$targets.Add($target)
   Assert-StreamPin $target $entry.before 'A4_BEFORE'
  }
  for($i=0;$i -lt 4;$i++){
   $sources[$i].Position=0;$targets[$i].Position=0;$targets[$i].SetLength([long]$Pinned[$i].after.bytes)
   $sources[$i].CopyTo($targets[$i],65536);$targets[$i].Flush($true)
   Assert-StreamPin $targets[$i] $Pinned[$i].after 'OVERLAY_AFTER'
  }
 }finally{foreach($stream in $targets){$stream.Dispose()};if($ownsSources -and $null -ne $LockedSources){foreach($stream in $LockedSources){$stream.Dispose()}}}
 return 4
}
function Read-DeploymentOwners {
 $rows=New-Object System.Collections.Generic.List[object]
 foreach($relative in @('','out/native','runtime/electron','.runtime/python','.runtime/markitdown-0.1.7','.runtime/mineru-3.4.5-cpu/python','python-core','python-core/desensitizer_core','tools','tools/mineru','references/mineru')){
  $path=if($relative){Join-Path $Scope.SoftwareRoot $relative.Replace('/','\')}else{$Scope.SoftwareRoot}
  Assert-PlainChain $path;$owner=[IO.Directory]::GetAccessControl($path).GetOwner([Security.Principal.SecurityIdentifier]).Value
  $rows.Add([pscustomobject]@{path=$path;kind='directory';ownerSid=$owner})
  if($owner -cne $Scope.Sid){throw 'DEPLOYED_DIRECTORY_OWNER_SID_MISMATCH'}
 }
 foreach($entry in $Pinned){
  $path=Join-Path $Scope.SoftwareRoot $entry.path.Replace('/','\');Assert-PlainChain $path
  $owner=[IO.File]::GetAccessControl($path).GetOwner([Security.Principal.SecurityIdentifier]).Value
  $rows.Add([pscustomobject]@{path=$path;kind='file';ownerSid=$owner})
  if($owner -cne $Scope.Sid){throw 'DEPLOYED_FILE_OWNER_SID_MISMATCH'}
 }
 return ,$rows.ToArray()
}
function Measure-SoftwareTree {
 $stack=[Collections.Generic.Stack[string]]::new();$stack.Push($Scope.SoftwareRoot);$count=0;$total=[long]0
 while($stack.Count){
  $directory=$stack.Pop();Assert-PlainChain $directory
  foreach($path in [IO.Directory]::EnumerateFileSystemEntries($directory)){
   $attributes=[IO.File]::GetAttributes($path);if($attributes -band [IO.FileAttributes]::ReparsePoint){throw 'SOFTWARE_REPARSE_POINT'}
   if($attributes -band [IO.FileAttributes]::Directory){$stack.Push($path)}else{$count++;$total+=([IO.FileInfo]$path).Length}
   if($count -gt $Scope.SoftwareFiles -or $total -gt $Scope.SoftwareBytes){throw 'SOFTWARE_TOTALS_MISMATCH'}
  }
 }
 if($count -ne $Scope.SoftwareFiles -or $total -ne $Scope.SoftwareBytes){throw 'SOFTWARE_TOTALS_MISMATCH'}
 return [pscustomobject]@{files=$count;bytes=$total}
}
function Write-DeploymentReport {
 $script:Report.updatedAtUtc=[DateTimeOffset]::UtcNow.ToString('o')
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($script:Report|ConvertTo-Json -Depth 18))
 # A read-only guard continuously denies delete/rename. Short-lived write
 # handles let ordinary readers observe PENDING between progress updates.
 $writer=[IO.FileStream]::new($Scope.ReportPath,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$writer.SetLength(0);$writer.Write($bytes,0,$bytes.Length);$writer.Flush($true)}finally{$writer.Dispose()}
}
function Invoke-CapturedNaturalProcess([string]$FilePath,[string[]]$Arguments,[string]$WorkingDirectory,[string]$StdoutPath,[string]$StderrPath) {
 $process=$null;$stdout=$null;$stderr=$null;$outTask=$null;$errTask=$null;$started=$false
 try{
  Assert-PlainChain $StdoutPath;Assert-PlainChain $StderrPath
  $stdout=[IO.FileStream]::new($StdoutPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  $stderr=[IO.FileStream]::new($StderrPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
  $info=[Diagnostics.ProcessStartInfo]::new();$info.FileName=$FilePath;$info.WorkingDirectory=$WorkingDirectory
  $info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
  $info.Arguments=(@($Arguments|ForEach-Object{ConvertTo-WindowsArgument $_}) -join ' ')
  [void]$info.EnvironmentVariables.Remove('NODE_OPTIONS');[void]$info.EnvironmentVariables.Remove('NODE_PATH');$info.EnvironmentVariables['ELECTRON_RUN_AS_NODE']='1'
  $process=[Diagnostics.Process]::new();$process.StartInfo=$info
  if(-not $process.Start()){throw 'SELFCHECK_PROCESS_START_FAILED'};$started=$true
  $outTask=$process.StandardOutput.BaseStream.CopyToAsync($stdout);$errTask=$process.StandardError.BaseStream.CopyToAsync($stderr)
  $script:Report.mainProcess=[ordered]@{pid=$process.Id;naturalExit=$false;captureComplete=$false;status='PENDING'};Write-DeploymentReport
  $process.WaitForExit();[void]$outTask.GetAwaiter().GetResult();[void]$errTask.GetAwaiter().GetResult();$stdout.Flush($true);$stderr.Flush($true)
  return [pscustomobject]@{pid=$process.Id;exitCode=$process.ExitCode;naturalExit=$true;captureComplete=$true;stdoutPath=$StdoutPath;stderrPath=$StderrPath;stdoutBytes=$stdout.Length;stderrBytes=$stderr.Length}
 }finally{
  # A running process is always allowed to end naturally, even if capture failed.
  if($started -and -not $process.HasExited){$process.WaitForExit()}
  if($outTask){try{[void]$outTask.GetAwaiter().GetResult()}catch{}};if($errTask){try{[void]$errTask.GetAwaiter().GetResult()}catch{}}
  if($stdout){$stdout.Dispose()};if($stderr){$stderr.Dispose()};if($process){$process.Dispose()}
 }
}

$script:ReportStream=$null;$zipStream=$null;$archive=$null;$manifestStream=$null;$overlayStreams=$null;$exitCode=1
$script:Report=[ordered]@{schemaVersion=1;kind='WB08_FIXED_R4_NOMODEL_COMPONENT_DEPLOYMENT';status='PENDING';stage='preflight';startedAtUtc=[DateTimeOffset]::UtcNow.ToString('o');updatedAtUtc=$null;identity=$null;newRoot=$Scope.NewRoot;softwareRoot=$Scope.SoftwareRoot;componentManifestSha256=$Scope.ManifestSha;sourceZipSha256=$null;extractedFiles=0;overlayFiles=0;softwareTotals=$null;mainProcess=$null;packageCheck=$null;error=$null;selfcheckOnly=$true;nativeLifecycleInvoked=$false;ocrInvoked=$false;completeCandidate=$false;functionalAcceptance=$false;formalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
try{
 if($args.Count -ne 0){throw 'NO_ARGUMENTS_ALLOWED'}
 if([IO.Path]::GetFullPath($PSCommandPath) -ine (Join-Path $Scope.ToolRoot 'deploy-component-r4.ps1')){throw 'FIXED_CHILD_PATH_REQUIRED'}
 Assert-PlainChain $Scope.ToolRoot;Assert-PlainChain $Scope.ReportPath
 if(-not [IO.Directory]::Exists((Join-Path $Scope.GuestRoot 'results'))){throw 'PREEXISTING_RESULTS_DIRECTORY_REQUIRED'}
 $reservation=[IO.FileStream]::new($Scope.ReportPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::ReadWrite)
 try{$script:ReportStream=[IO.FileStream]::new($Scope.ReportPath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)}finally{$reservation.Dispose()}
 Write-DeploymentReport
 $facts=Get-TokenFacts;$facts|Add-Member -NotePropertyName sid -NotePropertyValue ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
 $script:Report.identity=$facts;Assert-Identity $facts;Assert-NewRoot
 if([IO.File]::Exists($Scope.StdoutPath) -or [IO.File]::Exists($Scope.StderrPath)){throw 'NEW_LOG_PATHS_REQUIRED'}
 $manifestStream=Open-PinnedRead (Join-Path $Scope.ToolRoot 'component-manifest.json') @{bytes=$Scope.ManifestBytes;sha256=$Scope.ManifestSha} 'COMPONENT_MANIFEST'
 $reader=[IO.StreamReader]::new($manifestStream,[Text.Encoding]::UTF8,$true,4096,$true)
 try{$component=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()};Assert-ComponentManifest $component
 $overlayStreams=Open-OverlaySources
 $script:Report.stage='source-zip-hash';Write-DeploymentReport
 $zipStream=Open-PinnedRead $Scope.ZipPath @{bytes=$Scope.ZipBytes;sha256=$Scope.ZipSha} 'A4_ZIP'
 $script:Report.sourceZipSha256=$Scope.ZipSha
 Add-Type -AssemblyName System.IO.Compression
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 # The exact same locked FileStream is handed to ZipArchive. No second path open.
 $archive=[IO.Compression.ZipArchive]::new($zipStream,[IO.Compression.ZipArchiveMode]::Read,$true)
 $script:Report.stage='extract';Write-DeploymentReport
 $script:Report.extractedFiles=Expand-PinnedArchive $archive
 $script:Report.stage='overlay';Write-DeploymentReport
 $script:Report.overlayFiles=Apply-FixedOverlay $overlayStreams
 $script:Report.softwareTotals=Measure-SoftwareTree
 $script:Report.ownerReadback=Read-DeploymentOwners
 $electron=Join-Path $Scope.SoftwareRoot 'runtime\electron\electron.exe';$launcher=Join-Path $Scope.SoftwareRoot 'tools\portable-start.mjs'
 Assert-PlainChain $electron;Assert-PlainChain $launcher
 $script:Report.stage='self-check';Write-DeploymentReport
 $main=Invoke-CapturedNaturalProcess $electron @($launcher,'--self-check') $Scope.SoftwareRoot $Scope.StdoutPath $Scope.StderrPath
 $script:Report.mainProcess=$main;$check=Read-PackageCheck $Scope.StdoutPath $main.exitCode;$script:Report.packageCheck=$check
 if(-not $main.naturalExit -or -not $main.captureComplete -or $main.exitCode -ne 0 -or -not $check.passed){throw 'NATURAL_PACKAGECHECK_PASS_REQUIRED'}
 if($check.report.counts.verifiedEntries -ne 30447){throw 'PACKAGECHECK_VERIFIED_COUNT_MISMATCH'}
 $script:Report.softwareTotals=Measure-SoftwareTree
 $script:Report.ownerReadback=Read-DeploymentOwners
 $script:Report.status='DEPLOYED_NOMODEL_PACKAGECHECK_PASS';$script:Report.stage='finished';$exitCode=0
}catch{
 $script:Report.status='FAILED_RETAIN_ALL';$script:Report.error=[ordered]@{message=$_.Exception.Message;type=$_.Exception.GetType().FullName};Write-Error -Message $_.Exception.Message -ErrorAction Continue
}finally{
 if($archive){$archive.Dispose()};if($zipStream){$zipStream.Dispose()};if($manifestStream){$manifestStream.Dispose()}
 if($overlayStreams){foreach($stream in $overlayStreams){$stream.Dispose()}}
 if($script:ReportStream){try{Write-DeploymentReport}finally{$script:ReportStream.Dispose()}}
}
exit $exitCode
