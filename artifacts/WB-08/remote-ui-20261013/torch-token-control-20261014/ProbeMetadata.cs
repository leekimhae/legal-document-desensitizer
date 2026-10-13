using System;
using System.Collections;
using System.Collections.Generic;

namespace Wb08Probe {
public static class ProbeMetadata {
    public static readonly string[] Stages={"preflight","token-control","python-offline-guards","import-torch","torch-imported"};
    public static readonly string[] Dlls={"c10.dll","libiomp5md.dll","libiompstubs5md.dll","shm.dll","torch_cpu.dll","torch_global_deps.dll","torch_python.dll","torch.dll","uv.dll"};
    static readonly string[] Kinds={"ModuleNotFoundError","ImportError","PermissionError","FileNotFoundError","NotADirectoryError","IsADirectoryError","OSError","MemoryError","RuntimeError","ValueError","TypeError","AssertionError","EOFError","KeyError","OverflowError","SystemError","OtherError"};
    static void Bad(){throw new InvalidOperationException("PROBE_METADATA_INVALID");}
    static Dictionary<string,object> Obj(object value){var d=value as Dictionary<string,object>;if(d==null)Bad();return d;}
    static void Keys(Dictionary<string,object> d,params string[] keys){if(d.Count!=keys.Length)Bad();foreach(string k in keys)if(!d.ContainsKey(k))Bad();}
    static string Choice(object value,string[] choices){string v=value as string;if(v==null||Array.IndexOf(choices,v)<0)Bad();return v;}
    static long Number(object value,long min,long max){if(!(value is int)&&!(value is long))Bad();long v=Convert.ToInt64(value);if(v<min||v>max)Bad();return v;}
    static object NullableCode(object value){if(value==null)return null;return Number(value,-2147483648,2147483647);}
    static object NullableBool(object value){if(value!=null&&!(value is bool))Bad();return value;}
    public static Dictionary<string,object> Validate(object value){
        var d=Obj(value);Keys(d,"schemaVersion","purpose","status","stage","error","exitCode","elapsedMs","torchImported","initializationCompleted","productionReady","dllAttempts","instrumentation","control");
        if(Number(d["schemaVersion"],1,1)!=1||!(d["purpose"] is string)||(string)d["purpose"]!="WB08TorchTokenControl"||!(d["productionReady"] is bool)||(bool)d["productionReady"]||!(d["initializationCompleted"] is bool)||(bool)d["initializationCompleted"]||!(d["torchImported"] is bool)||!(d["instrumentation"] is string)||(string)d["instrumentation"]!="ctypes-kernel32-one-call-forwarder")Bad();
        var rawControl=Obj(d["control"]);Keys(rawControl,"mode","appContainer","inJob","isElevated","guardSkippedReason","appContainerGuardExecuted","pythonNetworkGuardInstalled","osNetworkIsolationVerified","comparison","runtimeVerifierExecuted","osNetworkPrecheckExecuted","originalOfflineGuardFullyExecuted","osPathIsolationVerified");
        var control=new Dictionary<string,object>{{"mode",Choice(rawControl["mode"],new[]{"ordinary-token"})},{"appContainer",NullableBool(rawControl["appContainer"])},{"inJob",NullableBool(rawControl["inJob"])},{"isElevated",NullableBool(rawControl["isElevated"])},{"guardSkippedReason",Choice(rawControl["guardSkippedReason"],new[]{"NORMAL_TOKEN_CONTROL"})},{"comparison",Choice(rawControl["comparison"],new[]{"observational-not-single-variable"})}};
        foreach(string key in new[]{"appContainerGuardExecuted","osNetworkIsolationVerified","runtimeVerifierExecuted","osNetworkPrecheckExecuted","originalOfflineGuardFullyExecuted","osPathIsolationVerified"}){if(!(rawControl[key] is bool)||(bool)rawControl[key])Bad();control[key]=false;}
        if(!(rawControl["pythonNetworkGuardInstalled"] is bool))Bad();control["pythonNetworkGuardInstalled"]=rawControl["pythonNetworkGuardInstalled"];
        string stage=Choice(d["stage"],Stages),status=Choice(d["status"],new[]{"completed","failed","wrapper-failed","running"});bool imported=(bool)d["torchImported"];
        long exit=Number(d["exitCode"],0,255),elapsed=Number(d["elapsedMs"],0,1800000);Dictionary<string,object> error=null;
        if(d["error"]!=null){var raw=Obj(d["error"]);Keys(raw,"kind","errno","winerror");error=new Dictionary<string,object>{{"kind",Choice(raw["kind"],Kinds)},{"errno",NullableCode(raw["errno"])},{"winerror",NullableCode(raw["winerror"])}};}
        var source=d["dllAttempts"] as IEnumerable;if(source==null||source is string)Bad();var attempts=new List<object>();
        foreach(object item in source){if(attempts.Count>=18)Bad();var raw=Obj(item);Keys(raw,"dll","api","succeeded","winerror");if(!(raw["succeeded"] is bool))Bad();attempts.Add(new Dictionary<string,object>{{"dll",Choice(raw["dll"],Dlls)},{"api",Choice(raw["api"],new[]{"LoadLibraryExW","LoadLibraryW"})},{"succeeded",raw["succeeded"]},{"winerror",NullableCode(raw["winerror"])}});}
        if(status=="completed"&&(exit!=0||stage!="torch-imported"||error!=null||!imported))Bad();if(status!="completed"&&exit==0)Bad();if(imported&&(stage!="torch-imported"||error!=null||(status!="completed"&&status!="running")))Bad();
        if(imported&&(!Object.Equals(control["appContainer"],false)||!Object.Equals(control["inJob"],true)||!Object.Equals(control["isElevated"],false)||!Object.Equals(control["pythonNetworkGuardInstalled"],true)))Bad();
        return new Dictionary<string,object>{{"schemaVersion",1},{"purpose","WB08TorchTokenControl"},{"status",status},{"stage",stage},{"error",error},{"exitCode",exit},{"elapsedMs",elapsed},{"torchImported",imported},{"initializationCompleted",false},{"productionReady",false},{"dllAttempts",attempts},{"instrumentation","ctypes-kernel32-one-call-forwarder"},{"control",control}};
    }
}
}
