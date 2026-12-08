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
        internal bool MayDelete;
        internal bool ChunkReadable;
    }
    sealed class HeldUpload {
        internal string Id, Path, Anchor, AnchorIdentity, Digest;
        internal byte[] Bytes;
        internal int Written;
    }
    static readonly Dictionary<string,HeldFile> HeldFiles = new Dictionary<string,HeldFile>();
    const int HeldLimit = 20480;
    const int HeldChunkBytes = 1024 * 1024;
    const int CaseContainerMaxBytes = 132 * HeldChunkBytes;
    static HeldUpload CurrentUpload;
    static Dictionary<string,object> HeldStatistics() {
        using(var process=System.Diagnostics.Process.GetCurrentProcess())return new Dictionary<string,object>{
            {"leases",HeldFiles.Count},{"handles",process.HandleCount},{"privateBytes",process.PrivateMemorySize64},
            {"workingSet",process.WorkingSet64},{"peakWorkingSet",process.PeakWorkingSet64}};
    }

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
    static void VerifyHeldIdentity(HeldFile held) {
        FileInfo actual = Check(held.Lease.Handle,held.Lease.Path);
        if (Identity(actual) != Identity(held.Lease.Info) || Size(actual) != held.Bytes) Fail("PATH_CHANGED");
    }
    static void VerifyHeld(HeldFile held) {
        VerifyHeldIdentity(held);
        if (HeldDigest(held.Lease,held.Bytes) != held.Digest) Fail("PATH_CHANGED");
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
    static byte[] ReadHeldBytes(PathLease lease, int length, long position = 0) {
        if (length < 0 || length > HeldChunkBytes) Fail("PATH_LIMIT");
        if (!SetFilePointerEx(lease.Handle,position,IntPtr.Zero,0)) NativeFailure();
        byte[] bytes = new byte[length]; int offset = 0;
        while (offset < length) {
            uint read; byte[] chunk = new byte[Math.Min(length-offset,65536)];
            if (!ReadFile(lease.Handle,chunk,(uint)chunk.Length,out read,IntPtr.Zero)) NativeFailure();
            if (read == 0) Fail("PATH_CHANGED");
            Array.Copy(chunk,0,bytes,offset,(int)read); offset += (int)read;
        }
        return bytes;
    }
    static void DeleteOwnedTemporary(PathLease lease) {
        if (!SetFileInformationByHandle(lease.Handle,4,new byte[]{1},1)) NativeFailure();
    }
    static object UploadOperation(Dictionary<string,object> input, string op, string path, string anchor, string anchorIdentity) {
        if (op == "begin-held-upload") {
            if (CurrentUpload != null) Fail("PATH_BUSY");
            if (anchor == null || anchorIdentity == null) Fail("PATH_PROTOCOL");
            path = Validate(path);
            if (String.Equals(path,Validate(anchor),StringComparison.OrdinalIgnoreCase)) Fail("PATH_DENIED");
            int length = Number(input,"expectedBytes",CaseContainerMaxBytes);
            if (length <= HeldChunkBytes) Fail("PATH_LIMIT");
            string digest = Str(input,"expectedSha256");
            if (!Regex.IsMatch(digest,"^[a-f0-9]{64}$")) Fail("PATH_PROTOCOL");
            using (PathLease parent = Open(Parent(path),0x80u,3u,anchor,anchorIdentity)) {
                if ((parent.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED");
                CurrentUpload = new HeldUpload { Id=Guid.NewGuid().ToString("D"),Path=path,Anchor=parent.Path,
                    AnchorIdentity=Identity(parent.Info),Digest=digest,Bytes=new byte[length] };
            }
            return new Dictionary<string,object>{{"leaseId",CurrentUpload.Id}};
        }
        string key = LeaseId(input);
        HeldUpload upload = CurrentUpload;
        if (upload == null || upload.Id != key) Fail("PATH_EXPIRED");
        if (op == "cancel-held-upload") {
            CurrentUpload = null;
            return new Dictionary<string,object>{{"applied",true}};
        }
        if (op == "write-held-upload") {
            if (Long(input,"offset") != upload.Written) Fail("PATH_CHANGED");
            byte[] chunk = Convert.FromBase64String(Str(input,"data"));
            if (chunk.Length < 1 || chunk.Length > HeldChunkBytes || chunk.Length > upload.Bytes.Length-upload.Written)
                Fail("PATH_LIMIT");
            Array.Copy(chunk,0,upload.Bytes,upload.Written,chunk.Length);
            upload.Written += chunk.Length;
            return new Dictionary<string,object>{{"bytes",upload.Written}};
        }
        CurrentUpload = null;
        if (upload.Written != upload.Bytes.Length) Fail("PATH_CHANGED");
        using (SHA256 hash = SHA256.Create()) if (Hex(hash.ComputeHash(upload.Bytes)) != upload.Digest) Fail("PATH_CHANGED");
        return GenerationOperation(input,"create-held-file",upload.Path,upload.Anchor,upload.AnchorIdentity,null,upload.Bytes);
    }
    static object GenerationOperation(Dictionary<string,object> input, string op, string path,
        string anchor, string anchorIdentity, string identity, byte[] uploadedBytes = null) {
        if (op == "read-held-chunk") {
            string key=LeaseId(input);HeldFile held;if(!HeldFiles.TryGetValue(key,out held))Fail("PATH_EXPIRED");
            if (!held.ChunkReadable) Fail("PATH_DENIED");
            long offset = Long(input,"offset"); int count = Number(input,"chunkBytes",HeldChunkBytes);
            if (offset + count > held.Bytes) Fail("PATH_LIMIT");
            VerifyHeldIdentity(held);
            return new Dictionary<string,object>{{"data",Convert.ToBase64String(ReadHeldBytes(held.Lease,count,offset))}};
        }
        if (op == "read-held-bytes") {
            string key=LeaseId(input);HeldFile held;if(!HeldFiles.TryGetValue(key,out held))Fail("PATH_EXPIRED");
            if (held.Bytes > 1048576) Fail("PATH_LIMIT");
            VerifyHeld(held);return new Dictionary<string,object>{{"data",Convert.ToBase64String(ReadHeldBytes(held.Lease,(int)held.Bytes))}};
        }
        if (op == "delete-held") {
            string key=LeaseId(input);HeldFile held;
            if(!HeldFiles.TryGetValue(key,out held))Fail("PATH_EXPIRED");
            if(!held.MayDelete)Fail("PATH_DENIED");VerifyHeld(held);DeleteOwnedTemporary(held.Lease);
            HeldFiles.Remove(key);held.Lease.Dispose();return new Dictionary<string,object>{{"applied",true}};
        }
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
        PathLease lease = null, parent = null;
        bool retained = false, created = op == "create-held-file", chunked = op == "open-held-file";
        bool observed = chunked || op == "read-held-file";
        try {
            byte[] bytes = null;
            if (created) {
                bytes = uploadedBytes ?? Convert.FromBase64String(Str(input,"data"));
                if (bytes.Length > (uploadedBytes == null ? HeldChunkBytes : CaseContainerMaxBytes)) Fail("PATH_LIMIT");
            } else if (!observed && identity == null) Fail("PATH_PROTOCOL");
            if (observed) {
                parent = Open(Parent(path),0x80u,3u,anchor,anchorIdentity);
                if ((parent.Info.Attributes & 0x10) == 0) Fail("PATH_DENIED");
            }
            try { lease = Open(path,created ? 0xc0010080u : op == "hold-owned-file" ? 0x80010000u : 0x80000000u,created ? 1u : 3u,anchor,anchorIdentity,observed); }
            catch (PathFailure error) {
                if (observed && error.Message == "PATH_ABSENT") return new Dictionary<string,object>{{"present",false}};
                throw;
            }
            Expected(lease,identity);
            if ((lease.Info.Attributes & 0x10) != 0) Fail("PATH_DENIED");
            long length;
            if (created) { WriteHeld(lease,bytes); length = bytes.Length; }
            else if (observed) {
                length = Size(lease.Info);
                int maximum = chunked ? Number(input,"maxBytes",CaseContainerMaxBytes) : HeldChunkBytes;
                if (length > maximum) Fail("PATH_LIMIT");
            } else {
                length = Long(input,"expectedBytes");
                long maximum = op == "hold-source-file" ? MaxSourceFileBytes : MaxPublicationFile;
                if (length > maximum || Size(lease.Info) > maximum) Fail("PATH_LIMIT");
                if (Size(lease.Info) != length) Fail("PATH_CHANGED");
            }
            string digest = HeldDigest(lease,length);
            if (!created && !observed) {
                string expected = Str(input,"expectedSha256");
                if (!Regex.IsMatch(expected,"^[a-f0-9]{64}$")) Fail("PATH_PROTOCOL");
                if (digest != expected) Fail("PATH_CHANGED");
            }
            // Refresh metadata after writing, through the same handle.
            lease.Info = Check(lease.Handle,path);
            if (Size(lease.Info) != length) Fail("PATH_CHANGED");
            string id = Guid.NewGuid().ToString("D");
            var held = new HeldFile {Lease=lease,Bytes=length,Digest=digest,MayDelete=created || op == "hold-owned-file",ChunkReadable=chunked || op == "hold-file"};
            var result = HeldInfo(id,held);
            if (observed) {
                result.Add("present",true);
                if (!chunked) result.Add("data",Convert.ToBase64String(ReadHeldBytes(lease,(int)length)));
            }
            // A failed second read must not leave an undisclosed lease behind.
            HeldFiles.Add(id,held); retained = true;
            return result;
        } finally {
            if (parent != null) parent.Dispose();
            if (lease != null && !retained) {
                try { if (created) DeleteOwnedTemporary(lease); } finally { lease.Dispose(); }
            }
        }
    }
    static object ActivateHeld(Dictionary<string,object> input, string path, string anchor, string anchorIdentity) {
        if (HeldFiles.Count >= HeldLimit) Fail("PATH_LIMIT");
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
            PathLease staged = Open(temporary,0xc0010080u,1u,anchor,anchorIdentity);
            bool inserted = false, retained = false;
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
                    staged.Path = path; staged.Info = Check(staged.Handle,path);
                    string id = Guid.NewGuid().ToString("D");
                    var held = new HeldFile {Lease=staged,Bytes=bytes.Length,Digest=digest};
                    HeldFiles.Add(id,held); retained = true; return HeldInfo(id,held);
                } finally {
                    if (!retained) {
                        try { if (!inserted) DeleteOwnedTemporary(staged); } finally { staged.Dispose(); }
                    }
                }
        }
    }
}
}
