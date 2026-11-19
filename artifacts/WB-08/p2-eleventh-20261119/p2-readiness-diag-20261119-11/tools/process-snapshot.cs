using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;

namespace Wb08.P2Recorder
{
    public sealed class ProcessRow
    {
        public int Pid { get; private set; }
        public int ParentPid { get; private set; }
        public string Name { get; private set; }
        public ProcessRow(int pid, int parentPid, string name) { Pid = pid; ParentPid = parentPid; Name = name; }
    }

    public sealed class SnapshotResult
    {
        public bool Complete { get; private set; }
        public ProcessRow[] Rows { get; private set; }
        internal SnapshotResult(ProcessRow[] rows) { Rows = rows; Complete = true; }
    }

    public interface IProcessSnapshotApi
    {
        IntPtr Create(uint flags, uint targetPid);
        bool First(IntPtr snapshot, out ProcessRow row);
        bool Next(IntPtr snapshot, out ProcessRow row);
        bool Close(IntPtr snapshot);
        int LastError { get; }
    }

    // Exceptions expose safe diagnostics only. An unsuccessful Close retains
    // private ownership, so a caller may retry normal cleanup without reopening.
    public sealed class SnapshotException : Exception
    {
        private IProcessSnapshotApi cleanupApi;
        private IntPtr retainedSnapshot;
        public string Stage { get; private set; }
        public int? NativeErrorCode { get; private set; }
        public string OriginalErrorType { get; private set; }
        public int OriginalHResult { get; private set; }
        public bool CleanupVerified { get; private set; }
        public int? CleanupNativeErrorCode { get; private set; }
        public string CleanupErrorType { get; private set; }
        public int? CleanupHResult { get; private set; }
        public bool HasRetainedSnapshot { get { return retainedSnapshot != IntPtr.Zero; } }

        internal SnapshotException(string stage, Exception original)
            : base("P2_RECORDER_SNAPSHOT_" + stage)
        {
            Stage = stage;
            OriginalErrorType = original.GetType().FullName;
            OriginalHResult = original.HResult;
            var win32 = original as Win32Exception;
            NativeErrorCode = win32 == null ? (int?)null : win32.NativeErrorCode;
            CleanupVerified = true;
        }

        internal void Retain(IProcessSnapshotApi api, IntPtr handle, Exception error)
        {
            cleanupApi = api;
            retainedSnapshot = handle;
            CleanupVerified = false;
            SetCleanupError(error);
        }

        private void SetCleanupError(Exception error)
        {
            var win32 = error as Win32Exception;
            CleanupNativeErrorCode = win32 == null ? (int?)null : win32.NativeErrorCode;
            CleanupErrorType = error.GetType().FullName;
            CleanupHResult = error.HResult;
        }

        public bool RetryCleanup()
        {
            if (retainedSnapshot == IntPtr.Zero) return CleanupVerified;
            try
            {
                if (!cleanupApi.Close(retainedSnapshot)) throw new Win32Exception(cleanupApi.LastError);
                retainedSnapshot = IntPtr.Zero;
                cleanupApi = null;
                CleanupVerified = true;
                return true;
            }
            catch (Exception error) { SetCleanupError(error); CleanupVerified = false; return false; }
        }
    }

    public static class SnapshotReader
    {
        public static SnapshotResult Read(IProcessSnapshotApi api) { return Read(api, 8192); }

        public static SnapshotResult Read(IProcessSnapshotApi api, int maxRows)
        {
            if (api == null) throw new ArgumentNullException("api");
            if (maxRows < 1 || maxRows > 8192) throw new ArgumentOutOfRangeException("maxRows");
            var rows = new List<ProcessRow>();
            var pids = new HashSet<int>();
            IntPtr snapshot = IntPtr.Zero;
            SnapshotException failure = null;
            string stage = "CREATE";
            try
            {
                snapshot = api.Create(0x00000002, 0);
                if (snapshot == IntPtr.Zero || snapshot == new IntPtr(-1)) throw new Win32Exception(api.LastError);
                stage = "FIRST";
                ProcessRow row;
                if (!api.First(snapshot, out row)) throw new Win32Exception(api.LastError);
                while (true)
                {
                    stage = "VALIDATE";
                    if (row == null || row.Pid < 0 || row.ParentPid < 0 || String.IsNullOrWhiteSpace(row.Name) || row.Name.Length > 260 || !pids.Add(row.Pid))
                        throw new InvalidOperationException("P2_RECORDER_SNAPSHOT_INVALID_ROW");
                    stage = "LIMIT";
                    if (rows.Count >= maxRows) throw new InvalidOperationException("P2_RECORDER_SNAPSHOT_ROW_LIMIT");
                    rows.Add(new ProcessRow(row.Pid, row.ParentPid, row.Name));
                    stage = "NEXT";
                    if (!api.Next(snapshot, out row))
                    {
                        int error = api.LastError;
                        if (error != 18) throw new Win32Exception(error);
                        break;
                    }
                }
            }
            catch (Exception error) { failure = new SnapshotException(stage, error); }

            if (snapshot != IntPtr.Zero && snapshot != new IntPtr(-1))
            {
                try { if (!api.Close(snapshot)) throw new Win32Exception(api.LastError); }
                catch (Exception error)
                {
                    if (failure == null) failure = new SnapshotException("CLOSE", error);
                    failure.Retain(api, snapshot, error);
                }
            }
            if (failure != null) throw failure;
            return new SnapshotResult(rows.ToArray());
        }
    }

    public sealed class NativeProcessSnapshotApi : IProcessSnapshotApi
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct ProcessEntry
        {
            public uint dwSize;
            public uint cntUsage;
            public uint th32ProcessID;
            public UIntPtr th32DefaultHeapID;
            public uint th32ModuleID;
            public uint cntThreads;
            public uint th32ParentProcessID;
            public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint targetPid);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry entry);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry entry);
        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr handle);

        private int lastError;
        public int LastError { get { return lastError; } }
        public IntPtr Create(uint flags, uint targetPid)
        {
            if (flags != 0x00000002 || targetPid != 0) throw new InvalidOperationException("P2_RECORDER_SNAPSHOT_FLAGS");
            IntPtr handle = CreateToolhelp32Snapshot(flags, targetPid);
            lastError = Marshal.GetLastWin32Error();
            return handle;
        }
        private static ProcessEntry NewEntry()
        {
            var entry = new ProcessEntry();
            entry.dwSize = (uint)Marshal.SizeOf(typeof(ProcessEntry));
            return entry;
        }
        private static ProcessRow ToRow(ProcessEntry entry)
        {
            return new ProcessRow(checked((int)entry.th32ProcessID), checked((int)entry.th32ParentProcessID), entry.szExeFile);
        }
        public bool First(IntPtr snapshot, out ProcessRow row)
        {
            ProcessEntry entry = NewEntry();
            bool ok = Process32FirstW(snapshot, ref entry);
            lastError = Marshal.GetLastWin32Error();
            row = ok ? ToRow(entry) : null;
            return ok;
        }
        public bool Next(IntPtr snapshot, out ProcessRow row)
        {
            ProcessEntry entry = NewEntry();
            bool ok = Process32NextW(snapshot, ref entry);
            lastError = Marshal.GetLastWin32Error();
            row = ok ? ToRow(entry) : null;
            return ok;
        }
        public bool Close(IntPtr snapshot)
        {
            bool ok = CloseHandle(snapshot);
            lastError = Marshal.GetLastWin32Error();
            return ok;
        }
    }
}
