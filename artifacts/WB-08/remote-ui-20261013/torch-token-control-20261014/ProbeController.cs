using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace Wb08Probe {
public static class ProbeController {
    static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=1048576,RecursionLimit=24};
    static readonly HashSet<string> Codes=new HashSet<string>{"MODEL_LOAD_FAILED","RUNTIME_INTEGRITY","ISOLATION_REQUIRED","MEMORY_LIMIT","TIMEOUT","CANCELLED","INTERNAL_ERROR","PROTOCOL_ERROR","HOST_BUSY","HOST_COLLISION","HOST_INTEGRITY","HOST_NATIVE","HOST_IO","HOST_PATH","HOST_PROFILE","HOST_PROFILE_PATH","HOST_PROTOCOL","HOST_STATE","HOST_WORKER_EXIT","HOST_REAP","HOST_PIPE","HOST_CLEANUP","HOST_CONTROL_TOKEN"};
    [DllImport("userenv.dll",CharSet=CharSet.Unicode)]static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode)]static extern int GetAppContainerFolderPath(string sid,out IntPtr path);
    [DllImport("advapi32.dll")]static extern IntPtr FreeSid(IntPtr sid);
    public static bool ProfileAbsent(string jobId){
        if(!System.Text.RegularExpressions.Regex.IsMatch(jobId,"^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"))throw new InvalidOperationException("PROFILE_SCOPE");
        IntPtr p=IntPtr.Zero,folder=IntPtr.Zero;try{if(DeriveAppContainerSidFromAppContainerName("CaseRedactor.Mineru.Job."+jobId,out p)<0)throw new InvalidOperationException("PROFILE_UNVERIFIED");var sid=new SecurityIdentifier(p);using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\"+sid.Value,false))if(key!=null)return false;
            int result=GetAppContainerFolderPath(sid.Value,out folder);if(result==unchecked((int)0x80070002)||result==unchecked((int)0x80070003))return true;if(result<0||folder==IntPtr.Zero)throw new InvalidOperationException("PROFILE_UNVERIFIED");string path=Marshal.PtrToStringUni(folder),local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);if(String.IsNullOrEmpty(path)||!Path.GetFullPath(path).StartsWith(Path.GetFullPath(local).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("PROFILE_SCOPE");return !Directory.Exists(path)&&!File.Exists(path);
        }finally{if(folder!=IntPtr.Zero)Marshal.FreeCoTaskMem(folder);if(p!=IntPtr.Zero)FreeSid(p);}
    }
    static Dictionary<string,object> Frame(params object[] fields){var d=new Dictionary<string,object>{{"protocolVersion",1}};for(int i=0;i<fields.Length;i+=2)d.Add((string)fields[i],fields[i+1]);return d;}
    static void Send(Stream stream,Dictionary<string,object> value){byte[] b=Utf8.GetBytes(Json.Serialize(value));byte[] h={(byte)(b.Length>>24),(byte)(b.Length>>16),(byte)(b.Length>>8),(byte)b.Length};stream.Write(h,0,4);stream.Write(b,0,b.Length);stream.Flush();}
    static void Exact(Stream stream,byte[] b,int offset,int count){while(count>0){int n=stream.Read(b,offset,count);if(n==0)throw new EndOfStreamException();offset+=n;count-=n;}}
    static Dictionary<string,object> Read(Stream stream){byte[] h=new byte[4];Exact(stream,h,0,4);int n=(h[0]<<24)|(h[1]<<16)|(h[2]<<8)|h[3];if(n<1||n>1048576)throw new InvalidOperationException("NATIVE_FRAME_LIMIT");byte[] b=new byte[n];Exact(stream,b,0,n);var d=Json.Deserialize<Dictionary<string,object>>(Utf8.GetString(b));if(d==null||!d.ContainsKey("protocolVersion")||!(d["protocolVersion"] is int)||(int)d["protocolVersion"]!=1)throw new InvalidOperationException("NATIVE_FRAME_INVALID");return d;}
    static string Text(Dictionary<string,object> d,string key){object v;return d.TryGetValue(key,out v)?v as string:null;}
    static string Code(string value){return value!=null&&Codes.Contains(value)?value:"NATIVE_OTHER_FAILURE";}
    static void Observe(Dictionary<string,object> frame,Dictionary<string,object> receipt,List<object> events){
        string type=Text(frame,"type");var row=new Dictionary<string,object>();
        if(type=="host"){
            string name=Text(frame,"event");if(Array.IndexOf(new[]{"prepared","started","exited","failed","cleaned","recovered","probe-metadata","probe-acl","control-token"},name)<0)throw new InvalidOperationException("NATIVE_EVENT_INVALID");row["event"]=name;
            if(name=="prepared"){if(!(frame["nativeParentIntegrityVerified"] is bool)||!(bool)frame["nativeParentIntegrityVerified"])throw new InvalidOperationException("NATIVE_INTEGRITY_UNVERIFIED");receipt["nativeParentIntegrityVerified"]=true;}
            if(name=="control-token"){foreach(string key in new[]{"appContainer","inJob","isElevated","sameUserVerified","tokenVerified"})if(!(frame[key] is bool))throw new InvalidOperationException("NATIVE_TOKEN_INVALID");if((bool)frame["appContainer"]||!(bool)frame["inJob"]||(bool)frame["isElevated"]||!(bool)frame["sameUserVerified"]||!(bool)frame["tokenVerified"])throw new InvalidOperationException("NATIVE_TOKEN_INVALID");receipt["nativeTokenVerified"]=true;receipt["sameUserVerified"]=true;receipt["appContainer"]=row["appContainer"]=false;receipt["inJob"]=row["inJob"]=true;receipt["isElevated"]=row["isElevated"]=false;}
            if(name=="failed")receipt["nativeFailureCode"]=row["code"]=Code(Text(frame,"code"));
            if(name=="exited"){if(!(frame["exitCode"] is int)||!(frame["treeReaped"] is bool))throw new InvalidOperationException("NATIVE_EXIT_INVALID");receipt["workerExitCode"]=row["exitCode"]=frame["exitCode"];receipt["treeReaped"]=row["treeReaped"]=frame["treeReaped"];long bytes=Convert.ToInt64(frame["stderrBytes"]);if(bytes<0)throw new InvalidOperationException("NATIVE_EXIT_INVALID");receipt["workerStderrBytes"]=row["stderrBytes"]=bytes;}
            if(name=="probe-metadata"){object value;if(frame.TryGetValue("metadata",out value)&&value!=null){var metadata=ProbeMetadata.Validate(value);receipt["metadata"]=metadata;receipt["torchImported"]=metadata["torchImported"];receipt["metadataCode"]=null;}else receipt["metadataCode"]="PROBE_METADATA_UNAVAILABLE";}
            if(name=="probe-acl"){if(!(frame["ownedSidAceAbsent"] is bool))throw new InvalidOperationException("NATIVE_ACL_INVALID");receipt["ownedSidAceAbsent"]=row["ownedSidAceAbsent"]=frame["ownedSidAceAbsent"];}
            if(name=="cleaned"){if(!(frame["runtimeAclRemoved"] is bool)||!(frame["profileDeleted"] is bool))throw new InvalidOperationException("NATIVE_CLEANUP_INVALID");receipt["nativeCleaned"]=true;receipt["runtimeAclRemoved"]=frame["runtimeAclRemoved"];receipt["nativeProfileDeleted"]=frame["profileDeleted"];}
        }else if(type=="progress"){
            string stage=Text(frame,"stage");if(Array.IndexOf(new[]{"starting","checking","loading-model","ready"},stage)<0)throw new InvalidOperationException("NATIVE_STAGE_INVALID");row["event"]="progress";row["stage"]=stage;Console.WriteLine("Phase: "+stage);
        }else if(type=="error"){
            var e=frame["error"] as Dictionary<string,object>;if(e==null)throw new InvalidOperationException("NATIVE_ERROR_INVALID");receipt["workerErrorCode"]=row["code"]=Code(Text(e,"code"));row["event"]="worker-error";
        }else if(type=="result"){throw new InvalidOperationException("UNEXPECTED_WORKER_RESULT");}
        else throw new InvalidOperationException("NATIVE_EVENT_INVALID");
        if(events.Count>=160)throw new InvalidOperationException("NATIVE_EVENT_LIMIT");events.Add(row);
    }
    static void Until(Process process,ref Task<Dictionary<string,object>> next,string eventName,int timeout,Dictionary<string,object> receipt,List<object> events){
        var clock=Stopwatch.StartNew();while(clock.ElapsedMilliseconds<timeout){if(next==null)next=Task.Factory.StartNew(()=>Read(process.StandardOutput.BaseStream));int remaining=timeout-(int)clock.ElapsedMilliseconds;if(!next.Wait(remaining))break;var frame=next.Result;next=null;Observe(frame,receipt,events);if(Text(frame,"type")=="host"&&Text(frame,"event")==eventName)return;}throw new TimeoutException();
    }
    public static Dictionary<string,object> Run(string nativePath,string installRoot,string recoveryRoot,string jobId){
        var events=new List<object>();var receipt=new Dictionary<string,object>{{"events",events},{"torchImported",false},{"nativeParentIntegrityVerified",false},{"nativeTokenVerified",false},{"sameUserVerified",false},{"appContainer",null},{"inJob",null},{"isElevated",null},{"metadata",null},{"metadataCode",null},{"operationCode",null},{"workerErrorCode",null},{"nativeFailureCode",null},{"workerExitCode",null},{"workerStderrBytes",null},{"treeReaped",false},{"nativeCleaned",false},{"runtimeAclRemoved",false},{"ownedSidAceAbsent",null},{"nativeProfileDeleted",false},{"hostExited",false},{"hostExitCode",null},{"controllerStderrBytes",null},{"timeoutTerminationAttempted",false},{"cleanupCode",null}};
        Process process=null;Task<Dictionary<string,object>> next=null;Task<long> errors=null;bool prepared=false,exited=false;
        try{
            var info=new ProcessStartInfo(nativePath){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=recoveryRoot,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};process=Process.Start(info);receipt["ownedHostPid"]=process.Id;
            errors=Task.Factory.StartNew(()=>{byte[] b=new byte[8192];long total=0;int n;while((n=process.StandardError.BaseStream.Read(b,0,b.Length))>0)total+=n;return total;});
            Send(process.StandardInput.BaseStream,Frame("type","host.prepare","jobId",jobId,"installRoot",installRoot,"recoveryRoot",recoveryRoot));Console.WriteLine("Phase: native-prepare");Until(process,ref next,"prepared",480000,receipt,events);prepared=true;
            Send(process.StandardInput.BaseStream,Frame("type","host.run","jobId",jobId));Until(process,ref next,"started",20000,receipt,events);if(!(bool)receipt["nativeParentIntegrityVerified"]||!(bool)receipt["nativeTokenVerified"]||!(bool)receipt["sameUserVerified"])throw new InvalidOperationException("NATIVE_TOKEN_UNVERIFIED");Console.WriteLine("Phase: torch-import-only");
            Until(process,ref next,"exited",850000,receipt,events);exited=true;
        }catch(TimeoutException){receipt["operationCode"]="CONTROLLER_TIMEOUT";}
        catch{receipt["operationCode"]="CONTROLLER_NATIVE_FAILURE";}
        finally{
            if(process!=null){
                try{
                    if(prepared&&!exited&&!process.HasExited){receipt["timeoutTerminationAttempted"]=true;Send(process.StandardInput.BaseStream,Frame("type","host.terminate","jobId",jobId));Until(process,ref next,"exited",20000,receipt,events);exited=true;}
                    if(prepared&&exited&&!process.HasExited){Send(process.StandardInput.BaseStream,Frame("type","host.probe-read","jobId",jobId));Until(process,ref next,"probe-metadata",10000,receipt,events);}
                }catch{receipt["metadataCode"]="PROBE_METADATA_UNAVAILABLE";}
                try{
                    if(prepared&&exited&&!process.HasExited){Console.WriteLine("Phase: native-cleanup");Send(process.StandardInput.BaseStream,Frame("type","host.cleanup","jobId",jobId));Until(process,ref next,"cleaned",120000,receipt,events);}
                }catch{receipt["cleanupCode"]="NATIVE_CLEANUP_INCOMPLETE";}
                try{process.StandardInput.Close();if(process.WaitForExit(15000)){receipt["hostExited"]=true;receipt["hostExitCode"]=process.ExitCode;if(errors!=null&&errors.Wait(5000))receipt["controllerStderrBytes"]=errors.Result;}else receipt["cleanupCode"]="NATIVE_HOST_STILL_RUNNING";}
                catch{receipt["cleanupCode"]="NATIVE_CLEANUP_INCOMPLETE";}
                if((bool)receipt["hostExited"])process.Dispose();
            }
        }
        return receipt;
    }
    // Recovery is constrained by the controller to its single fresh recovery directory.
    public static Dictionary<string,object> Recover(string nativePath,string installRoot,string recoveryRoot){
        var receipt=new Dictionary<string,object>{{"events",new List<object>()},{"nativeFailureCode",null},{"ownedSidAceAbsent",null},{"hostExited",false},{"hostExitCode",null},{"controllerStderrBytes",null},{"recovered",false}};Process p=null;Task<Dictionary<string,object>> next=null;
        try{p=Process.Start(new ProcessStartInfo(nativePath){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=recoveryRoot,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true});var stderr=Task.Factory.StartNew(()=>{long total=0;byte[] b=new byte[8192];int n;while((n=p.StandardError.BaseStream.Read(b,0,b.Length))>0)total+=n;return total;});Send(p.StandardInput.BaseStream,Frame("type","host.recover","installRoot",installRoot,"recoveryRoot",recoveryRoot));p.StandardInput.Close();Until(p,ref next,"recovered",180000,receipt,(List<object>)receipt["events"]);receipt["recovered"]=true;if(p.WaitForExit(15000)){receipt["hostExited"]=true;receipt["hostExitCode"]=p.ExitCode;if(stderr.Wait(5000))receipt["controllerStderrBytes"]=stderr.Result;}}
        catch{receipt["cleanupCode"]="NATIVE_RECOVERY_INCOMPLETE";}finally{if(p!=null&&p.HasExited)p.Dispose();}return receipt;
    }
}
}
