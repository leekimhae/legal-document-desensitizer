using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
class ControllerHarness {
 static int Main(string[] args){var result=args[0]=="recover"?Wb08Probe.ProbeController.Recover(args[1],"C:\\fixed-unused",args[2]):Wb08Probe.ProbeController.Run(args[1],"C:\\fixed-unused",args[2],"0e0c2079-903a-4e10-b4e9-cc4b2f3ce85d");Console.WriteLine("RESULT:"+new JavaScriptSerializer().Serialize(result));return 0;}
}
