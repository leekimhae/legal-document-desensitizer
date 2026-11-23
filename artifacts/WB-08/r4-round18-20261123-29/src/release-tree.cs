using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace Wb08.R18
{
    public sealed class ManifestPin
    {
        public string Path { get; internal set; }
        public long Bytes { get; internal set; }
        public string Sha256 { get; internal set; }
    }

    public sealed class ReleaseTree
    {
        public string Root { get; internal set; }
        public long FileCount { get; internal set; }
        public long DirectoryCount { get; internal set; }
        public long ByteLength { get; internal set; }
        public string TreeSha256 { get; internal set; }
        public ManifestPin[] Manifests { get; internal set; }
    }

    public static class ReleaseTrees
    {
        private const string ManifestName = "\u4fbf\u643a\u6e05\u5355.json";
        private const string Prefix = "PaddleCandidate-";
        public const string Algorithm = "WB08-RELEASE-TREE-METADATA-V1";

        public static ReleaseTree[] Capture(string parent)
        {
            var directory = new DirectoryInfo(parent);
            for (DirectoryInfo current = directory; current != null; current = current.Parent)
                DemandOrdinary(current);

            DirectoryInfo[] roots = directory.GetDirectories(Prefix + "*", SearchOption.TopDirectoryOnly);
            Array.Sort(roots, (a, b) => StringComparer.Ordinal.Compare(a.Name, b.Name));
            var trees = new List<ReleaseTree>(roots.Length);
            foreach (DirectoryInfo root in roots)
                if (root.Name.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase))
                    trees.Add(Snapshot(root));
            return trees.ToArray();
        }

        private static ReleaseTree Snapshot(DirectoryInfo root)
        {
            var tree = new ReleaseTree { Root = root.FullName };
            var manifests = new List<ManifestPin>();
            var directories = new Queue<DirectoryInfo>();
            directories.Enqueue(root);
            int prefixLength = root.FullName.Length + 1;
            using (var hash = SHA256.Create())
            using (var stream = new CryptoStream(Stream.Null, hash, CryptoStreamMode.Write))
            using (var writer = new BinaryWriter(stream, new UTF8Encoding(false, true), true))
            {
                writer.Write(Algorithm);
                while (directories.Count != 0)
                {
                    DirectoryInfo parent = directories.Dequeue();
                    parent.Refresh();
                    DemandOrdinary(parent);
                    FileSystemInfo[] entries = parent.GetFileSystemInfos();
                    // NTFS can update the cached directory timestamp during its first enumeration.
                    parent.Refresh();
                    DemandOrdinary(parent);
                    string relativeParent = parent == root ? String.Empty : parent.FullName.Substring(prefixLength);
                    WriteEntry(writer, parent, relativeParent, 0);
                    tree.DirectoryCount++;
                    Array.Sort(entries, (a, b) => StringComparer.Ordinal.Compare(a.Name, b.Name));
                    foreach (FileSystemInfo entry in entries)
                    {
                        // Directory enumeration returns attributes, timestamp and file length together.
                        var child = entry as DirectoryInfo;
                        var file = entry as FileInfo;
                        DemandOrdinary(entry);
                        if (child != null)
                        {
                            directories.Enqueue(child);
                        }
                        else
                        {
                            long length = file.Length;
                            WriteEntry(writer, file, file.FullName.Substring(prefixLength), length);
                            tree.FileCount++;
                            tree.ByteLength = checked(tree.ByteLength + length);
                            if (String.Equals(entry.Name, ManifestName, StringComparison.Ordinal))
                                manifests.Add(PinManifest(file, length));
                        }
                    }
                }
                writer.Flush();
                stream.FlushFinalBlock();
                tree.TreeSha256 = Hex(hash.Hash);
            }
            tree.Manifests = manifests.ToArray();
            return tree;
        }

        private static void WriteEntry(BinaryWriter writer, FileSystemInfo entry, string relative, long length)
        {
            writer.Write(relative);
            writer.Write((int)entry.Attributes);
            writer.Write(entry.LastWriteTimeUtc.Ticks);
            writer.Write(length);
        }

        private static void DemandOrdinary(FileSystemInfo entry)
        {
            FileAttributes attributes = entry.Attributes;
            if (attributes == (FileAttributes)(-1))
                throw new IOException("R18_RELEASE_ENTRY_MISSING");
            if ((attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("R18_RELEASE_REPARSE");
        }

        private static ManifestPin PinManifest(FileInfo file, long length)
        {
            DateTime timestamp = file.LastWriteTimeUtc;
            FileAttributes attributes = file.Attributes;
            file.Refresh();
            DemandOrdinary(file);
            string sha256;
            using (var stream = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var hash = SHA256.Create())
            {
                if (stream.Length != length)
                    throw new IOException("R18_RELEASE_MANIFEST_CHANGED");
                sha256 = Hex(hash.ComputeHash(stream));
            }
            file.Refresh();
            DemandOrdinary(file);
            if (file.Length != length || file.LastWriteTimeUtc != timestamp || file.Attributes != attributes)
                throw new IOException("R18_RELEASE_MANIFEST_CHANGED");
            return new ManifestPin { Path = file.FullName, Bytes = length, Sha256 = sha256 };
        }

        private static string Hex(byte[] bytes)
        {
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }
    }
}
