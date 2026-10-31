param([Parameter(Mandatory=$true)][string]$InstallRoot,[Parameter(Mandatory=$true)][ValidateSet('ordinary','mineru')][string]$Role)
$ErrorActionPreference='Stop'
if(-not [IO.Path]::IsPathRooted($InstallRoot) -or [IO.Path]::GetFullPath($InstallRoot) -cne $InstallRoot -or [IO.Path]::GetDirectoryName($InstallRoot) -eq $null){throw 'CANONICAL_ROOT_REQUIRED'}
for($p=$InstallRoot;$null -ne $p;$p=[IO.Path]::GetDirectoryName($p)){
  $attributes=[IO.File]::GetAttributes($p)
  if(($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or ($attributes -band [IO.FileAttributes]::Directory) -eq 0){throw 'PLAIN_ROOT_REQUIRED'}
}
# Separate diagnostic protocol. No job/SID derivation, profile creation, or ACL writes.
$code=@'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;
public static class BatchRootAclObserver {
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
  [DllImport("advapi32.dll")] static extern uint GetSecurityInfo(SafeFileHandle handle,int type,uint information,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr descriptor);
  [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr descriptor);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
  static readonly object Gate=new object();
  static readonly Stopwatch Clock=Stopwatch.StartNew();
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  static readonly ManualResetEvent Done=new ManualResetEvent(false);
  static string Root,Role;
  static int Sequence,ExitCode;
  static bool Finished;
  static void Emit(string kind,Dictionary<string,object> fields) {
    fields["schema"]="acl-roots-v1";fields["kind"]=kind;fields["role"]=Role;fields["root"]=Root;fields["sequence"]=++Sequence;
    fields["utc"]=DateTime.UtcNow.ToString("o");fields["observerTicks"]=Clock.ElapsedTicks.ToString(System.Globalization.CultureInfo.InvariantCulture);fields["observerFrequency"]=Stopwatch.Frequency.ToString(System.Globalization.CultureInfo.InvariantCulture);
    Console.WriteLine(Json.Serialize(fields));Console.Out.Flush();
  }
  static Dictionary<string,object> Sample() {
    if((File.GetAttributes(Root)&FileAttributes.ReparsePoint)!=0)throw new IOException("ROOT_REPARSE");
    using(var handle=CreateFile(Root,0x00020000,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
      if(handle.IsInvalid)throw new IOException("ROOT_READ_HANDLE_"+Marshal.GetLastWin32Error());
      IntPtr owner,group,dacl,sacl,sd;
      uint result=GetSecurityInfo(handle,1,4,out owner,out group,out dacl,out sacl,out sd);
      if(result!=0)throw new IOException("GET_SECURITY_INFO_"+result);
      try {
        byte[] descriptor=new byte[GetSecurityDescriptorLength(sd)];Marshal.Copy(sd,descriptor,0,descriptor.Length);
        var security=new RawSecurityDescriptor(descriptor,0);var acl=security.DiscretionaryAcl;
        byte[] bytes=acl==null?new byte[0]:new byte[acl.BinaryLength];if(acl!=null)acl.GetBinaryForm(bytes,0);
        string hash;using(var sha=SHA256.Create()){hash=BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();}
        var aces=new List<object>();
        if(acl!=null)for(int i=0;i<acl.Count;i++) {
          GenericAce ace=acl[i];var known=ace as KnownAce;byte[] raw=new byte[ace.BinaryLength];ace.GetBinaryForm(raw,0);
          aces.Add(new {index=i,aceType=(int)ace.AceType,aceFlags=(int)ace.AceFlags,sid=known==null?null:known.SecurityIdentifier.Value,accessMask=known==null?(int?)null:known.AccessMask,rawBase64=Convert.ToBase64String(raw)});
        }
        return new Dictionary<string,object>{{"daclBase64",Convert.ToBase64String(bytes)},{"daclSha256",hash},{"daclSddl",security.GetSddlForm(AccessControlSections.Access)},{"daclPresent",(security.ControlFlags&ControlFlags.DiscretionaryAclPresent)!=0},{"daclNull",acl==null},{"aces",aces}};
      }finally{if(sd!=IntPtr.Zero)LocalFree(sd);}
    }
  }
  static void Fail(string code) {
    if(Finished)return;Finished=true;ExitCode=1;
    Emit("error",new Dictionary<string,object>{{"code",code}});Done.Set();
  }
  public static int Run(string root,string role) {
    Root=root;Role=role;Json.MaxJsonLength=1024*1024;Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
    using(var watcher=new FileSystemWatcher(Path.GetDirectoryName(Root),"*")) {
      watcher.NotifyFilter=NotifyFilters.Security;watcher.IncludeSubdirectories=false;watcher.InternalBufferSize=65536;
      watcher.Changed+=(sender,e)=>{lock(Gate){if(Finished)return;try{var sample=Sample();sample["notificationPath"]=e.FullPath;sample["changeType"]=e.ChangeType.ToString();Emit("notification",sample);}catch(Exception ex){Fail(ex.GetType().Name+":"+ex.Message);}}};
      watcher.Error+=(sender,e)=>{lock(Gate){Fail("SECURITY_NOTIFICATION_ERROR:"+e.GetException().GetType().Name);}};
      lock(Gate) {
        watcher.EnableRaisingEvents=true;
        Emit("baseline",Sample());int baseline=Sequence;
        Emit("ready",new Dictionary<string,object>{{"baselineSequence",baseline}});
      }
      var input=new Thread(()=>{
        try {
          for(;;) {
            string line=Console.ReadLine();
            lock(Gate) {
              if(Finished)return;if(line==null){Fail("STDIN_EOF");return;}
              if(line.Length>1024){Fail("COMMAND_LIMIT");return;}
              var cmd=Json.Deserialize<Dictionary<string,object>>(line);
              if(cmd.Count==1&&cmd.ContainsKey("command")&&(string)cmd["command"]=="stop") {Emit("stopped",Sample());Finished=true;Done.Set();return;}
              if(cmd.Count==2&&cmd.ContainsKey("command")&&(string)cmd["command"]=="checkpoint"&&cmd.ContainsKey("label")&&cmd["label"] is string&&System.Text.RegularExpressions.Regex.IsMatch((string)cmd["label"],"^[A-Za-z0-9._-]{1,96}$")) {var sample=Sample();sample["label"]=(string)cmd["label"];Emit("checkpoint",sample);}
              else {Fail("COMMAND_PROTOCOL");return;}
            }
          }
        }catch(Exception ex){lock(Gate){Fail(ex.GetType().Name+":"+ex.Message);}}
      });input.IsBackground=true;input.Start();Done.WaitOne();watcher.EnableRaisingEvents=false;return ExitCode;
    }
  }
}
'@
try {
  Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies @('System.dll','System.Core.dll','System.Web.Extensions.dll')
  exit [BatchRootAclObserver]::Run($InstallRoot,$Role)
} catch {
  [Console]::Error.WriteLine('ACL_ROOT_OBSERVER_FAILED: '+$_.Exception.GetType().FullName+': '+$_.Exception.Message)
  exit 1
}

