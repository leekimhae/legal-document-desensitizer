namespace Wb08.P2Recorder
{
    using System;
    using System.ComponentModel;
    using System.Globalization;
    using System.Runtime.InteropServices;

    // The seam permits local fixtures to execute every lifetime path without querying a process.
    public interface IQueryApi
    {
        IntPtr Open(uint access, bool inherit, int pid);
        bool Times(IntPtr handle, out long bornFileTime, out long exitFileTime);
        uint Pid(IntPtr handle);
        uint Wait(IntPtr handle);
        bool Close(IntPtr handle);
        int LastError { get; }
    }

    public sealed class NativeQueryApi : IQueryApi
    {
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint GetProcessId(IntPtr handle);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetProcessTimes(IntPtr handle, out long born, out long exit, out long kernel, out long user);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr handle);

        public IntPtr Open(uint access, bool inherit, int pid) { return OpenProcess(access, inherit, pid); }
        public bool Times(IntPtr handle, out long bornFileTime, out long exitFileTime)
        {
            long kernel, user;
            return GetProcessTimes(handle, out bornFileTime, out exitFileTime, out kernel, out user);
        }
        public uint Pid(IntPtr handle) { return GetProcessId(handle); }
        public uint Wait(IntPtr handle) { return WaitForSingleObject(handle, 0); }
        public bool Close(IntPtr handle) { return CloseHandle(handle); }
        public int LastError { get { return Marshal.GetLastWin32Error(); } }
    }

    public sealed class QueryPinException : Win32Exception
    {
        private QueryPin recovery;
        public string CauseType { get; private set; }
        public int? CauseHResult { get; private set; }
        public int? CleanupErrorCode { get; private set; }
        internal QueryPinException(int code, string safeCode, Exception cause) : base(code, safeCode)
        {
            if (cause != null) { CauseType = cause.GetType().FullName; CauseHResult = cause.HResult; }
        }
        internal void RetainRecovery(QueryPin pin, int code) { recovery = pin; CleanupErrorCode = code; }
        // Method-only transfer avoids exposing the recovery object's private resources to serializers.
        public QueryPin TakeRecoveryPin() { QueryPin pin = recovery; recovery = null; return pin; }
    }

    public sealed class PinExitProof
    {
        public bool Checked { get; internal set; }
        public bool Exited { get; internal set; }
        public string ExitUtc { get; internal set; }
        public string Source { get; internal set; }
    }

    public sealed class QueryPin : IDisposable
    {
        private readonly IQueryApi api;
        private IntPtr handle;
        private long bornFileTime;
        private readonly object sync = new object();
        public int Pid { get; private set; }
        public string StartedUtc { get; private set; }
        public bool IdentityVerified { get; private set; }
        public bool IsClosed { get { lock (sync) { return handle == IntPtr.Zero; } } }
        public string Source { get { return "OPEN_PROCESS_QUERY_LIMITED_SYNCHRONIZE"; } }

        private QueryPin(IQueryApi queryApi, IntPtr acquired) { api = queryApi; handle = acquired; }
        private static QueryPinException Invalid(string code) { return new QueryPinException(13, code, null); }
        private static QueryPinException ApiFailure(Exception cause) { return new QueryPinException(13, "P2_QUERY_PIN_API_FAILED", cause); }
        private static QueryPinException NativeFailure(IQueryApi queryApi, string code)
        {
            try { return new QueryPinException(queryApi.LastError, code, null); }
            catch (Exception cause) { return ApiFailure(cause); }
        }
        private static string Time(long fileTime, string code)
        {
            if (fileTime <= 0) { throw Invalid(code); }
            try { return DateTime.FromFileTimeUtc(fileTime).ToString("o", CultureInfo.InvariantCulture); }
            catch (ArgumentOutOfRangeException) { throw Invalid(code); }
        }

        public static QueryPin Acquire(IQueryApi queryApi, int pid)
        {
            if (queryApi == null || pid <= 0) { throw Invalid("P2_QUERY_PIN_ARGUMENT_INVALID"); }
            IntPtr opened;
            try { opened = queryApi.Open(0x00101000, false, pid); }
            catch (Exception cause) { throw ApiFailure(cause); }
            if (opened == IntPtr.Zero) { throw NativeFailure(queryApi, "P2_QUERY_PIN_OPEN_FAILED"); }
            QueryPin pin = new QueryPin(queryApi, opened);
            try
            {
                uint actual = queryApi.Pid(opened);
                if (actual == 0) { throw NativeFailure(queryApi, "P2_QUERY_PIN_PID_FAILED"); }
                if (actual != (uint)pid) { throw Invalid("P2_QUERY_PIN_PID_MISMATCH"); }
                long born, exit;
                if (!queryApi.Times(opened, out born, out exit)) { throw NativeFailure(queryApi, "P2_QUERY_PIN_TIMES_FAILED"); }
                pin.StartedUtc = Time(born, "P2_QUERY_PIN_CREATION_INVALID");
                pin.bornFileTime = born; pin.Pid = pid; pin.IdentityVerified = true;
                return pin;
            }
            catch (Exception cause)
            {
                QueryPinException failure = cause as QueryPinException ?? ApiFailure(cause);
                try { pin.Dispose(); }
                catch (QueryPinException cleanup) { failure.RetainRecovery(pin, cleanup.NativeErrorCode); }
                throw failure;
            }
        }

        public PinExitProof ExitProof()
        {
            lock (sync)
            {
                if (handle == IntPtr.Zero || !IdentityVerified) { throw Invalid("P2_QUERY_PIN_NOT_HELD"); }
                try
                {
                    uint wait = api.Wait(handle);
                    if (wait == 0xFFFFFFFF) { throw NativeFailure(api, "P2_QUERY_PIN_WAIT_FAILED"); }
                    if (wait == 0x102) { return new PinExitProof { Checked = true, Exited = false, ExitUtc = null, Source = "WAIT_FOR_SINGLE_OBJECT_ZERO_TIMEOUT" }; }
                    if (wait != 0) { throw Invalid("P2_QUERY_PIN_WAIT_UNEXPECTED"); }
                    long born, exit;
                    if (!api.Times(handle, out born, out exit)) { throw NativeFailure(api, "P2_QUERY_PIN_TIMES_FAILED"); }
                    if (born != bornFileTime) { throw Invalid("P2_QUERY_PIN_IDENTITY_CHANGED"); }
                    if (exit < born) { throw Invalid("P2_QUERY_PIN_EXIT_INVALID"); }
                    return new PinExitProof { Checked = true, Exited = true, ExitUtc = Time(exit, "P2_QUERY_PIN_EXIT_INVALID"), Source = "GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE" };
                }
                catch (QueryPinException) { throw; }
                catch (Exception cause) { throw ApiFailure(cause); }
            }
        }

        public void Dispose()
        {
            lock (sync)
            {
                if (handle == IntPtr.Zero) { return; }
                try
                {
                    if (!api.Close(handle)) { throw NativeFailure(api, "P2_QUERY_PIN_CLOSE_FAILED"); }
                    handle = IntPtr.Zero;
                }
                catch (QueryPinException) { throw; }
                catch (Exception cause) { throw ApiFailure(cause); }
            }
        }
        public override string ToString() { return "P2_QUERY_PIN"; }
    }
}
