param(
 [string]$GuestRunDir=$RunDir,
 [string]$OutputPath,
 [string]$KnownJobsPath,
 [string[]]$EngineRecoveryRoots=@(),
 [switch]$ScanManifestAcls
)
$ErrorActionPreference='Stop'
if(!$GuestRunDir){throw 'GUEST_RUN_DIR_REQUIRED'}
$GuestRunDir=[IO.Path]::GetFullPath($GuestRunDir).TrimEnd('\')
if(!$OutputPath){$OutputPath=Join-Path $GuestRunDir ('postcheck-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json')}
$OutputPath=[IO.Path]::GetFullPath($OutputPath)
if([IO.File]::Exists($OutputPath)){throw 'OUTPUT_ALREADY_EXISTS'}
$uuid='^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'
$utf8=[Text.UTF8Encoding]::new($false,$true)
function ReadJson([string]$Path){$utf8.GetString([IO.File]::ReadAllBytes($Path)).TrimStart([char]0xfeff)|ConvertFrom-Json}
function BytesHash([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function FileHash([string]$Path){$s=[IO.File]::OpenRead($Path);$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose();$s.Dispose()}}
function FullPath([string]$Path){[IO.Path]::GetFullPath($Path).TrimEnd('\')}
function Plain([string]$Path){$p=FullPath $Path;$i=Get-Item -LiteralPath $p -Force;if($i.Attributes -band [IO.FileAttributes]::ReparsePoint){throw ('REPARSE_POINT '+$p)};return $i}
function Require($Condition,[string]$Message){if(!$Condition){throw $Message}}
if(-not ('R18PostReadOnly' -as [type])){
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;
public static class R18PostReadOnly {
 [StructLayout(LayoutKind.Sequential)] struct Info { public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write; public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string p,uint a,uint s,IntPtr x,uint c,uint f,IntPtr t);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info i);
 [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetNamedSecurityInfoW(string p,int t,uint flags,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr desc);
 [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr p);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string n,out IntPtr s);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int GetAppContainerFolderPath(string s,out IntPtr p);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr s);
 public static string Identity(string p) { using(var h=CreateFile(p,0,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();Info i;if(!GetFileInformationByHandle(h,out i))throw new System.ComponentModel.Win32Exception();if((i.Attributes&0x400)!=0)throw new IOException("REPARSE_POINT");return i.Volume.ToString("x8")+":"+i.IndexHigh.ToString("x8")+i.IndexLow.ToString("x8");} }
 public static FileSystemSecurity Security(string p) { IntPtr o,g,d,s,desc;uint result=GetNamedSecurityInfoW(@"\\?\"+p,1,7,out o,out g,out d,out s,out desc);if(result!=0)throw new System.ComponentModel.Win32Exception((int)result);try{var data=new byte[GetSecurityDescriptorLength(desc)];Marshal.Copy(desc,data,0,data.Length);FileSystemSecurity security=Directory.Exists(p)?(FileSystemSecurity)new DirectorySecurity():new FileSecurity();security.SetSecurityDescriptorBinaryForm(data);return security;}finally{LocalFree(desc);} }
 public static string Sid(string name) {IntPtr s=IntPtr.Zero;int hr=DeriveAppContainerSidFromAppContainerName(name,out s);if(hr<0)throw new System.ComponentModel.Win32Exception(hr);try{return new SecurityIdentifier(s).Value;}finally{if(s!=IntPtr.Zero)FreeSid(s);} }
 public static string[] Folder(string sid) {IntPtr p=IntPtr.Zero;int hr=GetAppContainerFolderPath(sid,out p);try{return new[]{hr.ToString(),hr>=0&&p!=IntPtr.Zero?Marshal.PtrToStringUni(p):null};}finally{if(p!=IntPtr.Zero)Marshal.FreeCoTaskMem(p);} }
}
'@
}
$configPath=Join-Path $GuestRunDir 'run-config.json';$config=ReadJson $configPath
Require ($config.run -ceq 'r4-round18-20261123-25' -and $config.round -eq 18) 'R18_CONFIG_REQUIRED'
Require ((FullPath $config.guestRunDir) -ieq $GuestRunDir) 'GUEST_RUN_DIR_DIFFERS'
$Install=FullPath $config.install;$null=Plain $Install
Require (!$OutputPath.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)) 'OUTPUT_MUST_BE_OUTSIDE_INSTALL'
$positivePath=Join-Path $GuestRunDir 'step01-materials.json';$positive=ReadJson $positivePath
Require ($positive.status -ceq 'PASS' -and $positive.workspace.workspaceId -match $uuid) 'POSITIVE_BINDING_REQUIRED'
Require ((FullPath $positive.product.exe) -ieq (Join-Path $Install 'runtime\electron\electron.exe')) 'POSITIVE_PROCESS_INSTALL_BINDING_DIFFERS'
Require ($positive.product.mainSha256 -ceq $config.digests.'out/main/index.js') 'POSITIVE_PROCESS_MAIN_BINDING_DIFFERS'
$parseName='02_'+[char]0x89e3+[char]0x6790+[char]0x4e2d+[char]0x95f4+[char]0x4ea7+[char]0x7269
$auditName='04_'+[char]0x5ba1+[char]0x8ba1+[char]0x4e0e+[char]0x6062+[char]0x590d
$cases=@([pscustomobject]@{role='positive';binding=$positive.workspace})
$negativePath=Join-Path $GuestRunDir 'negative-case.json';$negativePresent=[IO.File]::Exists($negativePath)
if($negativePresent){$n=ReadJson $negativePath;Require ($n.workspaceId -match $uuid -and $n.workspaceId -cne $positive.workspace.workspaceId) 'NEGATIVE_CASE_BINDING_DIFFERS';$cases+=@([pscustomobject]@{role='negative';binding=$n})}
$workspaces=FullPath (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces')
foreach($c in $cases){Require ((FullPath $c.binding.caseRoot) -ieq (Join-Path $workspaces $c.binding.workspaceId)) 'CASE_ROOT_NOT_SCOPED_ACCOUNT';$null=Plain $c.binding.caseRoot;Require (!(FullPath $OutputPath).StartsWith((FullPath $c.binding.caseRoot)+'\',[StringComparison]::OrdinalIgnoreCase)) 'OUTPUT_MUST_BE_OUTSIDE_CASE'}
$report=[ordered]@{schemaVersion=1;scope='full17-read-only-post-close-observation';run=$config.run;utc=[DateTime]::UtcNow.ToString('o');identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;install=$Install;workspaceIds=@($cases|ForEach-Object {$_.binding.workspaceId});negativeBindingStatus=$(if($negativePresent){'BOUND'}else{'UNKNOWN'});sources=@();processes=$null;caseLeases=@();nativeJournals=@();profiles=@();acl=$null;oldFrozenDirectories=$null;observedFailures=@();unknown=@();status='UNKNOWN';mutationsPerformed=$false;limits=@('No product start/stop, kill, profile/lease/journal deletion, ACL mutation, directory move/rename/archive or historical-case enumeration.','Current process absence is a point-in-time fact, not continuous parent/child exit timing.','Known job candidates do not establish that every transient signing/recovery job was recorded. Missing complete job/PID/ACL baselines remain UNKNOWN.','Old-directory comparison reads only the initial frozen baseline paths; unchanged ID/SDDL does not prove historical descendant bytes unchanged.')}
foreach($p in @($configPath,$positivePath)){$report.sources+=@([ordered]@{path=$p;sha256=(FileHash $p)})};if($negativePresent){$report.sources+=@([ordered]@{path=$negativePath;sha256=(FileHash $negativePath)})}else{$report.unknown+=@('negative-case.json absent; the required second case was not checked')}
# WMI returns only processes whose executable is under this exact new install.
try{$pattern=$Install.Replace('\','\\').Replace("'","''")+'\\%';$processes=@(Get-CimInstance -ClassName Win32_Process -Filter ("ExecutablePath LIKE '"+$pattern+"'") -ErrorAction Stop|Select-Object ProcessId,ParentProcessId,ExecutablePath,CreationDate);$report.processes=[ordered]@{status=$(if($processes.Count){'FAIL'}else{'PASS'});filter='ExecutablePath below exact new install only';current=$processes;historicalExitContinuity='UNKNOWN';initialMainPid=$positive.product.mainPid;initialStartedUtc=$positive.product.startedUtc};if($processes.Count){$report.observedFailures+=@('Processes still exist under the new install')}}catch{$report.processes=[ordered]@{status='UNKNOWN';error=$_.Exception.Message;historicalExitContinuity='UNKNOWN'}}
$jobs=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
$aclTargets=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
function AddAclTarget([string]$Path){if($Path -and ([IO.File]::Exists($Path) -or [IO.Directory]::Exists($Path))){[void]$aclTargets.Add((FullPath $Path))}}
function AddJob([string]$WorkspaceId,[string]$JobId,[string]$Engine,[string]$Source){
 Require ($JobId -match $uuid -and $WorkspaceId -in $report.workspaceIds) 'UNBOUND_JOB_ID';Require ($Engine -in @('markitdown','mineru','unknown')) 'UNSUPPORTED_JOB_ENGINE'
 $k=$WorkspaceId+'/'+$JobId+'/'+$Engine;if(!$jobs.ContainsKey($k)){$jobs.Add($k,[pscustomobject]@{workspaceId=$WorkspaceId;jobId=$JobId;engine=$Engine;source=$Source})}
}
foreach($c in $cases){
 $case=$c.binding;$parseRoot=Join-Path $case.caseRoot $parseName;$auditRoot=Join-Path $case.caseRoot $auditName
 foreach($p in @($case.caseRoot,$parseRoot,$auditRoot,$case.publishRoot,(Split-Path $case.publishRoot -Parent))){AddAclTarget $p}
 if([IO.Directory]::Exists($parseRoot)){$null=Plain $parseRoot;foreach($dir in (Get-ChildItem -LiteralPath $parseRoot -Directory -Force)){
  if($dir.Name -notmatch $uuid){continue};$null=Plain $dir.FullName;AddAclTarget $dir.FullName;AddJob $case.workspaceId $dir.Name 'unknown' 'case-local parse job directory candidate'
  $routePath=Join-Path $dir.FullName 'route.json';if([IO.File]::Exists($routePath)){
   $r=ReadJson $routePath;Require ($r.workspaceId -ceq $case.workspaceId -and $r.routeJobId -ceq $dir.Name) 'ROUTE_BINDING_DIFFERS'
   foreach($a in @($r.attempts)){if($a.jobId){AddJob $case.workspaceId $a.jobId $a.engine $routePath}}
  }
 }}
 if([IO.Directory]::Exists($auditRoot)){$null=Plain $auditRoot;foreach($f in (Get-ChildItem -LiteralPath $auditRoot -File -Force -Filter '.path-lease*.json')){
  $null=Plain $f.FullName;$j=ReadJson $f.FullName;Require ($j.binding.workspaceId -ceq $case.workspaceId) 'CASE_LEASE_BINDING_DIFFERS';if($j.binding.jobId){AddJob $case.workspaceId $j.binding.jobId 'unknown' $f.FullName}
  $report.caseLeases+=@([ordered]@{path=$f.FullName;bytes=$f.Length;sha256=(FileHash $f.FullName);workspaceId=$j.binding.workspaceId;jobId=$j.binding.jobId;grantId=$j.grantId;schemaVersion=$j.schemaVersion;role=$j.role;sid=$j.sid;status='FAIL_RESIDUAL_PRESENT'})
 }}
}
if($report.caseLeases.Count){$report.observedFailures+=@('Case-bound path lease journals remain after close')}
if(!$KnownJobsPath){$KnownJobsPath=Join-Path $GuestRunDir 'postcheck-job-bindings.json'}
if([IO.File]::Exists($KnownJobsPath)){
 $known=ReadJson $KnownJobsPath;$report.sources+=@([ordered]@{path=$KnownJobsPath;sha256=(FileHash $KnownJobsPath)})
 Require ($known.run -ceq $config.run) 'KNOWN_JOBS_RUN_DIFFERS';foreach($j in @($known.jobs)){Require ($j.source) 'KNOWN_JOB_PROVENANCE_REQUIRED';AddJob $j.workspaceId $j.jobId $j.engine $j.source}
 $report.unknown+=@('KnownJobs input is scoped evidence, not proof that every transient job was captured')
}else{$report.unknown+=@('No complete transient signing/recovery job baseline; jobs without persistent directories may be absent')}
$packagePath=Join-Path $Install 'package.json';$launcherPath=Join-Path $Install 'start-portable.cmd';$launchModule=Join-Path $Install 'tools\portable-start.mjs'
$derivedRecovery=$null
try{
 $pkg=ReadJson $packagePath;Require ($pkg.name -ceq 'legal-document-desensitizer') 'UNEXPECTED_PACKAGE_NAME'
 $cmd=[IO.File]::ReadAllText($launcherPath);$module=[IO.File]::ReadAllText($launchModule)
 Require ($cmd.Contains('tools\portable-start.mjs') -and !$cmd.Contains('--user-data-dir') -and $module.Contains('args: [ROOT]') -and !$module.Contains('--user-data-dir')) 'LAUNCHER_USER_DATA_OVERRIDE_OR_UNKNOWN'
 $derivedRecovery=FullPath (Join-Path (Join-Path $env:APPDATA $pkg.name) 'engine\recovery')
 foreach($p in @($packagePath,$launcherPath,$launchModule)){$report.sources+=@([ordered]@{path=$p;sha256=(FileHash $p)})}
 $report.userDataDerivation=[ordered]@{status='SOURCE_DERIVED';recoveryRoot=$derivedRecovery;basis='package.name + default Electron appData/userData; launch args are ROOT only and frozen main calls app.getPath(userData)';actualAppGetPathObserved=$false}
}catch{$report.userDataDerivation=[ordered]@{status='UNKNOWN';error=$_.Exception.Message};$report.unknown+=@('Main userData recovery root could not be source-derived')}
$nativeRoots=@((Join-Path $workspaces '.sidecar-runtime'),(Join-Path $workspaces '.mineru-runtime'))+@($EngineRecoveryRoots)
if($derivedRecovery){$nativeRoots+=@($derivedRecovery)}
$nativeRoots=@($nativeRoots|ForEach-Object {FullPath $_}|Select-Object -Unique)
$installKey=BytesHash ([Text.Encoding]::UTF8.GetBytes($Install.ToUpperInvariant()));$installKey=$installKey.ToUpperInvariant()
$journalPaths=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
foreach($j in $jobs.Values){foreach($root in $nativeRoots){
 $file=Join-Path $root ($j.jobId+'.sidecar.json')
 if(![IO.File]::Exists($file) -or !$journalPaths.Add((FullPath $file))){continue};$null=Plain $file;$journal=ReadJson $file
 Require ($journal.jobId -ceq $j.jobId -and $journal.installKey -ceq $installKey) 'NATIVE_JOURNAL_BINDING_DIFFERS'
 $report.nativeJournals+=@([ordered]@{path=$file;jobId=$j.jobId;workspaceId=$j.workspaceId;engine=$journal.engine;bytes=(Get-Item -LiteralPath $file).Length;sha256=(FileHash $file);status='FAIL_RESIDUAL_PRESENT'})
}}
if($report.nativeJournals.Count){$report.observedFailures+=@('Known case/job native recovery journals remain after close')}
$sidSet=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
$profileNames=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
foreach($j in $jobs.Values){$prefixes=if($j.engine -ceq 'mineru'){@('CaseRedactor.Mineru.Job.')}elseif($j.engine -ceq 'markitdown'){@('CaseRedactor.Job.')}else{@('CaseRedactor.Job.','CaseRedactor.Mineru.Job.')};foreach($prefix in $prefixes){
 $name=$prefix+$j.jobId;if(!$profileNames.Add($name)){continue}
 try{
  $sid=[R18PostReadOnly]::Sid($name);[void]$sidSet.Add($sid);$mappingPath='Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\'+$sid
  $mapping=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($mappingPath,$false);$registered=$null -ne $mapping;$moniker=$null;if($mapping){try{$moniker=$mapping.GetValue('Moniker')}finally{$mapping.Dispose()}}
  $folder=[R18PostReadOnly]::Folder($sid);$folderPath=$folder[1];$folderPresent=$null;if($folderPath){$folderPresent=[IO.Directory]::Exists($folderPath)}
  $state=if($registered -or $folderPresent){'FAIL'}elseif($null -eq $folderPresent){'UNKNOWN'}else{'PASS'}
  $report.profiles+=@([ordered]@{workspaceId=$j.workspaceId;jobId=$j.jobId;profileName=$name;sid=$sid;registered=$registered;moniker=$moniker;folderHresult=$folder[0];folderPath=$folderPath;folderPresent=$folderPresent;status=$state;basis=$j.source})
  if($state -ceq 'FAIL'){$report.observedFailures+=@('Known profile registration/folder remains: '+$name)}
 }catch{$report.profiles+=@([ordered]@{profileName=$name;jobId=$j.jobId;status='UNKNOWN';error=$_.Exception.Message})}
}}
foreach($lease in $report.caseLeases){if($lease.sid){[void]$sidSet.Add([string]$lease.sid)}}
foreach($p in @($Install,(Join-Path $Install '.runtime'),(Join-Path $Install '.runtime\python'),(Join-Path $Install '.runtime\markitdown-0.1.7'),(Join-Path $Install '.runtime\paddleocr-cpu'),(Join-Path $Install 'python-core'))){AddAclTarget $p}
if($ScanManifestAcls){
 $manifestName=[string][char]0x4fbf+[char]0x643a+[char]0x6e05+[char]0x5355+'.json';$portable=ReadJson (Join-Path $Install $manifestName)
 foreach($entry in $portable.entries){$relative=[string]$entry.path;if($relative -cmatch '^(?:\.runtime/|python-core/|references/|tools/mineru/)'){
  Require (!$relative.Contains('..') -and !$relative.Contains('\') -and !$relative.Contains(':')) 'UNSAFE_MANIFEST_ACL_PATH';$p=FullPath (Join-Path $Install $relative);Require ($p.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)) 'ACL_PATH_ESCAPES_INSTALL'
  AddAclTarget $p;$parent=Split-Path $p -Parent;while($parent -and $parent.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase)){AddAclTarget $parent;$parent=Split-Path $parent -Parent}
 }}
}
$aclMatches=@();$aclErrors=@();$checked=0
foreach($target in $aclTargets){try{$null=Plain $target;$security=[R18PostReadOnly]::Security($target);foreach($ace in $security.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($sidSet.Contains($ace.IdentityReference.Value)){$aclMatches+=@([ordered]@{path=$target;sid=$ace.IdentityReference.Value;rights=$ace.FileSystemRights.ToString();access=$ace.AccessControlType.ToString();inherited=$ace.IsInherited})}};$checked++}catch{$aclErrors+=@([ordered]@{path=$target;error=$_.Exception.Message})}}
$report.acl=[ordered]@{status=$(if($aclMatches.Count){'FAIL'}elseif($aclErrors.Count -or !$sidSet.Count){'UNKNOWN'}else{'PASS'});scope=$(if($ScanManifestAcls){'manifest-declared native/code targets plus explicit current case roots'}else{'explicit new install/runtime/current case/job/publication roots only'});pathsChecked=$checked;knownSids=$sidSet.Count;matches=$aclMatches;errors=$aclErrors;completeAclRestoration='UNKNOWN';beforeAclBaselineAvailable=$false}
if($aclMatches.Count){$report.observedFailures+=@('Known job SID ACE remains on a checked target')}
if(!$ScanManifestAcls){$report.unknown+=@('Default ACL probe is bounded roots only; per-file runtime/code ACLs were not exhaustively scanned')}
$report.unknown+=@('No before-ACL baseline for new install/case targets; absence of known SID ACEs does not prove full SDDL restoration')
$baselinePath=Join-Path $GuestRunDir 'frozen-directories-before.json'
if([IO.File]::Exists($baselinePath)){
 $before=ReadJson $baselinePath;$report.sources+=@([ordered]@{path=$baselinePath;sha256=(FileHash $baselinePath)})
 $initialPaths=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 $expectedInitialCount=@($before.directories).Count
 $rows=@();foreach($original in @($before.directories)){
  Require (![string]::IsNullOrWhiteSpace([string]$original.path) -and [IO.Path]::IsPathRooted([string]$original.path) -and $original.id -cmatch '^[a-f0-9]{8}:[a-f0-9]{16}$' -and ![string]::IsNullOrWhiteSpace([string]$original.sddl)) 'INVALID_INITIAL_FROZEN_ENTRY'
  Require ($initialPaths.Add((FullPath $original.path))) 'DUPLICATE_INITIAL_FROZEN_PATH'
  Require (!$OutputPath.StartsWith((FullPath $original.path)+'\',[StringComparison]::OrdinalIgnoreCase)) 'OUTPUT_MUST_BE_OUTSIDE_OLD_FROZEN_PATH'
  try{$null=Plain $original.path;$id=[R18PostReadOnly]::Identity($original.path);$sddl=[R18PostReadOnly]::Security($original.path).GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::All);$same=($id -ceq $original.id -and $sddl -ceq $original.sddl);$rows+=@([ordered]@{path=$original.path;idBefore=$original.id;idAfter=$id;identitySame=($id -ceq $original.id);sddlBefore=$original.sddl;sddlAfter=$sddl;sddlSame=($sddl -ceq $original.sddl);status=$(if($same){'PASS'}else{'FAIL'})})}catch{$rows+=@([ordered]@{path=$original.path;status='UNKNOWN';error=$_.Exception.Message})}
 }
 $report.oldFrozenDirectories=[ordered]@{status=$(if(@($rows|Where-Object status -ceq 'FAIL').Count){'FAIL'}elseif($expectedInitialCount -lt 1 -or $rows.Count -ne $expectedInitialCount -or $initialPaths.Count -ne $expectedInitialCount -or @($rows|Where-Object status -ceq 'UNKNOWN').Count){'UNKNOWN'}else{'PASS'});baselineUtc=$before.utc;baselineCount=$expectedInitialCount;checkedOnlyInitialPaths=$true;rows=$rows}
 if($report.oldFrozenDirectories.status -ceq 'FAIL'){$report.observedFailures+=@('An initial old-directory identity/SDDL differs')}
}else{$report.oldFrozenDirectories=[ordered]@{status='UNKNOWN';reason='No initial frozen-directories-before.json; no old path enumeration performed'};$report.unknown+=@('Initial frozen-directory baseline absent')}
$report.knownJobs=@($jobs.Values);$report.nativeRecoveryRoots=$nativeRoots;$report.knownJobCoverage='UNKNOWN';$report.unknown+=@('A final static snapshot cannot establish all transient job IDs, exact exit times or parent/child continuity')
$report.status=if($report.observedFailures.Count){'FAIL'}else{'UNKNOWN'}
$bytes=$utf8.GetBytes(($report|ConvertTo-Json -Depth 40));$stream=[IO.File]::Open($OutputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{path=$OutputPath;sha256=(BytesHash $bytes);status=$report.status;processStatus=$report.processes.status;caseLeaseCount=$report.caseLeases.Count;nativeJournalCount=$report.nativeJournals.Count;profileCandidates=$report.profiles.Count;aclStatus=$report.acl.status;aclPaths=$checked;oldFrozenDirectoriesStatus=$report.oldFrozenDirectories.status;failures=$report.observedFailures;unknown=$report.unknown;mutationsPerformed=$false}
