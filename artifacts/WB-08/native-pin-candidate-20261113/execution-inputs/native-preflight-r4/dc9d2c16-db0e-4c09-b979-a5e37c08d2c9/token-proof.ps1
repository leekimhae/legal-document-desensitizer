param([Parameter(Mandatory=$true)][int]$TargetPid,[Parameter(Mandatory=$true)][string]$Nonce)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
# Read the actual Electron process token. These APIs never send UI input.
$source=@"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class WB08VmProcessToken {
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,int bytes,out int needed);
 [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
 [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid,uint index);
 static IntPtr Buffer(IntPtr token,int kind) {
  int needed;GetTokenInformation(token,kind,IntPtr.Zero,0,out needed);
  if(needed<=0)throw new Win32Exception(Marshal.GetLastWin32Error());
  IntPtr p=Marshal.AllocHGlobal(needed);
  if(!GetTokenInformation(token,kind,p,needed,out needed)){int e=Marshal.GetLastWin32Error();Marshal.FreeHGlobal(p);throw new Win32Exception(e);}
  return p;
 }
 static int Dword(IntPtr token,int kind){IntPtr p=Buffer(token,kind);try{return Marshal.ReadInt32(p);}finally{Marshal.FreeHGlobal(p);}}
 public static object[] Read(int pid){
  IntPtr process=OpenProcess(0x1000,false,pid);if(process==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
  IntPtr token=IntPtr.Zero;
  try {
   if(!OpenProcessToken(process,0x0008,out token))throw new Win32Exception(Marshal.GetLastWin32Error());
   string user;IntPtr p=Buffer(token,1);try{user=new SecurityIdentifier(Marshal.ReadIntPtr(p)).Value;}finally{Marshal.FreeHGlobal(p);}
   int rid;p=Buffer(token,25);
   try{IntPtr sid=Marshal.ReadIntPtr(p);byte count=Marshal.ReadByte(GetSidSubAuthorityCount(sid));if(count==0)throw new InvalidOperationException();rid=Marshal.ReadInt32(GetSidSubAuthority(sid,(uint)(count-1)));}
   finally{Marshal.FreeHGlobal(p);}
   return new object[]{user,Dword(token,20),Dword(token,18),Dword(token,12),rid};
  }finally{if(token!=IntPtr.Zero)CloseHandle(token);CloseHandle(process);}
 }
}
"@
try {
 Add-Type -TypeDefinition $source -Language CSharp
 $facts=[WB08VmProcessToken]::Read($TargetPid)
 $current=[Security.Principal.WindowsIdentity]::GetCurrent()
 $principal=[Security.Principal.WindowsPrincipal]::new($current)
 $targetSid=[Security.Principal.SecurityIdentifier]::new([string]$facts[0])
 [ordered]@{nonce=$Nonce;targetPid=$TargetPid;probePid=$PID;identity=$targetSid.Translate([Security.Principal.NTAccount]).Value;
  targetUserSid=$targetSid.Value;probeUserSid=$current.User.Value;userProfile=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile);
  tokenElevation=($facts[1] -ne 0);tokenElevationType=$facts[2];sessionId=$facts[3];tokenIntegrityRid=$facts[4];
  isInRoleAdministrator=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);userInteractive=[Environment]::UserInteractive}|ConvertTo-Json -Compress
}catch{
 [ordered]@{nonce=$Nonce;targetPid=$TargetPid;error='PROCESS_TOKEN_QUERY_FAILED';errorType=$_.Exception.GetType().FullName}|ConvertTo-Json -Compress
 exit 1
}
