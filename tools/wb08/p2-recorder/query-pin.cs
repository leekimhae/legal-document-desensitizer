namespace Wb08.P2Recorder
{
    using System;
    using System.Collections;
    using System.Collections.Generic;
    using System.Collections.Specialized;
    using System.ComponentModel;
    using System.Diagnostics;
    using System.Globalization;
    using System.Runtime.InteropServices;
    using System.Text;
    using System.Text.RegularExpressions;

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
        public string SafeCode { get; private set; }
        public string CauseType { get; private set; }
        public int? CauseHResult { get; private set; }
        public int? CleanupErrorCode { get; private set; }
        internal QueryPinException(int code, string safeCode, Exception cause) : base(code, safeCode)
        {
            SafeCode = safeCode;
            if (cause != null) { CauseType = cause.GetType().FullName; CauseHResult = cause.HResult; }
        }
        internal void RetainRecovery(QueryPin pin, int code) { recovery = pin; CleanupErrorCode = code; }
        // Method-only transfer avoids exposing the recovery object's private resources to serializers.
        public QueryPin TakeRecoveryPin() { QueryPin pin = recovery; recovery = null; return pin; }
    }

    public static class NativeUtcClock
    {
        [DllImport("kernel32.dll")]
        private static extern void GetSystemTimePreciseAsFileTime(out long fileTime);

        // GetProcessTimes supplies UTC FILETIME at finer resolution than .NET Framework UtcNow.
        public static DateTime Now()
        {
            long fileTime;
            GetSystemTimePreciseAsFileTime(out fileTime);
            return DateTime.FromFileTimeUtc(fileTime);
        }
    }

    public static class NativeRecorderProjection
    {
        public static bool MatchesCmdRole(string line, string cmd)
        {
            string exe = Regex.Escape(cmd);
            return Regex.IsMatch(line, "^\\s*(?:\"" + exe + "\"|" + exe + ")\\s+/d\\s+/c\\s+start-portable\\.cmd\\s*$");
        }

        // The provider calls this after validating the retained metadata and snapshot row.
        public static Hashtable TryCmdMetadata(Hashtable value, QueryPin pin, string birth, string cmd)
        {
            string exe = (string)value["exe"], line = (string)value["commandLine"];
            if (!String.Equals(exe, cmd, StringComparison.OrdinalIgnoreCase) ||
                String.IsNullOrWhiteSpace(line) || !MatchesCmdRole(line, cmd)) return null;
            return new Hashtable(StringComparer.OrdinalIgnoreCase) {
                { "mainPid", pin.Pid }, { "startedUtc", birth }, { "parentPid", value["parentPid"] },
                { "account", value["account"] }, { "session", value["session"] }, { "exe", exe },
                { "role", "CMD" }, { "argumentKind", "START_PORTABLE" },
                { "handle", value["handle"] }, { "visible", value["visible"] }
            };
        }

        // The fast path accepts only a fully validated CMD projection with a
        // native pin and a plain snapshot row. Let the recorder diagnose all other inputs.
        public static OrderedDictionary TryCmdNode(Hashtable metadata, QueryPin pin, Hashtable row,
            string account, long session, string systemRoot, long observedMs)
        {
            if (metadata.GetType() != typeof(Hashtable) || row.GetType() != typeof(Hashtable) ||
                !String.Equals(metadata["role"] as string, "CMD", StringComparison.Ordinal) ||
                !String.Equals(metadata["argumentKind"] as string, "START_PORTABLE", StringComparison.Ordinal))
                return null;

            object pid = metadata["mainPid"], parent = metadata["parentPid"], sessionValue = metadata["session"];
            string birth = metadata["startedUtc"] as string, exe = metadata["exe"] as string;
            object handle = metadata["handle"], visible = metadata["visible"];
            DateTime born;
            if (!(pid is int) || (int)pid <= 0 || (int)pid != pin.Pid || !Object.Equals(pid, row["pid"]) ||
                !(parent is int) || (int)parent < 0 || !Object.Equals(parent, row["parentPid"]) ||
                birth == null || birth != pin.StartedUtc ||
                !DateTime.TryParseExact(birth, "o", CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out born) ||
                born.Kind != DateTimeKind.Utc ||
                !String.Equals(metadata["account"] as string, account, StringComparison.Ordinal) ||
                !(sessionValue is int) || (int)sessionValue != session ||
                exe == null || !String.Equals(exe, System.IO.Path.Combine(systemRoot, @"System32\cmd.exe"), StringComparison.OrdinalIgnoreCase) ||
                !String.Equals(System.IO.Path.GetFileName(exe), row["name"] as string, StringComparison.OrdinalIgnoreCase) ||
                !(visible is bool) || (!(handle is int) && !(handle is long)) || Convert.ToInt64(handle) < 0)
                return null;

            return new OrderedDictionary(StringComparer.OrdinalIgnoreCase) {
                { "mainPid", pid }, { "startedUtc", birth }, { "parentPid", parent }, { "account", account },
                { "session", sessionValue }, { "exe", exe }, { "role", "CMD" }, { "argumentKind", "START_PORTABLE" },
                { "handle", handle }, { "visible", visible },
                { "pinSource", "PROVIDER_QUERY_PIN_BEFORE_METADATA" }, { "pinRetained", true },
                { "pinRetainedAtObservation", true }, { "observedMs", observedMs }, { "exitUtc", null },
                { "exitCheckedUtc", null }, { "exitSource", "NOT_CHECKED" }, { "exited", null }
            };
        }
    }

    public sealed class MetadataWarmupTiming
    {
        private static readonly double TickMs = 1000.0 / Stopwatch.Frequency;
        private readonly long started = Stopwatch.GetTimestamp();
        private readonly OrderedDictionary segments = new OrderedDictionary {
            { "AcquirePin", null }, { "Query", null }, { "Owner", null }, { "WindowApi", null },
            { "ProviderMetadata", null }, { "ExitProof", null }, { "ReleaseTemporaryPin", null }, { "Total", null }
        };

        public void Record(string segment, long from)
        {
            if (!segments.Contains(segment)) throw new ArgumentException("segment");
            double elapsed = (Stopwatch.GetTimestamp() - from) * TickMs;
            if (segment == "ProviderMetadata")
                elapsed -= (double)segments["Query"] + (double)segments["Owner"] + (double)segments["WindowApi"];
            segments[segment] = elapsed;
        }

        public OrderedDictionary Finish()
        {
            Record("Total", started);
            return segments;
        }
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

        public DateTime BirthUtc()
        {
            return DateTime.FromFileTimeUtc(bornFileTime);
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
        internal T WithMetadataHandle<T>(Func<IntPtr, T> read)
        {
            lock (sync)
            {
                if (handle == IntPtr.Zero || !IdentityVerified) throw Invalid("P2_QUERY_PIN_NOT_HELD");
                return read(handle);
            }
        }

        public override string ToString() { return "P2_QUERY_PIN"; }
    }

    // The raw handle stays inside C#. Disposal and handle-backed reads share the pin lock.
    public interface IProcessMetadataApi
    {
        string Image(IntPtr process);
        uint Session(int pid);
        int ParentPid(IntPtr process, int pid);
        string CommandLine(IntPtr process);
        IProcessMetadataToken OpenToken(IntPtr process);
    }

    public interface IProcessMetadataToken : IDisposable
    {
        ProcessMetadataAccount ReadAccount();
    }

    public sealed class ProcessMetadataAccount
    {
        public string Domain { get; private set; }
        public string User { get; private set; }
        public ProcessMetadataAccount(string domain, string user) { Domain = domain; User = user; }
    }

    public sealed class ProcessMetadata
    {
        public int Pid { get; internal set; }
        public int ParentPid { get; internal set; }
        public string StartedUtc { get; internal set; }
        public int Session { get; internal set; }
        public string Exe { get; internal set; }
        public string CommandLine { get; internal set; }
    }

    public sealed class ProcessMetadataException : Win32Exception
    {
        public string MetadataSubstage { get; private set; }
        public string ReasonCode { get; private set; }
        public string FieldCode { get; private set; }
        public string ObservedClrType { get; private set; }

        internal ProcessMetadataException(int error, string stage, string reason, string field, Type observed)
            : base(error, reason)
        {
            MetadataSubstage = stage;
            ReasonCode = reason;
            FieldCode = field;
            ObservedClrType = observed == null ? null : observed.FullName;
        }
    }

    public sealed class ProcessMetadataReader
    {
        private readonly IProcessMetadataApi api;
        private readonly object tokenLock = new object();
        private readonly List<IProcessMetadataToken> retainedTokens = new List<IProcessMetadataToken>();
        public int OutstandingTokenCount { get { lock (tokenLock) { return retainedTokens.Count; } } }

        public ProcessMetadataReader(IProcessMetadataApi metadataApi)
        {
            if (metadataApi == null) throw new ArgumentNullException("metadataApi");
            api = metadataApi;
        }

        // Only the provider's private projection from the typed retained readers is passed here.
        public static string BindingFailure(Hashtable value, QueryPin pin, string account, int session)
        {
            if ((int)value["pid"] != pin.Pid) return "PID";
            if (!String.Equals((string)value["account"], account, StringComparison.Ordinal)) return "ACCOUNT";
            if ((int)value["session"] != session) return "SESSION";
            if (!String.Equals((string)value["startedUtc"], pin.StartedUtc, StringComparison.Ordinal)) return "BIRTH_UTC";
            long handle = (long)value["handle"];
            bool visible = (bool)value["visible"];
            int windowPid = (int)value["windowPid"];
            if (handle < 0 || (handle > 0 ? !visible || windowPid != pin.Pid : visible || windowPid != 0))
                return "WINDOW_API";
            return null;
        }

        public Hashtable ReadAfterWindow(QueryPin pin, ProcessMetadata query, ProcessMetadataAccount owner,
            long handle, bool visible)
        {
            // Bracket PID-only session and window calls with liveness on the retained process.
            RequireAlive(pin);
            return new Hashtable(StringComparer.OrdinalIgnoreCase) {
                { "pid", query.Pid }, { "parentPid", query.ParentPid }, { "startedUtc", query.StartedUtc },
                { "session", query.Session }, { "exe", query.Exe }, { "commandLine", query.CommandLine },
                { "account", owner.Domain + "\\" + owner.User },
                { "handle", handle }, { "visible", visible }, { "windowPid", handle > 0 ? query.Pid : 0 }
            };
        }

        internal static ProcessMetadataException QueryType(string field, Type observed)
        {
            return new ProcessMetadataException(13, "SOURCE_SCHEMA", "P2_PROVIDER_METADATA_TYPE", field, observed);
        }

        internal static ProcessMetadataException OwnerFailure(int error, string field, Type observed)
        {
            return new ProcessMetadataException(error, "SOURCE_OWNER", "P2_PROVIDER_OWNER_UNAVAILABLE", field, observed);
        }

        private static ProcessMetadataException QueryFailure(int error, string field)
        {
            return new ProcessMetadataException(error, "SOURCE_QUERY", "P2_PROVIDER_METADATA_UNAVAILABLE", field, null);
        }

        private static int ErrorCode(Exception error)
        {
            var nativeError = error as Win32Exception;
            return nativeError == null || nativeError.NativeErrorCode == 0 ? 13 : nativeError.NativeErrorCode;
        }

        private static T QueryField<T>(string field, Func<T> read)
        {
            try { return read(); }
            catch (ProcessMetadataException) { throw; }
            catch (Exception error) { throw QueryFailure(ErrorCode(error), field); }
        }

        public void RequireAlive(QueryPin pin)
        {
            if (pin == null) throw QueryFailure(6, "PIN");
            if (QueryField("PIN", () => pin.ExitProof()).Exited) throw QueryFailure(1067, "PIN");
        }

        internal static bool ValidText(string value, int maximum)
        {
            return !String.IsNullOrWhiteSpace(value) && value.Length <= maximum && value.IndexOf('\0') < 0;
        }

        public ProcessMetadata ReadQuery(QueryPin pin)
        {
            if (pin == null) throw QueryFailure(6, "PIN");
            return QueryField("PIN", () => pin.WithMetadataHandle(handle =>
            {
                RequireAlive(pin);
                string exe = QueryField("EXE", () => api.Image(handle));
                if (!ValidText(exe, 32767)) throw QueryType("EXE", exe == null ? null : typeof(string));
                uint session = QueryField("SESSION", () => api.Session(pin.Pid));
                if (session > Int32.MaxValue) throw QueryType("SESSION", typeof(uint));
                int parent = QueryField("PARENT_PID", () => api.ParentPid(handle, pin.Pid));
                if (parent < 0) throw QueryType("PARENT_PID", typeof(int));
                string command = QueryField("ARGUMENT_TEXT", () => api.CommandLine(handle));
                if (!ValidText(command, 32767)) throw QueryType("ARGUMENT_TEXT", command == null ? null : typeof(string));
                return new ProcessMetadata {
                    Pid = pin.Pid, ParentPid = parent, StartedUtc = pin.StartedUtc,
                    Session = (int)session, Exe = exe, CommandLine = command
                };
            }));
        }

        public ProcessMetadataAccount ReadOwner(QueryPin pin)
        {
            if (pin == null) throw QueryFailure(6, "PIN");
            return QueryField("PIN", () => pin.WithMetadataHandle(handle =>
            {
                RequireAlive(pin);
                IProcessMetadataToken token = null;
                ProcessMetadataException failure = null;
                try
                {
                    token = api.OpenToken(handle);
                    if (token == null) throw OwnerFailure(13, "OWNER_STATUS", null);
                    ProcessMetadataAccount account = token.ReadAccount();
                    if (account == null) throw OwnerFailure(13, "OWNER_STATUS", null);
                    if (!ValidText(account.Domain, 32767) || account.Domain.IndexOf('\\') >= 0)
                        throw OwnerFailure(13, "OWNER_DOMAIN", account.Domain == null ? null : typeof(string));
                    if (!ValidText(account.User, 32767) || account.User.IndexOf('\\') >= 0)
                        throw OwnerFailure(13, "OWNER_USER", account.User == null ? null : typeof(string));
                    return account;
                }
                catch (Exception error)
                {
                    failure = error as ProcessMetadataException ?? OwnerFailure(ErrorCode(error), "OWNER_STATUS", null);
                    throw failure;
                }
                finally
                {
                    if (token != null)
                    {
                        try { token.Dispose(); }
                        catch (Exception error)
                        {
                            lock (tokenLock) { retainedTokens.Add(token); }
                            // Preserve the source error. Remaining also retries and verifies cleanup.
                            if (failure == null) throw OwnerFailure(ErrorCode(error), "OWNER_STATUS", null);
                        }
                    }
                }
            }));
        }

        public void RetryTokenCleanup()
        {
            lock (tokenLock)
            {
                ProcessMetadataException failure = null;
                for (int i = retainedTokens.Count - 1; i >= 0; i--)
                {
                    try { retainedTokens[i].Dispose(); retainedTokens.RemoveAt(i); }
                    catch (Exception error) { if (failure == null) failure = OwnerFailure(ErrorCode(error), "OWNER_STATUS", null); }
                }
                if (failure != null) throw failure;
            }
        }
    }

    public sealed class NativeProcessMetadataApi : IProcessMetadataApi
    {
        private const int InsufficientBuffer = 122;
        private const int ProcessBasicInformation = 0;
        private const int ProcessCommandLineInformation = 60;
        private const int StatusInfoLengthMismatch = unchecked((int)0xC0000004);
        private const int TokenUser = 1;
        private const uint TokenQuery = 0x0008;

        [StructLayout(LayoutKind.Sequential)]
        private struct ProcessBasicInfo
        {
            public int ExitStatus;
            public IntPtr Peb;
            public UIntPtr AffinityMask;
            public int BasePriority;
            public UIntPtr Pid;
            public UIntPtr ParentPid;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder image, ref int length);
        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern bool ProcessIdToSessionId(uint pid, out uint session);
        [DllImport("ntdll.dll", EntryPoint = "NtQueryInformationProcess", ExactSpelling = true)]
        private static extern int QueryBasicInformation(IntPtr process, int kind, out ProcessBasicInfo data, int capacity, out int length);
        [DllImport("ntdll.dll", ExactSpelling = true)]
        private static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr data, int capacity, out int length);
        [DllImport("advapi32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern bool OpenProcessToken(IntPtr process, uint rights, out IntPtr token);
        [DllImport("advapi32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr data, int capacity, out int length);
        [DllImport("advapi32.dll", ExactSpelling = true)]
        private static extern bool IsValidSid(IntPtr sid);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        private static extern bool LookupAccountSidW(string system, IntPtr sid, StringBuilder name, ref int nameSize,
            StringBuilder domain, ref int domainSize, out int use);
        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern bool CloseHandle(IntPtr handle);

        string IProcessMetadataApi.Image(IntPtr process)
        {
            var image = new StringBuilder(32768);
            int length = image.Capacity;
            if (!QueryFullProcessImageNameW(process, 0, image, ref length)) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (length <= 0 || length >= image.Capacity || length != image.Length)
                throw ProcessMetadataReader.QueryType("EXE", typeof(string));
            return image.ToString();
        }

        uint IProcessMetadataApi.Session(int pid)
        {
            uint session;
            if (!ProcessIdToSessionId((uint)pid, out session)) throw new Win32Exception(Marshal.GetLastWin32Error());
            return session;
        }

        int IProcessMetadataApi.ParentPid(IntPtr process, int pid)
        {
            ProcessBasicInfo data;
            int length, size = Marshal.SizeOf(typeof(ProcessBasicInfo));
            int status = QueryBasicInformation(process, ProcessBasicInformation, out data, size, out length);
            if (status != 0) throw new Win32Exception(status);
            if (length != size || data.ParentPid.ToUInt64() > Int32.MaxValue)
                throw ProcessMetadataReader.QueryType("PARENT_PID", typeof(ulong));
            if (data.Pid.ToUInt64() != (ulong)pid)
                throw new ProcessMetadataException(13, "SOURCE_SCHEMA", "P2_PROVIDER_METADATA_PID_RACED", "PID", typeof(ulong));
            return (int)data.ParentPid.ToUInt64();
        }

        string IProcessMetadataApi.CommandLine(IntPtr process)
        {
            int size, header = 2 * IntPtr.Size;
            int status = NtQueryInformationProcess(process, ProcessCommandLineInformation, IntPtr.Zero, 0, out size);
            if (status != StatusInfoLengthMismatch) throw new Win32Exception(status);
            if (size <= header || size > header + 65536) throw ProcessMetadataReader.QueryType("ARGUMENT_TEXT", null);
            IntPtr data = Marshal.AllocHGlobal(size);
            try
            {
                int length;
                status = NtQueryInformationProcess(process, ProcessCommandLineInformation, data, size, out length);
                if (status != 0) throw new Win32Exception(status);
                return DecodeCommandLine(data, size, length);
            }
            finally { Marshal.FreeHGlobal(data); }
        }

        internal static string DecodeCommandLine(IntPtr data, int capacity, int returned)
        {
            int header = 2 * IntPtr.Size;
            if (data == IntPtr.Zero || returned <= header || returned > capacity)
                throw ProcessMetadataReader.QueryType("ARGUMENT_TEXT", null);
            int length = (ushort)Marshal.ReadInt16(data), maximum = (ushort)Marshal.ReadInt16(data, 2);
            IntPtr text = Marshal.ReadIntPtr(data, IntPtr.Size);
            if (length == 0 || ((length | maximum) & 1) != 0 || length > maximum ||
                !Contains(data, returned, text, maximum, header, 2))
                throw ProcessMetadataReader.QueryType("ARGUMENT_TEXT", null);
            return Marshal.PtrToStringUni(text, length / 2);
        }

        private static bool Contains(IntPtr data, int length, IntPtr value, int bytes, int header, int alignment)
        {
            ulong start = IntPtr.Size == 4 ? unchecked((uint)data.ToInt32()) : unchecked((ulong)data.ToInt64());
            ulong address = IntPtr.Size == 4 ? unchecked((uint)value.ToInt32()) : unchecked((ulong)value.ToInt64());
            return bytes <= length && address >= start && address % (uint)alignment == 0 &&
                address - start >= (ulong)header && address - start <= (ulong)(length - bytes);
        }

        IProcessMetadataToken IProcessMetadataApi.OpenToken(IntPtr process)
        {
            return NativeToken.Open(process);
        }

        internal static IntPtr DecodeTokenUserSid(IntPtr data, int capacity, int returned)
        {
            int header = 2 * IntPtr.Size;
            if (data == IntPtr.Zero || returned < header + 8 || returned > capacity)
                throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", null);
            IntPtr sid = Marshal.ReadIntPtr(data);
            if (!Contains(data, returned, sid, 8, header, 4))
                throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", null);
            int subAuthorities = Marshal.ReadByte(sid, 1);
            if (subAuthorities > 15 || !Contains(data, returned, sid, 8 + 4 * subAuthorities, header, 4) || !IsValidSid(sid))
                throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", null);
            return sid;
        }

        private sealed class NativeToken : IProcessMetadataToken
        {
            private IntPtr token;

            internal static NativeToken Open(IntPtr process)
            {
                var owner = new NativeToken();
                if (!OpenProcessToken(process, TokenQuery, out owner.token)) throw new Win32Exception(Marshal.GetLastWin32Error());
                if (owner.token == IntPtr.Zero || owner.token == new IntPtr(-1))
                    throw ProcessMetadataReader.OwnerFailure(6, "OWNER_STATUS", null);
                return owner;
            }

            public ProcessMetadataAccount ReadAccount()
            {
                int size, header = 2 * IntPtr.Size;
                if (GetTokenInformation(token, TokenUser, IntPtr.Zero, 0, out size))
                    throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", null);
                int error = Marshal.GetLastWin32Error();
                if (error != InsufficientBuffer) throw new Win32Exception(error);
                if (size < header + 8 || size > header + 68) throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", null);
                IntPtr data = Marshal.AllocHGlobal(size);
                try
                {
                    int length;
                    if (!GetTokenInformation(token, TokenUser, data, size, out length)) throw new Win32Exception(Marshal.GetLastWin32Error());
                    return Lookup(DecodeTokenUserSid(data, size, length));
                }
                finally { Marshal.FreeHGlobal(data); }
            }

            private static ProcessMetadataAccount Lookup(IntPtr sid)
            {
                int userLength = 0, domainLength = 0, use;
                if (LookupAccountSidW(null, sid, null, ref userLength, null, ref domainLength, out use))
                    throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", null);
                int error = Marshal.GetLastWin32Error();
                if (error != InsufficientBuffer) throw new Win32Exception(error);
                if (userLength < 2 || userLength > 32768) throw ProcessMetadataReader.OwnerFailure(13, "OWNER_USER", null);
                if (domainLength < 2 || domainLength > 32768) throw ProcessMetadataReader.OwnerFailure(13, "OWNER_DOMAIN", null);
                var user = new StringBuilder(userLength);
                var domain = new StringBuilder(domainLength);
                if (!LookupAccountSidW(null, sid, user, ref userLength, domain, ref domainLength, out use))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                if (use != 1) throw ProcessMetadataReader.OwnerFailure(13, "OWNER_STATUS", typeof(int)); // SidTypeUser
                if (user.Length + 1 != user.Capacity) throw ProcessMetadataReader.OwnerFailure(13, "OWNER_USER", typeof(string));
                if (domain.Length + 1 != domain.Capacity) throw ProcessMetadataReader.OwnerFailure(13, "OWNER_DOMAIN", typeof(string));
                return new ProcessMetadataAccount(domain.ToString(), user.ToString());
            }

            public void Dispose()
            {
                if (token == IntPtr.Zero) return;
                if (!CloseHandle(token)) throw new Win32Exception(Marshal.GetLastWin32Error());
                token = IntPtr.Zero;
            }
        }
    }
}
