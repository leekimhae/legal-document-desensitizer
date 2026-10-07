using System;
using System.Collections;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace CaseRedactor.Paths {
public static partial class Broker {
    sealed class HeldFile {
        internal PathLease Lease;
        internal string Digest;
        internal long Bytes;
    }
    static readonly Dictionary<string,HeldFile> HeldFiles = new Dictionary<string,HeldFile>();
    const int HeldLimit = 6144;

    static string Hex(byte[] value) { return BitConverter.ToString(value).Replace("-","").ToLowerInvariant(); }
    static string HeldDigest(PathLease lease, long length) {
        if (!SetFilePointerEx(lease.Handle,0,IntPtr.Zero,0)) NativeFailure();
        using (SHA256 hash = SHA256.Create()) {
            byte[] buffer = new byte[65536]; long remaining = length;
            while (remaining > 0) {
                uint read, want = (uint)Math.Min(remaining,buffer.Length);
                if (!ReadFile(lease.Handle,buffer,want,out read,IntPtr.Zero)) NativeFailure();
                if (read == 0) Fail("PATH_CHANGED");
                hash.TransformBlock(buffer,0,(int)read,null,0); remaining -= read;
            }
            hash.TransformFinalBlock(new byte[0],0,0); return Hex(hash.Hash);
        }
    }
    static void VerifyHeld(HeldFile held) {
        FileInfo actual = Check(held.Lease.Handle,held.Lease.Path);
        if (Identity(actual) != Identity(held.Lease.Info) || Size(actual) != held.Bytes ||
            HeldDigest(held.Lease,held.Bytes) != held.Digest) Fail("PATH_CHANGED");
    }
    static Dictionary<string,object> HeldInfo(string id, HeldFile held) {
        return new Dictionary<string,object> {{"leaseId",id},{"identity",Identity(held.Lease.Info)},
            {"bytes",held.Bytes},{"sha256",held.Digest}};
    }
    static string LeaseId(Dictionary<string,object> input) {
        string id = Str(input,"leaseId"); Guid guid;
        if (!Guid.TryParseExact(id,"D",out guid)) Fail("PATH_PROTOCOL"); return id;
    }
    static void ReleaseHeldFiles() {
        foreach (HeldFile held in HeldFiles.Values) held.Lease.Dispose(); HeldFiles.Clear();
    }
    static void WriteHeld(PathLease lease, byte[] bytes) {
        uint written;
        if (!WriteFile(lease.Handle,bytes,(uint)bytes.Length,out written,IntPtr.Zero)) NativeFailure();
        if (written != bytes.Length) Fail("PATH_IO");
        if (!FlushFileBuffers(lease.Handle)) NativeFailure();
    }
    static void DeleteOwnedTemporary(PathLease lease) {
        if (!SetFileInformationByHandle(lease.Handle,4,new byte[]{1},1)) NativeFailure();
    }
    static object GenerationOperation(Dictionary<string,object> input, string op, string path,
        string anchor, string anchorIdentity, string identity) {
        if (op == "release-held") {
            string key = LeaseId(input); HeldFile held;
            if (HeldFiles.TryGetValue(key,out held)) { HeldFiles.Remove(key); held.Lease.Dispose(); }
            return new Dictionary<string,object> {{"applied",true}};
        }
        if (anchor == null || anchorIdentity == null) Fail("PATH_PROTOCOL");
        path = Validate(path);
        // A file is never its own directory grant. Reject before CREATE_NEW,
        // otherwise anchor validation would occur after this leaf was created.
        if (String.Equals(path,Validate(anchor),StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
        if (op == "activate-held") return ActivateHeld(input,path,anchor,anchorIdentity);
        if (HeldFiles.Count >= HeldLimit) Fail("PATH_LIMIT");
        PathLease lease = null; bool retained = false, created = op == "create-held-file";
        try {
            byte[] bytes = null;
            if (created) {
                bytes = Convert.FromBase64String(Str(input,"data"));
                if (bytes.Length > 1048576) Fail("PATH_LIMIT");
            } else if (identity == null) Fail("PATH_PROTOCOL");
            lease = Open(path,created ? 0xc0010080u : 0x80000000u,created ? 1u : 3u,anchor,anchorIdentity);
            Expected(lease,identity);
            if ((lease.Info.Attributes & 0x10) != 0) Fail("PATH_DENIED");
            long length;
            if (created) { WriteHeld(lease,bytes); length = bytes.Length; }
            else {
                length = Long(input,"expectedBytes");
                if (length > 1048576) Fail("PATH_LIMIT");
                if (Size(lease.Info) != length) Fail("PATH_CHANGED");
            }
            string digest = HeldDigest(lease,length);
            if (!created) {
                string expected = Str(input,"expectedSha256");
                if (!Regex.IsMatch(expected,"^[a-f0-9]{64}$")) Fail("PATH_PROTOCOL");
                if (digest != expected) Fail("PATH_CHANGED");
            }
            // Refresh metadata after writing, through the same handle.
            lease.Info = Check(lease.Handle,path);
            if (Size(lease.Info) != length) Fail("PATH_CHANGED");
            string id = Guid.NewGuid().ToString("D");
            var held = new HeldFile {Lease=lease,Bytes=length,Digest=digest};
            HeldFiles.Add(id,held); retained = true; return HeldInfo(id,held);
        } finally {
            if (lease != null && !retained) {
                try { if (created) DeleteOwnedTemporary(lease); } finally { lease.Dispose(); }
            }
        }
    }
    static object ActivateHeld(Dictionary<string,object> input, string path, string anchor, string anchorIdentity) {
        byte[] bytes = Convert.FromBase64String(Str(input,"data"));
        if (bytes.Length > 4096 || bytes.Length == 0) Fail("PATH_LIMIT");
        object raw; if (!input.TryGetValue("leases",out raw)) Fail("PATH_PROTOCOL");
        var ids = raw as ArrayList;
        if (ids == null || ids.Count == 0 || ids.Count > HeldLimit) Fail("PATH_PROTOCOL");
        var unique = new HashSet<string>();
        foreach (object item in ids) {
            string id = item as string; HeldFile held;
            if (id == null || !unique.Add(id)) Fail("PATH_PROTOCOL");
            if (!HeldFiles.TryGetValue(id,out held)) Fail("PATH_EXPIRED");
            VerifyHeld(held);
        }
        using (PathLease parent = Open(Parent(path),0x80u,3u,anchor,anchorIdentity)) {
            if ((parent.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED");
            string temporary = Parent(path) + "\\.activation-" + Guid.NewGuid().ToString("N") + ".tmp";
            using (PathLease staged = Open(temporary,0xc0010080u,1u,anchor,anchorIdentity)) {
                bool inserted = false;
                try {
                    WriteHeld(staged,bytes);
                    string digest = HeldDigest(staged,bytes.Length);
                    using (SHA256 hash = SHA256.Create()) if (digest != Hex(hash.ComputeHash(bytes))) Fail("PATH_CHANGED");
                    byte[] name = Encoding.Unicode.GetBytes(@"\\?\" + path);
                    int offset = 2 * IntPtr.Size + 4;
                    byte[] rename = new byte[offset + name.Length + 2];
                    // ReplaceIfExists remains zero. All source/data leases stay open.
                    Array.Copy(BitConverter.GetBytes(name.Length),0,rename,2*IntPtr.Size,4);
                    Array.Copy(name,0,rename,offset,name.Length);
                    if (!SetFileInformationByHandle(staged.Handle,3,rename,(uint)rename.Length)) NativeFailure();
                    inserted = true;
                    return new Dictionary<string,object> {{"identity",Identity(staged.Info)},
                        {"bytes",bytes.Length},{"sha256",digest}};
                } finally { if (!inserted) DeleteOwnedTemporary(staged); }
            }
        }
    }
}
}
