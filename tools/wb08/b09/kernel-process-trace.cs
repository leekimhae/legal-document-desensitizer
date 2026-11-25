using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

// The x64 layout below is for EVENT_TRACE_LOGFILEW / EVENT_RECORD and
// EVENT_TRACE_PROPERTIES from the Windows SDK. Only fields read or set here
// are declared. The provider is keyword-filtered to process lifecycle events.
public sealed class B09KernelProcessTrace : IDisposable {
    const string SessionName = "WB08-B09-ScopedProcessRecorder";
    static readonly Guid Provider = new Guid("22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716");
    const int PropertiesSize = 120;
    const int BufferBytes = PropertiesSize + 4096;
    const uint Stop = 1, Flush = 3;
    readonly B09RetainedProcessTree tree = new B09RetainedProcessTree();
    readonly object eventGate = new object();
    readonly ManualResetEvent shuttingDown = new ManualResetEvent(false);
    readonly HashSet<string> errors = new HashSet<string>();
    readonly RecordCallback callback;
    ulong session, reader = ulong.MaxValue;
    IntPtr loggerName;
    Thread receiveThread, flushThread;
    volatile bool stopping;
    long sourceLoss;
    bool shutdownStarted;
    volatile bool disposed;
    public long Started { get; private set; }
    public long Ended { get; private set; }

