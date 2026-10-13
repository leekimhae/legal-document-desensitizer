using System;
using System.Collections.Generic;
using System.Reflection;
class ProfileFileHarness {
 static int Main(string[] args){var type=Assembly.LoadFrom(args[0]).GetType("CaseRedactor.SidecarHost");var flags=BindingFlags.NonPublic|BindingFlags.Static;type.GetField("ProfileDirectory",flags).SetValue(null,args[1]);type.GetField("JobId",flags).SetValue(null,"0e0c2079-903a-4e10-b4e9-cc4b2f3ce85d");type.GetField("Exited",flags).SetValue(null,true);type.GetMethod("ProbeRead",flags).Invoke(null,new object[]{new Dictionary<string,object>{{"protocolVersion",1},{"type","host.probe-read"},{"jobId","0e0c2079-903a-4e10-b4e9-cc4b2f3ce85d"}}});return 0;}
}
