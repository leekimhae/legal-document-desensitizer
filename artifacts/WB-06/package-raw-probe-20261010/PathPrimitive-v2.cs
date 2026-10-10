using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Security.AccessControl;
using System.Web.Script.Serialization;
class PathPrimitive {
  static object Observe(Func<object> action) {
    try { return new {ok=true, value=action()}; }
    catch(Exception e) { return new {ok=false, type=e.GetType().FullName, hresult=e.HResult, message=e.Message}; }
  }
  public static int Main(string[] args) {
    Console.OutputEncoding=new System.Text.UTF8Encoding(false); var json=new JavaScriptSerializer();
    var input=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(args[0]));
    var result=new List<object>();
    foreach(object raw in (System.Collections.IEnumerable)input["paths"]) {
      string p=(string)raw; string parent=p.Substring(0,p.LastIndexOf('\\'));
      result.Add(new {path=p,length=p.Length,
        parent=Observe(()=>Path.GetDirectoryName(p)),
        attributes=Observe(()=>File.GetAttributes(p).ToString()),
        acl=Observe(()=>File.GetAccessControl(p,AccessControlSections.Access).GetSecurityDescriptorSddlForm(AccessControlSections.Access)),
        enumeration=Observe(()=>Directory.EnumerateFileSystemEntries(parent).Count())});
    }
    bool legacy,block; AppContext.TryGetSwitch("Switch.System.IO.UseLegacyPathHandling",out legacy);
    AppContext.TryGetSwitch("Switch.System.IO.BlockLongPaths",out block);
    Console.WriteLine(json.Serialize(new {runtime=Environment.Version.ToString(),legacyPathHandling=legacy,blockLongPaths=block,observations=result}));
    return 0;
  }
}
