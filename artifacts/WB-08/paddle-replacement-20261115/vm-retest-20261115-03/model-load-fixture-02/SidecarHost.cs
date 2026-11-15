using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace CaseRedactor {
sealed class HostFailure : Exception { internal HostFailure(string code) : base(code) {} }
public static class SidecarHost {
    const int Maximum = 1048576;
    static readonly bool IsMineru = SidecarIntegrity.Engine == "mineru";
    static readonly string[] RuntimeRoots = IsMineru ? new[]{".runtime/paddleocr-cpu"} : new[]{".runtime/python",".runtime/markitdown-0.1.7"};
    // The worker is one file, but it imports its own package: `desensitizer_core`
    // has no `__init__.py`, so the interpreter has to *enumerate* the package
    // directory to find `sensitive/`, and `sensitive/__init__.py` then pulls in
    // the rest of the tree.  Granting only the hashed worker file left that whole
    // tree unreadable inside the container, which surfaced as a named refusal
    // (`ModuleNotFoundError`) rather than as a missing file.  The package is code,
    // not user data: it is granted read-only and is not part of the digest set,
    // which is why it is enumerated here rather than verified.
    static readonly string[] CodeRoots = new[]{"python-core"};
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
    static readonly object OutputLock = new object(), TreeLock = new object();
    static readonly Stream Output = Console.OpenStandardOutput();
    static readonly List<IDisposable> Pins = new List<IDisposable>();
    static readonly HashSet<string> Pinned = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly SortedSet<string> Targets = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly BlockingCollection<byte[]> Requests = new BlockingCollection<byte[]>(4);
    static string Install, Recovery, JobId, Profile, ProfileDirectory, Record;
    static SecurityIdentifier Sid;
    static FileStream Journal;
    static IntPtr Job, Process;
    static FileStream WorkerInput, WorkerOutput, WorkerError;
    static Thread Monitor, Reader, ErrorReader, Writer;
    static volatile bool Prepared, Started, Exited, Failed;
    static volatile bool SecretDelivered;
    static long StderrBytes;
    static int FailureSent;
    static string RequestId, CaseId, Method, PublishRollbackTarget, PublishTarget, SafeTextTarget, SafeTextContext;
    static int PublishMaterialCount;
    static int Sequence, ProgressIndex = -1;
    static int WorkerDiagnosticSequence, NativeDiagnosticSequence;
    static bool DiagnosticsEnabled, NativeDiagnosticStopped, WorkerDiagnosticStopped;
    static string DiagnosticPhase = "native-intent";
    static readonly System.Diagnostics.Stopwatch DiagnosticClock = System.Diagnostics.Stopwatch.StartNew();
    static readonly HashSet<string> DiagnosticPhases = new HashSet<string>(("main-start main-grant main-bind-output prepare-sent native-intent native-runtime native-runtime-acl prepared grant-applied run-sent started worker-job-check worker-runtime worker-network-denial worker-model-load worker-progress native-failure exited revoke native-cleanup cleaned host-close fault abort final").Split(' '));
    static readonly HashSet<string> DiagnosticCodes = new HashSet<string>(("UNKNOWN_CODE INVALID_REQUEST UNSUPPORTED_VERSION UNKNOWN_METHOD FORBIDDEN INVALID_RESPONSE INTERNAL_ERROR CANCELLED TIMEOUT DUPLICATE_REQUEST RESOURCE_LIMIT TRANSPORT_ERROR PROTOCOL_ERROR PDF_ENCRYPTED INVALID_PDF DOCUMENT_LIMIT_EXCEEDED MARKITDOWN_RUNTIME_INTEGRITY RUNTIME_INTEGRITY MODEL_LOAD_FAILED ISOLATION_REQUIRED MEMORY_LIMIT HOST_BUSY HOST_CLEANUP HOST_COLLISION HOST_INTEGRITY HOST_IO HOST_NATIVE HOST_PATH HOST_PATH_ID HOST_PATH_LINK HOST_PATH_OPEN HOST_PIPE HOST_PROFILE HOST_PROFILE_PATH HOST_PROTOCOL HOST_REAP HOST_STATE HOST_WORKER_EXIT HOST_RUNTIME").Split(' '));
    static void ValidateDiagnostic(Dictionary<string,object> d) {
        Keys(d,"phase","outcome","elapsedMs","code","osError","errno","winerror","count");
        if(d.Count!=8||!DiagnosticPhases.Contains(Text(d,"phase"))||Array.IndexOf(new[]{"started","passed","failed","observed"},Text(d,"outcome"))<0)Fail("HOST_PROTOCOL");
        Integer(d,"elapsedMs",0,900000);MaybeInteger(d,"count",0,1000000);
        foreach(string key in new[]{"osError","errno","winerror"})MaybeInteger(d,key,Int32.MinValue,Int32.MaxValue);
        object code;if(!d.TryGetValue("code",out code)||(code!=null&&(!(code is string)||!DiagnosticCodes.Contains((string)code))))Fail("HOST_PROTOCOL");
    }
    static void NativeDiagnostic(string outcome,string code=null,int? osError=null) {
        if(!IsMineru||!DiagnosticsEnabled||JobId==null)return;
        lock(OutputLock){
            if(NativeDiagnosticStopped||NativeDiagnosticSequence>=128)return;
            try {
                var payload=new Dictionary<string,object>{{"phase",DiagnosticPhase},{"outcome",outcome},{"elapsedMs",(int)Math.Min(900000,DiagnosticClock.ElapsedMilliseconds)},{"code",code==null?null:DiagnosticCodes.Contains(code)?code:"UNKNOWN_CODE"},{"osError",osError},{"errno",null},{"winerror",null},{"count",null}};
                Event("diagnostic","jobId",JobId,"diagnosticSequence",++NativeDiagnosticSequence,"source","native","diagnostic",payload);
            }catch{NativeDiagnosticStopped=true;} // No later frame may expose a sequence gap.
        }
    }
    static void ForwardWorkerDiagnostic(Dictionary<string,object> d) {
        lock(OutputLock){
            if(WorkerDiagnosticStopped)return;
            try {Event("diagnostic","jobId",JobId,"diagnosticSequence",WorkerDiagnosticSequence,"source","worker","diagnostic",d["diagnostic"]);}
            catch{WorkerDiagnosticStopped=true;}
        }
    }
    static void DiagnosticStage(string phase,string outcome){DiagnosticPhase=phase;NativeDiagnostic(outcome);}

    static volatile int RecoveryPhase, RecoveryCommandPhase;
    static string RecoveryInputDigest;
    // Frames this host has forwarded from the worker, counted by the single
    // reader thread.  Zero at the moment that thread saw a read fail is what
    // separates "the worker died before answering" from "the worker answered
    // something this layer could not parse".
    static int WorkerFrames;
    [StructLayout(LayoutKind.Sequential)] struct SA { public int Length; public IntPtr Descriptor; [MarshalAs(UnmanagedType.Bool)] public bool Inherit; }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI {
        public int cb; public string reserved, desktop, title; public int x,y,xSize,ySize,xCount,yCount,fill;
        public uint flags; public short show,reservedSize; public IntPtr reserved2,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)] struct SIX { public SI info; public IntPtr attributes; }
    [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process,thread; public uint pid,tid; }
    [StructLayout(LayoutKind.Sequential)] struct Caps { public IntPtr sid,capabilities; public int count,reserved; }
    [StructLayout(LayoutKind.Sequential)] struct FileInfo {
        public uint attributes; public System.Runtime.InteropServices.ComTypes.FILETIME created,accessed,written;
        public uint volume,sizeHigh,sizeLow,links,indexHigh,indexLow;
    }
    [StructLayout(LayoutKind.Sequential)] struct BasicLimits { public long processTime,jobTime; public uint flags; public UIntPtr min,max; public uint processes; public UIntPtr affinity; public uint priority,scheduling; }
    [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong read,write,other,readBytes,writeBytes,otherBytes; }
    [StructLayout(LayoutKind.Sequential)] struct Limits { public BasicLimits basic; public IoCounters io; public UIntPtr processMemory,jobMemory,peakProcess,peakJob; }
    [StructLayout(LayoutKind.Sequential)] struct Cpu { public uint flags,rate; }
    [StructLayout(LayoutKind.Sequential)] struct Accounting { public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated; }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern SafeFileHandle CreateFileW(string name,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern SafeFileHandle CreateFileW(string name,uint access,uint share,ref SA security,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out FileInfo info);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder path,uint length,uint flags);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,int count,out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int GetAppContainerFolderPath(string sid,out IntPtr path);
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("ntdll.dll", ExactSpelling=true)] static extern int NtSetSecurityObject(SafeFileHandle handle,uint information,byte[] descriptor);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool CreatePipe(out IntPtr read,out IntPtr write,ref SA attributes,uint size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetHandleInformation(IntPtr h,uint mask,uint flags);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr prev,IntPtr result);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern bool CreateProcessW(string application,StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,bool inherit,uint flags,IntPtr env,string cwd,ref SIX startup,out PI process);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,IntPtr info,uint size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting info,uint size,IntPtr returned);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
    [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    static void Fail(string code) { NativeDiagnostic("failed",code);throw new HostFailure(code); }
    static void Check(bool ok) { if (!ok) {int error=Marshal.GetLastWin32Error();NativeDiagnostic("failed","HOST_NATIVE",error);throw new HostFailure("HOST_NATIVE");} }
    static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength=4194304, RecursionLimit=24 }; }
    // Only the pinned, build-authenticated runtime lock gets the larger budget.
    // Pipe frames and recovery journals retain their existing small bounds.
    static Dictionary<string,object> RuntimeLock(string path) {
        if(new System.IO.FileInfo(path).Length>16777216)Fail("HOST_INTEGRITY");
        return new JavaScriptSerializer { MaxJsonLength=16777216, RecursionLimit=24 }.Deserialize<Dictionary<string,object>>(File.ReadAllText(path,Utf8));
    }
    static string Text(Dictionary<string,object> d,string key) { object v; if (!d.TryGetValue(key,out v) || !(v is string)) Fail("HOST_PROTOCOL"); return (string)v; }
    static void Keys(Dictionary<string,object> d,params string[] names) { var set=new HashSet<string>(names); foreach(string k in d.Keys) if(!set.Contains(k)) Fail("HOST_PROTOCOL"); }
    static void Version(Dictionary<string,object> d) { object v; if(!d.TryGetValue("protocolVersion",out v)||!(v is int)||(int)v!=1) Fail("HOST_PROTOCOL"); }
    static string Uuid(string text) { Guid id; if(!Guid.TryParseExact(text,"D",out id) || text!=id.ToString("D")) Fail("HOST_PROTOCOL"); return text; }
    static void Send(object value) { byte[] bytes=Utf8.GetBytes(Json().Serialize(value)); Write(Output,bytes,true); }
    static void Event(string name,params object[] fields) { var d=new Dictionary<string,object>{{"protocolVersion",1},{"type","host"},{"event",name}}; for(int i=0;i<fields.Length;i+=2)d.Add((string)fields[i],fields[i+1]); Send(d); }
    static void Write(Stream stream,byte[] bytes,bool locked) { if(bytes.Length<1||bytes.Length>Maximum)Fail("HOST_PROTOCOL"); if(locked) {lock(OutputLock){Write(stream,bytes,false);} return;} byte[] h={(byte)(bytes.Length>>24),(byte)(bytes.Length>>16),(byte)(bytes.Length>>8),(byte)bytes.Length}; stream.Write(h,0,4);stream.Write(bytes,0,bytes.Length);stream.Flush(); }
    static byte[] Read(Stream stream) { byte[] h=new byte[4]; int first=stream.ReadByte(); if(first<0)return null;h[0]=(byte)first;Exact(stream,h,1,3);long n=((long)h[0]<<24)|(h[1]<<16)|(h[2]<<8)|h[3];if(n<1||n>Maximum)Fail("HOST_PROTOCOL");byte[] bytes=new byte[(int)n];Exact(stream,bytes,0,(int)n);return bytes; }
    static void Exact(Stream s,byte[] b,int offset,int count) { while(count>0){int n=s.Read(b,offset,count);if(n==0)Fail("HOST_PROTOCOL");offset+=n;count-=n;} }
    // JavaScriptSerializer silently overwrites duplicate keys. Reject those before
    // deserializing either a pipe frame or an untrusted recovery record.
    sealed class JsonKeys {
        readonly string text; int pos; internal JsonKeys(string value){text=value;}
        void White(){while(pos<text.Length&&" \r\n\t".IndexOf(text[pos])>=0)pos++;}
        char Peek(){White();if(pos>=text.Length)Fail("HOST_PROTOCOL");return text[pos];}
        string String(){int start=pos;if(text[pos++]!='"')Fail("HOST_PROTOCOL");bool closed=false;while(pos<text.Length){char c=text[pos++];if(c=='\\'){if(pos>=text.Length)Fail("HOST_PROTOCOL");pos++;}else if(c=='"'){closed=true;break;}}if(!closed)Fail("HOST_PROTOCOL");return Json().Deserialize<string>(text.Substring(start,pos-start));}
        void Value(int depth){if(depth>24)Fail("HOST_PROTOCOL");char c=Peek();if(c=='{'){pos++;var keys=new HashSet<string>(StringComparer.Ordinal);if(Peek()=='}'){pos++;return;}while(true){if(Peek()!='"')Fail("HOST_PROTOCOL");if(!keys.Add(String()))Fail("HOST_PROTOCOL");if(Peek()!=':')Fail("HOST_PROTOCOL");pos++;Value(depth+1);c=Peek();pos++;if(c=='}')return;if(c!=',')Fail("HOST_PROTOCOL");}}else if(c=='['){pos++;if(Peek()==']'){pos++;return;}while(true){Value(depth+1);c=Peek();pos++;if(c==']')return;if(c!=',')Fail("HOST_PROTOCOL");}}else if(c=='"')String();else{int start=pos;while(pos<text.Length&&",]} \r\n\t".IndexOf(text[pos])<0)pos++;if(start==pos)Fail("HOST_PROTOCOL");}}
        internal void Validate(){Value(0);White();if(pos!=text.Length)Fail("HOST_PROTOCOL");}
    }
    static Dictionary<string,object> StrictJson(byte[] bytes){string text=Utf8.GetString(bytes);new JsonKeys(text).Validate();var d=Json().Deserialize<Dictionary<string,object>>(text);if(d==null)Fail("HOST_PROTOCOL");return d;}
    static Dictionary<string,object> Decode(byte[] bytes) { try {var result=StrictJson(bytes);Version(result);return result;} catch(HostFailure){throw;}catch{Fail("HOST_PROTOCOL");return null;} }
    static string Canonical(string path) {
        if(path==null||path.Length>1024||!Regex.IsMatch(path,@"^[A-Za-z]:[\\/]"))Fail("HOST_PATH");path=path.Replace('/','\\');
        foreach(string part in path.Substring(3).Split('\\'))if(part.Length==0||part=="."||part==".."||Regex.IsMatch(part,"[\\x00-\\x1f\\x7f<>:\"|?*]|[. ]$")||Regex.IsMatch(part,@"^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)",RegexOptions.IgnoreCase))Fail("HOST_PATH");
        return Path.GetFullPath(path);
    }
    static SafeFileHandle PinOne(string path,bool directory,bool writeDacl=false) {
        path=path.Replace('/','\\');
        SafeFileHandle h=CreateFileW(@"\\?\"+path,(directory?0x81u:0x80000000u)|(writeDacl?0x40000u:0u),directory?3u:1u,IntPtr.Zero,3,0x02200000,IntPtr.Zero);
        if(h.IsInvalid){int error=Marshal.GetLastWin32Error();NativeDiagnostic("failed","HOST_PATH_OPEN",error);h.Dispose();Fail("HOST_PATH_OPEN");} try {FileInfo info;Check(GetFileInformationByHandle(h,out info)); if((info.attributes&0x400)!=0||((info.attributes&0x10)!=0)!=directory||(!directory&&info.links!=1))Fail("HOST_PATH_LINK");
        StringBuilder b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,32768,0);if(n==0){int error=Marshal.GetLastWin32Error();NativeDiagnostic("failed","HOST_PATH_ID",error);Fail("HOST_PATH_ID");}if(n>=32768||!String.Equals(b.ToString(),@"\\?\"+path,StringComparison.OrdinalIgnoreCase))Fail("HOST_PATH_ID");return h;}catch{h.Dispose();throw;}
    }
    static void PinDirectories(string path) { path=path.Replace('/','\\');string current=Path.GetPathRoot(path);if(Pinned.Add(current))Pins.Add(PinOne(current,true));foreach(string part in path.Substring(3).Split('\\')){if(part.Length==0)continue;current=Path.Combine(current,part);if(Pinned.Add(current))Pins.Add(PinOne(current,true));} }
    static FileStream PinFile(string path) { PinDirectories(Path.GetDirectoryName(path));SafeFileHandle handle=PinOne(path,false);var stream=new FileStream(handle,FileAccess.Read);Pins.Add(stream);return stream; }
    static string Digest(Stream stream) {stream.Position=0;using(var h=SHA256.Create()){string value=BitConverter.ToString(h.ComputeHash(stream)).Replace("-","").ToLowerInvariant();stream.Position=0;return value;} }
    static void Target(string path) { path=path.Replace('/','\\');Targets.Add(path);string parent=Path.GetDirectoryName(path);while(parent!=null && (parent.Equals(Install,StringComparison.OrdinalIgnoreCase)||parent.StartsWith(Install+"\\",StringComparison.OrdinalIgnoreCase))){Targets.Add(parent);parent=Path.GetDirectoryName(parent);} }
    static void VerifyFile(string path,string digest,long bytes) {var s=PinFile(path);if((bytes>=0&&s.Length!=bytes)||Digest(s)!=digest)Fail("HOST_INTEGRITY");Target(path); }
    static string Relative(string value) {if(String.IsNullOrEmpty(value)||value.Contains("\\"))Fail("HOST_INTEGRITY");Canonical(Path.Combine(Install,value.Replace('/','\\')));return value; }
    static void VerifyTree(string root,object raw) {
        root=root.Replace('/','\\');
        var expected=new Dictionary<string,Dictionary<string,object>>(StringComparer.OrdinalIgnoreCase);var dirs=new HashSet<string>(StringComparer.OrdinalIgnoreCase){root};
        foreach(object obj in (IEnumerable)raw){var e=(Dictionary<string,object>)obj;string p=Path.Combine(root,Relative(Text(e,"path")).Replace('/','\\'));if(expected.ContainsKey(p))Fail("HOST_INTEGRITY");expected.Add(p,e);string d=Path.GetDirectoryName(p);while(d!=null&&d.StartsWith(root,StringComparison.OrdinalIgnoreCase)){dirs.Add(d);if(d==root)break;d=Path.GetDirectoryName(d);} }
        var todo=new Stack<string>();todo.Push(root);int actual=0;
        while(todo.Count>0){string dir=todo.Pop();if(!dirs.Contains(dir))Fail("HOST_INTEGRITY");PinDirectories(dir);Target(dir);
            foreach(string path in Directory.EnumerateFileSystemEntries(dir)){if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)Fail("HOST_PATH");if(Directory.Exists(path)){todo.Push(path);continue;}Dictionary<string,object> e;if(!expected.TryGetValue(path,out e))Fail("HOST_INTEGRITY");VerifyFile(path,Text(e,"sha256"),Convert.ToInt64(e["bytes"]));actual++;}}
        if(actual!=expected.Count)Fail("HOST_INTEGRITY");
    }
    static void VerifyRuntime() {
        foreach(var pair in SidecarIntegrity.Hashes)VerifyFile(Path.Combine(Install,pair.Key.Replace('/','\\')),pair.Value,-1);
        if(IsMineru){var locked=RuntimeLock(Path.Combine(Install,"references/paddle/runtime-lock.json"));VerifyTree(Path.Combine(Install,RuntimeRoots[0]),locked["files"]);return;}
        string baseLock=Path.Combine(Install,"references/runtime/python-3.12.10-embed-amd64.files.json");string depLock=Path.Combine(Install,"references/markitdown/runtime-lock.json");
        var a=Json().Deserialize<Dictionary<string,object>>(File.ReadAllText(baseLock,Utf8));var b=Json().Deserialize<Dictionary<string,object>>(File.ReadAllText(depLock,Utf8));
        VerifyTree(Path.Combine(Install,".runtime/python"),a["entries"]);VerifyTree(Path.Combine(Install,".runtime/markitdown-0.1.7"),b["files"]);
    }
    static void Acl(string path,bool remove) {bool directory=Directory.Exists(path);FileSystemSecurity security=directory?(FileSystemSecurity)Directory.GetAccessControl(path,AccessControlSections.Access):File.GetAccessControl(path,AccessControlSections.Access);
        if(remove){bool present=false;foreach(FileSystemAccessRule rule in security.GetAccessRules(true,true,typeof(SecurityIdentifier)))if(rule.IdentityReference.Equals(Sid)){present=true;break;}if(!present)return;security.PurgeAccessRules(Sid);}else {foreach(FileSystemAccessRule rule in security.GetAccessRules(true,true,typeof(SecurityIdentifier)))if(rule.IdentityReference.Equals(Sid))Fail("HOST_COLLISION");
            security.AddAccessRule(new FileSystemAccessRule(Sid,FileSystemRights.ReadAndExecute|FileSystemRights.Synchronize,AccessControlType.Allow));}
        // Targets already enumerate every pinned object. The managed setter uses
        // SetNamedSecurityInfo, which re-applies inheritance to existing children
        // even though this job's ACE is not inheritable. Persist only this object's
        // DACL, including its existing inheritance control bits. A checked handle
        // keeps the write bound to the same plain target. The low-level operation
        // does not perform the managed setter's recursive inheritance update.
        var descriptor=new RawSecurityDescriptor(security.GetSecurityDescriptorBinaryForm(),0);
        // The native setter acknowledges AUTO_INHERITED via AUTO_INHERIT_REQ.
        // Preserve the old control state without requesting a user-mode tree walk.
        if((descriptor.ControlFlags&ControlFlags.DiscretionaryAclAutoInherited)!=0)descriptor.SetFlags(descriptor.ControlFlags|ControlFlags.DiscretionaryAclAutoInheritRequired);
        var bytes=new byte[descriptor.BinaryLength];descriptor.GetBinaryForm(bytes,0);
        using(var handle=PinOne(path,directory,true)){int status=NtSetSecurityObject(handle,4,bytes);if(status<0){NativeDiagnostic("failed","HOST_NATIVE",status);Fail("HOST_NATIVE");}}
    }
    static void SetRoots(Dictionary<string,object> d) {Install=Canonical(Text(d,"installRoot"));Recovery=Canonical(Text(d,"recoveryRoot"));if(IsMineru&&!Regex.IsMatch(Install,@"^[\x20-\x7e]+$"))Fail("HOST_PATH");PinDirectories(Install);PinDirectories(Recovery);}
    static string InstallKey(){using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(Utf8.GetBytes(Install.ToUpperInvariant()))).Replace("-","");}
    static void RuntimeAcl(bool remove){using(var mutex=new Mutex(false,"Global\\CaseRedactor.SidecarAcl")){bool held=false;try{try{held=mutex.WaitOne(60000);}catch(AbandonedMutexException){held=true;}if(!held)Fail("HOST_BUSY");foreach(string target in Targets)Acl(target,remove);}finally{if(held)mutex.ReleaseMutex();}}}
    static void Prepare(Dictionary<string,object> d) {
        if(Prepared||JobId!=null)Fail("HOST_STATE");Keys(d,"protocolVersion","type","jobId","installRoot","recoveryRoot");SetRoots(d);JobId=Uuid(Text(d,"jobId"));Profile=ProfileName(JobId);Record=Path.Combine(Recovery,JobId+".sidecar.json");
        DiagnosticsEnabled=IsMineru;DiagnosticStage("native-intent","started");
        // This write-ahead record contains no recoverable arbitrary path. It is flushed
        // before profile creation or the first runtime ACE is installed.
        Journal=new FileStream(Record,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read,4096,FileOptions.WriteThrough);
        byte[] intent=Utf8.GetBytes(Json().Serialize(new Dictionary<string,object>{{"version",2},{"engine",SidecarIntegrity.Engine},{"jobId",JobId},{"installKey",InstallKey()}}));Journal.Write(intent,0,intent.Length);Journal.Flush(true);DiagnosticStage("native-intent","passed");
        IntPtr sid=IntPtr.Zero;try{int status=CreateAppContainerProfile(Profile,Profile,"Isolated document conversion",IntPtr.Zero,0,out sid);if(status<0){NativeDiagnostic("failed","HOST_PROFILE",status);Fail("HOST_PROFILE");}Sid=new SecurityIdentifier(sid);}finally{if(sid!=IntPtr.Zero)FreeSid(sid);}
        IntPtr folder=IntPtr.Zero;try{int status=GetAppContainerFolderPath(Sid.Value,out folder);if(status<0){NativeDiagnostic("failed","HOST_PROFILE",status);Fail("HOST_PROFILE");}ProfileDirectory=Canonical(Marshal.PtrToStringUni(folder));}finally{if(folder!=IntPtr.Zero)Marshal.FreeCoTaskMem(folder);}
        try{PinDirectories(ProfileDirectory);Directory.CreateDirectory(Path.Combine(ProfileDirectory,"Temp"));}catch(Exception error){NativeDiagnostic("failed","HOST_PROFILE_PATH",error.HResult);Fail("HOST_PROFILE_PATH");}
        DiagnosticStage("native-runtime","started");VerifyRuntime();DiagnosticStage("native-runtime","passed");
        DiagnosticStage("native-runtime-acl","started");GrantCodeRoots();RuntimeAcl(false);DiagnosticStage("native-runtime-acl","passed");Prepared=true;DiagnosticPhase="prepared";Event("prepared","jobId",JobId,"sid",Sid.Value);
    }
    static void SetJobInfo(int kind,object value) {int size=Marshal.SizeOf(value);IntPtr mem=Marshal.AllocHGlobal(size);try{Marshal.StructureToPtr(value,mem,false);Check(SetInformationJobObject(Job,kind,mem,(uint)size));}finally{Marshal.FreeHGlobal(mem);} }
    static void Close(ref IntPtr h) {if(h!=IntPtr.Zero){CloseHandle(h);h=IntPtr.Zero;} }
    static FileStream Pipe(ref IntPtr h,FileAccess access) {var result=new FileStream(new SafeFileHandle(h,true),access,4096,false);h=IntPtr.Zero;return result; }
    static string Quote(string value) { return "\""+value.Replace("\"","\\\"")+"\""; }
    static string BuildWorkerEnvironment(string windows,string temp,string profileDirectory,long stdoutHandle,long stderrHandle) {
        var vars=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase){{"SystemRoot",windows},{"WINDIR",windows},{"TEMP",temp},{"TMP",temp},{"USERPROFILE",profileDirectory},{"LOCALAPPDATA",profileDirectory},{"APPDATA",profileDirectory},{"CASE_REDACTOR_STDOUT_HANDLE",stdoutHandle.ToString(System.Globalization.CultureInfo.InvariantCulture)},{"CASE_REDACTOR_STDERR_HANDLE",stderrHandle.ToString(System.Globalization.CultureInfo.InvariantCulture)}};
        // Paddle imports read PATH directly. Keep its search rooted in Windows;
        // never inherit caller, current-directory, user or development entries.
        if(IsMineru)vars.Add("PATH",Path.Combine(windows,"System32"));
        var block=new StringBuilder();foreach(var item in vars)block.Append(item.Key).Append('=').Append(item.Value).Append('\0');block.Append('\0');return block.ToString();
    }
    static void Run(Dictionary<string,object> d) {
        if(!Prepared||Started)Fail("HOST_STATE");
        if(IsMineru)Keys(d,"protocolVersion","type","jobId");else Keys(d,"protocolVersion","type","jobId","workingDirectory");
        if(d.ContainsKey("jobId")&&Text(d,"jobId")!=JobId)Fail("HOST_PROTOCOL");
        string cwd=Canonical(IsMineru?Path.Combine(ProfileDirectory,"Temp"):Text(d,"workingDirectory"));PinDirectories(cwd);
        IntPtr ir=IntPtr.Zero,iw=IntPtr.Zero,orr=IntPtr.Zero,ow=IntPtr.Zero,er=IntPtr.Zero,ew=IntPtr.Zero,list=IntPtr.Zero,handles=IntPtr.Zero,sid=IntPtr.Zero,caps=IntPtr.Zero,env=IntPtr.Zero;PI pi=new PI();bool assigned=false;SafeFileHandle stdoutLog=null,stderrLog=null;
        try {
            Job=CreateJobObject(IntPtr.Zero,null);Check(Job!=IntPtr.Zero);
            // No BREAKAWAY_OK or SILENT_BREAKAWAY_OK. All descendants remain in this job.
            var limits=new Limits();limits.basic.flags=0x2000|0x8|0x100|0x200;limits.basic.processes=IsMineru?2u:8u;limits.processMemory=new UIntPtr(IsMineru?12884901888ul:1073741824ul);limits.jobMemory=new UIntPtr(IsMineru?15032385536ul:2147483648ul);SetJobInfo(9,limits);SetJobInfo(15,new Cpu{flags=1|4,rate=5000});
            var sa=new SA{Length=Marshal.SizeOf(typeof(SA)),Inherit=true};Check(CreatePipe(out ir,out iw,ref sa,0));Check(CreatePipe(out orr,out ow,ref sa,0));Check(CreatePipe(out er,out ew,ref sa,0));Check(SetHandleInformation(iw,1,0));Check(SetHandleInformation(orr,1,0));Check(SetHandleInformation(er,1,0));
            // Keep library output outside the framed protocol and job artifacts.
            // Write-through handles retain native output when the worker crashes.
            string logsRoot=Recovery+".logs";Directory.CreateDirectory(logsRoot);PinDirectories(logsRoot);
            stdoutLog=CreateFileW(Path.Combine(logsRoot,JobId+".stdout.log"),0x40000000u,1u,ref sa,1,0x80000000u,IntPtr.Zero);Check(!stdoutLog.IsInvalid);
            stderrLog=CreateFileW(Path.Combine(logsRoot,JobId+".stderr.log"),0x40000000u,1u,ref sa,1,0x80000000u,IntPtr.Zero);Check(!stderrLog.IsInvalid);
            IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size);list=Marshal.AllocHGlobal(size);Check(InitializeProcThreadAttributeList(list,2,0,ref size));
            byte[] binary=new byte[Sid.BinaryLength];Sid.GetBinaryForm(binary,0);sid=Marshal.AllocHGlobal(binary.Length);Marshal.Copy(binary,0,sid,binary.Length);var capability=new Caps{sid=sid,capabilities=IntPtr.Zero,count=0};caps=Marshal.AllocHGlobal(Marshal.SizeOf(capability));Marshal.StructureToPtr(capability,caps,false);
            Check(UpdateProcThreadAttribute(list,0,new IntPtr(0x20009),caps,new IntPtr(Marshal.SizeOf(capability)),IntPtr.Zero,IntPtr.Zero));
            handles=Marshal.AllocHGlobal(IntPtr.Size*5);Marshal.WriteIntPtr(handles,0,ir);Marshal.WriteIntPtr(handles,IntPtr.Size,ow);Marshal.WriteIntPtr(handles,2*IntPtr.Size,ew);Marshal.WriteIntPtr(handles,3*IntPtr.Size,stdoutLog.DangerousGetHandle());Marshal.WriteIntPtr(handles,4*IntPtr.Size,stderrLog.DangerousGetHandle());Check(UpdateProcThreadAttribute(list,0,new IntPtr(0x20002),handles,new IntPtr(IntPtr.Size*5),IntPtr.Zero,IntPtr.Zero));
            string windows=Environment.GetFolderPath(Environment.SpecialFolder.Windows),temp=Path.Combine(ProfileDirectory,"Temp");
            env=Marshal.StringToHGlobalUni(BuildWorkerEnvironment(windows,temp,ProfileDirectory,stdoutLog.DangerousGetHandle().ToInt64(),stderrLog.DangerousGetHandle().ToInt64()));
            string python=Path.Combine(Install,IsMineru?".runtime/paddleocr-cpu/python/python.exe":".runtime/python/python.exe"),worker=Path.Combine(Install,IsMineru?"python-core/desensitizer_core/mineru_worker.py":"python-core/desensitizer_core/sidecar_worker.py");var startup=new SIX();startup.info.cb=Marshal.SizeOf(startup);startup.info.flags=0x100;startup.info.input=ir;startup.info.output=ow;startup.info.error=ew;startup.attributes=list;
            Check(CreateProcessW(python,new StringBuilder(Quote(python)+" -I -B -u "+Quote(worker)),IntPtr.Zero,IntPtr.Zero,true,0x80000|0x400|0x08000000|0x4,env,cwd,ref startup,out pi));
            Check(AssignProcessToJobObject(Job,pi.process));assigned=true;Process=pi.process;pi.process=IntPtr.Zero;
            WorkerInput=Pipe(ref iw,FileAccess.Write);WorkerOutput=Pipe(ref orr,FileAccess.Read);WorkerError=Pipe(ref er,FileAccess.Read);Close(ref ir);Close(ref ow);Close(ref ew);
            if(ResumeThread(pi.thread)==0xffffffff){int error=Marshal.GetLastWin32Error();NativeDiagnostic("failed","HOST_NATIVE",error);Fail("HOST_NATIVE");}Started=true;DiagnosticStage("started","passed");Event("started","jobId",JobId,"pid",pi.pid);
            Reader=Background(ReadWorker);ErrorReader=Background(DiscardErrors);Writer=Background(WriteWorker);Monitor=Background(WatchProcess);
        } finally {if(pi.process!=IntPtr.Zero){TerminateProcess(pi.process,125);WaitForSingleObject(pi.process,5000);}Close(ref pi.process);Close(ref pi.thread);Close(ref ir);Close(ref iw);Close(ref orr);Close(ref ow);Close(ref er);Close(ref ew);if(stdoutLog!=null)stdoutLog.Dispose();if(stderrLog!=null)stderrLog.Dispose();if(list!=IntPtr.Zero){DeleteProcThreadAttributeList(list);Marshal.FreeHGlobal(list);}foreach(IntPtr p in new[]{handles,sid,caps,env})if(p!=IntPtr.Zero)Marshal.FreeHGlobal(p);if(!Started&&assigned)Reap();}
    }
    static Thread Background(ThreadStart action) {var t=new Thread(action){IsBackground=true};t.Start();return t;}
    static int Integer(Dictionary<string,object>d,string key,int min,int max){object v;if(!d.TryGetValue(key,out v)||!(v is int)||(int)v<min||(int)v>max)Fail("HOST_PROTOCOL");return(int)v;}
    static void ValidateOcrParams(Dictionary<string,object> p){
        Keys(p,"inputPath","outputPath","inputIdentity","outputDirectoryIdentity","format","sourceSha256");
        if(Text(p,"format")!="pdf"||!Regex.IsMatch(Text(p,"sourceSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"inputIdentity","outputDirectoryIdentity"})if(!Regex.IsMatch(Text(p,key),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"inputPath","outputPath"}){string path=Text(p,key);if(path.Length>1024||path.Length<4||!Regex.IsMatch(path,@"^[A-Za-z]:[\\/]"))Fail("HOST_PROTOCOL");}
        if(Path.GetFileName(Text(p,"outputPath"))!="ocr.json"||!Text(p,"inputPath").EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))Fail("HOST_PROTOCOL");
    }
    // `ocr-quality-v1` crosses the same boundary as the OCR result it describes.
    // The host pins the key sets, types and bounds; cross-field semantics stay with
    // the Python worker that measured them and with Main's strict schema.
    static readonly string[] ConfidenceReasons={"LOGPROBS_UNAVAILABLE","MODEL_GENERATE_UNAVAILABLE","SCORED_OUTPUT_UNAVAILABLE","SCORED_PATCH_FAILED"};
    static System.Collections.IList List(Dictionary<string,object> d,string key,int min,int max){object v;if(!d.TryGetValue(key,out v)||v is string||!(v is System.Collections.IList)||((System.Collections.IList)v).Count<min||((System.Collections.IList)v).Count>max)Fail("HOST_PROTOCOL");return(System.Collections.IList)v;}
    static Dictionary<string,object> Child(Dictionary<string,object> d,string key){object v;if(!d.TryGetValue(key,out v)||!(v is Dictionary<string,object>))Fail("HOST_PROTOCOL");return(Dictionary<string,object>)v;}
    static bool Flag(Dictionary<string,object> d,string key){object v;if(!d.TryGetValue(key,out v)||!(v is bool))Fail("HOST_PROTOCOL");return(bool)v;}
    static int? MaybeInteger(Dictionary<string,object> d,string key,int min,int max){object v;if(!d.TryGetValue(key,out v))Fail("HOST_PROTOCOL");if(v==null)return null;if(!(v is int)||(int)v<min||(int)v>max)Fail("HOST_PROTOCOL");return(int)v;}
    static string MaybeReason(Dictionary<string,object> d,string key){object v;if(!d.TryGetValue(key,out v))Fail("HOST_PROTOCOL");if(v==null)return null;if(!(v is string)||System.Array.IndexOf(ConfidenceReasons,(string)v)<0)Fail("HOST_PROTOCOL");return(string)v;}
    static void ValidateConfidence(Dictionary<string,object> c){
        Keys(c,"available","tokenCount","meanLogprobMilli","minLogprobMilli","perplexityMilli","scoredBlocks","totalBlocks","reason");
        bool available=Flag(c,"available");int tokens=Integer(c,"tokenCount",0,200000000),scored=Integer(c,"scoredBlocks",0,40000),total=Integer(c,"totalBlocks",0,40000);
        int? mean=MaybeInteger(c,"meanLogprobMilli",-1000000,0),low=MaybeInteger(c,"minLogprobMilli",-1000000,0),perplexity=MaybeInteger(c,"perplexityMilli",1000,1000000000);
        string reason=MaybeReason(c,"reason");
        if(scored>total)Fail("HOST_PROTOCOL");
        if(available){if(reason!=null||tokens<1||mean==null||low==null||perplexity==null||low>mean)Fail("HOST_PROTOCOL");}
        else if(reason==null||tokens!=0||mean!=null||low!=null||perplexity!=null)Fail("HOST_PROTOCOL");
    }
    static void ValidateOcrQuality(Dictionary<string,object> q,int pageCount){
        Keys(q,"policyVersion","pageCount","totalChars","totalBadChars","blankRatePermille","garbledRatePermille","blankPages","lowConfidencePages","confidence","pages");
        if(Text(q,"policyVersion")!="ocr-quality-v1"||Integer(q,"pageCount",1,20)!=pageCount)Fail("HOST_PROTOCOL");
        int totalChars=Integer(q,"totalChars",0,20000000),totalBad=Integer(q,"totalBadChars",0,20000000);
        if(totalBad>totalChars)Fail("HOST_PROTOCOL");
        Integer(q,"blankRatePermille",0,1000);Integer(q,"garbledRatePermille",0,1000);
        foreach(string key in new[]{"blankPages","lowConfidencePages"}){foreach(object number in List(q,key,0,20))if(!(number is int)||(int)number<1||(int)number>pageCount)Fail("HOST_PROTOCOL");}
        System.Collections.IList pages=List(q,"pages",1,20);if(pages.Count!=pageCount)Fail("HOST_PROTOCOL");
        int chars=0,bad=0,blocks=0,scored=0;
        for(int index=0;index<pages.Count;index++){
            var page=pages[index] as Dictionary<string,object>;if(page==null)Fail("HOST_PROTOCOL");
            Keys(page,"page","chars","badChars","blank","lowConfidence","confidence");
            if(Integer(page,"page",1,20)!=index+1)Fail("HOST_PROTOCOL");
            int pageChars=Integer(page,"chars",0,1000000),pageBad=Integer(page,"badChars",0,1000000);
            var confidence=Child(page,"confidence");ValidateConfidence(confidence);
            if(pageBad>pageChars||Flag(page,"blank")!=(pageChars==0)||(Flag(page,"lowConfidence")&&!Flag(confidence,"available")))Fail("HOST_PROTOCOL");
            chars+=pageChars;bad+=pageBad;blocks+=Integer(confidence,"totalBlocks",0,40000);scored+=Integer(confidence,"scoredBlocks",0,40000);
        }
        if(chars!=totalChars||bad!=totalBad)Fail("HOST_PROTOCOL");
        var document=Child(q,"confidence");ValidateConfidence(document);
        if(Integer(document,"totalBlocks",0,40000)!=blocks||Integer(document,"scoredBlocks",0,40000)!=scored)Fail("HOST_PROTOCOL");
    }
    static void ValidateOcrResult(Dictionary<string,object> r){
        Keys(r,"engine","state","output","sha256","bytes","sourceSha256","pageCount","quality","productionReady");object approved;
        if(Text(r,"engine")!="mineru"||Text(r,"state")!="ocr-complete"||Text(r,"output")!="ocr.json"||!r.TryGetValue("productionReady",out approved)||!(approved is bool)||(bool)approved)Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"sha256","sourceSha256"})if(!Regex.IsMatch(Text(r,key),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        ValidateOcrQuality(Child(r,"quality"),Integer(r,"pageCount",1,20));Integer(r,"bytes",1,1048576);
    }
    static void ValidateDocumentParams(Dictionary<string,object> p,bool sample){
        Keys(p,"inputPath","outputPath","inputIdentity","outputDirectoryIdentity","format","sourceSha256");
        string format=Text(p,"format");if(sample?format!="pdf":Array.IndexOf(new[]{"txt","html","docx","pdf"},format)<0)Fail("HOST_PROTOCOL");
        if(!Regex.IsMatch(Text(p,"sourceSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"inputIdentity","outputDirectoryIdentity"})if(!Regex.IsMatch(Text(p,key),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"inputPath","outputPath"}){string path=Text(p,key);if(path.Length>1024||path.Length<4||!Regex.IsMatch(path,@"^[A-Za-z]:[\\/]"))Fail("HOST_PROTOCOL");}
        if(sample&&(Path.GetFileName(Text(p,"outputPath"))!="pdf-sample.json"||!Text(p,"inputPath").EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)))Fail("HOST_PROTOCOL");
    }
    static void ValidateSampleResult(Dictionary<string,object> r){
        Keys(r,"output","sha256","sourceSha256","bytes");
        if(Text(r,"output")!="pdf-sample.json"||!Regex.IsMatch(Text(r,"sha256"),"^[a-f0-9]{64}$")||!Regex.IsMatch(Text(r,"sourceSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        Integer(r,"bytes",1,1048576);
    }
    // The case-channel engine methods share one param shape: a case root to
    // read from, a job output directory to write to, both pinned by file identity,
    // and an opaque `input` carrying the stage's own vocabulary.  The host checks
    // the two identities and the two paths, because those are the part that
    // decides whether the worker can reach outside its grant; it checks that
    // `input` is an object and leaves its contents to the worker, because a second
    // copy of that rule here would be the copy that drifts.
    static void ValidateCaseParams(Dictionary<string,object> p){
        Keys(p,"inputPath","outputPath","inputIdentity","outputDirectoryIdentity","format","sourceSha256","input");
        if(Text(p,"format")!="txt"||!Regex.IsMatch(Text(p,"sourceSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"inputIdentity","outputDirectoryIdentity"})if(!Regex.IsMatch(Text(p,key),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"inputPath","outputPath"}){string path=Text(p,key);if(path.Length>1024||path.Length<4||!Regex.IsMatch(path,@"^[A-Za-z]:[\\/]"))Fail("HOST_PROTOCOL");}
        if(!(p["input"] is Dictionary<string,object>))Fail("HOST_PROTOCOL");
    }
    static bool IsCaseMethod(string method){return method=="sensitive.migrate-vault"||method=="sensitive.audit-read"||method=="sensitive.audit-verify"||method=="sensitive.recovery-session"||method=="sensitive.signature"||method=="sensitive.scan"||method=="sensitive.resolve"||method=="sensitive.vault-seal"||method=="sensitive.manual"||method=="sensitive.region-plan"||method=="sensitive.region-final-plan"||method=="sensitive.region-render"||method=="sensitive.publish-safe-text";}
    static void ValidateMigrationParams(Dictionary<string,object> p,string caseId){
        Keys(p,"oldCaseId","newCaseId","mode","envelopeBase64","oldSaltRecordBase64","newSaltRecordBase64","targetEnvelopeBase64");
        if(p.Count!=7||!PublishUuid(Text(p,"oldCaseId"))||!PublishUuid(Text(p,"newCaseId"))||Text(p,"oldCaseId")==Text(p,"newCaseId")||Text(p,"newCaseId")!=caseId)Fail("HOST_PROTOCOL");
        string mode=Text(p,"mode");if(mode!="reencrypt"&&mode!="verify")Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"envelopeBase64","oldSaltRecordBase64","newSaltRecordBase64"}){
            string value=Text(p,key);if(value.Length<1||value.Length>(key=="envelopeBase64"?700000:8192))Fail("HOST_PROTOCOL");}
        if((mode=="verify")!=(p["targetEnvelopeBase64"]!=null))Fail("HOST_PROTOCOL");
        if(p["targetEnvelopeBase64"]!=null){string value=Text(p,"targetEnvelopeBase64");if(value.Length<1||value.Length>700000)Fail("HOST_PROTOCOL");}
    }
    static void AuditIdentifier(Dictionary<string,object> d,string key,int max){
        string value=Text(d,key);if(value.Length>max||!Regex.IsMatch(value,"^[A-Za-z0-9_.-]{1,128}$"))Fail("HOST_PROTOCOL");
    }
    static void ValidateAuditParams(Dictionary<string,object> p,bool verify){
        if(!verify){
            if(p.Count!=3)Fail("HOST_PROTOCOL");Keys(p,"logBase64","logSha256","limit");
            if(Text(p,"logBase64").Length>1048576)Fail("HOST_PROTOCOL");RecoveryHash(p,"logSha256");Integer(p,"limit",1,100);return;
        }
        if(p.Count!=4)Fail("HOST_PROTOCOL");Keys(p,"envelopeBase64","saltRecordBase64","entities","documents");
        foreach(string key in new[]{"envelopeBase64","saltRecordBase64"}){
            string value=Text(p,key);if(value.Length<1||value.Length>(key=="envelopeBase64"?700000:8192))Fail("HOST_PROTOCOL");
        }
        if(p["entities"]!=null)foreach(object raw in List(p,"entities",0,2000)){
            var item=raw as Dictionary<string,object>;if(item==null||item.Count!=4)Fail("HOST_PROTOCOL");
            Keys(item,"entityId","categoryId","token","ordinal");AuditIdentifier(item,"entityId",128);AuditIdentifier(item,"categoryId",64);
            if(Text(item,"token").Length>40)Fail("HOST_PROTOCOL");MaybeInteger(item,"ordinal",0,Int32.MaxValue);
        }
        if(p["documents"]!=null)foreach(object raw in List(p,"documents",0,4096)){
            var item=raw as Dictionary<string,object>;if(item==null||item.Count!=2)Fail("HOST_PROTOCOL");
            Keys(item,"documentId","findings");AuditIdentifier(item,"documentId",128);
            foreach(object rawFinding in List(item,"findings",0,20000)){
                var finding=rawFinding as Dictionary<string,object>;if(finding==null||finding.Count!=2)Fail("HOST_PROTOCOL");
                Keys(finding,"entityId","suggestedToken");if(finding["entityId"]!=null)AuditIdentifier(finding,"entityId",128);
                if(finding["suggestedToken"]!=null&&Text(finding,"suggestedToken").Length>40)Fail("HOST_PROTOCOL");
            }
        }
    }
    static void RecoveryHash(Dictionary<string,object> p,string key){if(!Regex.IsMatch(Text(p,key),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");}
    static void ValidateRecoveryParams(Dictionary<string,object> p){
        Keys(p,"envelopeBase64","saltRecordBase64","caseRootIdentity","recoveryDirectoryIdentity","inputDigest");
        if(p.Count!=5||Text(p,"envelopeBase64").Length>700000||Text(p,"saltRecordBase64").Length>8192)Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"caseRootIdentity","recoveryDirectoryIdentity"})
            if(!Regex.IsMatch(Text(p,key),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
        RecoveryHash(p,"inputDigest");RecoveryInputDigest=Text(p,"inputDigest");
        if(SecretDelivered)Fail("HOST_PROTOCOL");
    }
    static void ValidateRecoveryCommand(Dictionary<string,object> d){
        Keys(d,"protocolVersion","type","jobId","requestId","caseId","stage","data");
        if(d.Count!=7||Method!="sensitive.recovery-session"||Text(d,"jobId")!=JobId||
           Text(d,"requestId")!=RequestId||Text(d,"caseId")!=CaseId)Fail("HOST_PROTOCOL");
        string stage=Text(d,"stage");var data=Child(d,"data");
        int phase=stage=="confirm"?1:stage=="run"?2:stage=="commit"?4:0;
        if(phase==0||RecoveryPhase!=phase||RecoveryCommandPhase>=phase)Fail("HOST_PROTOCOL");
        if(phase==1){
            Keys(data,"warningSha256","warningText","actor");if(data.Count!=3||Text(data,"warningText").Length>4096||Text(data,"actor").Length>64)Fail("HOST_PROTOCOL");
            RecoveryHash(data,"warningSha256");
        }else if(phase==2){
            Keys(data,"grantId","commitContext");if(data.Count!=2||!Regex.IsMatch(Text(data,"grantId"),"^[a-f0-9]{32}$"))Fail("HOST_PROTOCOL");
            var context=Child(data,"commitContext");Keys(context,"operationId","requestDigest","inputDigest","preStateDigest");
            if(context.Count!=4)Fail("HOST_PROTOCOL");Uuid(Text(context,"operationId"));RecoveryHash(context,"requestDigest");RecoveryHash(context,"inputDigest");
            if(Text(context,"inputDigest")!=RecoveryInputDigest)Fail("HOST_PROTOCOL");
            if(context["preStateDigest"]!=null)RecoveryHash(context,"preStateDigest");
        }else{Keys(data,"containerSha256");if(data.Count!=1)Fail("HOST_PROTOCOL");RecoveryHash(data,"containerSha256");}
        RecoveryCommandPhase=phase;
    }
    static void ValidateRecoveryState(Dictionary<string,object> d){
        Keys(d,"protocolVersion","type","jobId","requestId","caseId","sequence","stage","data");
        if(d.Count!=8||Method!="sensitive.recovery-session"||RecoveryPhase>=4)Fail("HOST_PROTOCOL");
        string stage=Text(d,"stage");var data=Child(d,"data");
        if(stage!=new[]{"warning","confirmed","secret-required","staged"}[RecoveryPhase])Fail("HOST_PROTOCOL");
        if(RecoveryPhase==0){
            Keys(data,"warningSha256","warningText","facts","recordCount","valueCount");
            if(data.Count!=5||Text(data,"warningText").Length>4096)Fail("HOST_PROTOCOL");RecoveryHash(data,"warningSha256");
            var facts=List(data,"facts",5,5);var expected=new[]{"reveals-real-identities","identity-count","stays-internal","is-recorded","no-sharing"};
            for(int i=0;i<5;i++)if(!(facts[i] is string)||(string)facts[i]!=expected[i])Fail("HOST_PROTOCOL");
            Integer(data,"recordCount",1,2000);Integer(data,"valueCount",1,20000);
        }else if(RecoveryPhase==1){
            if(RecoveryCommandPhase!=1)Fail("HOST_PROTOCOL");Keys(data,"grantId","warningSha256");
            if(data.Count!=2||!Regex.IsMatch(Text(data,"grantId"),"^[a-f0-9]{32}$"))Fail("HOST_PROTOCOL");RecoveryHash(data,"warningSha256");
        }else if(RecoveryPhase==2){if(RecoveryCommandPhase!=2||data.Count!=0||SecretDelivered)Fail("HOST_PROTOCOL");}
        else{
            if(!SecretDelivered)Fail("HOST_PROTOCOL");Keys(data,"operationId","containerSha256","artifactSha256","artifactBytes","recordCount","valueCount");
            if(data.Count!=6)Fail("HOST_PROTOCOL");Uuid(Text(data,"operationId"));RecoveryHash(data,"containerSha256");RecoveryHash(data,"artifactSha256");
            Integer(data,"artifactBytes",1,1048576);Integer(data,"recordCount",1,2000);Integer(data,"valueCount",1,20000);
        }
        RecoveryPhase++;
    }
    static void ValidateSignatureParams(Dictionary<string,object> p,string caseId){
        if(p.Count!=(p.ContainsKey("publicationBinding")?9:8))Fail("HOST_PROTOCOL");
        if(p.ContainsKey("publicationBinding"))Keys(p,"manifestBase64","manifestSha256","report","materialReadings","reviewer","signedAt","correlationId","ledgerBase64","publicationBinding");
        else Keys(p,"manifestBase64","manifestSha256","report","materialReadings","reviewer","signedAt","correlationId","ledgerBase64");
        if(!Regex.IsMatch(Text(p,"manifestSha256"),"^[a-f0-9]{64}$")||
           Text(p,"manifestBase64").Length>1048576||
           Text(p,"reviewer").Length>64||Text(p,"signedAt").Length>30)Fail("HOST_PROTOCOL");
        Uuid(Text(p,"correlationId"));List(p,"materialReadings",1,4096);
        if(p["report"]!=null&&!(p["report"] is Dictionary<string,object>))Fail("HOST_PROTOCOL");
        if(p["ledgerBase64"]!=null&&(!(p["ledgerBase64"] is string)||((string)p["ledgerBase64"]).Length>1048576))Fail("HOST_PROTOCOL");
        if(p.ContainsKey("publicationBinding")){
            var binding=Child(p,"publicationBinding");if(binding.Count!=4)Fail("HOST_PROTOCOL");
            Keys(binding,"workspaceId","epochId","headDigest","sourcePlanDigest");Uuid(Text(binding,"workspaceId"));Uuid(Text(binding,"epochId"));
            if(Text(binding,"workspaceId")!=caseId||!Regex.IsMatch(Text(binding,"headDigest"),"^[a-f0-9]{64}$")||
               !Regex.IsMatch(Text(binding,"sourcePlanDigest"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        }
    }
    static void ValidateSafeTextParams(Dictionary<string,object> p){
        var input=Child(p,"input");
        if(input.Count!=5)Fail("HOST_PROTOCOL");
        Keys(input,"indexSha256","indexBytes","indexIdentity","releaseId","expectedContextDigest");
        if(!Regex.IsMatch(Text(input,"indexSha256"),"^[a-f0-9]{64}$")||
           Text(input,"indexSha256")!=Text(p,"sourceSha256")||
           !Regex.IsMatch(Text(input,"indexIdentity"),"^[a-f0-9]{8}:[a-f0-9]{16}$")||
           !PublishUuid(Text(input,"releaseId"))||
           !Regex.IsMatch(Text(input,"expectedContextDigest"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        Integer(input,"indexBytes",1,33554432);
    }
    static bool IsPublishMethod(string method){return method=="publish.inspect"||method=="publish.recover"||method=="publish.rollback"||method=="publish.publish"||method=="publish.plan"||method=="publish.prepare";}
    static bool IsAgentMethod(string method){return method=="agent.read-material";}
    static void ValidateAgentParams(Dictionary<string,object> p){
        if(p.Count!=6)Fail("HOST_PROTOCOL");
        Keys(p,"filePath","fileIdentity","relativePath","sourceSha256","sourceBytes","releaseId");
        string path=Text(p,"filePath"),relative=Text(p,"relativePath"),releaseId=Text(p,"releaseId");
        if(path.Length>1024||!Regex.IsMatch(path,@"^[A-Za-z]:[\\/]")||
           !Regex.IsMatch(Text(p,"fileIdentity"),"^[a-f0-9]{8}:[a-f0-9]{16}$")||
           !Regex.IsMatch(Text(p,"sourceSha256"),"^[a-f0-9]{64}$")||
           !PublishUuid(releaseId)||
           !Regex.IsMatch(relative,@"^documents/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md$")||
           Integer(p,"sourceBytes",0,1048576)<0)Fail("HOST_PROTOCOL");
        string normal=path.Replace('/','\\');
        if(normal.Split('\\').Any(part=>part=="."||part==".."||part.EndsWith(".")||part.EndsWith(" "))||
            !normal.EndsWith("\\02_Agent脱敏材料\\versions\\"+releaseId+"\\"+
                             relative.Replace('/','\\'),StringComparison.OrdinalIgnoreCase))Fail("HOST_PROTOCOL");
    }
    static void ValidateSealedPublishParams(Dictionary<string,object> p,bool planned){
        foreach(string key in new[]{"releaseId","safeText","safePages"})
            if(!p.ContainsKey(key))Fail("HOST_PROTOCOL");
        if(!PublishUuid(Text(p,"releaseId")))Fail("HOST_PROTOCOL");
        if(!planned)foreach(string key in new[]{"sourcePlanDigest","indexDigest","reportDigest"})
            if(!Regex.IsMatch(Text(p,key),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        var safe=Child(p,"safeText");
        if(safe.Count!=4)Fail("HOST_PROTOCOL");
        Keys(safe,"packagePath","packageIdentity","contextDigest","files");
        string package=Text(safe,"packagePath");
        if(package.Length<4||package.Length>1024||!Regex.IsMatch(package,@"^[A-Za-z]:[\\/]")||
           !Regex.IsMatch(package,@"[\\/]02_解析中间产物[\\/][a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}[\\/]publish-safe-text$")||
           package.Split(new[]{'\\','/'}).Any(part=>part=="."||part==".."||part.EndsWith(" ",StringComparison.Ordinal)||part.EndsWith(".",StringComparison.Ordinal))||
           !Regex.IsMatch(Text(safe,"packageIdentity"),"^[a-f0-9]{8}:[a-f0-9]{16}$")||
           !Regex.IsMatch(Text(safe,"contextDigest"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        var files=List(safe,"files",2,65);
        var seen=new HashSet<string>(StringComparer.Ordinal);
        for(int i=0;i<files.Count;i++){
            var item=files[i] as Dictionary<string,object>;
            if(item==null||item.Count!=4)Fail("HOST_PROTOCOL");
            Keys(item,"name","bytes","sha256","identity");
            string name=Text(item,"name");
            if(i==files.Count-1){if(name!="safety-report.json")Fail("HOST_PROTOCOL");}
            else if(!Regex.IsMatch(name,"^documents/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\\.md$"))Fail("HOST_PROTOCOL");
            if(!seen.Add(name)||!Regex.IsMatch(Text(item,"sha256"),"^[a-f0-9]{64}$")||
               !Regex.IsMatch(Text(item,"identity"),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
            Integer(item,"bytes",0,8388608);
        }
        var pages=List(p,"safePages",0,1280);
        seen.Clear();
        foreach(object raw in pages){
            var item=raw as Dictionary<string,object>;
            if(item==null||item.Count!=3)Fail("HOST_PROTOCOL");
            Keys(item,"sha256","bytes","identity");
            string digest=Text(item,"sha256");
            if(!seen.Add(digest)||!Regex.IsMatch(digest,"^[a-f0-9]{64}$")||
               !Regex.IsMatch(Text(item,"identity"),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
            Integer(item,"bytes",1,8388608);
        }
    }
    static void ValidatePublishParams(Dictionary<string,object> p,string method,string caseId,string jobId){
        if(method=="publish.plan"||method=="publish.prepare"){
            bool prepared=method=="publish.prepare",bound=p.ContainsKey("publicationBinding");
            if(p.Count!=(prepared?8:bound?4:3)||prepared&&!bound)Fail("HOST_PROTOCOL");
            Keys(p,"releaseId","safeText","safePages",bound?"publicationBinding":"",
                prepared?"candidate":"",prepared?"sourcePlanDigest":"",prepared?"indexDigest":"",prepared?"reportDigest":"");
            ValidateSealedPublishParams(p,!prepared);
            if(bound){var binding=Child(p,"publicationBinding");if(binding.Count!=2)Fail("HOST_PROTOCOL");
                Keys(binding,"workspaceId","epochId");if(Text(binding,"workspaceId")!=caseId||!PublishUuid(Text(binding,"epochId")))Fail("HOST_PROTOCOL");}
            if(prepared){var candidate=Child(p,"candidate");if(candidate.Count!=3)Fail("HOST_PROTOCOL");Keys(candidate,"path","identity","files");
                string path=Text(candidate,"path"),package=Text(Child(p,"safeText"),"packagePath").Replace('/','\\');
                string caseRoot=Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(package)));
                if(path.Length>1024||!String.Equals(path.Replace('/','\\'),Path.Combine(caseRoot,"05_发布暂存","publication-candidates",jobId),StringComparison.OrdinalIgnoreCase)||
                    !Regex.IsMatch(Text(candidate,"identity"),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");
                var expected=new HashSet<string>(StringComparer.Ordinal);expected.Add("案件材料索引.md");
                foreach(var raw in List(Child(p,"safeText"),"files",2,65))expected.Add(Text((Dictionary<string,object>)raw,"name"));
                foreach(var raw in List(p,"safePages",0,1280))expected.Add("assets/"+Text((Dictionary<string,object>)raw,"sha256")+".png");
                var files=List(candidate,"files",3,512);if(files.Count!=expected.Count)Fail("HOST_PROTOCOL");
                var seen=new HashSet<string>(StringComparer.Ordinal);
                foreach(var raw in files){var item=raw as Dictionary<string,object>;if(item==null||item.Count!=2)Fail("HOST_PROTOCOL");Keys(item,"name","identity");
                    string name=Text(item,"name");if(!expected.Contains(name)||!seen.Add(name)||!Regex.IsMatch(Text(item,"identity"),"^[a-f0-9]{8}:[a-f0-9]{16}$"))Fail("HOST_PROTOCOL");}
            }
            return;
        }
        bool adopting=method=="publish.recover"&&p.ContainsKey("adopt")&&p["adopt"] is bool&&(bool)p["adopt"];
        bool witnessed=method=="publish.recover"&&p.ContainsKey("publishedWitness");
        if(p.Count!=(method=="publish.inspect"?3:method=="publish.publish"?9:(adopting?7:4)+(witnessed?1:0)))Fail("HOST_PROTOCOL");
        if(method=="publish.publish")Keys(p,"rootPath","rootIdentity","rootKey","releaseId","sourcePlanDigest","indexDigest","reportDigest","safeText","safePages");
        else Keys(p,"rootPath","rootIdentity","rootKey",method=="publish.recover"?"adopt":"",
            method=="publish.rollback"||adopting?"releaseId":"",
            adopting?"expectedPointerSha256":"",adopting?"expectedManifestSha256":"",
            witnessed?"publishedWitness":"");
        string root=Text(p,"rootPath");
        if(root.Length<4||root.Length>1024||!Regex.IsMatch(root,@"^[A-Za-z]:[\\/]")||
           !(root.EndsWith(@"\02_Agent脱敏材料",StringComparison.Ordinal)||root.EndsWith("/02_Agent脱敏材料",StringComparison.Ordinal)))Fail("HOST_PROTOCOL");
        foreach(string part in root.Split(new[]{'\\','/'}))if(part=="."||part==".."||part.EndsWith(" ",StringComparison.Ordinal))Fail("HOST_PROTOCOL");
        if(!Regex.IsMatch(Text(p,"rootIdentity"),"^[a-f0-9]{8}:[a-f0-9]{16}$")||
           !Regex.IsMatch(Text(p,"rootKey"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        if(method=="publish.recover")Flag(p,"adopt");
        if(witnessed){
            var witness=Child(p,"publishedWitness");
            if(witness.Count!=4)Fail("HOST_PROTOCOL");
            Keys(witness,"releaseId","manifestSha256","expectedPointerSha256","previousReleaseId");
            if(!PublishUuid(Text(witness,"releaseId"))||
               !Regex.IsMatch(Text(witness,"manifestSha256"),"^[a-f0-9]{64}$")||
               !Regex.IsMatch(Text(witness,"expectedPointerSha256"),"^[a-f0-9]{64}$")||
               !witness.ContainsKey("previousReleaseId")||witness["previousReleaseId"]!=null&&!PublishUuid(Text(witness,"previousReleaseId")))Fail("HOST_PROTOCOL");
        }
        if(method=="publish.recover"&&(bool)p["adopt"]&&!Regex.IsMatch(Text(p,"releaseId"),
            "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"))Fail("HOST_PROTOCOL");
        if(adopting&&p["expectedPointerSha256"]!=null&&
            !Regex.IsMatch(Text(p,"expectedPointerSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        if(adopting&&!Regex.IsMatch(Text(p,"expectedManifestSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        if(method=="publish.rollback"&&!Regex.IsMatch(Text(p,"releaseId"),
            "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"))Fail("HOST_PROTOCOL");
        if(method=="publish.publish")ValidateSealedPublishParams(p,false);
    }
    // The stages a case job may report, in order.  `checking` is where the worker
    // validates its input and, for the seal, where the secret frame has to have
    // arrived; `converting` is the work itself.  Neither name is new: they are the
    // document engine's, because the job's shape is the same one.
    static readonly string[] CaseStages={"starting","checking","converting","complete"};
    static readonly string[] PublishInspectStages={"starting","checking","complete"};
    static readonly string[] PublishRecoverStages={"starting","checking","recovered","complete"};
    static readonly string[] PublishRollbackStages={"starting","checking","pointer-written","pointer-switched","complete"};
    static readonly string[] PublishPublishStages={"starting","checking","staging-created","candidate-filled","candidate-prepared","version-committed","pointer-written","pointer-switched","instructions-written","done","complete"};
    static void ValidateRequest(Dictionary<string,object>d){
        Keys(d,"protocolVersion","type","jobId","requestId","caseId","method","params","timeoutMs");
        string method=Text(d,"method");Integer(d,"timeoutMs",1,IsMineru?840000:1800000);
        var p=d.ContainsKey("params")?d["params"]as Dictionary<string,object>:null;if(p==null)Fail("HOST_PROTOCOL");
        if(IsMineru){if(method=="mineru.ocr")ValidateOcrParams(p);else if(method!="mineru.initialize"||p.Count!=0)Fail("HOST_PROTOCOL");}
        else if(method=="core.status"){if(p.Count!=0)Fail("HOST_PROTOCOL");}
        else if(method=="document.convert")ValidateDocumentParams(p,false);
        else if(method=="document.pdf-sample")ValidateDocumentParams(p,true);
        else if(method=="sensitive.audit-read"||method=="sensitive.audit-verify"){Integer(d,"timeoutMs",1,60000);ValidateAuditParams(p,method=="sensitive.audit-verify");}
        else if(method=="sensitive.signature")ValidateSignatureParams(p,Text(d,"caseId"));
        else if(method=="sensitive.migrate-vault"){Integer(d,"timeoutMs",1,600000);ValidateMigrationParams(p,Text(d,"caseId"));}
        else if(method=="sensitive.recovery-session"){Integer(d,"timeoutMs",1,600000);ValidateRecoveryParams(p);}
        else if(IsCaseMethod(method)){
            ValidateCaseParams(p);
            if(method=="sensitive.publish-safe-text")ValidateSafeTextParams(p);
        }
        else if(IsPublishMethod(method))ValidatePublishParams(p,method,Text(d,"caseId"),Text(d,"jobId"));
        else if(IsAgentMethod(method))ValidateAgentParams(p);
        else Fail("HOST_PROTOCOL");
    }
    // The engine's answer, checked for the parts this layer can check: it is the
    // engine's own result shape, it declares the engine that produced it, it is
    // not claiming to be production-ready, and the receipt is an object.  The
    // receipt's *contents* are the action's schema on the Main side; duplicating
    // them here would make the contract a thing three languages have to agree on
    // instead of two.
    static void ValidateCaseResult(Dictionary<string,object> r){
        if(Method=="sensitive.publish-safe-text"){
            ValidateSafeTextResult(r);
            return;
        }
        Keys(r,"engine","state","receipt","productionReady");object approved;
        if(Text(r,"engine")!="sensitive"||Text(r,"state")!="complete"||!r.TryGetValue("productionReady",out approved)||!(approved is bool)||(bool)approved)Fail("HOST_PROTOCOL");
        if(!(r["receipt"] is Dictionary<string,object>))Fail("HOST_PROTOCOL");
    }
    static void ValidateSafeTextResult(Dictionary<string,object> r){
        if(r.Count!=5)Fail("HOST_PROTOCOL");
        Keys(r,"engine","state","operation","receipt","productionReady");
        if(Text(r,"engine")!="sensitive"||Text(r,"state")!="complete"||
           Text(r,"operation")!="publish-safe-text"||Flag(r,"productionReady"))Fail("HOST_PROTOCOL");
        var receipt=Child(r,"receipt");
        if(receipt.Count!=4)Fail("HOST_PROTOCOL");
        Keys(receipt,"releaseId","contextDigest","reportDigest","files");
        if(SafeTextTarget==null||SafeTextContext==null||
           Text(receipt,"releaseId")!=SafeTextTarget||
           Text(receipt,"contextDigest")!=SafeTextContext||
           !PublishUuid(Text(receipt,"releaseId"))||
           !Regex.IsMatch(Text(receipt,"contextDigest"),"^[a-f0-9]{64}$")||
           !Regex.IsMatch(Text(receipt,"reportDigest"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        var files=List(receipt,"files",2,65);
        var seen=new HashSet<string>(StringComparer.Ordinal);
        for(int index=0;index<files.Count;index++){
            var file=files[index] as Dictionary<string,object>;
            if(file==null||file.Count!=3)Fail("HOST_PROTOCOL");
            Keys(file,"name","bytes","sha256");
            string name=Text(file,"name");
            if(index==files.Count-1){if(name!="safety-report.json")Fail("HOST_PROTOCOL");}
            else if(!Regex.IsMatch(name,
              "^documents/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\\.md$"))Fail("HOST_PROTOCOL");
            if(!seen.Add(name)||!Regex.IsMatch(Text(file,"sha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
            Integer(file,"bytes",0,1048576);
        }
        PublishNoLocalPaths(receipt,0);
    }
    static void PublishNoLocalPaths(object value,int depth){
        if(depth>8)Fail("HOST_PROTOCOL");
        var dictionary=value as Dictionary<string,object>;
        if(dictionary!=null){foreach(var entry in dictionary){PublishNoLocalPaths(entry.Key,depth+1);PublishNoLocalPaths(entry.Value,depth+1);}return;}
        var list=value as System.Collections.IList;
        if(list!=null){foreach(object item in list)PublishNoLocalPaths(item,depth+1);return;}
        var line=value as string;
        if(line!=null){
            if(line.Length>32767||line.IndexOf('\0')>=0||Regex.IsMatch(line,@"[A-Za-z]:[\\/]|\\\\")||
               line.StartsWith("/",StringComparison.Ordinal)||line.StartsWith("\\",StringComparison.Ordinal))Fail("HOST_PROTOCOL");
            foreach(string part in line.Split(new[]{'\\','/'}))if(part=="..")Fail("HOST_PROTOCOL");
        }
    }
    static bool PublishUuid(string value){return Regex.IsMatch(value,
        "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$");}
    static void ValidatePublishStatus(Dictionary<string,object> receipt){
        if(receipt.Count!=4)Fail("HOST_PROTOCOL");
        Keys(receipt,"current","versions","unclaimed","issues");
        object currentRaw;
        if(!receipt.TryGetValue("current",out currentRaw))Fail("HOST_PROTOCOL");
        string currentId=null;
        if(currentRaw!=null){
            var current=currentRaw as Dictionary<string,object>;
            if(current==null||current.Count!=2)Fail("HOST_PROTOCOL");
            Keys(current,"releaseId","manifestSha256");
            currentId=Text(current,"releaseId");
            if(!PublishUuid(currentId)||!Regex.IsMatch(Text(current,"manifestSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        }
        var versions=new HashSet<string>(StringComparer.Ordinal);
        foreach(object item in List(receipt,"versions",0,512)){
            string id=item as string;
            if(id==null||!PublishUuid(id)||!versions.Add(id))Fail("HOST_PROTOCOL");
        }
        if(currentId!=null&&!versions.Contains(currentId))Fail("HOST_PROTOCOL");
        var unclaimed=new HashSet<string>(StringComparer.Ordinal);
        foreach(object item in List(receipt,"unclaimed",0,512)){
            string id=item as string;
            if(id==null||!PublishUuid(id)||!versions.Contains(id)||id==currentId||!unclaimed.Add(id))Fail("HOST_PROTOCOL");
        }
        foreach(object item in List(receipt,"issues",0,512)){
            string issue=item as string;
            if(issue==null||!Regex.IsMatch(issue,@"^(pointer|journal|ledger|staging|stray):[^\s:]{1,160}$"))Fail("HOST_PROTOCOL");
        }
    }
    static void ValidatePublishRecover(Dictionary<string,object> receipt){
        if(receipt.Count!=4)Fail("HOST_PROTOCOL");
        Keys(receipt,"pointerRepaired","current","actions","unreferenced");
        bool repaired=Flag(receipt,"pointerRepaired");
        object currentRaw;
        if(!receipt.TryGetValue("current",out currentRaw))Fail("HOST_PROTOCOL");
        if(currentRaw!=null){
            var current=currentRaw as Dictionary<string,object>;
            if(current==null||current.Count!=2)Fail("HOST_PROTOCOL");
            Keys(current,"releaseId","manifestSha256");
            if(!PublishUuid(Text(current,"releaseId"))||
               !Regex.IsMatch(Text(current,"manifestSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        }else if(repaired)Fail("HOST_PROTOCOL");
        var actions=List(receipt,"actions",1,512);
        foreach(object item in actions){
            string action=item as string;
            if(action==null||action.Length>276)Fail("HOST_PROTOCOL");
            int colon=action.IndexOf(':');
            string name=colon<0?action:action.Substring(0,colon);
            if(name=="cleared-journal"||name=="nothing-to-do"){
                if(colon>=0)Fail("HOST_PROTOCOL");
            }else{
                if(name!="removed-staging"&&name!="removed-stray"&&name!="repaired-pointer"&&
                   name!="left-unrecognised"&&name!="kept-unreferenced"&&name!="recorded-publication")Fail("HOST_PROTOCOL");
                string obj=colon<0?"":action.Substring(colon+1);
                if(name=="recorded-publication"&&!PublishUuid(obj))Fail("HOST_PROTOCOL");
                if(obj.Length<1||obj.Length>255||
                   !Regex.IsMatch(obj,@"^[^/\\:*?""<>|\x00-\x1f]+$"))Fail("HOST_PROTOCOL");
            }
        }
        if(actions.Count>1&&actions.Contains("nothing-to-do"))Fail("HOST_PROTOCOL");
        foreach(object item in List(receipt,"unreferenced",0,512)){
            string id=item as string;
            if(id==null||!PublishUuid(id))Fail("HOST_PROTOCOL");
        }
    }
    static void ValidatePublishRollback(Dictionary<string,object> receipt){
        if(receipt.Count!=3||PublishRollbackTarget==null||!PublishUuid(PublishRollbackTarget))Fail("HOST_PROTOCOL");
        Keys(receipt,"releaseId","previousReleaseId","current");
        string releaseId=Text(receipt,"releaseId");
        if(!PublishUuid(releaseId)||releaseId!=PublishRollbackTarget)Fail("HOST_PROTOCOL");
        object previousRaw;
        if(!receipt.TryGetValue("previousReleaseId",out previousRaw))Fail("HOST_PROTOCOL");
        if(previousRaw!=null){
            string previous=previousRaw as string;
            if(previous==null||!PublishUuid(previous))Fail("HOST_PROTOCOL");
        }
        object currentRaw;
        if(!receipt.TryGetValue("current",out currentRaw))Fail("HOST_PROTOCOL");
        var current=currentRaw as Dictionary<string,object>;
        if(current==null||current.Count!=2)Fail("HOST_PROTOCOL");
        Keys(current,"releaseId","manifestSha256");
        if(Text(current,"releaseId")!=releaseId||
           !Regex.IsMatch(Text(current,"manifestSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
    }
    static void ValidateAgentResult(Dictionary<string,object> r){
        if(r.Count!=6)Fail("HOST_PROTOCOL");
        Keys(r,"engine","state","operation","material","headingOrigin","productionReady");
        if(Text(r,"engine")!="agent"||Text(r,"state")!="complete"||
           Text(r,"operation")!="read-material"||Flag(r,"productionReady"))Fail("HOST_PROTOCOL");
        var material=Child(r,"material");
        if(material.Count!=6)Fail("HOST_PROTOCOL");
        Keys(material,"documentId","path","digest","byteSize","heading","paragraphs");
        string documentId=Text(material,"documentId");
        if(!PublishUuid(documentId)||Text(material,"path")!="documents/"+documentId+".md"||
           !Regex.IsMatch(Text(material,"digest"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        Integer(material,"byteSize",0,1048576);
        object heading;
        if(!material.TryGetValue("heading",out heading)||(heading!=null&&!(heading is string)))Fail("HOST_PROTOCOL");
        var paragraphs=List(material,"paragraphs",0,512);
        foreach(object paragraph in paragraphs)if(!(paragraph is string))Fail("HOST_PROTOCOL");
        if(heading==null&&paragraphs.Count>0)Fail("HOST_PROTOCOL");
        string origin=Text(r,"headingOrigin");
        if(origin=="none"){
            if(heading!=null||paragraphs.Count!=0)Fail("HOST_PROTOCOL");
        }else if(origin=="markdown"){
            if(heading==null)Fail("HOST_PROTOCOL");
        }else if(origin=="first-paragraph"){
            if(paragraphs.Count==0||((string)paragraphs[0]).Length==0||
               !String.Equals((string)heading,(string)paragraphs[0],StringComparison.Ordinal))Fail("HOST_PROTOCOL");
        }else Fail("HOST_PROTOCOL");
    }
    static void ValidatePublishResult(Dictionary<string,object> r){
        if(r.Count!=5)Fail("HOST_PROTOCOL");
        Keys(r,"engine","state","operation","receipt","productionReady");
        if(Text(r,"engine")!="publish"||Text(r,"state")!="complete"||Flag(r,"productionReady"))Fail("HOST_PROTOCOL");
        string operation=Text(r,"operation");
        if("publish."+operation!=Method)Fail("HOST_PROTOCOL");
        object receipt;
        if(!r.TryGetValue("receipt",out receipt)||!(receipt is Dictionary<string,object>))Fail("HOST_PROTOCOL");
        if(operation=="inspect")ValidatePublishStatus((Dictionary<string,object>)receipt);
        else if(operation=="recover")ValidatePublishRecover((Dictionary<string,object>)receipt);
        else if(operation=="rollback")ValidatePublishRollback((Dictionary<string,object>)receipt);
        else if(operation=="publish")ValidatePublishPublish((Dictionary<string,object>)receipt);
        else if(operation=="plan"||operation=="prepare")ValidatePublishPlan((Dictionary<string,object>)receipt);
        PublishNoLocalPaths(receipt,0);
    }
    static void ValidatePublishPlan(Dictionary<string,object> receipt){
        if(receipt.Count!=9)Fail("HOST_PROTOCOL");
        Keys(receipt,"releaseId","sourcePlanDigest","indexDigest","reportDigest","candidateContentDigest",
             "manifestDigest","materialByteSizes","reportBytes","indexBytes");
        if(PublishTarget==null||Text(receipt,"releaseId")!=PublishTarget)Fail("HOST_PROTOCOL");
        foreach(string key in new[]{"sourcePlanDigest","indexDigest","reportDigest","candidateContentDigest","manifestDigest"})
            if(!Regex.IsMatch(Text(receipt,key),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        var sizes=List(receipt,"materialByteSizes",0,510);
        if(sizes.Count!=PublishMaterialCount)Fail("HOST_PROTOCOL");
        foreach(object raw in sizes)if(!(raw is int)||(int)raw<0||(int)raw>1048576)Fail("HOST_PROTOCOL");
        Integer(receipt,"reportBytes",1,1048576);
        Integer(receipt,"indexBytes",1,1048576);
    }
    static void ValidatePublishPublish(Dictionary<string,object> receipt){
        if(receipt.Count!=2)Fail("HOST_PROTOCOL");
        Keys(receipt,"current","reached");
        var current=Child(receipt,"current");
        if(current.Count!=2)Fail("HOST_PROTOCOL");
        Keys(current,"releaseId","manifestSha256");
        if(PublishTarget==null||Text(current,"releaseId")!=PublishTarget||
           !Regex.IsMatch(Text(current,"manifestSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");
        var reached=List(receipt,"reached",8,8);
        for(int i=0;i<8;i++)if(!(reached[i] is string)||
          (string)reached[i]!=PublishPublishStages[i+2])Fail("HOST_PROTOCOL");
    }
    static void WorkerFrame(Dictionary<string,object>d){
        string type=Text(d,"type");if(Text(d,"jobId")!=JobId||Text(d,"requestId")!=RequestId||Text(d,"caseId")!=CaseId)Fail("HOST_PROTOCOL");if(type=="diagnostic"){
            if(!IsMineru)Fail("HOST_PROTOCOL");
            Keys(d,"protocolVersion","type","jobId","requestId","caseId","diagnosticSequence","diagnostic");
            Version(d);if(d.Count!=7||Integer(d,"diagnosticSequence",1,128)!=WorkerDiagnosticSequence+1)Fail("HOST_PROTOCOL");
            ValidateDiagnostic(Child(d,"diagnostic"));WorkerDiagnosticSequence++;return;
        }
        if(Integer(d,"sequence",1,1000000)!=++Sequence)Fail("HOST_PROTOCOL");
        if(type=="progress"){
            Keys(d,"protocolVersion","type","jobId","requestId","caseId","sequence","stage","percent");
            string stage=Text(d,"stage");string[] stages;
            if(IsMineru)stages=Method=="mineru.ocr"
                ?new[]{"starting","checking","loading-model","rendering","recognizing","writing","complete"}
                :new[]{"starting","checking","loading-model","ready"};
            else if(IsCaseMethod(Method))stages=CaseStages;
            else if(IsPublishMethod(Method))stages=Method=="publish.recover"?PublishRecoverStages
                :Method=="publish.rollback"?PublishRollbackStages
                :Method=="publish.publish"?PublishPublishStages:PublishInspectStages;
            else if(IsAgentMethod(Method))stages=new[]{"starting","checking","complete"};
            else if(Method=="document.pdf-sample")stages=new[]{"starting","checking","sampling","writing"};
            else if(Method=="document.convert")stages=new[]{"starting","checking","converting"};
            else stages=new[]{"starting","checking"};
            int index=Array.IndexOf(stages,stage);
            if(index<0||index<ProgressIndex)Fail("HOST_PROTOCOL");
            ProgressIndex=index;Integer(d,"percent",0,100);
        }
        else if(type=="recovery.state")ValidateRecoveryState(d);
        else if(type=="result"){Keys(d,"protocolVersion","type","jobId","requestId","caseId","sequence","result");var r=d["result"]as Dictionary<string,object>;if(r==null)Fail("HOST_PROTOCOL");
            if(Method=="sensitive.recovery-session"&&(RecoveryPhase!=4||RecoveryCommandPhase!=4))Fail("HOST_PROTOCOL");
            if(IsCaseMethod(Method)){ValidateCaseResult(r);}
            else if(IsPublishMethod(Method)){ValidatePublishResult(r);}
            else if(IsAgentMethod(Method)){ValidateAgentResult(r);}
            else if(IsMineru&&Method=="mineru.ocr"){ValidateOcrResult(r);}else if(IsMineru){Keys(r,"engine","state","device","modelRevision","productionReady");object approved;if(Text(r,"engine")!="mineru"||Text(r,"state")!="ready"||Text(r,"device")!="cpu"||Text(r,"modelRevision")!=SidecarIntegrity.ModelRevision||!r.TryGetValue("productionReady",out approved)||!(approved is bool)||(bool)approved)Fail("HOST_PROTOCOL");}
            else if(r.ContainsKey("core")){Keys(r,"core");if(Method=="document.convert"||Method=="document.pdf-sample"||Text(r,"core")!="ready")Fail("HOST_PROTOCOL");}else if(Method=="document.pdf-sample")ValidateSampleResult(r);else{Keys(r,"output","sha256","sourceSha256","bytes");if(Method=="core.status"||(Text(r,"output")!="document.md"&&Text(r,"output")!="mineru-request.json")||!Regex.IsMatch(Text(r,"sha256"),"^[a-f0-9]{64}$")||!Regex.IsMatch(Text(r,"sourceSha256"),"^[a-f0-9]{64}$"))Fail("HOST_PROTOCOL");Integer(r,"bytes",0,33554432);}}
        else if(type=="error"){Keys(d,"protocolVersion","type","jobId","requestId","caseId","sequence","error");var e=d["error"]as Dictionary<string,object>;if(e==null)Fail("HOST_PROTOCOL");Keys(e,"code","message");var messages=new Dictionary<string,string>{{"INVALID_REQUEST","请求格式不符合约定。"},{"UNSUPPORTED_VERSION","不支持此通信协议版本。"},{"UNKNOWN_METHOD","不支持此操作。"},{"FORBIDDEN","此页面无权执行该操作。"},{"INVALID_RESPONSE","响应格式不符合约定。"},{"INTERNAL_ERROR","操作未能完成。"},{"CANCELLED","操作已取消。"},{"TIMEOUT","操作已超时。"},{"DUPLICATE_REQUEST","请求标识已使用。"},{"RESOURCE_LIMIT","请求数量已达上限。"},{"TRANSPORT_ERROR","通信连接不可用。"},{"PROTOCOL_ERROR","通信协议校验失败。"},{"PDF_ENCRYPTED","PDF 已加密，无法读取。"},{"INVALID_PDF","PDF 文件无效或已损坏。"},{"DOCUMENT_LIMIT_EXCEEDED","文档超出处理限制。"},{"MARKITDOWN_RUNTIME_INTEGRITY","MarkItDown 运行环境完整性校验失败。"}};if(IsMineru){messages.Add("RUNTIME_INTEGRITY","运行环境完整性校验失败。");messages.Add("MODEL_LOAD_FAILED","模型加载失败。");messages.Add("ISOLATION_REQUIRED","缺少必要的进程隔离。");messages.Add("MEMORY_LIMIT","运行内存不足。");}string code=Text(e,"code");if(Method!="document.pdf-sample"&&Array.IndexOf(new[]{"PDF_ENCRYPTED","INVALID_PDF","DOCUMENT_LIMIT_EXCEEDED","MARKITDOWN_RUNTIME_INTEGRITY"},code)>=0)Fail("HOST_PROTOCOL");
            // The case methods answer with the *engine's* codes, not this layer's
            // (§4.3.1): `SENSITIVE_VAULT_*` and its siblings are named by the
            // layer that raised them, and Main passes them through unchanged.  A
            // table lookup that knew only this host's own vocabulary would refuse
            // every engine refusal as a protocol error - which is exactly what
            // `KEY_UNAVAILABLE` looked like before: the worker said what was
            // wrong and the host killed the job for saying it in a name it did not
            // have on file.  The shape is still pinned - a closed prefix, upper
            // case, and a non-empty code - but the *name* is the engine's to
            // choose, so the two layers do not have to agree on a list.
            //
            // The *wording* has two lawful sources, and requiring only one of them
            // refused a cancel.  An engine code travels with the placeholder,
            // because the wording a lawyer sees for `SENSITIVE_VAULT_*` belongs to
            // the layer that raised it and this host must not invent a second
            // reading of it.  A code from the shared IPC table - `CANCELLED`,
            // `TIMEOUT`, `PROTOCOL_ERROR` and the rest of `ipc-contract.ts`, which
            // is the table both this layer and the worker copy - travels with that
            // table's own wording, and the worker is right to send it: a
            // cancellation is not "操作未能完成。".  Accepting either keeps the
            // message closed to the two tables instead of widening it, and it is
            // what stops a cancel of a running case job from being answered
            // `HOST_PROTOCOL` and having the job reaped for saying "操作已取消。".
            if(IsCaseMethod(Method)||IsPublishMethod(Method)||IsAgentMethod(Method)){string declared;string message=Text(e,"message");
                if(!Regex.IsMatch(code,"^[A-Z][A-Z0-9_]{2,63}$")
                   ||(message!=_ENGINE_MESSAGE&&(!messages.TryGetValue(code,out declared)||message!=declared)))
                    Fail("HOST_PROTOCOL");}
            else {string expected;if(!messages.TryGetValue(code,out expected)||Text(e,"message")!=expected)Fail("HOST_PROTOCOL");}}
        else Fail("HOST_PROTOCOL");
    }
    // ---- The secret channel -------------------------------------------------
    // A secret frame is not JSON: `SEN1` + 8 bytes of salt + 4-byte big-endian
    // length + that many bytes.  It is read here, on the same stdin the JSON
    // frames use, and it is never echoed to stdout, never named in an event, and
    // zeroed as soon as it has been handed to the worker's pipe.
    //
    // The secret is *queued*, not written straight to the worker's pipe, because
    // both kinds of frame share one stream and the order on it has to be the
    // caller's.  The caller is the one that decides when the passphrase is sent;
    // a direct write here would put the secret ahead of a request that is still
    // waiting on this queue, and the order would be the host's rather than the
    // sender's.  Queueing makes both frames travel the same path, so whichever
    // was handed over first is the one the worker reads first.
    //
    // It has to be told apart from a JSON frame before either is parsed.  The
    // test is the label, and the label is checked exactly: a frame whose first
    // four bytes are anything else is offered to `Decode`, which will refuse it
    // as malformed JSON - so a mislabelled secret cannot be read as a message and
    // a malformed message cannot be read as a secret.
    static readonly byte[] SecretLabel = new byte[]{0x53,0x45,0x4e,0x31}; // "SEN1"
    static bool IsSecret(byte[] bytes) {
        if(bytes.Length<16)return false;
        for(int i=0;i<4;i++)if(bytes[i]!=SecretLabel[i])return false;
        return true;
    }
    static void DeliverSecret(byte[] bytes) {
        if(!Prepared||!Started||Exited||Failed)Fail("HOST_STATE");
        if(SecretDelivered)Fail("HOST_PROTOCOL");       // one secret per job, and only one
        if(Method=="sensitive.recovery-session"&&RecoveryPhase!=3)Fail("HOST_PROTOCOL");
        int length=((int)bytes[12]<<24)|((int)bytes[13]<<16)|((int)bytes[14]<<8)|bytes[15];
        if(length<1||length>Maximum-16||bytes.Length!=16+length)Fail("HOST_PROTOCOL");
        // The frame is forwarded whole, label and salt included.  The worker's
        // reader tells the two shapes apart by that label *before* either is
        // parsed - a `SEN1` frame must not be offered to a JSON deserialiser,
        // and a JSON frame must not be offered to the secret reader.  Stripping
        // the header here would leave the worker no way to make that
        // distinction: it would see the passphrase as a length-prefixed body
        // that starts with neither `SEN1` nor `{`, and refuse the job as
        // malformed.  The host does not interpret the salt or the passphrase -
        // it only checks the outer framing, which is the one thing it can check
        // without a second copy of the KDF layer's rules.
        byte[] frame=(byte[])bytes.Clone();
        // The queue holds this reference and `WriteWorker` clears it after the
        // bytes have left for the worker; clearing it here would blank a frame
        // that has not been written yet.
        try {if(!Requests.TryAdd(frame))Fail("HOST_PIPE");SecretDelivered=true;}
        catch{if(!Exited)Fail("HOST_PIPE");}
    }
    // A worker that died before its first frame is not a protocol error, and
    // saying so sends the reader after a frame shape that was never sent.  The
    // two causes are told apart by the exit code: a code the worker's own `main`
    // can return means it left on purpose - and the refusal it emitted, if any,
    // reached this loop as a frame rather than as a read error - while any other
    // code is the job being killed from outside (the job object's termination
    // code is 125).  The distinction is worth a separate name because the two
    // readings call for different work: one is a refused request, the other is a
    // process that never got to answer.
    const string WorkerExit = "HOST_WORKER_EXIT";
    // The placeholder message an engine code travels with.  §4.3.1 puts the
    // user-facing wording for `SENSITIVE_VAULT_*` with the layer that raised it,
    // so the frame carries the code and this one stand-in; the host checks the
    // stand-in is the one the worker is required to send, and does not try to
    // write a message per code it does not own.
    const string _ENGINE_MESSAGE = "操作未能完成。";
    static void ReadWorker() {try{byte[] bytes;while((bytes=Read(WorkerOutput))!=null){WorkerFrames++;var d=Decode(bytes);WorkerFrame(d);if(Text(d,"type")=="diagnostic")ForwardWorkerDiagnostic(d);else Write(Output,bytes,true);}}catch{if(WorkerFrames==0&&Exited)Failure(WorkerDead());else Failure("HOST_PROTOCOL");} }
    static string WorkerDead(){uint code;try{Check(GetExitCodeProcess(Process,out code));}catch{return WorkerExit;}return unchecked((int)code)==0||unchecked((int)code)==2?WorkerExit:"HOST_REAP";}
    static void DiscardErrors() {try{byte[] b=new byte[8192];int n;while((n=WorkerError.Read(b,0,b.Length))>0)Interlocked.Add(ref StderrBytes,n);}catch{} }
    static void WriteWorker() {try{foreach(byte[] b in Requests.GetConsumingEnumerable()){Write(WorkerInput,b,false);
        // The zeroing belongs here and not at the enqueue site.  `TryAdd` stores
        // the *reference*, so a sender that cleared its own array right after
        // queueing it would be clearing the very bytes this thread has not
        // written yet - the worker would receive a frame of the right length
        // filled with zeros, which reads as malformed JSON rather than as a
        // lost passphrase.  `Write` flushes before returning, so when this line
        // runs the bytes are already the kernel's.
        Array.Clear(b,0,b.Length);}}catch{if(!Exited)Failure("HOST_PIPE");} }
    static bool Reap() {lock(TreeLock){if(Job==IntPtr.Zero)return Process==IntPtr.Zero;Check(TerminateJobObject(Job,125));for(int i=0;i<500;i++){Accounting a;Check(QueryInformationJobObject(Job,1,out a,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero));if(a.active==0)return true;Thread.Sleep(10);}return false;} }
    static void WatchProcess() {try{Check(WaitForSingleObject(Process,0xffffffff)==0);uint code;Check(GetExitCodeProcess(Process,out code));bool empty=Reap();if(!empty)Fail("HOST_REAP");Requests.CompleteAdding();if(Reader!=null)Reader.Join(5000);if(ErrorReader!=null)ErrorReader.Join(5000);Exited=true;Event("exited","jobId",JobId,"exitCode",unchecked((int)code),"stderrBytes",Interlocked.Read(ref StderrBytes),"treeReaped",true);}catch{Failure("HOST_REAP");} }
    // Waiting for the monitor thread is waiting for the worker, and it is
    // bounded: a worker that never exits is a worker to reap, not one to block
    // on.  The monitor already reports `exited` and reaps the tree, so nothing
    // here has to repeat the OS calls - the only thing this adds is giving a
    // worker that *can* answer the chance to answer before `Main`'s `finally`
    // kills the job.
    static void CloseWorkerInput() {
        // `WorkerInput` is a `FileStream` over an owned handle, so `Dispose` is
        // what actually closes the write end; the `ref`-based `Close` helper is
        // for the raw handles and would not compile here.
        try{WorkerInput.Dispose();}catch{}WorkerInput=null;
    }
    // Ending the worker's input, in the one order that cannot lose a frame this
    // host has already accepted.
    //
    // A caller's `request` frame is queued by `Main` and put on the wire by the
    // `Writer` thread, but "our own input ended" is known to `Main` at once.
    // Closing the write end first therefore races that thread.  A frame still in
    // the queue, or half written, when the handle is disposed makes `WriteWorker`
    // raise `HOST_PIPE` - and `Failure` reaps the job immediately, so the worker
    // that was about to answer is killed and the caller reads a transport failure
    // where the worker had a named refusal ready.  This is not hypothetical: it is
    // exactly the shape the whole-file integration run produced for the
    // seal-without-a-secret case (`prepared`, `started`, `failed HOST_PIPE`,
    // `exited exitCode 125`, no worker frame at all), while the same case run on
    // its own answered `SENSITIVE_VAULT_KEY_UNAVAILABLE`.
    //
    // So the queue is closed first, the writer is given the chance to drain what
    // it has, and only then is the stream ended.  `CompleteAdding` is idempotent
    // and already called by `WatchProcess` when the worker exits, so the two
    // threads cannot disagree about it.
    //
    // The drain is bounded rather than indefinite: a worker that is not reading
    // its input can hold the last write for as long as it likes, and "the caller
    // ended its stream" has to end the stream.  When the bound expires the write
    // end is closed anyway - and there `HOST_PIPE` is a true statement, because
    // that frame really was not delivered.  The bound is not a sleep and nothing
    // depends on its expiry: for a frame that fits the pipe, `Write` has already
    // returned and the join is immediate.
    static void FinishWriting() {
        try{Requests.CompleteAdding();}catch{}
        if(Writer!=null)Writer.Join(5000);
        CloseWorkerInput();
    }
    static void WaitForWorker() {
        if(Monitor==null||Exited)return;
        if(!Monitor.Join(30000))Failure("HOST_REAP");
    }
    static void Failure(string code) {NativeDiagnostic("failed",code);Failed=true;try{Reap();}catch{}if(Interlocked.Exchange(ref FailureSent,1)==0)try{Event("failed","code",code);}catch{} }
    static void ReleasePins() {for(int i=Pins.Count-1;i>=0;i--)Pins[i].Dispose();Pins.Clear();Pinned.Clear();}
    static void RemoveRuntime() {RuntimeAcl(true);}
    static void DeleteProfile() { // The OS derives profile storage; no journal-supplied path is used.
        int result=DeleteAppContainerProfile(Profile);if(result<0&&result!=unchecked((int)0x80070002)){NativeDiagnostic("failed","HOST_CLEANUP",result);Fail("HOST_CLEANUP");}
    }
    static void Cleanup() {if(JobId==null||Started&&!Exited)Fail("HOST_STATE");DiagnosticStage("native-cleanup","started");RemoveRuntime();ReleasePins();DeleteProfile();if(Journal!=null){Journal.Dispose();Journal=null;}File.Delete(Record);DiagnosticStage("native-cleanup","passed");Event("cleaned","jobId",JobId,"runtimeAclRemoved",true,"profileDeleted",true);}
    static void GrantCodeRoots() {
        foreach(string name in CodeRoots){string root=Path.Combine(Install,name.Replace('/','\\'));
            if(!Directory.Exists(root))continue;
            PinDirectories(root);Target(root);var todo=new Stack<string>();todo.Push(root);int count=0;
            while(todo.Count>0){foreach(string p in Directory.EnumerateFileSystemEntries(todo.Pop())){
                if(++count>(IsMineru?200000:20000))Fail("HOST_INTEGRITY");
                if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)Fail("HOST_PATH");
                if(Directory.Exists(p)){PinDirectories(p);todo.Push(p);}else PinFile(p);Target(p);}}}
    }
    static void RecoveryTargets() {
        foreach(string relative in SidecarIntegrity.Hashes.Keys){string p=Path.Combine(Install,relative.Replace('/','\\'));if(File.Exists(p)){PinFile(p);Target(p);}}
        // Recovery removes only this engine's fixed ACLs, even if a runtime file
        // was corrupted or deleted. It must not require hash verification first.
        foreach(string name in RuntimeRoots){string root=Path.Combine(Install,name.Replace('/','\\'));
            if(!Directory.Exists(root)){string parent=Path.GetDirectoryName(root);while(parent!=null&&parent.StartsWith(Install+"\\",StringComparison.OrdinalIgnoreCase)&&!Directory.Exists(parent))parent=Path.GetDirectoryName(parent);if(parent!=null&&Directory.Exists(parent)){PinDirectories(parent);Target(parent);}continue;}
            PinDirectories(root);Target(root);var todo=new Stack<string>();todo.Push(root);int count=0;while(todo.Count>0){foreach(string p in Directory.EnumerateFileSystemEntries(todo.Pop())){if(++count>(IsMineru?200000:20000))Fail("HOST_CLEANUP");if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)Fail("HOST_PATH");if(Directory.Exists(p)){PinDirectories(p);todo.Push(p);}else PinFile(p);Target(p);}}}
        // The code roots carry an ACL from `GrantCodeRoots`, so a recovery pass
        // that did not target them would leave every job's grant behind.
        GrantCodeRoots();
    }
    static string ProfileName(string id){return (IsMineru?"CaseRedactor.Mineru.Job.":"CaseRedactor.Job.")+id;}
    static bool RecoveryEngine(Dictionary<string,object> data){
        object version;if(!data.TryGetValue("version",out version)||!(version is int))Fail("HOST_CLEANUP");
        if((int)version==1){Keys(data,"version","jobId","installKey");return !IsMineru;}
        if((int)version!=2)Fail("HOST_CLEANUP");Keys(data,"version","jobId","installKey","engine");string engine=Text(data,"engine");
        if(engine!="mineru"&&engine!="markitdown")Fail("HOST_CLEANUP");return engine==SidecarIntegrity.Engine;
    }
    static void Recover(Dictionary<string,object> d) {
        if(JobId!=null)Fail("HOST_STATE");Keys(d,"protocolVersion","type","installRoot","recoveryRoot");SetRoots(d);int jobs=0;
        foreach(string path in Directory.EnumerateFiles(Recovery,"*.sidecar.json")){string id=Path.GetFileName(path).Replace(".sidecar.json","");Uuid(id);using(PinOne(path,false))using(var record=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){if(record.Length>4096)Fail("HOST_CLEANUP");byte[] bytes=new byte[(int)record.Length];Exact(record,bytes,0,bytes.Length);var data=StrictJson(bytes);if(!RecoveryEngine(data))continue;if(Text(data,"jobId")!=id||Text(data,"installKey")!=InstallKey())Fail("HOST_CLEANUP");
            Profile=ProfileName(id);IntPtr sid=IntPtr.Zero;try{if(DeriveAppContainerSidFromAppContainerName(Profile,out sid)<0)Fail("HOST_PROFILE");Sid=new SecurityIdentifier(sid);}finally{if(sid!=IntPtr.Zero)FreeSid(sid);}RecoveryTargets();RemoveRuntime();Targets.Clear();ReleasePins();DeleteProfile();}File.Delete(path);jobs++;}
        Event("recovered","jobs",jobs);
    }
    public static int Main() {
        try {Stream input=Console.OpenStandardInput();byte[] bytes;while((bytes=Read(input))!=null){
            // The secret channel is tested before anything is parsed: a secret
            // frame is not JSON, and running it through `Decode` first would mean
            // the bytes went through a deserialiser - and possibly into an error
            // - before anyone decided they were a secret.
            if(IsSecret(bytes)){DeliverSecret(bytes);Array.Clear(bytes,0,bytes.Length);continue;}
            var d=Decode(bytes);string type=Text(d,"type");
            if(type=="host.prepare")Prepare(d);else if(type=="host.recover"){Recover(d);return 0;}else if(type=="host.run")Run(d);
            else if(type=="host.terminate"){Keys(d,"protocolVersion","type","jobId");if(JobId==null)Fail("HOST_STATE");if(!Reap())Fail("HOST_REAP");}
            else if(type=="host.cleanup"){Keys(d,"protocolVersion","type","jobId");Cleanup();return 0;}
            else if(type=="recovery.command"){
                if(!Started||Exited||Failed)Fail("HOST_STATE");ValidateRecoveryCommand(d);
                if(!Requests.TryAdd(bytes))Fail("HOST_PROTOCOL");
            }
            else if(type=="request"||type=="cancel"){if(!Started||Exited||Failed)Fail("HOST_STATE");if(Text(d,"jobId")!=JobId)Fail("HOST_PROTOCOL");if(type=="request"){if(RequestId!=null)Fail("HOST_PROTOCOL");ValidateRequest(d);Method=Text(d,"method");var requestParams=(Dictionary<string,object>)d["params"];PublishRollbackTarget=Method=="publish.rollback"?Text(requestParams,"releaseId"):null;PublishTarget=Method=="publish.publish"||Method=="publish.plan"||Method=="publish.prepare"?Text(requestParams,"releaseId"):null;PublishMaterialCount=Method=="publish.plan"||Method=="publish.prepare"?List(Child(requestParams,"safeText"),"files",2,65).Count-1+List(requestParams,"safePages",0,1280).Count:0;var caseReference=Method=="sensitive.publish-safe-text"?Child(requestParams,"input"):null;SafeTextTarget=caseReference==null?null:Text(caseReference,"releaseId");SafeTextContext=caseReference==null?null:Text(caseReference,"expectedContextDigest");RequestId=Uuid(Text(d,"requestId"));CaseId=Uuid(Text(d,"caseId"));}else if(Text(d,"requestId")!=RequestId||Text(d,"caseId")!=CaseId)Fail("HOST_PROTOCOL");if(!Requests.TryAdd(bytes))Fail("HOST_PROTOCOL");}
            else Fail("HOST_PROTOCOL");}
            // End of our input is a fact about the stream that the worker is
            // entitled to: it is waiting for a passphrase that will now never
            // arrive, and "the stream ended" and "the deadline has not been
            // reached yet" are two different answers.  Without this the worker
            // would sit out its whole deadline waiting for a frame nobody can
            // send, and the caller would read "it hung" where the truth is "no
            // passphrase was supplied".  `FinishWriting` ends the stream only
            // after the frames already accepted have gone out; the monitor thread
            // then reports the worker's own exit code rather than a kill.
            FinishWriting();
            WaitForWorker();
            return 0;
        }catch(HostFailure e){Failure(e.Message);return 2;}catch(Exception error){NativeDiagnostic("failed","HOST_IO",error.HResult);Failure("HOST_IO");return 2;}
        finally {try{Reap();}catch{}if(Monitor!=null)Monitor.Join(6000);Close(ref Job);Close(ref Process);ReleasePins();if(Journal!=null)Journal.Dispose();}
    }
}
}
