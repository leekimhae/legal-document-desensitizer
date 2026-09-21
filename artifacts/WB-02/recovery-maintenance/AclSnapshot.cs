using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Web.Script.Serialization;
class AclSnapshot {
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
 static void Main(string[] args){
  var json=new JavaScriptSerializer();
  var ids=json.Deserialize<string[]>(File.ReadAllText(args[0]));
  var sids=new List<string>();
  foreach(string id in ids){Guid g;if(!Guid.TryParseExact(id,"D",out g)||g.ToString("D")!=id)throw new Exception("invalid id");
   IntPtr sid=IntPtr.Zero;try{if(DeriveAppContainerSidFromAppContainerName("CaseRedactor.Job."+id,out sid)<0)throw new Exception("derive failed");sids.Add(new SecurityIdentifier(sid).Value);}finally{if(sid!=IntPtr.Zero)FreeSid(sid);}
  }
  var samples=new Dictionary<string,object>();
  for(int i=1;i<args.Length;i++){
   string p=args[i];FileSystemSecurity acl=Directory.Exists(p)?(FileSystemSecurity)Directory.GetAccessControl(p,AccessControlSections.Access):File.GetAccessControl(p,AccessControlSections.Access);
   var rules=new List<string>();foreach(FileSystemAccessRule rule in acl.GetAccessRules(true,true,typeof(SecurityIdentifier)))rules.Add(rule.IdentityReference.Value+"|"+rule.FileSystemRights+"|"+rule.AccessControlType+"|"+rule.InheritanceFlags+"|"+rule.PropagationFlags+"|"+rule.IsInherited);
   samples[p]=new {sddl=acl.GetSecurityDescriptorSddlForm(AccessControlSections.Access),rules=rules};
  }
  Console.WriteLine(json.Serialize(new {sids=sids,samples=samples}));
 }
}
