using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Diagnostics;
using System.Collections;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
public static class VerificationProbe {
 const string Root=@"E:\CodexData\Home\worktrees\wb08-batch-observation-01\2026案件脱敏软件";
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
 static void Log(object value){Console.WriteLine(Json.Serialize(value));Console.Out.Flush();}
 public static int Main(string[] args){
  if(args.Length!=1||args[0]!="markitdown")throw new Exception("EXPLICIT_READ_ONLY_MARKITDOWN_ONLY");
  string path=Path.Combine(Root,"out/native/SidecarHost.exe");string digest;using(var h=SHA256.Create())using(var f=File.OpenRead(path))digest=BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();
  if(digest!="cf25f887b8420bf75e7a9ba9d3cdfe73d6ca77c8c2110674d4bac6d3b4106225")throw new Exception("FROZEN_BINARY_PIN");
  Type t=Assembly.LoadFrom(path).GetType("CaseRedactor.SidecarHost",true);const BindingFlags Flags=BindingFlags.Static|BindingFlags.NonPublic;
  t.GetField("Install",Flags).SetValue(null,Root);
  var total=Stopwatch.StartNew();int code=0;
  try{
   foreach(string phase in new[]{"VerifyRuntime","GrantCodeRoots"}){
    Log(new {kind="readonly-verification-probe",phase=phase,state="start",utc=DateTime.UtcNow.ToString("o"),pid=Process.GetCurrentProcess().Id,sourceRoot=Root,binarySha256=digest,noPrepare=true,noMain=true,noAcl=true,noProfile=true,noJob=true});
    var clock=Stopwatch.StartNew();t.GetMethod(phase,Flags).Invoke(null,null);
    int pins=((ICollection)t.GetField("Pins",Flags).GetValue(null)).Count;
    int targets=((IEnumerable)t.GetField("Targets",Flags).GetValue(null)).Cast<object>().Count();
    Log(new {kind="readonly-verification-probe",phase=phase,state="complete",utc=DateTime.UtcNow.ToString("o"),elapsedMs=clock.Elapsed.TotalMilliseconds,pins=pins,targets=targets,cpuMs=Process.GetCurrentProcess().TotalProcessorTime.TotalMilliseconds});
   }
  }catch(Exception ex){Exception cause=ex is TargetInvocationException&&ex.InnerException!=null?ex.InnerException:ex;Log(new{kind="readonly-verification-probe",state="failed",code=cause.Message,type=cause.GetType().FullName,elapsedMs=total.Elapsed.TotalMilliseconds});code=1;}
  finally{t.GetMethod("ReleasePins",Flags).Invoke(null,null);Log(new{kind="readonly-verification-probe",state="released",elapsedMs=total.Elapsed.TotalMilliseconds,noAcl=true,noProfile=true,noJob=true});}
  return code;
 }
}