using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using System.Web.Script.Serialization;

namespace Wb08Probe {
public static class ProbeMetadata {
    public static readonly string[] Stages = {"preflight","worker-load","worker-main","isolation-check","runtime-integrity","offline-guards","load-client","import-torch","import-transformers","metadata","transformer-symbols","mineru-client-import","versions","processor","model","cpu-check","eval","client","identity-check","client-ready","network-policy-check","network-policy-rejected","ready"};
    static readonly string[] Kinds = {"ModuleNotFoundError","ImportError","PermissionError","FileNotFoundError","NotADirectoryError","IsADirectoryError","OSError","MemoryError","RuntimeError","ValueError","TypeError","AssertionError","EOFError","KeyError","OverflowError","SystemError","OtherError"};
    static void Bad(){throw new InvalidOperationException("PROBE_METADATA_INVALID");}
    static Dictionary<string,object> Obj(object value){var d=value as Dictionary<string,object>;if(d==null)Bad();return d;}
    static void Keys(Dictionary<string,object> d,params string[] keys){if(d.Count!=keys.Length)Bad();foreach(string k in keys)if(!d.ContainsKey(k))Bad();}
    static string Choice(object value,string[] choices){string v=value as string;if(v==null||Array.IndexOf(choices,v)<0)Bad();return v;}
    static long Number(object value,long min,long max){if(!(value is int)&&!(value is long))Bad();long v=Convert.ToInt64(value);if(v<min||v>max)Bad();return v;}
    static object NullableCode(object value){if(value==null)return null;return Number(value,-2147483648,4294967295);}
    // The host's strict duplicate-key parser runs before this white-list validator.
    public static Dictionary<string,object> Validate(object value){
        var d=Obj(value);Keys(d,"schemaVersion","purpose","stage","completedStages","error","status","exitCode","elapsedMs","productionReady");
        if(Number(d["schemaVersion"],1,1)!=1||!(d["purpose"] is string)||(string)d["purpose"]!="WB08MineruStageProbe"||!(d["productionReady"] is bool)||(bool)d["productionReady"])Bad();
        string stage=Choice(d["stage"],Stages),status=Choice(d["status"],new[]{"completed","failed","wrapper-failed","running"});
        long exit=Number(d["exitCode"],0,255),elapsed=Number(d["elapsedMs"],0,1800000);
        var source=d["completedStages"] as IEnumerable;if(source==null||source is string)Bad();var stages=new List<string>();var seen=new HashSet<string>();
        foreach(object item in source){string s=Choice(item,Stages);if(!seen.Add(s)||stages.Count>=Stages.Length)Bad();stages.Add(s);}
        Dictionary<string,object> error=null;
        if(d["error"]!=null){var raw=Obj(d["error"]);Keys(raw,"kind","errno","winerror");error=new Dictionary<string,object>{{"kind",Choice(raw["kind"],Kinds)},{"errno",NullableCode(raw["errno"])},{"winerror",NullableCode(raw["winerror"])}};}
        if(status=="completed"&&(exit!=0||stage!="ready"||error!=null))Bad();if(status!="completed"&&exit==0)Bad();
        return new Dictionary<string,object>{{"schemaVersion",1},{"purpose","WB08MineruStageProbe"},{"stage",stage},{"completedStages",stages},{"error",error},{"status",status},{"exitCode",exit},{"elapsedMs",elapsed},{"productionReady",false}};
    }
}
}
