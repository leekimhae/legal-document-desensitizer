# Read-only library: dot-sourcing performs no OS query. Every production path
# query holds no-delete ancestor handles and validates final paths on those handles.
function Assert-B09Path([string]$Path,$Roots) {
 if($Path -cnotmatch '^[A-Za-z]:\\' -or $Path -match '[\x00-\x1f/]' -or $Path.Substring(2).Contains(':')){throw 'B09_PATH'}
 foreach($part in $Path.Substring(3).Split('\')){if(!$part -or $part -in @('.','..') -or $part -match '[. ]$'){throw 'B09_PATH'}}
 $bound=$false
 foreach($root in $Roots){if($Path.Equals($root,[StringComparison]::OrdinalIgnoreCase) -or $Path.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){$bound=$true}}
 if(!$bound){throw 'B09_UNBOUND_PATH'}
}
function Get-B09BoundSnapshot {
 [CmdletBinding()]param([Parameter(Mandatory=$true)]$Spec,[Parameter(Mandatory=$true)]$Provider)
 $started=[DateTime]::UtcNow
 if($Spec.schemaVersion -ne 2 -or $Spec.run -cnotmatch '^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$' -or $Spec.accountSid -cnotmatch '^S-1-5-21(?:-\d+){4}$' -or @($Spec.roots).Count -lt 1 -or @($Spec.jobs).Count -lt 1 -or @($Spec.aclPaths).Count -lt 1){throw 'B09_SNAPSHOT_SPEC'}
 $profiles=@();$residuals=@();$acl=@();$seenProfiles=@{};$seenResiduals=@{};$seenAcl=@{}
 foreach($job in $Spec.jobs){
  if($job.engine -cnotin @('markitdown','mineru')){throw 'B09_UNKNOWN_JOB_ENGINE'}
  $prefix=if($job.engine -ceq 'mineru'){'CaseRedactor.Mineru.Job.'}else{'CaseRedactor.Job.'}
  if($job.profileName -cne ($prefix+$job.jobId) -or $job.sid -cnotmatch '^S-1-15-2(?:-\d+){7}$'){throw 'B09_PROFILE_BINDING'}
  $profiles+=@([ordered]@{profileName=$job.profileName;sid=$job.sid;path=$job.profilePath})
  foreach($p in $job.leasePaths){$residuals+=@([ordered]@{path=$p;kind='lease'})}
  foreach($p in $job.journalPaths){$residuals+=@([ordered]@{path=$p;kind='journal'})}
 }
 foreach($p in $Spec.excludedProfiles){if($p.ownership -cnotin @('historical','external')){throw 'B09_UNKNOWN_PROFILE_OWNERSHIP'};$profiles+=@([ordered]@{profileName=$p.profileName;sid=$p.sid;path=$p.path})}
 foreach($p in $profiles){Assert-B09Path $p.path $Spec.roots;if($seenProfiles.ContainsKey($p.path)){throw 'B09_DUPLICATE_PROFILE'};$seenProfiles[$p.path]=$true}
 foreach($p in $residuals){Assert-B09Path $p.path $Spec.roots;$key=$p.kind+':'+$p.path;if(!$seenResiduals.ContainsKey($key)){$seenResiduals[$key]=$p}}
 foreach($p in $Spec.aclPaths){Assert-B09Path $p $Spec.roots;if($seenAcl.ContainsKey($p)){throw 'B09_DUPLICATE_ACL'};$seenAcl[$p]=$true}
 $userSid=& $Provider.GetUserSid
 if($userSid -isnot [string] -or $userSid -cne $Spec.accountSid){throw 'B09_SNAPSHOT_ACCOUNT'}
 $profileRows=@();$residualRows=@()
 foreach($p in $profiles){
  $registered=& $Provider.ProfileRegistered $p.sid $Spec.accountSid
  $present=& $Provider.ProbePath $p.path
  if($registered -isnot [bool] -or $present -isnot [bool]){throw 'B09_UNKNOWN_PROFILE'}
  $profileRows+=@([ordered]@{profileName=$p.profileName;sid=$p.sid;path=$p.path;registered=$registered;present=$present;status='OBSERVED'})
 }
 foreach($p in $seenResiduals.Values){$present=& $Provider.ProbePath $p.path;if($present -isnot [bool]){throw 'B09_UNKNOWN_RESIDUAL'};$residualRows+=@([ordered]@{path=$p.path;kind=$p.kind;present=$present;status='OBSERVED'})}
 foreach($p in $Spec.aclPaths){
  $state=& $Provider.ReadAcl $p
  if($state.identity -cnotmatch '^[a-f0-9]{8}:[a-f0-9]{16}$'){throw 'B09_ACL_BASELINE'}
  try{$sd=[Security.AccessControl.RawSecurityDescriptor]::new([string]$state.sddl)}catch{throw 'B09_ACL_BASELINE'}
  if($null -eq $sd.Owner -or $null -eq $sd.Group -or $null -eq $sd.DiscretionaryAcl){throw 'B09_ACL_BASELINE'}
  $acl+=@([ordered]@{path=$p;identity=$state.identity;sddl=$state.sddl})
 }
 if((& $Provider.GetUserSid) -cne $userSid){throw 'B09_SNAPSHOT_ACCOUNT'}
 $ended=[DateTime]::UtcNow
 if($ended -lt $started){throw 'B09_SNAPSHOT_CLOCK'}
 [ordered]@{startedUtc=$started.ToString('o');endedUtc=$ended.ToString('o');userSid=$userSid;profiles=@($profileRows);acl=@($acl);residuals=@($residualRows|Sort-Object kind,path)}
}
function New-B09WindowsProvider {
 if([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT){throw 'B09_WINDOWS_REQUIRED'}
 if(-not ('B09PinnedStateV2' -as [type])){
 Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using Microsoft.Win32.SafeHandles;
public static class B09PinnedStateV2 {
 [StructLayout(LayoutKind.Sequential)] struct Info { public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write; public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string p,uint a,uint s,IntPtr x,uint c,uint f,IntPtr t);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info i);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandle(SafeFileHandle h,StringBuilder p,uint n,uint flags);
 [DllImport("advapi32.dll")] static extern uint GetSecurityInfo(SafeFileHandle h,int t,uint flags,out IntPtr o,out IntPtr g,out IntPtr d,out IntPtr s,out IntPtr desc);
 [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr p);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
 public static void CheckFinalPath(string expected,string actual,uint attributes) {
  if((attributes&0x400)!=0)throw new IOException("B09_REPARSE");
  if(actual.StartsWith(@"\\?\"))actual=actual.Substring(4);
  if(!String.Equals(expected.TrimEnd('\\'),actual.TrimEnd('\\'),StringComparison.OrdinalIgnoreCase))throw new IOException("B09_FINAL_PATH");
 }
 static Info Verify(SafeFileHandle h,string expected) {
  Info i;if(!GetFileInformationByHandle(h,out i))throw new System.ComponentModel.Win32Exception();
  var final=new StringBuilder(32768);uint count=GetFinalPathNameByHandle(h,final,(uint)final.Capacity,0);
  if(count==0||count>=final.Capacity)throw new IOException("B09_FINAL_PATH_UNAVAILABLE");
  CheckFinalPath(expected,final.ToString(),i.Attributes);return i;
 }
 static List<SafeFileHandle> Open(string p,bool acl,bool missing,out bool present) {
  var held=new List<SafeFileHandle>();present=false;
  try {
   string current=Path.GetPathRoot(p);var paths=new List<string>{current};
   foreach(string part in p.Substring(current.Length).Split('\\')){current=Path.Combine(current,part);paths.Add(current);}
   for(int n=0;n<paths.Count;n++) {
    // No FILE_SHARE_DELETE: every checked ancestor remains fixed until final read completes.
    var h=CreateFile(paths[n],acl&&n==paths.Count-1?0x20000u:0u,3,IntPtr.Zero,3,0x02200000,IntPtr.Zero);
    if(h.IsInvalid){int code=Marshal.GetLastWin32Error();h.Dispose();if(missing&&(code==2||code==3))return held;throw new System.ComponentModel.Win32Exception(code);}
    held.Add(h);Verify(h,paths[n]);
   }
   present=true;return held;
  }catch{Close(held);throw;}
 }
 static void Close(List<SafeFileHandle> held){for(int n=held.Count-1;n>=0;n--)held[n].Dispose();}
 public static bool Probe(string p){bool present;var held=Open(p,false,true,out present);try{return present;}finally{Close(held);}}
 public static string[] Read(string p) {
  bool present;var held=Open(p,true,false,out present);
  try {
   var h=held[held.Count-1];Info before=Verify(h,p);
   IntPtr o,g,d,s,desc;uint code=GetSecurityInfo(h,1,7,out o,out g,out d,out s,out desc);
   if(code!=0)throw new System.ComponentModel.Win32Exception((int)code);
   try {
    byte[] data=new byte[GetSecurityDescriptorLength(desc)];Marshal.Copy(desc,data,0,data.Length);
    var security=new DirectorySecurity();security.SetSecurityDescriptorBinaryForm(data);
    string sddl=security.GetSecurityDescriptorSddlForm(AccessControlSections.Owner|AccessControlSections.Group|AccessControlSections.Access);
    Info after=Verify(h,p);
    if(before.Volume!=after.Volume||before.IndexHigh!=after.IndexHigh||before.IndexLow!=after.IndexLow)throw new IOException("B09_IDENTITY_RACE");
    return new[]{before.Volume.ToString("x8")+":"+before.IndexHigh.ToString("x8")+before.IndexLow.ToString("x8"),sddl};
   }finally{LocalFree(desc);}
  }finally{Close(held);}
 }
}
'@
 }
 @{
  GetUserSid={$identity=[Security.Principal.WindowsIdentity]::GetCurrent();try{$identity.User.Value}finally{$identity.Dispose()}}
  ProbePath={param($Path)[B09PinnedStateV2]::Probe($Path)}
  ProfileRegistered={param($Sid,$ExpectedUserSid)
   $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
   try{if($identity.User.Value -cne $ExpectedUserSid){throw 'B09_SNAPSHOT_ACCOUNT'}}finally{$identity.Dispose()}
   if($Sid -cnotmatch '^S-1-15-2(?:-\d+){7}$'){throw 'B09_SID'}
   # Explicit HKU account SID, never an unbound Registry.CurrentUser handle.
   $hive=[Microsoft.Win32.Registry]::Users.OpenSubKey($ExpectedUserSid,$false)
   if($null -eq $hive){throw 'B09_ACCOUNT_HIVE_UNAVAILABLE'}
   try{
    $key=$hive.OpenSubKey(('Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\'+$Sid),$false)
    if($null -eq $key){return $false};$key.Dispose();return $true
   }finally{$hive.Dispose()}
  }
  ReadAcl={param($Path)$r=[B09PinnedStateV2]::Read($Path);@{identity=$r[0];sddl=$r[1]}}
 }
}
