using System;
using System.Collections;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;

namespace CaseRedactor.Paths {
public static partial class Broker {
    [StructLayout(LayoutKind.Sequential)] struct PublicationSecurityAttributes {
        public int Length; public IntPtr Descriptor; public int InheritHandle;
    }
    static void CreatePrivatePublicationDirectory(string path) {
        string owner;using(WindowsIdentity identity=WindowsIdentity.GetCurrent())owner=identity.User.Value;
        var descriptor=new RawSecurityDescriptor("O:"+owner+"G:"+owner+"D:P(A;OICI;FA;;;"+owner+")(A;OICI;FA;;;SY)");
        byte[] bytes=new byte[descriptor.BinaryLength];descriptor.GetBinaryForm(bytes,0);
        IntPtr raw=Marshal.AllocHGlobal(bytes.Length),attributes=IntPtr.Zero;
        try{
            Marshal.Copy(bytes,0,raw,bytes.Length);var value=new PublicationSecurityAttributes{
                Length=Marshal.SizeOf(typeof(PublicationSecurityAttributes)),Descriptor=raw,InheritHandle=0};
            attributes=Marshal.AllocHGlobal(value.Length);Marshal.StructureToPtr(value,attributes,false);
            // SECURITY_ATTRIBUTES applies the protected DACL at CREATE time.
            // No inherited Agent/job ACE can observe an intermediate version.
            if(!CreateDirectoryW(@"\\?\"+path,attributes))NativeFailure();
        }finally{if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);Marshal.FreeHGlobal(raw);}
    }
    static string PublicationDigest(byte[] bytes) { using (SHA256 hash=SHA256.Create()) return Hex(hash.ComputeHash(bytes)); }
    static string PublicationString(string value) {
        var result=new StringBuilder("\"");
        for(int i=0;i<value.Length;i++) {char c=value[i];
            if(Char.IsHighSurrogate(c)){if(i+1>=value.Length||!Char.IsLowSurrogate(value[i+1]))Fail("PATH_PROTOCOL");result.Append(c);result.Append(value[++i]);continue;}
            if(Char.IsLowSurrogate(c))Fail("PATH_PROTOCOL");
            switch(c){case '"':result.Append("\\\"");break;case '\\':result.Append("\\\\");break;
                case '\b':result.Append("\\b");break;case '\f':result.Append("\\f");break;case '\n':result.Append("\\n");break;
                case '\r':result.Append("\\r");break;case '\t':result.Append("\\t");break;
                default:if(c<32)result.Append("\\u"+((int)c).ToString("x4"));else result.Append(c);break;}
        }return result.Append('"').ToString();
    }
    static string PublicationCanonical(object value, int depth=0) {
        if(depth>12)Fail("PATH_PROTOCOL");if(value==null)return "null";
        if(value is string)return PublicationString((string)value);if(value is bool)return (bool)value?"true":"false";
        if(value is int||value is long)return Convert.ToString(value,System.Globalization.CultureInfo.InvariantCulture);
        var map=value as Dictionary<string,object>;if(map!=null){var keys=new List<string>(map.Keys);keys.Sort(StringComparer.Ordinal);
            var entries=new List<string>();foreach(string key in keys)entries.Add(PublicationString(key)+":"+PublicationCanonical(map[key],depth+1));return "{"+String.Join(",",entries.ToArray())+"}";}
        var array=value as IEnumerable;if(array!=null){var entries=new List<string>();foreach(object item in array)entries.Add(PublicationCanonical(item,depth+1));return "["+String.Join(",",entries.ToArray())+"]";}
        Fail("PATH_PROTOCOL");return null;
    }
    static Dictionary<string,object> PublicationDocument(byte[] bytes) {
        var map=PublicationMap(new JavaScriptSerializer {MaxJsonLength=MaxPublicationManifest,RecursionLimit=16}.DeserializeObject(new UTF8Encoding(false,true).GetString(bytes)));
        if(PublicationCanonical(map)!=new UTF8Encoding(false,true).GetString(bytes))Fail("PATH_CHANGED");return map;
    }
    static void PublicationHash(string value){if(!Regex.IsMatch(value,"^[a-f0-9]{64}$"))Fail("PATH_PROTOCOL");}
    static void PublicationUuid(string value){Guid id;if(!Guid.TryParseExact(value,"D",out id)||value!=value.ToLowerInvariant())Fail("PATH_PROTOCOL");}
    static byte[] PublicationManifestFacts(byte[] expected, byte[] activation, List<object> materials, string target,
        string anchor,string activationPath,string operationPath,ArrayList predecessorLeases) {
        var manifest=PublicationDocument(expected);
        PublicationKeys(manifest,"schemaVersion","releaseVersion","workspaceId","epochId","releaseId","entries","counts","contentDigest","provenance");
        if(Long(manifest,"schemaVersion")!=2||Str(manifest,"releaseVersion")!="wb05-publication-v2"||
            Str(manifest,"releaseId")!=target.Substring(Parent(target).Length+1))Fail("PATH_CHANGED");
        string workspace=Str(manifest,"workspaceId"),epoch=Str(manifest,"epochId");PublicationUuid(workspace);PublicationUuid(epoch);
        var provenance=PublicationMap(manifest["provenance"]);PublicationKeys(provenance,"sourcePlanDigest","indexDigest","reportDigest");
        foreach(string key in provenance.Keys)PublicationHash(Str(provenance,key));
        var entries=new ArrayList();long count=0;bool index=false,report=false;
        foreach(object raw in materials){var material=PublicationMap(raw);string path=Str(material,"relative");
            if(path=="案件材料索引.md")index=true;if(path=="safety-report.json")report=true;
            long actualBytes=(long)material["bytes"];
            count+=actualBytes;entries.Add(new Dictionary<string,object>{{"path",path},{"byteSize",actualBytes},{"digest",Str(material,"sha256")}});}
        if(!index||!report)Fail("PATH_CHANGED");
        manifest["entries"]=entries;manifest["counts"]=new Dictionary<string,object>{{"entryCount",entries.Count},{"byteCount",count}};
        manifest["contentDigest"]=PublicationDigest(Encoding.UTF8.GetBytes(PublicationCanonical(entries)));
        byte[] rebuilt=Encoding.UTF8.GetBytes(PublicationCanonical(manifest));
        if(!String.Equals(Convert.ToBase64String(rebuilt),Convert.ToBase64String(expected),StringComparison.Ordinal))Fail("PATH_CHANGED");
        var record=PublicationDocument(activation);PublicationKeys(record,"schemaVersion","protocol","workspaceId","epochId","resourceKey","sequence","predecessorDigest","operationId","tokenDigest","requestDigest","object");
        if(Long(record,"schemaVersion")!=2||Str(record,"protocol")!="wb05-activation-v2"||Str(record,"workspaceId")!=workspace||
            Str(record,"epochId")!=epoch||Str(record,"resourceKey")!="publication")Fail("PATH_CHANGED");
        string predecessor=Str(record,"predecessorDigest"),operation=Str(record,"operationId");PublicationHash(predecessor);PublicationUuid(operation);
        PublicationHash(Str(record,"tokenDigest"));PublicationHash(Str(record,"requestDigest"));
        long sequence=Long(record,"sequence");if(sequence<1||sequence>4096||
            activationPath!=anchor+"\\activation-v2\\successors\\next-"+predecessor+".json"||
            operationPath!=anchor+"\\activation-v2\\operations\\"+operation+".jsonl")Fail("PATH_CHANGED");
        var actualObject=new Dictionary<string,object>{{"kind","publication"},{"releaseId",Str(manifest,"releaseId")},
            {"manifestSha256",PublicationDigest(rebuilt)},{"contentDigest",Str(manifest,"contentDigest")},
            {"entryCount",entries.Count},{"byteCount",count},{"sourcePlanDigest",Str(provenance,"sourcePlanDigest")}};
        if(PublicationCanonical(record["object"])!=PublicationCanonical(actualObject))Fail("PATH_CHANGED");
        bool bound=false;
        foreach(object raw in predecessorLeases){string id=raw as string;HeldFile held=null;if(id==null||!HeldFiles.TryGetValue(id,out held))Fail("PATH_EXPIRED");VerifyHeld(held);
            if(sequence==1&&held.Lease.Path==anchor+"\\publication-format.v2.json"){
                var format=PublicationDocument(ReadHeldBytes(held.Lease,(int)held.Bytes));
                if(Str(format,"workspaceId")==workspace&&Str(format,"epochId")==epoch&&Str(format,"rootRole")=="publication"&&
                    PublicationDigest(Encoding.UTF8.GetBytes("WB05-GENESIS\n"+held.Digest+"\npublication"))==predecessor)bound=true;
            }else if(sequence>1&&held.Digest==predecessor&&held.Lease.Path.StartsWith(anchor+"\\activation-v2\\successors\\",StringComparison.Ordinal)){
                var previous=PublicationDocument(ReadHeldBytes(held.Lease,(int)held.Bytes));
                if(Str(previous,"workspaceId")==workspace&&Str(previous,"epochId")==epoch&&Str(previous,"resourceKey")=="publication"&&Long(previous,"sequence")==sequence-1)bound=true;
            }
        }
        if(!bound)Fail("PATH_CHANGED");return rebuilt;
    }
    static Dictionary<string,object> PublicationMap(object raw) {
        var result = raw as Dictionary<string,object>;
        if (result == null) Fail("PATH_PROTOCOL"); return result;
    }
    static void PublicationKeys(Dictionary<string,object> value, params string[] keys) {
        var allowed = new HashSet<string>(keys);
        if (value.Count != allowed.Count) Fail("PATH_PROTOCOL");
        foreach (string key in value.Keys) if (!allowed.Contains(key)) Fail("PATH_PROTOCOL");
    }
    static string PublicationRelative(string value) {
        if (value.Length == 0 || value.Length > 800 || value.Contains("\\")) Fail("PATH_INVALID");
        foreach (string part in value.Split('/'))
            if (part.Length == 0 || part == "." || part == "..") Fail("PATH_INVALID");
        return value.Replace('/','\\');
    }
    static string PublicationHold(PathLease lease, long bytes, string digest, List<string> owned) {
        if (HeldFiles.Count >= HeldLimit) Fail("PATH_LIMIT");
        lease.Info = Check(lease.Handle,lease.Path);
        if (Size(lease.Info) != bytes || HeldDigest(lease,bytes) != digest) Fail("PATH_CHANGED");
        string id = Guid.NewGuid().ToString("D");
        HeldFiles.Add(id,new HeldFile {Lease=lease,Bytes=bytes,Digest=digest,ChunkReadable=true}); owned.Add(id); return id;
    }
    static void PublicationJournal(HeldFile journal, Dictionary<string,object> entry) {
        byte[] line = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(entry) + "\n");
        if (journal.Bytes + line.Length > MaxPublicationOwnership) Fail("PATH_LIMIT");
        if (!SetFilePointerEx(journal.Lease.Handle,journal.Bytes,IntPtr.Zero,0)) NativeFailure();
        WriteHeld(journal.Lease,line); journal.Bytes += line.Length;
        journal.Lease.Info = Check(journal.Lease.Handle,journal.Lease.Path);

    }
    static void PublicationNames(string root, List<string> paths, string anchor, string anchorIdentity) {
        var expected=new Dictionary<string,HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        expected.Add(root,new HashSet<string>(StringComparer.Ordinal));
        foreach(string relative in paths){string current=root;string[] parts=relative.Split('\\');
            for(int i=0;i<parts.Length;i++){
                expected[current].Add(parts[i]);
                if(i<parts.Length-1){current+="\\"+parts[i];if(!expected.ContainsKey(current))expected.Add(current,new HashSet<string>(StringComparer.Ordinal));}
            }
        }
        foreach(var pair in expected)using(PathLease directory=Open(pair.Key,0x80u,3u,anchor,anchorIdentity)){
            if((directory.Info.Attributes&0x10)==0)Fail("PATH_CHANGED");
            var names=Children(directory.Path);if(names.Count!=pair.Value.Count)Fail("PATH_CHANGED");
            foreach(string name in names)if(!pair.Value.Contains(name))Fail("PATH_CHANGED");
        }
    }
    static void CopyHeld(PathLease source, PathLease destination, long length) {
        if (length < 0 || length > MaxPublicationFile) Fail("PATH_LIMIT");
        if (!SetFilePointerEx(source.Handle,0,IntPtr.Zero,0)) NativeFailure();
        byte[] buffer = new byte[65536]; long remaining = length;
        while (remaining > 0) {
            uint read, written, want = (uint)Math.Min(remaining,buffer.Length);
            if (!ReadFile(source.Handle,buffer,want,out read,IntPtr.Zero)) NativeFailure();
            if (read == 0) Fail("PATH_CHANGED");
            if (!WriteFile(destination.Handle,buffer,read,out written,IntPtr.Zero)) NativeFailure();
            if (written != read) Fail("PATH_IO");
            remaining -= read;
        }
        if (!FlushFileBuffers(destination.Handle)) NativeFailure();
    }
    // One request owns every source and newly-created final material until the
    // successor insertion has completed. No per-file pipe gap or directory move.
    const int MaxPublicationEntries = 4352;
    const int MaxPublicationFile = 32 * 1024 * 1024;
    const int MaxPublicationManifest = 4 * 1024 * 1024;
    const int MaxPublicationOwnership = 8 * 1024 * 1024;
    static object CommitPublicationHeld(Dictionary<string,object> input, string target, string anchor, string anchorIdentity) {
        if (anchor == null || anchorIdentity == null) Fail("PATH_PROTOCOL");
        target = Validate(target); anchor = Validate(anchor);
        string sourceAnchor = Validate(Str(input,"sourceAnchor")), sourceIdentity = Str(input,"sourceAnchorIdentity");
        string activationPath = Validate(Str(input,"activationPath")), operationPath = Validate(Str(input,"operationPath"));
        if (String.Equals(sourceAnchor,anchor,StringComparison.OrdinalIgnoreCase) ||
            sourceAnchor.StartsWith(anchor + "\\",StringComparison.OrdinalIgnoreCase) ||
            anchor.StartsWith(sourceAnchor + "\\",StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
        string versions = anchor + "\\versions";
        if (!String.Equals(Parent(target),versions,StringComparison.OrdinalIgnoreCase) ||
            !activationPath.StartsWith(anchor + "\\activation-v2\\successors\\",StringComparison.OrdinalIgnoreCase) ||
            !operationPath.StartsWith(anchor + "\\activation-v2\\operations\\",StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
        object raw; if (!input.TryGetValue("files",out raw)) Fail("PATH_PROTOCOL");
        ArrayList files = raw as ArrayList;
        if (files == null || files.Count == 0 || files.Count > MaxPublicationEntries || HeldFiles.Count + 2*files.Count + 3 > HeldLimit) Fail("PATH_LIMIT");
        byte[] manifest = Convert.FromBase64String(Str(input,"manifestData")), activation = Convert.FromBase64String(Str(input,"activationData"));
        if (manifest.Length == 0 || manifest.Length > MaxPublicationManifest || activation.Length == 0 || activation.Length > 4096) Fail("PATH_LIMIT");
        var owned = new List<string>(); var directoryPins = new List<PathLease>();
        var sources = new List<HeldFile>(); var relativeNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var identities = new HashSet<string>(); var materials = new List<object>();
        bool returned = false;
        try {
            // Acquire and verify all source contents before any final object is created.
            foreach (object item in files) {
                var file = PublicationMap(item); PublicationKeys(file,"relative","path","identity","bytes","sha256");
                string relative = PublicationRelative(Str(file,"relative"));
                if (!relativeNames.Add(relative) || String.Equals(relative,"manifest.json",StringComparison.OrdinalIgnoreCase)) Fail("PATH_COLLISION");
                long length = Long(file,"bytes"); if (length > MaxPublicationFile) Fail("PATH_LIMIT");
                string digest = Str(file,"sha256"); if (!Regex.IsMatch(digest,"^[a-f0-9]{64}$")) Fail("PATH_PROTOCOL");
                PathLease source = Open(Str(file,"path"),0x80000000u,3u,sourceAnchor,sourceIdentity);
                try {
                    Expected(source,Str(file,"identity")); if ((source.Info.Attributes & 0x10) != 0 || !identities.Add(Identity(source.Info))) Fail("PATH_LINK");
                    string id = PublicationHold(source,length,digest,owned); source = null; sources.Add(HeldFiles[id]);
                } finally { if (source != null) source.Dispose(); }
            }
            var sourceNames=new List<string>();foreach(HeldFile source in sources)sourceNames.Add(source.Lease.Path.Substring(sourceAnchor.Length+1));
            PublicationNames(sourceAnchor,sourceNames,sourceAnchor,sourceIdentity);
            // This create-only journal is sufficient to identify each completed
            // creation after process death. An unrecorded mkdir gap stays unknown.
            PathLease journalLease = Open(operationPath,0xc0010080u,1u,anchor,anchorIdentity);
            string journalId;
            try { journalId = PublicationHold(journalLease,0,PublicationDigest(new byte[0]),owned); journalLease = null; }
            finally { if (journalLease != null) journalLease.Dispose(); }
            HeldFile journal = HeldFiles[journalId];
            PublicationJournal(journal,new Dictionary<string,object>{{"kind","intent"},{"target",target},{"rootIdentity",anchorIdentity},
                {"activationPath",activationPath},{"activationSha256",PublicationDigest(activation)},
                {"manifestSha256",PublicationDigest(manifest)}});
            var directories = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            Action<string> createDirectory = delegate(string path) {
                using (PathLease parent = Open(Parent(path),0x80u,3u,anchor,anchorIdentity)) {
                    CreatePrivatePublicationDirectory(path);
                    PathLease created = Open(path,0x80u,3u,anchor,anchorIdentity); directoryPins.Add(created);
                    if ((created.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED"); directories.Add(path);
                    PublicationJournal(journal,new Dictionary<string,object>{{"kind","directory"},{"path",path},{"identity",Identity(created.Info)}});
                }
            };
            createDirectory(target);
            for (int i=0;i<files.Count;i++) {
                var file = PublicationMap(files[i]); string relative = PublicationRelative(Str(file,"relative"));
                string destination = target + "\\" + relative, parent = Parent(destination);
                string current = target;
                if (parent != target) foreach (string part in parent.Substring(target.Length+1).Split('\\')) {
                    current += "\\" + part; if (!directories.Contains(current)) createDirectory(current);
                }
                PathLease output = Open(destination,0xc0010080u,1u,anchor,anchorIdentity);
                string outputId;
                try {
                    // Bytes come directly from the actual retained source handle.
                    VerifyHeld(sources[i]); CopyHeld(sources[i].Lease,output,sources[i].Bytes);
                    outputId = PublicationHold(output,sources[i].Bytes,sources[i].Digest,owned); output = null;
                } finally { if (output != null) output.Dispose(); }
                var result = HeldInfo(outputId,HeldFiles[outputId]); result.Add("relative",Str(file,"relative")); materials.Add(result);
                PublicationJournal(journal,new Dictionary<string,object>{{"kind","file"},{"path",destination},
                    {"identity",Identity(HeldFiles[outputId].Lease.Info)},
                    {"bytes",sources[i].Bytes},{"sha256",sources[i].Digest}});
            }
            if (!input.TryGetValue("leases",out raw)) Fail("PATH_PROTOCOL");
            var supplied = raw as ArrayList; if (supplied == null || supplied.Count == 0) Fail("PATH_PROTOCOL");
            manifest=PublicationManifestFacts(manifest,activation,materials,target,anchor,activationPath,operationPath,supplied);
            PathLease manifestLease = Open(target + "\\manifest.json",0xc0010080u,1u,anchor,anchorIdentity);
            string manifestId;
            try { WriteHeld(manifestLease,manifest); manifestId=PublicationHold(manifestLease,manifest.Length,PublicationDigest(manifest),owned); manifestLease=null; }
            finally { if (manifestLease != null) manifestLease.Dispose(); }
            PublicationJournal(journal,new Dictionary<string,object>{{"kind","file"},{"path",target + "\\manifest.json"},
                {"identity",Identity(HeldFiles[manifestId].Lease.Info)},{"bytes",manifest.Length},{"sha256",HeldFiles[manifestId].Digest}});
            var finalNames=new List<string>();foreach(object item in files)finalNames.Add(PublicationRelative(Str(PublicationMap(item),"relative")));
            finalNames.Add("manifest.json");PublicationNames(target,finalNames,anchor,anchorIdentity);
            PublicationNames(sourceAnchor,sourceNames,sourceAnchor,sourceIdentity);
            // Verify the predecessor, every source, every destination and journal
            // in the same session immediately before create-only activation.
            journal.Digest = HeldDigest(journal.Lease,journal.Bytes);
            var all = new ArrayList(supplied); foreach (string id in owned) all.Add(id);
            var activationInput = new Dictionary<string,object>{{"data",Convert.ToBase64String(activation)},{"leases",all}};
            var committed = PublicationMap(ActivateHeld(activationInput,activationPath,anchor,anchorIdentity));
            owned.Add(Str(committed,"leaseId"));
            PublicationJournal(journal,new Dictionary<string,object>{{"kind","activated"},{"path",activationPath},
                {"sha256",Str(committed,"sha256")},{"identity",Str(committed,"identity")}});
            journal.Digest = HeldDigest(journal.Lease,journal.Bytes);
            returned = true;
            return new Dictionary<string,object>{{"leases",owned.ToArray()},{"materials",materials.ToArray()},
                {"manifest",HeldInfo(manifestId,HeldFiles[manifestId])},{"activation",committed},
                {"ownership",HeldInfo(journalId,journal)},{"resources",HeldStatistics()}};
        } finally {
            for (int i=directoryPins.Count-1;i>=0;i--) directoryPins[i].Dispose();
            if (!returned) foreach (string id in owned) {HeldFile held;if(HeldFiles.TryGetValue(id,out held)){HeldFiles.Remove(id);held.Lease.Dispose();}}
            // Failed candidates are deliberately preserved for identity-bound
            // recovery, never promoted or recursively removed by name.
        }
    }
}
}
