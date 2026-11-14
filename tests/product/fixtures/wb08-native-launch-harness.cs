using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

// Only the operating-system boundary is replaced. Run and Close are inserted
// verbatim from the product source, so launch ordering and cleanup stay real.
public static class LaunchHarness {
    /* STRUCT_SOURCE */
    static bool Prepared=true, Started, IsMineru;
    static string Install="C:\\installed", ProfileDirectory="C:\\profile", Recovery="C:\\recovery", JobId="job";
    static IntPtr Job, Process;
    static object WorkerInput, WorkerOutput, WorkerError;
    static Thread Reader, ErrorReader, Writer, Monitor;
    sealed class FakeSid { public int BinaryLength=4; public void GetBinaryForm(byte[] bytes,int offset){} }
    static FakeSid Sid=new FakeSid();
    static string fault;
    static int pipe, sinkDisposals, sinkCloses, reaps, terminated;
    static long sink=4294967336L;
    static Dictionary<string,object> receipt=new Dictionary<string,object>();
    static List<string> order=new List<string>();
    static List<long> closed=new List<long>();
    static List<Dictionary<string,object>> sinks=new List<Dictionary<string,object>>();
    static class Directory {
        public static void CreateDirectory(string path) { receipt["logDirectory"]=path; }
    }

    sealed class SafeFileHandle : IDisposable {
        IntPtr handle;
        bool disposed;
        public bool IsInvalid { get { return handle==IntPtr.Zero||handle==new IntPtr(-1); } }
        public SafeFileHandle(IntPtr value) { handle=value; }
        public IntPtr DangerousGetHandle() { return handle; }
        public void Dispose() {
            sinkDisposals++;
            if(!disposed&&!IsInvalid) { sinkCloses++; CloseHandle(handle); }
            disposed=true;
        }
    }
    static SafeFileHandle CreateFileW(string name,uint access,uint share,ref SA security,uint disposition,uint flags,IntPtr template) {
        sinks.Add(new Dictionary<string,object>{{"name",name},{"access",access},{"share",share},{"inherit",security.Inherit},{"disposition",disposition},{"flags",flags}});
        bool failed=fault=="open"||(fault=="open-stderr"&&sinks.Count==2);
        return new SafeFileHandle(new IntPtr(failed?-1:sink+sinks.Count-1));
    }
    static void Fail(string code) { throw new InvalidOperationException(code); }
    static void Check(bool ok) { if(!ok)Fail("HOST_NATIVE"); }
    static void Keys(Dictionary<string,object> value,params string[] keys) {}
    static string Text(Dictionary<string,object> value,string key) { return (string)value[key]; }
    static string Canonical(string value) { return value; }
    static void PinDirectories(string path) {}
    static string Quote(string value) { return "\""+value.Replace("\"","\\\"")+"\""; }
    static IntPtr CreateJobObject(IntPtr attributes,string name) { return new IntPtr(100); }
    static void SetJobInfo(int kind,object value) {}
    static bool CreatePipe(out IntPtr read,out IntPtr write,ref SA attributes,uint size) {
        read=new IntPtr(10+pipe*2); write=new IntPtr(11+pipe*2); pipe++; return true;
    }
    static bool SetHandleInformation(IntPtr handle,uint mask,uint flags) { return true; }
    static bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size) {
        size=new IntPtr(64); receipt["attributeCount"]=count; return list!=IntPtr.Zero;
    }
    static bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr prev,IntPtr result) {
        if(attribute.ToInt64()==0x20009) {
            Caps caps=(Caps)Marshal.PtrToStructure(value,typeof(Caps));
            receipt["capCount"]=caps.count; receipt["capPointer"]=caps.capabilities.ToInt64();
        } else if(attribute.ToInt64()==0x20002) {
            var handles=new List<long>();
            for(int i=0;i<size.ToInt64()/IntPtr.Size;i++)handles.Add(Marshal.ReadIntPtr(value,i*IntPtr.Size).ToInt64());
            receipt["handles"]=handles; return fault!="handles";
        }
        return true;
    }
    static void DeleteProcThreadAttributeList(IntPtr list) {}
    static bool CreateProcessW(string application,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX startup,out PI process) {
        order.Add("create"); receipt["application"]=application; receipt["command"]=command.ToString();
        receipt["flags"]=flags; receipt["inherit"]=inherit; receipt["cwd"]=cwd;
        receipt["stdin"]=startup.info.input.ToInt64(); receipt["stdout"]=startup.info.output.ToInt64(); receipt["stderr"]=startup.info.error.ToInt64();
        var vars=new Dictionary<string,string>();
        int offset=0;
        while(Marshal.ReadInt16(env,offset)!=0) {
            string entry=Marshal.PtrToStringUni(new IntPtr(env.ToInt64()+offset));
            int equals=entry.IndexOf('='); vars.Add(entry.Substring(0,equals),entry.Substring(equals+1));
            offset+=(entry.Length+1)*2;
        }
        receipt["environment"]=vars;
        process=new PI();
        if(fault!="create") { process.process=new IntPtr(200); process.thread=new IntPtr(201); process.pid=202; }
        return fault!="create";
    }
    static bool AssignProcessToJobObject(IntPtr job,IntPtr process) { order.Add("assign"); return fault!="assign"; }
    static uint ResumeThread(IntPtr thread) { order.Add("resume"); return fault=="resume"?0xffffffff:0; }
    static bool TerminateProcess(IntPtr process,uint code) { terminated++; return true; }
    static uint WaitForSingleObject(IntPtr handle,uint ms) { return 0; }
    static bool CloseHandle(IntPtr handle) { closed.Add(handle.ToInt64()); return true; }
    static object Pipe(ref IntPtr handle,FileAccess access) { handle=IntPtr.Zero; return new object(); }
    static bool Reap() { order.Add("reap"); reaps++; return true; }
    static Thread Background(ThreadStart action) { return null; }
    static void Event(params object[] args) {}
    static void ReadWorker() {}
    static void DiscardErrors() {}
    static void WriteWorker() {}
    static void WatchProcess() {}
    /* CLOSE_SOURCE */
    /* RUN_SOURCE */

    public static int Main(string[] args) {
        IsMineru=args[0]=="mineru"; fault=args[1];
        Environment.SetEnvironmentVariable("CASE_REDACTOR_QUIET_HANDLE","55555");
        Thread.CurrentThread.CurrentCulture=CultureInfo.GetCultureInfo("ar-SA");
        var input=new Dictionary<string,object>{{"jobId","job"},{"workingDirectory","C:\\case\\temp"}};
        try { Run(input); if(fault=="cancel")Reap(); receipt["failure"]=null; }
        catch(Exception error) { receipt["failure"]=error.Message; }
        receipt["started"]=Started; receipt["sinkDisposals"]=sinkDisposals; receipt["sinkCloses"]=sinkCloses;
        receipt["closed"]=closed; receipt["order"]=order; receipt["reaps"]=reaps; receipt["terminated"]=terminated;
        receipt["sinks"]=sinks;
        Console.Write(new JavaScriptSerializer().Serialize(receipt)); return 0;
    }
}
