using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace CaseRedactor.Installer {
    public static class InstallerConstants {
        public const string TrailerMagic = "CRSETUP1";
        public const int FooterSize = 56;
        public const uint FooterVersion = 1;
        public const string DefaultProductName = "材料脱敏助手";
        public const string DefaultPublisher = "金桥百信（深圳）律师事务所 李金海";
        public const string DefaultInstallFolderName = "CaseRedactor";
        public const string DefaultUninstallRegSubkey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\CaseRedactor";
        public const string UninstallerExeName = "卸载程序.exe";
        public const string InstallManifestName = "install-manifest.json";
        public const string LauncherExeName = DefaultProductName + ".exe";
        public const string PortableManifestName = "便携清单.json";
        public const int ExitOk = 0;
        public const int ExitError = 1;
        public const int ExitIntegrityFailed = 2;
        public const int ExitAppRunning = 3;
        public const int ExitUnsafePath = 4;
        public const int ExitCancelled = 5;
    }

    public class InstallerMetadata {
        public int schemaVersion;
        public string productName;
        public string publisher;
        public string appVersion;
        public string archiveRoot;
        public string payloadSha256;
        public long payloadBytes;
        public long unpackedBytes;
        public int payloadEntries;
        public string uninstallerSha256;
        public long uninstallerBytes;
        public string defaultInstallSubdir;
        public string uninstallRegSubkey;
    }

    public class InstallManifest {
        public int schemaVersion;
        public string productName;
        public string publisher;
        public string appVersion;
        public string archiveRoot;
        public string payloadSha256;
        public long payloadBytes;
        public string uninstallerSha256;
        public string installDir;
        public string appDir;
        public string launcherExe;
        public string uninstallerExe;
        public string desktopShortcut;
        public string startMenuDir;
        public string startMenuShortcut;
        public string startMenuUninstallShortcut;
        public string registrySubkey;
        public string installedAtUtc;
    }

    public class TrailerInfo {
        public long UninstallerOffset;
        public long UninstallerLength;
        public long PayloadOffset;
        public long PayloadLength;
        public long MetadataOffset;
        public int MetadataLength;
        public uint FooterVersion;
        public InstallerMetadata Metadata;
    }

    public class SubStream : Stream {
        private readonly Stream _inner;
        private readonly long _offset;
        private readonly long _length;
        private long _position;

        public SubStream(Stream inner, long offset, long length) {
            if (inner == null) throw new ArgumentNullException("inner");
            if (!inner.CanSeek || !inner.CanRead) throw new ArgumentException("Stream must be readable and seekable.");
            if (offset < 0 || length < 0 || offset > inner.Length - length) throw new ArgumentOutOfRangeException("length");
            _inner = inner;
            _offset = offset;
            _length = length;
            _position = 0;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return _length; } }

        public override long Position {
            get { return _position; }
            set {
                if (value < 0 || value > _length) throw new ArgumentOutOfRangeException("value");
                _position = value;
            }
        }

        public override void Flush() { }

        public override int Read(byte[] buffer, int offset, int count) {
            long remaining = _length - _position;
            if (remaining <= 0) return 0;
            int toRead = count > remaining ? (int)remaining : count;
            _inner.Position = _offset + _position;
            int read = _inner.Read(buffer, offset, toRead);
            _position += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin) {
            long target;
            if (origin == SeekOrigin.Begin) target = offset;
            else if (origin == SeekOrigin.Current) target = _position + offset;
            else if (origin == SeekOrigin.End) target = _length + offset;
            else throw new ArgumentOutOfRangeException("origin");
            if (target < 0 || target > _length) throw new IOException("Seek out of range.");
            _position = target;
            return _position;
        }

        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }

    public static class LongPathIO {
        private const uint GENERIC_WRITE = 0x40000000;
        private const uint GENERIC_READ = 0x80000000;
        private const uint FILE_SHARE_READ = 0x00000001;
        private const uint CREATE_ALWAYS = 2;
        private const uint OPEN_EXISTING = 3;
        private const uint FILE_ATTRIBUTE_NORMAL = 0x80;
        private const uint FILE_ATTRIBUTE_DIRECTORY = 0x10;
        private const uint FILE_ATTRIBUTE_READONLY = 0x01;
        private const uint FILE_ATTRIBUTE_REPARSE_POINT = 0x400;
        private const uint INVALID_FILE_ATTRIBUTES = 0xFFFFFFFF;
        private const int ERROR_ALREADY_EXISTS = 183;
        private const int ERROR_NO_MORE_FILES = 18;
        private const uint MOVEFILE_REPLACE_EXISTING = 0x1;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WIN32_FIND_DATAW {
            public uint dwFileAttributes;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftCreationTime;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftLastAccessTime;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftLastWriteTime;
            public uint nFileSizeHigh;
            public uint nFileSizeLow;
            public uint dwReserved0;
            public uint dwReserved1;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string cFileName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)]
            public string cAlternateFileName;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern SafeFileHandle CreateFileW(
            string lpFileName, uint dwDesiredAccess, uint dwShareMode,
            IntPtr lpSecurityAttributes, uint dwCreationDisposition,
            uint dwFlagsAndAttributes, IntPtr hTemplateFile);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CreateDirectoryW(string lpPathName, IntPtr lpSecurityAttributes);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetFileAttributesW(string lpFileName);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetFileAttributesW(string lpFileName, uint dwFileAttributes);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool DeleteFileW(string lpFileName);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool RemoveDirectoryW(string lpPathName);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool MoveFileExW(string lpExistingFileName, string lpNewFileName, uint dwFlags);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr FindFirstFileW(string lpFileName, out WIN32_FIND_DATAW lpFindFileData);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool FindNextFileW(IntPtr hFindFile, out WIN32_FIND_DATAW lpFindFileData);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool FindClose(IntPtr hFindFile);

        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetFullPathNameW(string path, int capacity, StringBuilder full, IntPtr filePart);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetLongPathNameW(string shortPath, StringBuilder longPath, int capacity);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetFinalPathNameByHandleW(SafeFileHandle handle, StringBuilder path, int capacity, uint flags);

        // The in-box compiler targets the CLR's legacy MAX_PATH behavior even with longPathAware.
        public static string FullPath(string path) {
            if (string.IsNullOrEmpty(path)) throw new ArgumentException("目录不能为空。");
            var buffer = new StringBuilder(Math.Min(32768, Math.Max(512, path.Length + 1)));
            uint n = GetFullPathNameW(path, buffer.Capacity, buffer, IntPtr.Zero);
            if (n >= buffer.Capacity && n <= 32768) {
                buffer.EnsureCapacity((int)n);
                n = GetFullPathNameW(path, buffer.Capacity, buffer, IntPtr.Zero);
            }
            if (n == 0 || n >= buffer.Capacity) throw new IOException("路径格式或长度无效：" + path);
            return buffer.ToString();
        }

        private static int RootLength(string full) {
            if (full.StartsWith(@"\\", StringComparison.Ordinal)) {
                int server = full.IndexOf('\\', 2);
                int share = server < 0 ? -1 : full.IndexOf('\\', server + 1);
                return share < 0 ? full.Length : share + 1;
            }
            return 3;
        }

        public static string ParentDirectory(string path) {
            string full = FullPath(path);
            int root = RootLength(full);
            if (full.TrimEnd('\\').Length < root || full.Length <= root) return null;
            int slash = full.TrimEnd('\\').LastIndexOf('\\');
            return full.Substring(0, Math.Max(slash, root));
        }

        public static bool HasReparsePointInPath(string path) {
            string full = FullPath(path);
            string nearest = null;
            while (full != null) {
                uint attrs = GetFileAttributesW(ToLongPath(full));
                if (attrs == INVALID_FILE_ATTRIBUTES) {
                    int err = Marshal.GetLastWin32Error();
                    // A directory may grant traversal without listing. Verify the resolved child by handle.
                    if (err == 5 && nearest != null) return IsRedirected(nearest);
                    if (err != 2 && err != 3) throw FileError("无法检查路径：" + full, err);
                } else if ((attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0) return true;
                else if (nearest == null) nearest = full;
                full = ParentDirectory(full);
            }
            return false;
        }

        private static bool IsRedirected(string path) {
            using (var handle = CreateFileW(ToLongPath(path), 0, 7, IntPtr.Zero, OPEN_EXISTING, 0x02000000, IntPtr.Zero)) {
                if (handle.IsInvalid) throw new IOException("无法检查路径：" + path);
                var final = new StringBuilder(32768);
                uint n = GetFinalPathNameByHandleW(handle, final, final.Capacity, 0);
                if (n == 0 || n >= final.Capacity) throw new IOException("无法解析路径：" + path);
                return !string.Equals(ToLongPath(ExpandExistingPath(path)), final.ToString(), StringComparison.OrdinalIgnoreCase);
            }
        }

        public static string ExpandExistingPath(string path) {
            string full = FullPath(path);
            string existing = full;
            while (existing != null && !Exists(existing)) existing = ParentDirectory(existing);
            if (existing == null) return full;
            var buffer = new StringBuilder(32768);
            uint n = GetLongPathNameW(ToLongPath(existing), buffer, buffer.Capacity);
            if (n == 0 || n >= buffer.Capacity) throw new IOException("无法检查目录：" + existing);
            string expanded = buffer.ToString();
            if (expanded.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase)) expanded = @"\\" + expanded.Substring(8);
            else if (expanded.StartsWith(@"\\?\", StringComparison.Ordinal)) expanded = expanded.Substring(4);
            return expanded + full.Substring(existing.Length);
        }

        public static string ToLongPath(string path) {
            if (string.IsNullOrEmpty(path)) return path;
            string full = FullPath(path);
            if (full.StartsWith(@"\\?\", StringComparison.Ordinal)) return full;
            if (full.StartsWith(@"\\", StringComparison.Ordinal)) return @"\\?\UNC\" + full.Substring(2);
            return @"\\?\" + full;
        }

        public static bool Exists(string path) {
            uint attrs = GetFileAttributesW(ToLongPath(path));
            return attrs != INVALID_FILE_ATTRIBUTES;
        }

        public static bool FileExists(string path) {
            uint attrs = GetFileAttributesW(ToLongPath(path));
            return attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_DIRECTORY) == 0;
        }

        public static bool DirectoryExists(string path) {
            uint attrs = GetFileAttributesW(ToLongPath(path));
            return attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_DIRECTORY) != 0;
        }

        // Keep the numeric cause available without parsing localized messages or recording paths.
        private static IOException FileError(string message, int code) {
            return new IOException(message + " (Win32=" + code + ")", unchecked((int)0x80070000) | (code & 0xffff));
        }

        public static void EnsureDirectory(string path) {
            string full = FullPath(path);
            if (DirectoryExists(full)) return;
            var missing = new Stack<string>();
            string current = full;
            do {
                missing.Push(current);
                current = ParentDirectory(current);
            } while (current != null && !DirectoryExists(current));
            foreach (string dir in missing) {
                if (CreateDirectoryW(ToLongPath(dir), IntPtr.Zero)) continue;
                int err = Marshal.GetLastWin32Error();
                if (err != ERROR_ALREADY_EXISTS || !DirectoryExists(dir)) throw FileError("无法创建目录: " + dir, err);
            }
        }

        public static FileStream OpenWrite(string path) {
            string parent = ParentDirectory(path);
            if (!string.IsNullOrEmpty(parent)) EnsureDirectory(parent);
            string lp = ToLongPath(path);
            if (FileExists(path)) {
                uint attrs = GetFileAttributesW(lp);
                if (attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_READONLY) != 0) {
                    SetFileAttributesW(lp, attrs & ~FILE_ATTRIBUTE_READONLY);
                }
            }
            SafeFileHandle handle = CreateFileW(lp, GENERIC_WRITE, 0, IntPtr.Zero, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, IntPtr.Zero);
            if (handle.IsInvalid) {
                int err = Marshal.GetLastWin32Error();
                throw FileError("无法写入文件: " + path, err);
            }
            return new FileStream(handle, FileAccess.Write, 65536);
        }

        public static FileStream OpenRead(string path) {
            string lp = ToLongPath(path);
            SafeFileHandle handle = CreateFileW(lp, GENERIC_READ, FILE_SHARE_READ, IntPtr.Zero, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, IntPtr.Zero);
            if (handle.IsInvalid) {
                int err = Marshal.GetLastWin32Error();
                throw FileError("无法读取文件: " + path, err);
            }
            return new FileStream(handle, FileAccess.Read, 65536);
        }

        public static void DeleteFileIfExists(string path) {
            if (!FileExists(path)) return;
            string lp = ToLongPath(path);
            uint attrs = GetFileAttributesW(lp);
            if (attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_READONLY) != 0) {
                SetFileAttributesW(lp, attrs & ~FILE_ATTRIBUTE_READONLY);
            }
            if (!DeleteFileW(lp)) {
                int err = Marshal.GetLastWin32Error();
                throw FileError("无法删除文件: " + path, err);
            }
        }

        public static void MovePath(string source, string destination, bool replaceExisting) {
            uint flags = replaceExisting ? MOVEFILE_REPLACE_EXISTING : 0;
            if (!MoveFileExW(ToLongPath(source), ToLongPath(destination), flags)) {
                int err = Marshal.GetLastWin32Error();
                throw FileError("无法移动路径: " + source + " -> " + destination, err);
            }
        }

        public static void DeleteTree(string dirPath) {
            if (!DirectoryExists(dirPath)) return;
            DeleteTreeRecursive(ToLongPath(dirPath));
        }

        private static void DeleteTreeRecursive(string lpDir) {
            uint dirAttrs = GetFileAttributesW(lpDir);
            if (dirAttrs == INVALID_FILE_ATTRIBUTES) return;
            // Never traverse into reparse points / junctions; just remove the directory entry itself.
            if ((dirAttrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0) {
                if (!RemoveDirectoryW(lpDir)) throw FileError("无法移除目录链接：" + lpDir, Marshal.GetLastWin32Error());
                return;
            }
            string search = lpDir.EndsWith("\\", StringComparison.Ordinal) ? (lpDir + "*") : (lpDir + "\\*");
            WIN32_FIND_DATAW data;
            IntPtr hFind = FindFirstFileW(search, out data);
            if (hFind != INVALID_HANDLE_VALUE) {
                try {
                    do {
                        string name = data.cFileName;
                        if (name == "." || name == "..") continue;
                        string child = lpDir.EndsWith("\\", StringComparison.Ordinal) ? (lpDir + name) : (lpDir + "\\" + name);
                        if ((data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) {
                            DeleteTreeRecursive(child);
                        } else {
                            if ((data.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_READONLY)) == FILE_ATTRIBUTE_READONLY) {
                                SetFileAttributesW(child, data.dwFileAttributes & ~FILE_ATTRIBUTE_READONLY);
                            }
                            if (!DeleteFileW(child)) {
                                int err = Marshal.GetLastWin32Error();
                                throw FileError("无法删除文件: " + child, err);
                            }
                        }
                    } while (FindNextFileW(hFind, out data));
                } finally {
                    FindClose(hFind);
                }
            }
            if ((dirAttrs & FILE_ATTRIBUTE_READONLY) != 0) {
                SetFileAttributesW(lpDir, dirAttrs & ~FILE_ATTRIBUTE_READONLY);
            }
            if (!RemoveDirectoryW(lpDir)) {
                int err = Marshal.GetLastWin32Error();
                throw FileError("无法删除目录: " + lpDir, err);
            }
        }
    }

    public static class InstallerHelper {
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool QueryFullProcessImageNameW(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref int lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

        [ComImport]
        [Guid("00021401-0000-0000-C000-000000000046")]
        private class ShellLink { }

        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("000214F9-0000-0000-C000-000000000046")]
        private interface IShellLinkW {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, uint fFlags);
            void GetIDList(out IntPtr ppidl);
            void SetIDList(IntPtr pidl);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
            void GetHotkey(out short pwHotkey);
            void SetHotkey(short wHotkey);
            void GetShowCmd(out int piShowCmd);
            void SetShowCmd(int iShowCmd);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
            void Resolve(IntPtr hwnd, uint fFlags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
        }

        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("0000010b-0000-0000-C000-000000000046")]
        private interface IPersistFile {
            void GetClassID(out Guid pClassID);
            [PreserveSig]
            int IsDirty();
            void Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
            void Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, [MarshalAs(UnmanagedType.Bool)] bool fRemember);
            void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);
            void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);
        }

        public static void CreateShortcut(string shortcutPath, string targetPath, string workingDir, string description, string iconPath) {
            string parent = LongPathIO.ParentDirectory(shortcutPath);
            if (!string.IsNullOrEmpty(parent)) LongPathIO.EnsureDirectory(parent);
            IShellLinkW link = (IShellLinkW)new ShellLink();
            try {
                link.SetPath(targetPath);
                if (!string.IsNullOrEmpty(workingDir)) link.SetWorkingDirectory(workingDir);
                if (!string.IsNullOrEmpty(description)) link.SetDescription(description);
                if (!string.IsNullOrEmpty(iconPath)) link.SetIconLocation(iconPath, 0);
                ((IPersistFile)link).Save(shortcutPath, false);
            } finally { Marshal.ReleaseComObject(link); }
        }

        public static string ReadShortcutTarget(string shortcutPath) {
            IShellLinkW link = (IShellLinkW)new ShellLink();
            try {
                ((IPersistFile)link).Load(shortcutPath, 0);
                var target = new StringBuilder(32768);
                link.GetPath(target, target.Capacity, IntPtr.Zero, 4);
                return target.ToString();
            } finally { Marshal.ReleaseComObject(link); }
        }

        public static string DefaultInstallDir() {
            string localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(localAppData)) {
                localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }
            return Path.Combine(Path.Combine(localAppData, "Programs"), InstallerConstants.DefaultInstallFolderName);
        }

        public static string CaseDataRoot() {
            string localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(localAppData)) {
                localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }
            return Path.GetFullPath(Path.Combine(localAppData, "CaseRedactor"));
        }

        public static string NormalizeDir(string path) {
            if (string.IsNullOrEmpty(path)) return "";
            string full = LongPathIO.FullPath(path.Trim());
            if (full.Length == 3 && full[1] == ':') return full;
            return full.TrimEnd('\\', '/');
        }

        public static bool IsSafePathComponent(string part) {
            if (string.IsNullOrEmpty(part) || part.Length > 255 || part.EndsWith(".", StringComparison.Ordinal) ||
                part.EndsWith(" ", StringComparison.Ordinal) || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return false;
            string baseName = part.Split('.')[0].TrimEnd(' ').ToUpperInvariant();
            if (baseName == "CON" || baseName == "PRN" || baseName == "AUX" || baseName == "NUL" ||
                baseName == "CONIN$" || baseName == "CONOUT$") return false;
            return !(baseName.Length == 4 && (baseName.StartsWith("COM", StringComparison.Ordinal) ||
                baseName.StartsWith("LPT", StringComparison.Ordinal)) && "0123456789¹²³".IndexOf(baseName[3]) >= 0);
        }

        private sealed class MaintenanceLock : IDisposable {
            private readonly Mutex mutex;

            public MaintenanceLock(string installDir) {
                string owner = System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
                string normalized = LongPathIO.ExpandExistingPath(NormalizeDir(installDir)).ToUpperInvariant();
                string name;
                using (var sha = SHA256.Create()) {
                    name = @"Global\CaseRedactor.Install." + BytesToHex(sha.ComputeHash(Encoding.UTF8.GetBytes(owner + "|" + normalized)));
                }
                mutex = new Mutex(false, name);
                try {
                    if (!mutex.WaitOne(0)) throw new IOException("此目录正在安装或卸载，请稍后重试。");
                } catch (AbandonedMutexException) {
                    // WaitOne transfers ownership to the caller if the previous process exited.
                } catch {
                    mutex.Dispose();
                    throw;
                }
            }

            public void Dispose() {
                mutex.ReleaseMutex();
                mutex.Dispose();
            }
        }

        public static IDisposable AcquireMaintenanceLock(string installDir) {
            return new MaintenanceLock(installDir);
        }

        public static bool IsSameOrChildPath(string candidate, string parent) {
            string c = NormalizeDir(candidate);
            string p = NormalizeDir(parent);
            if (string.IsNullOrEmpty(c) || string.IsNullOrEmpty(p)) return false;
            if (string.Equals(c, p, StringComparison.OrdinalIgnoreCase)) return true;
            string prefix = p.EndsWith("\\", StringComparison.Ordinal) ? p : (p + "\\");
            return c.StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
        }

        public static string ValidateInstallDirectory(string rawPath) {
            if (string.IsNullOrWhiteSpace(rawPath)) return "安装目录不能为空。";
            string trimmed = rawPath.Trim();
            if (trimmed.StartsWith(@"\\", StringComparison.Ordinal)) return "不支持安装到网络共享（UNC）路径，请选择本地磁盘目录。";
            if (trimmed.Length < 3 || !((trimmed[0] >= 'A' && trimmed[0] <= 'Z') || (trimmed[0] >= 'a' && trimmed[0] <= 'z')) ||
                trimmed[1] != ':' || (trimmed[2] != '\\' && trimmed[2] != '/')) {
                return "请选择本地磁盘的绝对路径（例如 C:\\Users\\...\\Programs\\CaseRedactor）。";
            }
            string full;
            try {
                string[] components = trimmed.Substring(3).Split(new char[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (string component in components) if (!IsSafePathComponent(component)) return "安装目录包含无效的文件名。";
                full = NormalizeDir(trimmed);
                if (LongPathIO.HasReparsePointInPath(full)) return "安装目录不能经过目录链接，请选择本地实际目录。";
                full = LongPathIO.ExpandExistingPath(full);
            } catch (Exception ex) {
                return "安装目录格式无效：" + ex.Message;
            }
            if (full.Length == 3 && full[1] == ':') {
                return "不能直接安装到磁盘根目录，请选择专门的子目录。";
            }

            string[] forbiddenExact = new string[] {
                Environment.GetFolderPath(Environment.SpecialFolder.Windows),
                Environment.GetFolderPath(Environment.SpecialFolder.System),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "",
                Environment.GetEnvironmentVariable("APPDATA") ?? "",
                Path.GetTempPath()
            };
            foreach (string f in forbiddenExact) {
                if (string.IsNullOrEmpty(f)) continue;
                string nf = NormalizeDir(f);
                if (string.Equals(full, nf, StringComparison.OrdinalIgnoreCase)) {
                    return "不能直接安装到系统或用户根目录（" + nf + "），请选择专门的程序子目录。";
                }
            }

            string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            if (!string.IsNullOrEmpty(winDir) && IsSameOrChildPath(full, winDir)) {
                return "不能安装到 Windows 系统目录下。";
            }

            string caseData = CaseDataRoot();
            if (IsSameOrChildPath(full, caseData)) {
                return "不能安装到案件数据目录（" + caseData + "）内，请改选其他目录以保护既有案件数据。";
            }

            return null;
        }

        public static List<string> FindRunningProcessesInDir(string dirPath) {
            var running = new List<string>();
            if (string.IsNullOrEmpty(dirPath)) return running;
            string normalized = NormalizeDir(dirPath);
            int selfPid = Process.GetCurrentProcess().Id;
            Process[] procs = Process.GetProcesses();
            foreach (Process p in procs) {
                try {
                    if (p.Id == selfPid) continue;
                    IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, p.Id);
                    if (h == IntPtr.Zero) continue;
                    try {
                        var sb = new StringBuilder(1024);
                        int size = sb.Capacity;
                        bool queried = QueryFullProcessImageNameW(h, 0, sb, ref size);
                        if (!queried && Marshal.GetLastWin32Error() == 122) {
                            sb.EnsureCapacity(32768);
                            size = sb.Capacity;
                            queried = QueryFullProcessImageNameW(h, 0, sb, ref size);
                        }
                        if (queried) {
                            string exe = sb.ToString();
                            if (IsSameOrChildPath(exe, normalized)) {
                                running.Add(Path.GetFileName(exe) + " (PID " + p.Id + ")");
                            }
                        }
                    } finally {
                        CloseHandle(h);
                    }
                } catch {
                    // Ignore inaccessible processes
                } finally {
                    p.Dispose();
                }
            }
            return running;
        }

        public static string Sha256Stream(Stream stream, long offset, long length, Action<long, long> progress) {
            stream.Position = offset;
            using (var sha = SHA256.Create()) {
                byte[] buffer = new byte[262144];
                long remaining = length;
                long done = 0;
                while (remaining > 0) {
                    int toRead = remaining > buffer.Length ? buffer.Length : (int)remaining;
                    int read = stream.Read(buffer, 0, toRead);
                    if (read <= 0) throw new EndOfStreamException("安装包文件不完整（读取提前结束）。");
                    sha.TransformBlock(buffer, 0, read, null, 0);
                    remaining -= read;
                    done += read;
                    if (progress != null) progress(done, length);
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                return BytesToHex(sha.Hash);
            }
        }

        public static string BytesToHex(byte[] bytes) {
            var sb = new StringBuilder(bytes.Length * 2);
            foreach (byte b in bytes) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }

        public static TrailerInfo ReadTrailer(FileStream fs) {
            if (fs.Length < InstallerConstants.FooterSize) {
                throw new InvalidDataException("安装包文件过小，未包含有效安装数据。");
            }
            byte[] footer = new byte[InstallerConstants.FooterSize];
            fs.Position = fs.Length - InstallerConstants.FooterSize;
            int read = fs.Read(footer, 0, footer.Length);
            if (read != footer.Length) throw new InvalidDataException("无法读取安装包尾部元数据。");

            string magic = Encoding.ASCII.GetString(footer, 0, 8);
            if (magic != InstallerConstants.TrailerMagic) {
                throw new InvalidDataException("安装包签名标记不匹配（期望 " + InstallerConstants.TrailerMagic + "）。");
            }

            long uninstOff = BitConverter.ToInt64(footer, 8);
            long uninstLen = BitConverter.ToInt64(footer, 16);
            long payloadOff = BitConverter.ToInt64(footer, 24);
            long payloadLen = BitConverter.ToInt64(footer, 32);
            long metaOff = BitConverter.ToInt64(footer, 40);
            int metaLen = (int)BitConverter.ToUInt32(footer, 48);
            uint footerVer = BitConverter.ToUInt32(footer, 52);

            if (footerVer != InstallerConstants.FooterVersion) {
                throw new InvalidDataException("不支持的安装包尾版本：" + footerVer);
            }
            long footerStart = fs.Length - InstallerConstants.FooterSize;
            if (uninstOff <= 0 || uninstLen <= 0 || uninstOff > footerStart - uninstLen) {
                throw new InvalidDataException("安装包卸载器区段越界。");
            }
            if (payloadOff != uninstOff + uninstLen || payloadLen <= 0 || payloadOff > footerStart - payloadLen) {
                throw new InvalidDataException("安装包载荷区段越界。");
            }
            if (metaOff != payloadOff + payloadLen || metaLen <= 0 || metaLen > 1048576 || metaOff != footerStart - metaLen) {
                throw new InvalidDataException("安装包元数据区段越界。");
            }

            byte[] metaBytes = new byte[metaLen];
            fs.Position = metaOff;
            int metaRead = fs.Read(metaBytes, 0, metaLen);
            if (metaRead != metaLen) throw new InvalidDataException("无法读取安装包元数据 JSON。");
            InstallerMetadata meta;
            try {
                string metaJson = new UTF8Encoding(false, true).GetString(metaBytes);
                meta = new JavaScriptSerializer().Deserialize<InstallerMetadata>(metaJson);
            } catch (Exception ex) {
                throw new InvalidDataException("安装包元数据 JSON 无效。", ex);
            }
            if (meta == null || string.IsNullOrEmpty(meta.payloadSha256) || string.IsNullOrEmpty(meta.uninstallerSha256) ||
                !IsSafePathComponent(meta.archiveRoot) || meta.payloadBytes != payloadLen || meta.uninstallerBytes != uninstLen) {
                throw new InvalidDataException("安装包元数据缺少必需字段。");
            }

            return new TrailerInfo {
                UninstallerOffset = uninstOff,
                UninstallerLength = uninstLen,
                PayloadOffset = payloadOff,
                PayloadLength = payloadLen,
                MetadataOffset = metaOff,
                MetadataLength = metaLen,
                FooterVersion = footerVer,
                Metadata = meta
            };
        }

        public static string ReadExistingInstallLocation(string registrySubkey) {
            try {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(registrySubkey, false)) {
                    if (key == null) return null;
                    object val = key.GetValue("InstallLocation");
                    return val as string;
                }
            } catch {
                return null;
            }
        }

        public static void WriteUninstallRegistry(InstallManifest manifest, long unpackedBytes) {
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(manifest.registrySubkey)) {
                if (key == null) throw new IOException("无法写入用户注册表卸载项：" + manifest.registrySubkey);
                key.SetValue("DisplayName", manifest.productName, RegistryValueKind.String);
                key.SetValue("DisplayVersion", manifest.appVersion, RegistryValueKind.String);
                key.SetValue("Publisher", manifest.publisher, RegistryValueKind.String);
                key.SetValue("InstallLocation", manifest.installDir, RegistryValueKind.String);
                key.SetValue("DisplayIcon", manifest.launcherExe + ",0", RegistryValueKind.String);
                key.SetValue("UninstallString", "\"" + manifest.uninstallerExe + "\"", RegistryValueKind.String);
                key.SetValue("QuietUninstallString", "\"" + manifest.uninstallerExe + "\" --silent", RegistryValueKind.String);
                int estimatedKb = (int)Math.Min(int.MaxValue, Math.Max(1, unpackedBytes / 1024));
                key.SetValue("EstimatedSize", estimatedKb, RegistryValueKind.DWord);
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"), RegistryValueKind.String);
            }
        }

        public static void DeleteUninstallRegistry(string registrySubkey) {
            if (string.IsNullOrEmpty(registrySubkey)) return;
            Registry.CurrentUser.DeleteSubKey(registrySubkey, false);
        }

        public static void WriteJsonLog(string logPath, object data) {
            if (string.IsNullOrEmpty(logPath)) return;
            var ser = new JavaScriptSerializer();
            ser.MaxJsonLength = 1048576;
            string json = ser.Serialize(data);
            using (var fs = LongPathIO.OpenWrite(logPath))
            using (var sw = new StreamWriter(fs, new UTF8Encoding(false))) {
                sw.WriteLine(json);
            }
        }
    }
}