    [StructLayout(LayoutKind.Explicit, Size = 448)]
    struct TraceLogfile {
        [FieldOffset(8)] public IntPtr LoggerName;
        [FieldOffset(28)] public uint ProcessTraceMode;
        [FieldOffset(424)] public IntPtr EventRecordCallback;
    }
    [StructLayout(LayoutKind.Explicit, Size = 112)]
    struct EventRecord {
        [FieldOffset(24)] public Guid ProviderId;
        [FieldOffset(40)] public ushort Id;
        [FieldOffset(42)] public byte Version;
        [FieldOffset(86)] public ushort UserDataLength;
        [FieldOffset(96)] public IntPtr UserData;
    }
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate void RecordCallback(ref EventRecord record);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] static extern uint StartTraceW(out ulong trace, string name, IntPtr props);
    [DllImport("advapi32.dll")] static extern uint EnableTraceEx2(ulong trace, ref Guid provider, uint control, byte level, ulong any, ulong all, uint timeout, IntPtr parameters);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] static extern ulong OpenTraceW(ref TraceLogfile logfile);
    [DllImport("advapi32.dll")] static extern uint ProcessTrace([In] ulong[] traces, uint count, IntPtr from, IntPtr to);
    [DllImport("advapi32.dll")] static extern uint CloseTrace(ulong trace);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] static extern uint ControlTraceW(ulong trace, string name, IntPtr props, uint control);

    static IntPtr Properties(bool start) {
        var buffer = Marshal.AllocHGlobal(BufferBytes);
        Marshal.Copy(new byte[BufferBytes], 0, buffer, BufferBytes);
        Marshal.WriteInt32(buffer, 0, BufferBytes);
        Marshal.WriteInt32(buffer, 44, 0x00020000);  // WNODE_FLAG_TRACED_GUID
        Marshal.WriteInt32(buffer, 116, PropertiesSize);
        if (start) {
            Marshal.WriteInt32(buffer, 40, 1); // QPC time ordering for the transport
            Marshal.WriteInt32(buffer, 48, 16); // 16 KiB per buffer
            Marshal.WriteInt32(buffer, 52, 4);
            Marshal.WriteInt32(buffer, 56, 64);
            Marshal.WriteInt32(buffer, 64, 0x10000100); // real time, shared buffer across CPUs
            Marshal.WriteInt32(buffer, 68, 1);
        }
        return buffer;
    }
    static void Check(uint code, string operation) {
        if (code != 0) throw new InvalidOperationException("B09_ETW_" + operation + "_" + code);
    }
    void Error(string operation, uint code) {
        lock (errors) errors.Add("B09_ETW_" + operation + "_" + code);
    }

    public B09KernelProcessTrace() {
        if (IntPtr.Size != 8) throw new InvalidOperationException("B09_ETW_X64_REQUIRED");
        callback = OnEvent;
        try {
            var props = Properties(true);
            ulong id;
            try { Check(StartTraceW(out id, SessionName, props), "START"); }
            finally { Marshal.FreeHGlobal(props); }
            session = id;
            loggerName = Marshal.StringToHGlobalUni(SessionName);
            var logfile = new TraceLogfile { LoggerName = loggerName, ProcessTraceMode = 0x10000100, EventRecordCallback = Marshal.GetFunctionPointerForDelegate(callback) };
            reader = OpenTraceW(ref logfile);
            if (reader == ulong.MaxValue) throw new InvalidOperationException("B09_ETW_OPEN_" + Marshal.GetLastWin32Error());
            var provider = Provider;
            Check(EnableTraceEx2(session, ref provider, 1, 4, 0x10, 0, 5000, IntPtr.Zero), "ENABLE");
            Started = DateTime.UtcNow.ToFileTimeUtc();
            receiveThread = new Thread(Receive) { IsBackground = true, Name = "B09 process events" };
            receiveThread.Start();
            flushThread = new Thread(FlushLoop) { IsBackground = true, Name = "B09 ETW low-latency flush" };
            flushThread.Start();
        } catch {
            try { Dispose(); }
            catch { throw new InvalidOperationException("B09_ETW_CLEANUP"); }
            lock (errors) if (errors.Count != 0) throw new InvalidOperationException("B09_ETW_CLEANUP");
            throw;
        }
    }

    void Receive() {
        try {
            uint result = ProcessTrace(new ulong[] { reader }, 1, IntPtr.Zero, IntPtr.Zero);
            if (result != 0 || !stopping) Error("READER", result);
        } catch { Error("READER", 1); }
    }
    void FlushLoop() {
        IntPtr props = IntPtr.Zero;
        try {
            props = Properties(false);
            // Normal ETW timers flush at whole seconds. Flush early so short
            // children have a chance to be pinned while their PID still exists.
            while (!shuttingDown.WaitOne(15)) {
                uint code = ControlTraceW(session, null, props, Flush);
                if (code != 0) { Error("FLUSH", code); return; }
                Marshal.WriteInt32(props, 112, 0);
            }
        } catch { Error("FLUSH", 1); }
        finally { Marshal.FreeHGlobal(props); }
    }

    internal struct Lifecycle {
        public uint Pid, ParentPid;
        public ulong Sequence, ParentSequence;
        public long Born, Exit;
        public int ExitCode;
    }

    internal static Lifecycle Decode(ushort eventId, byte version, IntPtr data, int length) {
        // Manifest wire offsets, without native struct alignment. Stop v0
        // has no sequence number despite its current event-message inserts.
        bool start = eventId == 1;
        if ((!start && eventId != 2) || version > (start ? 4 : 2) || data == IntPtr.Zero)
            throw new InvalidOperationException("B09_ETW_EVENT_SCHEMA");
        bool hasSequence = version >= (start ? 3 : 2);
        int minimum = start ? (hasSequence ? 48 : version == 0 ? 20 : 24) : (version == 0 ? 48 : version == 1 ? 76 : 84);
        if (length <= minimum) throw new InvalidOperationException("B09_ETW_EVENT_SCHEMA");
        CheckPayloadTail(data, length, minimum, start, version, hasSequence);
        int offset = hasSequence ? 12 : 4;
        var item = new Lifecycle {
            Pid = unchecked((uint)Marshal.ReadInt32(data)),
            Sequence = hasSequence ? unchecked((ulong)Marshal.ReadInt64(data, 4)) : 0,
            Born = Marshal.ReadInt64(data, offset)
        };
        if (start) {
            item.ParentPid = unchecked((uint)Marshal.ReadInt32(data, offset + 8));
            if (hasSequence) item.ParentSequence = unchecked((ulong)Marshal.ReadInt64(data, offset + 12));
        } else {
            item.Exit = Marshal.ReadInt64(data, offset + 8);
            item.ExitCode = Marshal.ReadInt32(data, offset + 16);
        }
        if (item.Pid == 0 || (hasSequence && item.Sequence == 0) ||
            (start && hasSequence && item.ParentPid != 0 && item.ParentSequence == 0) ||
            item.Born <= 0 || item.Born > MaxFileTime || (!start && (item.Exit < item.Born || item.Exit > MaxFileTime)))
            throw new InvalidOperationException("B09_ETW_EVENT_DECODE");
        return item;
    }

    static int AfterString(IntPtr data, int length, int offset, int width) {
        for (; offset <= length - width; offset += width) {
            if ((width == 1 ? Marshal.ReadByte(data, offset) : Marshal.ReadInt16(data, offset)) == 0) return offset + width;
        }
        throw new InvalidOperationException("B09_ETW_EVENT_SCHEMA");
    }

    static void CheckPayloadTail(IntPtr data, int length, int offset, bool start, byte version, bool hasSequence) {
        if (hasSequence && start) {
            if (length - offset < 8 || Marshal.ReadByte(data, offset) != 1 || Marshal.ReadByte(data, offset + 1) > 15)
                throw new InvalidOperationException("B09_ETW_EVENT_SCHEMA");
            offset += 8 + 4 * Marshal.ReadByte(data, offset + 1); // MandatoryLabel SID
        }
        offset = AfterString(data, length, offset, start ? 2 : 1); // ImageName, never copied
        if (start && version >= 2) {
            offset = AfterString(data, length, offset + 8, 2); // checksum/timestamp then package name
            offset = AfterString(data, length, offset, 2); // package-relative app ID
            if (version == 4) offset += 4;
        }
        if (offset != length) throw new InvalidOperationException("B09_ETW_EVENT_SCHEMA");
    }

    static readonly long MaxFileTime = DateTime.SpecifyKind(DateTime.MaxValue, DateTimeKind.Utc).ToFileTimeUtc();

    void OnEvent(ref EventRecord record) {
        if (record.ProviderId != Provider || (record.Id != 1 && record.Id != 2)) return;
        lock (eventGate) {
            if (disposed) return;
            try {
                var item = Decode(record.Id, record.Version, record.UserData, record.UserDataLength);
                if (record.Id == 1) tree.BirthEvent(item.Pid, item.Born, item.ParentPid, item.Sequence, item.ParentSequence);
                else tree.StopEvent(item.Pid, item.Born, item.Sequence, item.Exit, item.ExitCode);
            } catch (InvalidOperationException e) {
                tree.Loss(e.Message == "B09_ETW_EVENT_SCHEMA" ? e.Message : "B09_ETW_EVENT_DECODE");
            } catch { tree.Loss("B09_ETW_EVENT_DECODE"); }
        }
    }

    bool StopSession() {
        if (session == 0) return true;
        IntPtr props = IntPtr.Zero;
        try {
            props = Properties(false);
            uint code = ControlTraceW(session, null, props, Stop);
            if (code == 4201) { Error("STOP", code); session = 0; return true; } // ERROR_WMI_INSTANCE_NOT_FOUND
            if (code != 0) { Error("STOP", code); return false; }
            session = 0;
            sourceLoss = (long)unchecked((uint)Marshal.ReadInt32(props, 88)) +
                unchecked((uint)Marshal.ReadInt32(props, 96)) + unchecked((uint)Marshal.ReadInt32(props, 100));
            return true;
        } catch { Error("STOP", 1); return false; }
        finally { Marshal.FreeHGlobal(props); }
    }

    void StopAndDrain() {
        if (shutdownStarted) return;
        shutdownStarted = true;
        Ended = DateTime.UtcNow.ToFileTimeUtc();
        shuttingDown.Set();
        try {
            if (flushThread != null && !flushThread.Join(5000)) Error("FLUSH_JOIN", 1);
        } finally {
            // Always stop the owned producer, even if Open/Enable, the flush
            // thread or the join failed. Drain only after a successful stop.
            stopping = true;
            try {
                if (StopSession() && receiveThread != null && !receiveThread.Join(10000)) Error("DRAIN_JOIN", 1);
            } finally {
                try {
                    if (reader != ulong.MaxValue) {
                        uint code = CloseTrace(reader);
                        if (code != 0 && code != 7007) Error("CLOSE", code); // ERROR_CTX_CLOSE_PENDING
                    }
                } finally { if (session != 0) StopSession(); }
            }
        }
        if (receiveThread != null && !receiveThread.Join(5000)) Error("READER_NOT_DRAINED", 1);
        if (flushThread != null && !flushThread.Join(5000)) Error("FLUSH_NOT_STOPPED", 1);
    }
    public B09RetainedProcessTree.Result Finish(B09RetainedProcessTree.Identity[] roots) {
        StopAndDrain();
        lock (eventGate) lock (errors) return tree.Complete(roots, Started, Ended, sourceLoss, new List<string>(errors).ToArray());
    }

    public static string ReadControlLine(int timeoutSeconds) {
        var response = new TaskCompletionSource<string>();
        new Thread(() => {
            try {
                var text = new System.Text.StringBuilder();
                for (int i = 0; i <= 16384; i++) {
                    int next = Console.In.Read();
                    if (next < 0) break;
                    if (next == '\n') { response.SetResult(text.ToString().TrimEnd('\r')); return; }
                    text.Append((char)next);
                }
            } catch { /* Report a fixed control error on the owner thread. */ }
            response.SetResult(null);
        }) { IsBackground = true }.Start();
        if (!response.Task.Wait(TimeSpan.FromSeconds(timeoutSeconds))) throw new InvalidOperationException("B09_RECORDER_FINISH_TIMEOUT");
        return response.Task.Result;
    }

    internal static bool SessionAbsent() {
        var props = Properties(false);
        try {
            uint code = ControlTraceW(0, SessionName, props, 0); // EVENT_TRACE_CONTROL_QUERY
            if (code == 4201) return true;
            Check(code, "QUERY");
            return false;
        } finally { Marshal.FreeHGlobal(props); }
    }

    public void Dispose() {
        if (disposed) return;
        disposed = true;
        try { StopAndDrain(); }
        finally {
            try {
                if (session != 0 && !StopSession()) throw new InvalidOperationException("B09_ETW_CLEANUP");
            } finally {
                lock (eventGate) tree.Dispose();
                if (flushThread == null || !flushThread.IsAlive) shuttingDown.Dispose();
                if (receiveThread == null || !receiveThread.IsAlive) Marshal.FreeHGlobal(loggerName);
            }
            GC.KeepAlive(callback);
        }
    }
}
