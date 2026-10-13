using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
class MockHost {
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer();static Stream Input=Console.OpenStandardInput(),Output=Console.OpenStandardOutput();
 static void Exact(byte[] b){int i=0;while(i<b.Length){int n=Input.Read(b,i,b.Length-i);if(n==0)throw new EndOfStreamException();i+=n;}}
 static Dictionary<string,object> Read(){byte[] h=new byte[4];Exact(h);int size=(h[0]<<24)|(h[1]<<16)|(h[2]<<8)|h[3];byte[] b=new byte[size];Exact(b);return Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(b));}
 static void Send(params object[] fields){var d=new Dictionary<string,object>{{"protocolVersion",1}};for(int i=0;i<fields.Length;i+=2)d.Add((string)fields[i],fields[i+1]);byte[] b=Encoding.UTF8.GetBytes(Json.Serialize(d));byte[] h={(byte)(b.Length>>24),(byte)(b.Length>>16),(byte)(b.Length>>8),(byte)b.Length};Output.Write(h,0,4);Output.Write(b,0,b.Length);Output.Flush();}
 static object Metadata(string mode){bool ok=mode=="success",running=mode=="running-snapshot";return new Dictionary<string,object>{{"schemaVersion",1},{"purpose","WB08TorchTokenControl"},{"stage",ok?"torch-imported":"import-torch"},{"error",ok||running?null:new Dictionary<string,object>{{"kind","OSError"},{"errno",22},{"winerror",1114}}},{"status",ok?"completed":running?"running":"failed"},{"exitCode",ok?0:2},{"elapsedMs",650},{"torchImported",ok},{"initializationCompleted",false},{"productionReady",false},{"instrumentation","ctypes-kernel32-one-call-forwarder"},{"control",new Dictionary<string,object>{{"mode","ordinary-token"},{"appContainer",false},{"inJob",true},{"isElevated",false},{"guardSkippedReason","NORMAL_TOKEN_CONTROL"},{"appContainerGuardExecuted",false},{"pythonNetworkGuardInstalled",true},{"osNetworkIsolationVerified",false},{"comparison","observational-not-single-variable"},{"runtimeVerifierExecuted",false},{"osNetworkPrecheckExecuted",false},{"originalOfflineGuardFullyExecuted",false},{"osPathIsolationVerified",false}}},{"dllAttempts",new[]{new Dictionary<string,object>{{"dll","torch_cpu.dll"},{"api","LoadLibraryExW"},{"succeeded",ok},{"winerror",ok?null:(object)1114}}}}};}
 static int Main(){string mode=Path.GetFileName(Environment.CurrentDirectory);while(true){var d=Read();string type=(string)d["type"];
  if(type=="host.prepare"){if(mode=="prepare-failed"){Send("type","host","event","failed","code","HOST_INTEGRITY");return 2;}Send("type","host","event","prepared","sid","PRIVATE-SID","jobId",d["jobId"],"nativeParentIntegrityVerified",mode!="integrity-unverified");}
  else if(type=="host.run"){if(mode!="token-missing")Send("type","host","event","control-token","appContainer",mode=="token-appcontainer","inJob",mode!="token-nojob","isElevated",mode=="token-elevated","sameUserVerified",mode!="token-wronguser","tokenVerified",true);Send("type","host","event","started","pid",123,"jobId",d["jobId"]);if(mode=="unexpected-result")Send("type","result","result",new Dictionary<string,object>{{"engine","mineru"},{"state","ready"}});Send("type","host","event","exited","exitCode",mode=="success"?0:2,"stderrBytes",0,"treeReaped",true);}
  else if(type=="request")return 7;
  else if(type=="host.probe-read")Send("type","host","event","probe-metadata","metadata",mode=="metadata-missing"?null:Metadata(mode),"metadataCode",mode=="metadata-missing"?"PROBE_METADATA_UNAVAILABLE":null);
  else if(type=="host.cleanup"){Send("type","host","event","probe-acl","ownedSidAceAbsent",mode!="cleanup-failed");if(mode=="cleanup-failed"){Send("type","host","event","failed","code","HOST_CLEANUP");return 2;}Send("type","host","event","cleaned","runtimeAclRemoved",true,"profileDeleted",true);return 0;}
  else if(type=="host.recover"){Send("type","host","event","probe-acl","ownedSidAceAbsent",true);Send("type","host","event","recovered","jobs",1);return 0;}else return 5;
 }}
}
