param([Parameter(Mandatory=$true)][string]$InstallRoot,[Parameter(Mandatory=$true)][string]$JobId,[ValidateSet('ordinary','mineru')][string]$Role='mineru')
$ErrorActionPreference='Stop'
if(-not [IO.Path]::IsPathRooted($InstallRoot) -or [IO.Path]::GetFullPath($InstallRoot) -cne $InstallRoot -or [IO.Path]::GetDirectoryName($InstallRoot) -eq $null){throw 'CANONICAL_SOURCE_ROOT_REQUIRED'}
for($plainRoot=$InstallRoot;$null -ne $plainRoot;$plainRoot=[IO.Path]::GetDirectoryName($plainRoot)){
  $attributes=[IO.File]::GetAttributes($plainRoot)
  if(($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or ($attributes -band [IO.FileAttributes]::Directory) -eq 0){throw 'PLAIN_ROOT_REQUIRED'}
}
if($JobId -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'){throw 'FRESH_UUID4_REQUIRED'}
# Compiled only when the parent explicitly executes this diagnostic. No ACL writes.
$code=@'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
public static class PrepareOnlyAclObserver {
  [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
  [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
  static readonly Stopwatch Clock=Stopwatch.StartNew();
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  static readonly AutoResetEvent Change=new AutoResetEvent(false);
  static readonly ManualResetEvent Stop=new ManualResetEvent(false);
  static readonly ConcurrentQueue<string> Errors=new ConcurrentQueue<string>();
  static string Root,Sid,Job;
  static void Emit(string kind,Dictionary<string,object> fields) {
    fields["jobId"]=Job;fields["kind"]=kind;fields["utc"]=DateTime.UtcNow.ToString("o");fields["observerTicks"]=Clock.ElapsedTicks;fields["frequency"]=Stopwatch.Frequency;
    Console.WriteLine(Json.Serialize(fields));Console.Out.Flush();
  }
  static Dictionary<string,object> Sample(string reason) {
    if((File.GetAttributes(Root)&FileAttributes.ReparsePoint)!=0)throw new IOException("ROOT_REPARSE");
    DirectorySecurity security=Directory.GetAccessControl(Root,AccessControlSections.Access);
    string sddl=security.GetSecurityDescriptorSddlForm(AccessControlSections.Access);
    string digest;using(var sha=SHA256.Create()){digest=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(sddl))).Replace("-","").ToLowerInvariant();}
    var matches=new List<object>();
    foreach(FileSystemAccessRule rule in security.GetAccessRules(true,true,typeof(SecurityIdentifier))) {
      if(rule.IdentityReference.Value!=Sid)continue;
      matches.Add(new {rightsMask=(int)rule.FileSystemRights,allow=rule.AccessControlType==AccessControlType.Allow,inherited=rule.IsInherited,inheritanceFlags=(int)rule.InheritanceFlags,propagationFlags=(int)rule.PropagationFlags});
      if(rule.AccessControlType!=AccessControlType.Allow||rule.IsInherited||rule.InheritanceFlags!=InheritanceFlags.None||rule.PropagationFlags!=PropagationFlags.None||rule.FileSystemRights!=(FileSystemRights.ReadAndExecute|FileSystemRights.Synchronize))throw new IOException("UNEXPECTED_FRESH_SID_ACE");
    }
    if(matches.Count>1)throw new IOException("DUPLICATE_FRESH_SID_ACE");
    return new Dictionary<string,object>{{"reason",reason},{"expectedSid",Sid},{"present",matches.Count==1},{"matches",matches},{"daclSha256",digest}};
  }
  static string ProfilePrefix(string role) {
    if(role=="ordinary")return "CaseRedactor.Job.";
    if(role=="mineru")return "CaseRedactor.Mineru.Job.";
    throw new ArgumentException("OBSERVER_ROLE");
  }
  public static int Run(string root,string jobId,string role) {
    Root=root;Job=jobId;IntPtr sid=IntPtr.Zero;int hr=DeriveAppContainerSidFromAppContainerName(ProfilePrefix(role)+jobId,out sid);
    try{if(hr!=0||sid==IntPtr.Zero)throw new IOException("DERIVE_SID_HRESULT_"+hr);Sid=new SecurityIdentifier(sid).Value;}finally{if(sid!=IntPtr.Zero)FreeSid(sid);}
    using(var watcher=new FileSystemWatcher(Path.GetDirectoryName(Root),"*")) {
      watcher.NotifyFilter=NotifyFilters.Security;watcher.IncludeSubdirectories=false;
      watcher.Changed+=(s,e)=>Change.Set();
      watcher.Error+=(s,e)=>{Errors.Enqueue(e.GetException().GetType().FullName);Change.Set();};
      // Watch '*' to avoid depending on Windows returning a long rather than 8.3 name.
      watcher.EnableRaisingEvents=true;
      var baseline=Sample("armed-baseline");if((bool)baseline["present"])throw new IOException("BASELINE_FRESH_SID_PRESENT");Emit("ready",baseline);
      var input=new Thread(()=>{string line=Console.ReadLine();if(line!="STOP "+jobId)Errors.Enqueue("OBSERVER_STOP_PROTOCOL");Stop.Set();});input.IsBackground=true;input.Start();
      bool observed=false;
      for(;;) {
        int signaled=WaitHandle.WaitAny(new WaitHandle[]{Change,Stop});string error;
        if(Errors.TryDequeue(out error)){Emit("error",new Dictionary<string,object>{{"code",error}});return 1;}
        if(signaled==1){var final=Sample("after-cleaned-stop");Emit("stopped",final);return (bool)final["present"]?1:0;}
        var sample=Sample("security-notification-reread");
        if((bool)sample["present"]&&!observed){observed=true;Emit("first-ace",sample);}
      }
    }
  }
}
'@
try {
  Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies @('System.dll','System.Core.dll','System.Web.Extensions.dll')
  exit [PrepareOnlyAclObserver]::Run($InstallRoot,$JobId,$Role)
} catch {
  # No SDDL, unrelated SID, or arbitrary exception message is printed.
  [Console]::Out.WriteLine((@{kind='error';jobId=$JobId;code=$_.Exception.GetType().FullName;utc=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json -Compress))
  exit 1
}
