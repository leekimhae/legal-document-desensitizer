using System;
using System.IO;
using System.Web.Script.Serialization;
class MetadataHarness {
 static int Main(string[] args){try{byte[] bytes=File.ReadAllBytes(args[0]);if(bytes.Length>8192)throw new InvalidOperationException();var raw=new JavaScriptSerializer{RecursionLimit=24}.DeserializeObject(System.Text.Encoding.UTF8.GetString(bytes));var value=Wb08Probe.ProbeMetadata.Validate(raw);Console.WriteLine(new JavaScriptSerializer().Serialize(value));return 0;}catch{Console.WriteLine("PROBE_METADATA_INVALID");return 2;}}
}
