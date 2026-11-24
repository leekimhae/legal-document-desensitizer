# Read-only snapshot library. Dot-sourcing performs no OS query or mutation.
# Caller supplies a frozen spec and a provider; production provider is opt-in.
function Assert-B09Path([string]$Path,$Roots) {
 if($Path -cnotmatch '^[A-Za-z]:\\' -or $Path -match '[\x00-\x1f/]' -or $Path.Substring(2).Contains(':')){throw 'B09_PATH'}
 foreach($part in $Path.Substring(3).Split('\')){if(!$part -or $part -in @('.','..') -or $part -match '[. ]$'){throw 'B09_PATH'}}
 $bound=$false
 foreach($root in $Roots){if($Path.Equals($root,[StringComparison]::OrdinalIgnoreCase) -or $Path.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){$bound=$true}}
 if(!$bound){throw 'B09_UNBOUND_PATH'}
}
function Get-B09BoundSnapshot($Spec,$Provider,[string]$Utc) {
 if($Spec.schemaVersion -ne 1 -or !$Spec.run -or @($Spec.roots).Count -lt 1 -or @($Spec.jobs).Count -lt 1 -or @($Spec.aclPaths).Count -lt 1){throw 'B09_SNAPSHOT_SPEC'}
 if($Utc -cnotmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?Z$'){throw 'B09_UTC'}
 # Validate the entire path plan BEFORE a provider sees even its first path.
 $profiles=@();$residuals=@();$acl=@();$all=@();$seenProfiles=@{};$seenResiduals=@{};$seenAcl=@{}
 foreach($job in $Spec.jobs){
  if($job.engine -cnotin @('markitdown','mineru')){throw 'B09_UNKNOWN_JOB_ENGINE'}
  $prefix=if($job.engine -ceq 'mineru'){'CaseRedactor.Mineru.Job.'}else{'CaseRedactor.Job.'}
  if($job.profileName -cne ($prefix+$job.jobId) -or $job.sid -cnotmatch '^S-1-15-2(?:-\d+){7}$'){throw 'B09_PROFILE_BINDING'}
  $profiles+=@([ordered]@{profileName=$job.profileName;sid=$job.sid;path=$job.profilePath})
  foreach($p in $job.leasePaths){$residuals+=@([ordered]@{path=$p;kind='lease'})}
  foreach($p in $job.journalPaths){$residuals+=@([ordered]@{path=$p;kind='journal'})}
 }
 foreach($p in $Spec.excludedProfiles){if($p.ownership -cnotin @('historical','external')){throw 'B09_UNKNOWN_PROFILE_OWNERSHIP'};$profiles+=@([ordered]@{profileName=$p.profileName;sid=$p.sid;path=$p.path})}
 foreach($p in $profiles){Assert-B09Path $p.path $Spec.roots;if($seenProfiles.ContainsKey($p.path)){throw 'B09_DUPLICATE_PROFILE'};$seenProfiles[$p.path]=$true;$all+=@($p.path)}
 foreach($p in $residuals){Assert-B09Path $p.path $Spec.roots;$key=$p.kind+':'+$p.path;if(!$seenResiduals.ContainsKey($key)){$seenResiduals[$key]=$p;$all+=@($p.path)}}
 foreach($p in $Spec.aclPaths){Assert-B09Path $p $Spec.roots;if($seenAcl.ContainsKey($p)){throw 'B09_DUPLICATE_ACL'};$seenAcl[$p]=$true;$all+=@($p)}
 foreach($p in $all){& $Provider.ValidateAncestors $p}
 $profileRows=@();$residualRows=@()
 foreach($p in $profiles){
  $registered=& $Provider.ProfileRegistered $p.sid
  $present=& $Provider.ProbePath $p.path
  if($registered -isnot [bool] -or $present -isnot [bool]){throw 'B09_UNKNOWN_PROFILE'}
  $profileRows+=@([ordered]@{profileName=$p.profileName;sid=$p.sid;path=$p.path;registered=$registered;present=$present;status='OBSERVED'})
 }
 foreach($p in $seenResiduals.Values){$present=& $Provider.ProbePath $p.path;if($present -isnot [bool]){throw 'B09_UNKNOWN_RESIDUAL'};$residualRows+=@([ordered]@{path=$p.path;kind=$p.kind;present=$present;status='OBSERVED'})}
 foreach($p in $Spec.aclPaths){
  $state=& $Provider.ReadAcl $p
  if($state.identity -cnotmatch '^[a-f0-9]{8}:[a-f0-9]{16}$' -or $state.sddl -cnotmatch 'O:.+G:.+D:'){throw 'B09_ACL_BASELINE'}
  $acl+=@([ordered]@{path=$p;identity=$state.identity;sddl=$state.sddl})
 }
 [ordered]@{utc=$Utc;profiles=@($profileRows);acl=@($acl);residuals=@($residualRows|Sort-Object kind,path)}
}
function New-B09WindowsProvider {
 if([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT){throw 'B09_WINDOWS_REQUIRED'}
 if(-not ('B09ReadOnlyState' -as [type])){
 Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using Microsoft.Win32.SafeHandles;
public static class B09ReadOnlyState {
 [StructLayout(LayoutKind.Sequential)] struct Info { public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write; public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string p,uint a,uint s,IntPtr x,uint c,uint f,IntPtr t);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info i);
 [DllImport("advapi32.dll")] static extern uint GetSecurityInfo(SafeFileHandle h,int t,uint flags,out IntPtr o,out IntPtr g,out IntPtr d,out IntPtr s,out IntPtr desc);
 [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr p);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
 public static string[] Read(string p) {
  using(var h=CreateFile(p,0x20000,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
   if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();
   Info before,after;if(!GetFileInformationByHandle(h,out before))throw new System.ComponentModel.Win32Exception();
   if((before.Attributes&0x400)!=0)throw new IOException("B09_REPARSE");
   IntPtr o,g,d,s,desc;uint code=GetSecurityInfo(h,1,7,out o,out g,out d,out s,out desc);
   if(code!=0)throw new System.ComponentModel.Win32Exception((int)code);
   try {
    byte[] data=new byte[GetSecurityDescriptorLength(desc)];Marshal.Copy(desc,data,0,data.Length);
    var security=new DirectorySecurity();security.SetSecurityDescriptorBinaryForm(data);
    // Owner, group, DACL and protection/inheritance flags; SACL is not requested.
    string sddl=security.GetSecurityDescriptorSddlForm(AccessControlSections.Owner|AccessControlSections.Group|AccessControlSections.Access);
    if(!GetFileInformationByHandle(h,out after)||before.Volume!=after.Volume||before.IndexHigh!=after.IndexHigh||before.IndexLow!=after.IndexLow)throw new IOException("B09_IDENTITY_RACE");
    return new[]{before.Volume.ToString("x8")+":"+before.IndexHigh.ToString("x8")+before.IndexLow.ToString("x8"),sddl};
   }finally{LocalFree(desc);}
  }
 }
}
'@
 }
 @{
  ValidateAncestors={param($Path)
   $current=$Path
   while($current){
    try{$item=Get-Item -LiteralPath $current -Force -ErrorAction Stop;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'B09_REPARSE'}}
    catch [Management.Automation.ItemNotFoundException]{} # Only explicit NOT_FOUND is absence.
    $current=[IO.Path]::GetDirectoryName($current)
   }
  }
  ProbePath={param($Path)
   try{$null=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;return $true}
   catch [Management.Automation.ItemNotFoundException]{return $false}
  }
  ProfileRegistered={param($Sid)
   if($Sid -cnotmatch '^S-1-15-2(?:-\d+){7}$'){throw 'B09_SID'}
   $key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(('Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\'+$Sid),$false)
   if($null -eq $key){return $false};$key.Dispose();return $true
  }
  ReadAcl={param($Path)$r=[B09ReadOnlyState]::Read($Path);@{identity=$r[0];sddl=$r[1]}}
 }
}
