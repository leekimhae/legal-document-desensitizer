using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

// Only Electron Main owns this private stdin/stdout pipe. No shell or document interpreter.
namespace CaseRedactor.Paths {
public sealed class PathFailure : Exception { public PathFailure(string code) : base(code) {} }
public sealed class PathLease : IDisposable {
    internal readonly List<SafeFileHandle> Handles = new List<SafeFileHandle>();
    internal Broker.FileInfo Info; internal string Path;
    internal SafeFileHandle Handle { get { return Handles[Handles.Count - 1]; } }
    public void Dispose() { for (int i = Handles.Count - 1; i >= 0; i--) Handles[i].Dispose(); }
}
public static partial class Broker {
    const int MaxSourceFileBytes = 1024 * 1024 * 1024;
    static readonly HashSet<string> OwnedAcls = new HashSet<string>();
    static readonly Dictionary<string, Mutex> Locks = new Dictionary<string, Mutex>();
    static readonly Dictionary<string, PathLease> LockPaths = new Dictionary<string, PathLease>();
    // .NET Framework's managed path APIs enforce the legacy 260-character limit and
    // reject the \\?\ namespace, which would cap a broker that deliberately accepts
    // paths up to 1024. So no path string ever reaches System.IO: parents come from
    // substring work, directory listings from FindFirstFileW, and ACLs from the
    // named-security APIs, all against the same \\?\ namespace used elsewhere.
    const int SeFileObject = 1, DaclSecurityInformation = 4;
    const int FindDataSize = 592, FindNameOffset = 44;
    [StructLayout(LayoutKind.Sequential)] public struct FileInfo {
        public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
        public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)]
    static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    // WB-02.  The append path writes through the handle it validated instead of
    // going through System.IO, so "the object I checked" and "the object I wrote
    // to" are one handle rather than two path resolutions that happen to agree.
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)]
    static extern bool ReadFile(SafeFileHandle handle, byte[] buffer, uint count, out uint read, IntPtr overlapped);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)]
    static extern bool WriteFile(SafeFileHandle handle, byte[] buffer, uint count, out uint written, IntPtr overlapped);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)]
    static extern bool FlushFileBuffers(SafeFileHandle handle);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)]
    static extern bool SetFilePointerEx(SafeFileHandle handle, long distance, IntPtr position, uint method);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern bool SetFileInformationByHandle(SafeFileHandle handle, int kind, byte[] data, uint size);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileInfo info);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle handle, StringBuilder path, uint size, uint flags);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern bool CreateDirectoryW(string path, IntPtr security);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern IntPtr FindFirstFileW(string pattern, IntPtr data);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern bool FindNextFileW(IntPtr find, IntPtr data);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern bool FindClose(IntPtr find);
    [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)] static extern uint GetDriveTypeW(string root);
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)]
    static extern uint GetNamedSecurityInfoW(string name, int type, uint info, out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr descriptor);
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)]
    static extern uint SetNamedSecurityInfoW(string name, int type, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);
    [DllImport("advapi32.dll", ExactSpelling=true, SetLastError=true)] static extern uint GetSecurityDescriptorLength(IntPtr descriptor);
    static void Fail(string code) { throw new PathFailure(code); }
    static string Identity(FileInfo info) { return info.Volume.ToString("x8") + ":" + info.IndexHigh.ToString("x8") + info.IndexLow.ToString("x8"); }
    static long Size(FileInfo info) { return ((long)info.SizeHigh << 32) | info.SizeLow; }
    static void NativeFailure() {
        int code = Marshal.GetLastWin32Error();
        Fail(code == 80 || code == 183 ? "PATH_COLLISION" : code == 32 || code == 33 ? "PATH_BUSY" : "PATH_IO");
    }
    static void NativeStatus(uint status) { Fail(status == 5 ? "PATH_DENIED" : "PATH_IO"); }
    // Callers pass an already validated, backslash-normalised path, so the parent is a
    // pure string cut. A drive root keeps its trailing separator.
    static string Parent(string path) {
        int cut = path.LastIndexOf('\\');
        return cut <= 2 ? path.Substring(0, 3) : path.Substring(0, cut);
    }
    static List<string> Children(string path) {
        var names = new List<string>(); IntPtr data = Marshal.AllocHGlobal(FindDataSize);
        try {
            IntPtr find = FindFirstFileW(@"\\?\" + path + @"\*", data);
            if (find == new IntPtr(-1)) NativeFailure();
            try {
                do {
                    string name = Marshal.PtrToStringUni(new IntPtr(data.ToInt64() + FindNameOffset));
                    if (String.IsNullOrEmpty(name)) break;
                    if (name != "." && name != "..") names.Add(name);
                    if (names.Count > 8192) Fail("PATH_LIMIT");
                } while (FindNextFileW(find, data));
            } finally { FindClose(find); }
        } finally { Marshal.FreeHGlobal(data); }
        return names;
    }
    public static string Validate(string path) {
        if (path == null || path.Length > 1024 || !Regex.IsMatch(path, @"^[A-Za-z]:[\\/]")) Fail("PATH_INVALID");
        path = path.Replace('/', '\\');
        if (path.Length > 3) foreach (string part in path.Substring(3).Split('\\')) {
            if (part.Length == 0 || part == "." || part == ".." || Regex.IsMatch(part, "[\\x00-\\x1f\\x7f<>:\"|?*]|[. ]$") ||
                Regex.IsMatch(part, @"^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)", RegexOptions.IgnoreCase)) Fail("PATH_INVALID");
        }
        uint drive = GetDriveTypeW(path.Substring(0, 3)); if (drive != 2 && drive != 3) Fail("PATH_INVALID");
        return path;
    }
    static FileInfo Check(SafeFileHandle handle, string expected) {
        FileInfo info; if (!GetFileInformationByHandle(handle, out info)) NativeFailure();
        if ((info.Attributes & 0x400) != 0 || ((info.Attributes & 0x10) == 0 && info.Links != 1)) Fail("PATH_LINK");
        StringBuilder final = new StringBuilder(32768); uint n = GetFinalPathNameByHandleW(handle, final, 32768, 0);
        if (n == 0 || n >= 32768) Fail("PATH_IO");
        string path = final.ToString(); if (!path.StartsWith(@"\\?\", StringComparison.Ordinal)) Fail("PATH_INVALID");
        path = path.Substring(4);
        if (!String.Equals(path, expected, StringComparison.OrdinalIgnoreCase)) Fail("PATH_CHANGED");
        return info;
    }
    static PathLease Open(string path, uint access, uint disposition, string anchor, string anchorIdentity, bool allowMissingLeaf = false) {
        path = Validate(path); if (anchor != null) anchor = Validate(anchor);
        if (anchor != null && !String.Equals(path, anchor, StringComparison.OrdinalIgnoreCase) && !path.StartsWith(anchor.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
        PathLease lease = new PathLease(); lease.Path = path;
        try {
            string[] parts = path.Substring(3).Split('\\'); string current = path.Substring(0,3); bool anchored = anchor == null;
            for (int i = -1; i < parts.Length; i++) {
                if (i >= 0) { if (parts[i].Length == 0) continue; current = current.EndsWith("\\", StringComparison.Ordinal) ? current + parts[i] : current + "\\" + parts[i]; }
                bool last = String.Equals(current, path, StringComparison.OrdinalIgnoreCase);
                // Attribute-only handles do not participate in Windows share-access
                // checks. Include READ_DATA/LIST_DIRECTORY so denying SHARE_DELETE
                // really pins both the ancestors and metadata/ACL target handles.
                uint desired = last ? (access == 0x80 ? 0x81u : access) : 0x81u;
                // Metadata/directory pins permit child writes, but never rename.
                // Actual content I/O still disallows concurrent writers.
                SafeFileHandle handle = CreateFileW(@"\\?\" + current, desired, last && access != 0x80 ? 1u : 3u,
                    IntPtr.Zero, last ? disposition : 3u, 0x02200000, IntPtr.Zero);
                if (handle.IsInvalid) {
                    int error = Marshal.GetLastWin32Error(); handle.Dispose();
                    if (allowMissingLeaf && last && error == 2) Fail("PATH_ABSENT");
                    NativeFailure();
                }
                lease.Handles.Add(handle); FileInfo info;
                try { info = Check(handle, current); }
                catch {
                    // A newly-created temporary belongs to this operation even
                    // when validation fails before Open can return its lease.
                    if (last && disposition == 1u && (access & 0x10000u) != 0 &&
                        !SetFileInformationByHandle(handle,4,new byte[] {1},1)) NativeFailure();
                    throw;
                }
                if (!last && (info.Attributes & 0x10) == 0) Fail("PATH_INVALID");
                if (anchor != null && String.Equals(current, anchor, StringComparison.OrdinalIgnoreCase)) {
                    if (Identity(info) != anchorIdentity) Fail("PATH_CHANGED"); anchored = true;
                }
                if (last) lease.Info = info;
            }
            if (!anchored) Fail("PATH_DENIED"); return lease;
        } catch { lease.Dispose(); throw; }
    }
    static string Str(Dictionary<string, object> input, string name, bool optional = false) {
        object value; if (!input.TryGetValue(name, out value)) { if (optional) return null; Fail("PATH_PROTOCOL"); }
        string text = value as string; if (text == null) Fail("PATH_PROTOCOL"); return text;
    }
    static int Number(Dictionary<string, object> input, string name, int maximum) {
        long value = Integer(input,name);
        if (value < 1 || value > maximum) Fail("PATH_LIMIT"); return (int)value;
    }
    static void Expected(PathLease lease, string identity) { if (identity != null && Identity(lease.Info) != identity) Fail("PATH_CHANGED"); }
    static long Integer(Dictionary<string, object> input, string name) {
        object raw; if (!input.TryGetValue(name, out raw) || (!(raw is int) && !(raw is long))) { Fail("PATH_PROTOCOL"); return 0; }
        return Convert.ToInt64(raw);
    }
    static long Long(Dictionary<string, object> input, string name) {
        long value = Integer(input,name);
        if (value < 0 || value > 1073741824L) Fail("PATH_LIMIT"); return value;
    }
    // WB-02.  Append writes at EOF and cannot create: first creation is the
    // existing `write` op, so the two paths stay separately atomic instead of one
    // operation meaning two different things.  CAS is the second of the two
    // mechanisms §5.4.1 requires - identity binding alone cannot notice that the
    // content was appended to by somebody else, because appending in place does
    // not change the file index.  The expected digest is the line-ending-normalised
    // one, paired with the raw byte length: an editor that rewrites LF as CRLF
    // changes the length even where the normalised digest would not.
    static object Append(PathLease lease, Dictionary<string, object> input) {
        byte[] payload = Convert.FromBase64String(Str(input,"data"));
        if (payload.Length > 1048576) Fail("PATH_LIMIT");
        if ((lease.Info.Attributes & 0x10) != 0) Fail("PATH_DENIED");
        long expectedBytes = Long(input, "expectedBytes");
        string expectedDigest = Str(input, "expectedDigest");
        if (!Regex.IsMatch(expectedDigest, "^[a-f0-9]{64}$")) Fail("PATH_PROTOCOL");
        long actual = Size(lease.Info);
        if (actual != expectedBytes) Fail("PATH_CHANGED");
        using (SHA256 hash = SHA256.Create()) {
            if (!SetFilePointerEx(lease.Handle, 0L, IntPtr.Zero, 0)) NativeFailure();
            byte[] chunk = new byte[65536]; long remaining = actual; int pendingCr = -1;
            while (remaining > 0) {
                uint want = (uint)Math.Min((long)chunk.Length, remaining); uint got;
                if (!ReadFile(lease.Handle, chunk, want, out got, IntPtr.Zero)) NativeFailure();
                if (got == 0) Fail("PATH_CHANGED");
                // \r\n and a lone \r both become \n, matching the Python and
                // TypeScript normalisation exactly.
                byte[] normalised = new byte[got + 1]; int n = 0;
                for (uint i = 0; i < got; i++) {
                    byte b = chunk[i];
                    if (pendingCr >= 0) { if (b != 0x0a) normalised[n++] = 0x0a; pendingCr = -1; }
                    if (b == 0x0d) pendingCr = 1; else normalised[n++] = b;
                }
                if (n > 0) hash.TransformBlock(normalised, 0, n, null, 0);
                remaining -= got;
            }
            if (pendingCr >= 0) hash.TransformBlock(new byte[] { 0x0a }, 0, 1, null, 0);
            hash.TransformFinalBlock(new byte[0], 0, 0);
            string digest = BitConverter.ToString(hash.Hash).Replace("-","").ToLowerInvariant();
            if (digest != expectedDigest) Fail("PATH_CHANGED");
        }
        uint written;
        if (!WriteFile(lease.Handle, payload, (uint)payload.Length, out written, IntPtr.Zero)) NativeFailure();
        if (written != payload.Length) Fail("PATH_IO");
        if (!FlushFileBuffers(lease.Handle)) NativeFailure();
        return new Dictionary<string, object> {{"bytes", payload.Length}, {"identity", Identity(lease.Info)}};
    }
    static Dictionary<string, object> Info(PathLease lease) { return new Dictionary<string, object> {
        {"identity", Identity(lease.Info)}, {"directory", (lease.Info.Attributes & 0x10) != 0}, {"readonly", (lease.Info.Attributes & 1) != 0}, {"bytes", Size(lease.Info)} }; }
    // Named-security APIs keep the ACL path in the same \\?\ namespace as every other
    // handle, so granting on a deep tree no longer depends on the 260-character limit.
    static FileSystemSecurity Security(string path, bool directory) {
        IntPtr owner, group, dacl, sacl, descriptor;
        uint status = GetNamedSecurityInfoW(@"\\?\" + path, SeFileObject, DaclSecurityInformation, out owner, out group, out dacl, out sacl, out descriptor);
        if (status != 0) NativeStatus(status);
        try {
            FileSystemSecurity security = directory ? (FileSystemSecurity)new DirectorySecurity() : new FileSecurity();
            byte[] bytes = new byte[GetSecurityDescriptorLength(descriptor)];
            Marshal.Copy(descriptor, bytes, 0, bytes.Length);
            security.SetSecurityDescriptorBinaryForm(bytes);
            return security;
        } finally { LocalFree(descriptor); }
    }
    static void SaveSecurity(string path, FileSystemSecurity security) {
        RawSecurityDescriptor descriptor = new RawSecurityDescriptor(security.GetSecurityDescriptorBinaryForm(), 0);
        // A null DACL grants everyone full control; silently reinterpreting it as an
        // empty one would look like a successful revoke while widening access.
        if (descriptor.DiscretionaryAcl == null) Fail("PATH_DENIED");
        byte[] bytes = new byte[descriptor.DiscretionaryAcl.BinaryLength];
        descriptor.DiscretionaryAcl.GetBinaryForm(bytes, 0);
        IntPtr dacl = Marshal.AllocHGlobal(bytes.Length);
        try {
            Marshal.Copy(bytes, 0, dacl, bytes.Length);
            uint status = SetNamedSecurityInfoW(@"\\?\" + path, SeFileObject, DaclSecurityInformation, IntPtr.Zero, IntPtr.Zero, dacl, IntPtr.Zero);
            if (status != 0) NativeStatus(status);
        } finally { Marshal.FreeHGlobal(dacl); }
    }
    static object Acl(PathLease lease, Dictionary<string, object> input, bool revoke) {
        string sidText = Str(input, "sid"); if (!Regex.IsMatch(sidText, @"^S-1-15-2(?:-\d+){7}$")) Fail("PATH_DENIED");
        SecurityIdentifier sid = new SecurityIdentifier(sidText); bool directory = (lease.Info.Attributes & 0x10) != 0;
        string ownerKey = sidText + "/" + Identity(lease.Info);
        if (Str(input,"op") == "acl-check") {
            foreach (FileSystemAccessRule rule in Security(lease.Path,directory).GetAccessRules(true,true,typeof(SecurityIdentifier))) if (rule.IdentityReference.Equals(sid)) Fail("PATH_COLLISION");
            return new Dictionary<string, object> {{"applied",true}};
        }
        bool recovery = Str(input,"op") == "acl-recover";
        if (recovery && (Str(input,"identity",true) == null || Str(input,"anchor",true) == null || Locks.Count == 0)) Fail("PATH_DENIED");
        if (revoke && !recovery && !OwnedAcls.Contains(ownerKey)) return new Dictionary<string, object> {{"applied", true}};
        // `anchor` is the third access level: the directory itself, and nothing
        // under it.  It is read here rather than inside the else-branch because
        // it also decides whether the tree walk below happens at all.
        string access = revoke ? null : Str(input, "access");
        if (!revoke && access != "read" && access != "output" && access != "anchor" && access != "publish-parent" && access != "publish-list" && access != "publish-file" && access != "publish-staging-remove") Fail("PATH_DENIED");
        if (!revoke && !directory && access != "read" && access != "publish-file") Fail("PATH_DENIED");
        if (!revoke && directory && access == "publish-file") Fail("PATH_DENIED");
        // Granting requires a small, locked, link-free tree. Revocation must still remove
        // our root ACE after untrusted output grows; Windows propagates inherited ACE
        // removal without following junction targets.
        List<PathLease> descendants = new List<PathLease>();
        try {
        // An anchor grants no descendant, so the shape of the tree cannot change what
        // it grants; walking it would only risk PATH_LIMIT on a case root that holds
        // materials and intermediate products.
        if (directory && !revoke && access != "anchor" && access != "publish-parent" && access != "publish-list") ValidateTree(lease, lease.Path, 0, descendants);
        FileSystemSecurity security = Security(lease.Path, directory);
        if (revoke) security.PurgeAccessRules(sid);
        else {
            foreach (FileSystemAccessRule rule in security.GetAccessRules(true, true, typeof(SecurityIdentifier))) if (rule.IdentityReference.Equals(sid)) Fail("PATH_COLLISION");
            FileSystemRights fileRights = FileSystemRights.Read | FileSystemRights.Synchronize;
            if (access == "output" || access == "publish-staging-remove") fileRights |= FileSystemRights.Write | FileSystemRights.Delete;
            if (access == "publish-file") fileRights |= FileSystemRights.Write | FileSystemRights.Delete;
            if (access == "anchor")
                // No inheritable rule is added: reach stops at this directory. The
                // rights stop short of ReadData and ListDirectory, so the holder can
                // pass through and read attributes, but cannot list or read anything.
                security.AddAccessRule(new FileSystemAccessRule(sid,
                    FileSystemRights.ReadAttributes | FileSystemRights.Synchronize | FileSystemRights.Traverse,
                    AccessControlType.Allow));
            else if (access == "publish-parent")
                // No inheritance and no DELETE_CHILD: creation in the chosen
                // parent must not hand the worker rights over existing siblings.
                security.AddAccessRule(new FileSystemAccessRule(sid,
                    FileSystemRights.ReadAttributes | FileSystemRights.Synchronize |
                    FileSystemRights.Traverse | FileSystemRights.ListDirectory |
                    FileSystemRights.CreateFiles | FileSystemRights.CreateDirectories,
                    AccessControlType.Allow));
            else if (access == "publish-list")
                // Inspection can enumerate this exact directory, but receives
                // neither creation rights nor an ACE on any child it discovers.
                security.AddAccessRule(new FileSystemAccessRule(sid,
                    FileSystemRights.ReadAttributes | FileSystemRights.Synchronize |
                    FileSystemRights.Traverse | FileSystemRights.ListDirectory,
                    AccessControlType.Allow));
            else if (!directory) security.AddAccessRule(new FileSystemAccessRule(sid, fileRights, AccessControlType.Allow));
            else {
                FileSystemRights directoryRights = fileRights | FileSystemRights.Traverse;
                security.AddAccessRule(new FileSystemAccessRule(sid,
                    access == "publish-staging-remove" ? directoryRights : directoryRights & ~FileSystemRights.Delete,
                    AccessControlType.Allow));
                security.AddAccessRule(new FileSystemAccessRule(sid, directoryRights, InheritanceFlags.ContainerInherit, PropagationFlags.InheritOnly, AccessControlType.Allow));
                security.AddAccessRule(new FileSystemAccessRule(sid, fileRights, InheritanceFlags.ObjectInherit, PropagationFlags.InheritOnly, AccessControlType.Allow));
            }
        }
        if (!revoke) OwnedAcls.Add(ownerKey);
        SaveSecurity(lease.Path, security);
        if (revoke) OwnedAcls.Remove(ownerKey);
        return new Dictionary<string, object> {{"applied", true}};
        } finally { foreach (PathLease item in descendants) item.Dispose(); }
    }
    static void ValidateTree(PathLease root, string path, int depth, List<PathLease> handles) {
        if (depth > 16) Fail("PATH_LIMIT");
        foreach (string name in Children(path)) {
            // WB-03 can hold 64 materials x 20 source pages and the same number
            // of safe outputs under one job. Keep the bounded walk above both.
            if (handles.Count >= 8192) Fail("PATH_LIMIT");
            string child = path + "\\" + name;
            PathLease item = Open(child, 0x80, 3, root.Path, Identity(root.Info)); handles.Add(item);
            if ((item.Info.Attributes & 0x10) != 0) ValidateTree(root, child, depth + 1, handles);
        }
    }
    static object Lock(PathLease lease, Dictionary<string, object> input) {
        string scope = Str(input,"access"); if (scope != "workspace" && scope != "creation" && scope != "acl") Fail("PATH_DENIED");
        if ((lease.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED");
        string key = Identity(lease.Info) + "/" + scope;
        if (Str(input,"op") == "unlock") {
            Mutex owned; if (!Locks.TryGetValue(key,out owned)) Fail("PATH_DENIED");
            LockPaths[key].Dispose(); LockPaths.Remove(key); owned.ReleaseMutex(); owned.Dispose(); Locks.Remove(key);
        } else {
            if (Locks.ContainsKey(key) || Locks.Count >= 8) Fail("PATH_BUSY");
            string name;
            using (SHA256 hash = SHA256.Create()) name = BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(key))).Replace("-","");
            Mutex mutex = new Mutex(false,"Global\\CaseRedactor." + name); bool acquired = false;
            try { acquired = mutex.WaitOne(0); } catch (AbandonedMutexException) { acquired = true; }
            if (!acquired) { mutex.Dispose(); Fail("PATH_BUSY"); }
            try { LockPaths.Add(key,Open(lease.Path,0x80,3,null,null)); Locks.Add(key,mutex); }
            catch { mutex.ReleaseMutex(); mutex.Dispose(); throw; }
        }
        return new Dictionary<string, object> {{"applied",true}};
    }
    static void RemoveOne(string path, string identity, string anchor, string anchorIdentity) {
        using (PathLease lease = Open(path,0x10180,3,anchor,anchorIdentity)) {
            Expected(lease,identity);
            if ((lease.Info.Attributes & 1) != 0) {
                byte[] basic = new byte[40]; Array.Copy(BitConverter.GetBytes(lease.Info.Attributes & ~1u),0,basic,32,4);
                if (!SetFileInformationByHandle(lease.Handle,0,basic,40)) NativeFailure();
            }
            if (!SetFileInformationByHandle(lease.Handle,4,new byte[] {1},1)) NativeFailure();
        }
    }
    static object Remove(string path, string identity, string anchor, string anchorIdentity, bool emptyOnly) {
        if (identity == null || anchor == null || String.Equals(Validate(path),Validate(anchor),StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
        var paths = new List<string>(); var ids = new List<string>(); var handles = new List<PathLease>();
        using (PathLease root = Open(path,0x80,3,anchor,anchorIdentity)) {
            Expected(root,identity);
            try {
                if (!emptyOnly && (root.Info.Attributes & 0x10) != 0) ValidateTree(root,path,0,handles);
                for (int i=handles.Count-1;i>=0;i--) { paths.Add(handles[i].Path); ids.Add(Identity(handles[i].Info)); }
            } finally { foreach (PathLease item in handles) item.Dispose(); }
        }
        // Re-open by identity immediately before every handle-based deletion. A replaced
        // entry or inserted junction cannot redirect recovery into another tree.
        for (int i=0;i<paths.Count;i++) RemoveOne(paths[i],ids[i],anchor,anchorIdentity);
        RemoveOne(path,identity,anchor,anchorIdentity);
        return new Dictionary<string, object> {{"applied",true}};
    }
    static object CopyNew(Dictionary<string, object> input, string path, string anchor, string anchorIdentity,
                          string identity, bool sourceImport) {
        string destination = Validate(Str(input,"destination"));
        string targetAnchor = Str(input,"destinationAnchor");
        string targetAnchorIdentity = Str(input,"destinationAnchorIdentity");
        string expected = Str(input,"expectedSha256");
        if (identity == null || anchor == null || targetAnchor == null ||
            !Regex.IsMatch(expected,"^[a-f0-9]{64}$") ||
            !Regex.IsMatch(targetAnchorIdentity,"^[a-f0-9]{8}:[a-f0-9]{16}$")) Fail("PATH_PROTOCOL");
        // A verified OCR or painted page stays on native file handles.
        long maximum = Number(input,"maxBytes",sourceImport ? MaxSourceFileBytes : MaxPublicationFile);
        using (PathLease source = Open(path,0x80000000u,3u,anchor,anchorIdentity)) {
            Expected(source,identity);
            long sourceBytes = Size(source.Info);
            if ((source.Info.Attributes & 0x10) != 0 || (sourceBytes == 0 && !sourceImport) || sourceBytes > maximum)
                Fail("PATH_LIMIT");
            string actual = HeldDigest(source,sourceBytes);
            if (actual != expected) Fail("PATH_CHANGED");
            // The parent is pinned separately from the source's anchor; no
            // directory borrowed from an OCR route can become an output target.
            using (PathLease parent = Open(Parent(destination),0x80u,3u,targetAnchor,targetAnchorIdentity)) {
                if ((parent.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED");
            }
            string createdIdentity = null;
            try {
                using (PathLease target = Open(destination,0x40000000u,1u,targetAnchor,targetAnchorIdentity)) {
                    createdIdentity = Identity(target.Info);
                    if ((target.Info.Attributes & 0x10) != 0) Fail("PATH_DENIED");
                    if (!SetFilePointerEx(source.Handle,0L,IntPtr.Zero,0)) NativeFailure();
                    using (FileStream reader = new FileStream(source.Handle,FileAccess.Read))
                    using (FileStream writer = new FileStream(target.Handle,FileAccess.Write)) {
                        byte[] chunk = new byte[65536]; int got; long count = 0;
                        while ((got = reader.Read(chunk,0,chunk.Length)) > 0) {
                            count += got; if (count > maximum) Fail("PATH_LIMIT");
                            writer.Write(chunk,0,got);
                        }
                        if (count != sourceBytes) Fail("PATH_CHANGED");
                        writer.Flush(true);
                        if (sourceImport) {
                            // Migration copies are readonly before the creation handle closes.
                            byte[] basic = new byte[40]; basic[32] = 1;
                            if (!SetFileInformationByHandle(target.Handle,0,basic,40)) NativeFailure();
                        }
                    }
                }
            } catch {
                if (createdIdentity != null) {
                    try { RemoveOne(destination,createdIdentity,targetAnchor,targetAnchorIdentity); }
                    catch { Fail("PATH_IO"); }
                }
                throw;
            }
            return new Dictionary<string, object> { {"bytes",sourceBytes}, {"sha256",actual},
                                                    {"identity",createdIdentity} };
        }
    }
    // The parent remains pinned through promotion. Unlike a
    // path-based temporary writer, no payload is emitted before these handles
    // reject reparse points, hard links and a changed pre-state.
    static object AtomicWrite(Dictionary<string, object> input, string path, string anchor, string anchorIdentity, string identity) {
        path = Validate(path);
        string mode = Str(input,"access");
        if (mode != "create" && mode != "replace") Fail("PATH_PROTOCOL");
        byte[] payload = Convert.FromBase64String(Str(input,"data"));
        if (payload.Length > 1048576) Fail("PATH_LIMIT");
        using (PathLease parent = Open(Parent(path),0x80u,3u,anchor,anchorIdentity)) {
            if ((parent.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED");
            PathLease previous = null;
            try {
                if (mode == "replace") {
                    if (identity == null) Fail("PATH_PROTOCOL");
                    long expectedBytes = Long(input,"expectedBytes");
                    string expectedSha256 = Str(input,"expectedSha256");
                    if (!Regex.IsMatch(expectedSha256,"^[a-f0-9]{64}$")) Fail("PATH_PROTOCOL");
                    previous = Open(path,0x80000000u,3u,anchor,anchorIdentity);
                    Expected(previous,identity);
                    if ((previous.Info.Attributes & 0x10) != 0) Fail("PATH_DENIED");
                    if (Size(previous.Info) != expectedBytes) Fail("PATH_CHANGED");
                    using (SHA256 hash = SHA256.Create()) {
                        byte[] chunk = new byte[65536]; long remaining = expectedBytes;
                        while (remaining > 0) {
                            uint got; uint want = (uint)Math.Min(remaining,(long)chunk.Length);
                            if (!ReadFile(previous.Handle,chunk,want,out got,IntPtr.Zero)) NativeFailure();
                            if (got == 0) Fail("PATH_CHANGED");
                            hash.TransformBlock(chunk,0,(int)got,null,0); remaining -= got;
                        }
                        hash.TransformFinalBlock(new byte[0],0,0);
                        if (BitConverter.ToString(hash.Hash).Replace("-","").ToLowerInvariant() != expectedSha256) Fail("PATH_CHANGED");
                    }
                } else if (identity != null || input.ContainsKey("expectedBytes") || input.ContainsKey("expectedSha256")) Fail("PATH_PROTOCOL");
                string temporary = Parent(path) + "\\.wb05-" + Guid.NewGuid().ToString("N") + ".tmp";
                using (PathLease staged = Open(temporary,0x40010080u,1u,anchor,anchorIdentity)) {
                    bool promoted = false;
                    try {
                        uint written;
                        if (!WriteFile(staged.Handle,payload,(uint)payload.Length,out written,IntPtr.Zero)) NativeFailure();
                        if (written != payload.Length) Fail("PATH_IO");
                        if (!FlushFileBuffers(staged.Handle)) NativeFailure();
                        byte[] name = Encoding.Unicode.GetBytes(@"\\?\" + path);
                        int offset = 2 * IntPtr.Size + 4; byte[] rename = new byte[offset + name.Length + 2];
                        // Windows replacement requires the destination handle to
                        // close. The parent stays pinned and promotion replaces a
                        // directory entry, never writes through a substituted link.
                        if (previous != null) { previous.Dispose(); previous = null; }
                        if (mode == "replace") rename[0] = 1;
                        Array.Copy(BitConverter.GetBytes(name.Length),0,rename,2*IntPtr.Size,4);
                        Array.Copy(name,0,rename,offset,name.Length);
                        if (!SetFileInformationByHandle(staged.Handle,3,rename,(uint)rename.Length)) NativeFailure();
                        promoted = true;
                        return new Dictionary<string, object> {{"bytes",payload.Length},{"identity",Identity(staged.Info)}};
                    } finally {
                        if (!promoted && !SetFileInformationByHandle(staged.Handle,4,new byte[] {1},1)) NativeFailure();
                    }
                }
            } finally { if (previous != null) previous.Dispose(); }
        }
    }
    static object Execute(Dictionary<string, object> input) {
        var allowed = new HashSet<string> {"id","op","path","identity","anchor","anchorIdentity","maxBytes","prefixBytes","offset","chunkBytes","data","sid","access","destination","destinationAnchor","destinationAnchorIdentity","expectedSha256","expectedBytes","expectedDigest","leaseId","leases","sourceAnchor","sourceAnchorIdentity","files","manifestData","activationData","activationPath","operationPath"};
        foreach (string key in input.Keys) if (!allowed.Contains(key)) Fail("PATH_PROTOCOL");
        string op = Str(input,"op"), path = Str(input,"path"), anchor = Str(input,"anchor",true), anchorIdentity = Str(input,"anchorIdentity",true);
        string identity = Str(input,"identity",true);
        if ((anchor == null) != (anchorIdentity == null)) Fail("PATH_PROTOCOL");
        if (op == "held-stats") return HeldStatistics();
        if (op == "list-names") {
            using (PathLease directory=Open(path,0x80u,3u,anchor,anchorIdentity)) {
                Expected(directory,identity); if((directory.Info.Attributes&0x10)==0)Fail("PATH_DENIED");
                return new Dictionary<string,object>{{"names",Children(directory.Path).ToArray()}};
            }
        }
        if (op == "commit-publication-held") return CommitPublicationHeld(input,path,anchor,anchorIdentity);
        foreach (string key in new string[]{"sourceAnchor","sourceAnchorIdentity","files","manifestData","activationData","activationPath","operationPath"})
            if (input.ContainsKey(key)) Fail("PATH_PROTOCOL");
        if (op == "begin-held-upload" || op == "write-held-upload" || op == "finish-held-upload" || op == "cancel-held-upload")
            return UploadOperation(input,op,path,anchor,anchorIdentity);
        if (op == "hold-file" || op == "hold-owned-file" || op == "delete-held" || op == "hold-source-file" || op == "read-held-file" || op == "open-held-file" || op == "create-held-file" || op == "activate-held" || op == "release-held" || op == "read-held-bytes" || op == "read-held-chunk")
            return GenerationOperation(input,op,path,anchor,anchorIdentity,identity);
        if (input.ContainsKey("leaseId") || input.ContainsKey("leases")) Fail("PATH_PROTOCOL");
        if (op == "remove" || op == "remove-empty") return Remove(path,identity,anchor,anchorIdentity,op == "remove-empty");
        if (op == "copy-new" || op == "copy-source-new")
            return CopyNew(input,path,anchor,anchorIdentity,identity,op == "copy-source-new");
        if (op == "atomic-write") return AtomicWrite(input,path,anchor,anchorIdentity,identity);
        if (op == "move-new") {
            string destination = Validate(Str(input,"destination"));
            // Only a same-parent insertion; never replace even an empty destination.
            if (!String.Equals(Parent(Validate(path)),Parent(destination),StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
            bool verifyBytes = input.ContainsKey("expectedBytes") || input.ContainsKey("expectedDigest");
            using (PathLease source = Open(path,verifyBytes?0x80010080u:0x10080u,3u,anchor,anchorIdentity)) {
                Expected(source,identity);
                if (verifyBytes) {
                    long bytes = Long(input,"expectedBytes");
                    if (bytes > MaxPublicationFile || Size(source.Info) != bytes ||
                        HeldDigest(source,bytes) != Str(input,"expectedDigest")) Fail("PATH_CHANGED");
                }
                byte[] name = Encoding.Unicode.GetBytes(@"\\?\" + destination);
                int offset = 2 * IntPtr.Size + 4; byte[] data = new byte[offset + name.Length + 2];
                Array.Copy(BitConverter.GetBytes(name.Length),0,data,2*IntPtr.Size,4); Array.Copy(name,0,data,offset,name.Length);
                if (!SetFileInformationByHandle(source.Handle,3,data,(uint)data.Length)) NativeFailure();
            }
            return new Dictionary<string, object> {{"applied",true}};
        }
        if (op == "mkdir") {
            path = Validate(path);
            using (PathLease parent = Open(Parent(path), 0x80, 3, anchor, anchorIdentity)) {
                if (!CreateDirectoryW(@"\\?\" + path, IntPtr.Zero)) NativeFailure();
                using (PathLease created = Open(path, 0x80, 3, anchor, anchorIdentity)) return Info(created);
            }
        }
        if (op != "inspect" && op != "read" && op != "read-chunk" && op != "hash" && op != "write" && op != "append" && op != "acl-grant" && op != "acl-revoke" && op != "acl-recover" && op != "acl-check" && op != "lock" && op != "unlock") Fail("PATH_PROTOCOL");
        if (input.ContainsKey("prefixBytes") && op != "read") Fail("PATH_PROTOCOL");
        if ((input.ContainsKey("offset") || input.ContainsKey("chunkBytes")) && op != "read-chunk") Fail("PATH_PROTOCOL");
        byte[] writeBytes = null;
        if (op == "write") { writeBytes = Convert.FromBase64String(Str(input,"data")); if (writeBytes.Length > 1048576) Fail("PATH_LIMIT"); }
        // Append needs to both read the file (for CAS) and write it (at EOF), so
        // the single handle carries FILE_READ_DATA | FILE_APPEND_DATA rather than
        // the append bit alone; a second open for the read would be a second path
        // resolution and the window this op exists to close.  It keeps
        // OPEN_EXISTING: `write` owns first creation, so "append" can never mean
        // "start a new file and call it the same ledger".
        uint rights = op == "read" || op == "read-chunk" || op == "hash" ? 0x80000000u : op == "write" ? 0x40000000u : op == "append" ? 0x80000004u : 0x80u;
        using (PathLease lease = Open(path, rights, op == "write" ? 1u : 3u, anchor, anchorIdentity)) {
            Expected(lease, identity);
            if (op == "inspect") return Info(lease);
            if (op == "append") return Append(lease, input);
            if (op == "lock" || op == "unlock") return Lock(lease,input);
            if (op == "acl-grant" || op == "acl-revoke" || op == "acl-recover" || op == "acl-check") return Acl(lease, input, op != "acl-grant");
            if ((lease.Info.Attributes & 0x10) != 0) Fail("PATH_DENIED");
            if (op == "write") {
                using (FileStream stream = new FileStream(lease.Handle, FileAccess.Write)) { stream.Write(writeBytes,0,writeBytes.Length); stream.Flush(true); }
                return new Dictionary<string, object> {{"bytes", writeBytes.Length}};
            }
            bool largeChunkRead=(op=="read-chunk"||op=="hash")&&(Path.GetFileName(path)=="ocr.json"||op=="read-chunk");
            int readLimit = largeChunkRead ? 67108864 : op == "hash" ? MaxSourceFileBytes : 32 * 1024 * 1024;
            long maximum = Number(input,"maxBytes",readLimit); if (Size(lease.Info) > maximum) Fail("PATH_LIMIT");
            using (FileStream stream = new FileStream(lease.Handle, FileAccess.Read)) {
                if (op == "hash") { using (SHA256 hash = SHA256.Create()) return new Dictionary<string, object> {{"sha256", BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant()}}; }
                if (op == "read-chunk") {
                    long position = Long(input,"offset"); int chunk = Number(input,"chunkBytes",1048576);
                    if (position + chunk > Size(lease.Info)) Fail("PATH_LIMIT");
                    stream.Position = position;
                    byte[] part = new byte[chunk]; int filled = 0;
                    while (filled < part.Length) { int n = stream.Read(part,filled,part.Length-filled); if (n == 0) Fail("PATH_CHANGED"); filled += n; }
                    return new Dictionary<string, object> {{"data", Convert.ToBase64String(part)}};
                }
                object prefixRaw; bool prefix = input.TryGetValue("prefixBytes", out prefixRaw);
                if (!prefix && maximum > 1048576) Fail("PATH_LIMIT");
                int length = prefix ? Number(input,"prefixBytes",1024) : (int)Size(lease.Info);
                if (prefix && Size(lease.Info) < length) Fail("PATH_LIMIT");
                byte[] data = new byte[length]; int offset = 0;
                while (offset < data.Length) { int n = stream.Read(data,offset,data.Length-offset); if (n == 0) Fail("PATH_CHANGED"); offset += n; }
                return new Dictionary<string, object> {{"data", Convert.ToBase64String(data)}};
            }
        }
    }
    public static int Main() {
        Console.InputEncoding = new UTF8Encoding(false,true); Console.OutputEncoding = new UTF8Encoding(false,true);
        JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 12582912, RecursionLimit = 12 };
        try { while (true) {
            // Bound the frame before allocation; Console.ReadLine is unbounded.
            StringBuilder line = new StringBuilder(); int ch;
            while ((ch = Console.Read()) != -1 && ch != '\n') { if (line.Length >= 12582912) return 2; line.Append((char)ch); }
            if (ch == -1) return line.Length == 0 ? 0 : 2;
            string id = null; object result;
            try {
                var request = json.Deserialize<Dictionary<string,object>>(line.ToString()); id = Str(request,"id"); Guid guid;
                if (line.Length > 2097152 && Str(request,"op") != "commit-publication-held") Fail("PATH_LIMIT");
                if (!Guid.TryParseExact(id,"D",out guid)) Fail("PATH_PROTOCOL");
                result = new Dictionary<string,object> {{"id",id},{"ok",true},{"result",Execute(request)}};
            } catch (PathFailure error) { result = new Dictionary<string,object> {{"id",id},{"ok",false},{"code",error.Message}}; }
            catch { result = new Dictionary<string,object> {{"id",id},{"ok",false},{"code","PATH_IO"}}; }
            Console.WriteLine(json.Serialize(result)); Console.Out.Flush();
        } } finally { ReleaseHeldFiles(); }
    }
}
}
