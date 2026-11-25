using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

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
    readonly ManualResetEvent shuttingDown = new ManualResetEvent(false);
    readonly List<string> errors = new List<string>();
    readonly RecordCallback callback;
    ulong session, reader = ulong.MaxValue;
    IntPtr loggerName;
    Thread receiveThread, flushThread;
    volatile bool stopping;
    long sourceLoss;
    bool disposed;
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
        } catch { Dispose(); throw; }
    }

    void Receive() {
        try {
            uint result = ProcessTrace(new ulong[] { reader }, 1, IntPtr.Zero, IntPtr.Zero);
            if (result != 0 || !stopping) Error("READER", result);
        } catch { Error("READER", 1); }
    }
    void FlushLoop() {
        var props = Properties(false);
        try {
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

    void OnEvent(ref EventRecord record) {
        if (record.ProviderId != Provider || (record.Id != 1 && record.Id != 2)) return;
        try {
            var p = record.UserData;
            // Kernel-Process manifest layouts: v0..2 start / v0..1 stop
            // have no sequence number. Later layouts add process sequence and
            // start also adds parent sequence. Unknown versions fail closed.
            bool birth = record.Id == 1;
            bool sequence = record.Version >= (birth ? 3 : 2);
            if (p == IntPtr.Zero || record.Version > (birth ? 4 : 2) || record.UserDataLength < (birth ? (sequence ? 32 : 16) : (sequence ? 32 : 24))) {
                tree.Loss("B09_ETW_EVENT_SCHEMA"); return;
            }
            uint pid = unchecked((uint)Marshal.ReadInt32(p));
            ulong versionId = sequence ? unchecked((ulong)Marshal.ReadInt64(p, 4)) : 0;
            int offset = sequence ? 12 : 4;
            long born = Marshal.ReadInt64(p, offset);
            if (birth) tree.BirthEvent(pid, born, unchecked((uint)Marshal.ReadInt32(p, offset + 8)), versionId,
                sequence ? unchecked((ulong)Marshal.ReadInt64(p, offset + 12)) : 0);
            else tree.StopEvent(pid, born, versionId, Marshal.ReadInt64(p, offset + 8), Marshal.ReadInt32(p, offset + 16));
        } catch { tree.Loss("B09_ETW_EVENT_DECODE"); }
    }

    void StopAndDrain() {
        if (stopping) return;
        shuttingDown.Set();
        if (flushThread != null && !flushThread.Join(5000)) Error("FLUSH_JOIN", 1);
        Ended = DateTime.UtcNow.ToFileTimeUtc();
        stopping = true;
        if (session != 0) {
            var props = Properties(false);
            try {
                uint code = ControlTraceW(session, null, props, Stop);
                if (code != 0) Error("STOP", code);
                sourceLoss = (long)unchecked((uint)Marshal.ReadInt32(props, 88)) + unchecked((uint)Marshal.ReadInt32(props, 100));
            } finally { Marshal.FreeHGlobal(props); }
        }
        if (receiveThread != null && !receiveThread.Join(10000)) Error("DRAIN_JOIN", 1);
        if (reader != ulong.MaxValue) CloseTrace(reader);
        if (receiveThread != null && !receiveThread.Join(5000)) throw new InvalidOperationException("B09_ETW_READER_NOT_DRAINED");
        if (flushThread != null && !flushThread.Join(5000)) throw new InvalidOperationException("B09_ETW_FLUSH_NOT_STOPPED");
    }
    public B09RetainedProcessTree.Result Finish(B09RetainedProcessTree.Identity[] roots) {
        StopAndDrain();
        lock (errors) return tree.Complete(roots, Started, Ended, sourceLoss, errors.ToArray());
    }
    public void Dispose() {
        if (disposed) return;
        disposed = true;
        try { StopAndDrain(); }
        finally {
            tree.Dispose();
            shuttingDown.Dispose();
            Marshal.FreeHGlobal(loggerName);
            GC.KeepAlive(callback);
        }
    }
}
