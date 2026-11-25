using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public sealed class B09RetainedProcessTree : IDisposable {
    const uint QueryAndSynchronize = 0x00101000;
    const int MaxRows = 16384;
    readonly Dictionary<string, Birth> births = new Dictionary<string, Birth>();
    readonly Dictionary<string, Death> stops = new Dictionary<string, Death>();
    readonly HashSet<ulong> birthSequences = new HashSet<ulong>();
    readonly HashSet<string> errors = new HashSet<string>();
    uint dropped;

    [DllImport("kernel32.dll", SetLastError = true)] static extern SafeWaitHandle OpenProcess(uint rights, bool inherit, uint pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(SafeWaitHandle handle, out long create, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetExitCodeProcess(SafeWaitHandle handle, out int code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(SafeWaitHandle handle, uint milliseconds);

    public sealed class Identity {
        public readonly uint Pid;
        public readonly long FileTime;
        public string StartedUtc { get { return Utc(FileTime); } }
        public Identity(uint pid, long time) { Pid = pid; FileTime = time; }
        public Identity(uint pid, string utc) : this(pid, DateTime.ParseExact(utc, "o", CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToFileTimeUtc()) {}
        internal string Key { get { return Pid + ":" + FileTime; } }
    }
    public sealed class Event {
        public string Kind;
        public Identity Process;
        public Identity Parent;
        public long FileTime;
        public string Utc { get { return B09RetainedProcessTree.Utc(FileTime); } }
        public int? ExitCode;
    }
    public sealed class Result {
        public long DroppedEvents;
        public string[] Errors;
        public Event[] Events;
        public Identity[] Remaining;
    }
    sealed class Birth {
        public Identity Id;
        public uint ParentPid;
        public ulong Sequence, ParentSequence;
        public SafeWaitHandle Handle;
        public string PinError;
        public long Exit;
        public int ExitCode;
        public Birth Parent;
        public int Depth = -1;
    }
    sealed class Death {
        public Identity Id;
        public ulong Sequence;
        public long Exit;
        public int Code;
    }

    public static string Utc(long fileTime) { return DateTime.FromFileTimeUtc(fileTime).ToString("o", CultureInfo.InvariantCulture); }
    public void Loss(string code) {
        if (dropped < uint.MaxValue) dropped++;
        errors.Add(code);
    }
    public static Identity GetIdentity(uint pid) {
        using (var handle = OpenProcess(QueryAndSynchronize, false, pid)) {
            long born, exit, kernel, user;
            if (handle.IsInvalid || !GetProcessTimes(handle, out born, out exit, out kernel, out user)) throw new InvalidOperationException("B09_PROCESS_IDENTITY");
            return new Identity(pid, born);
        }
    }
    // Called on the event-consumer thread. The first handle open is performed
    // as soon as the birth is delivered, before later graph traversal or I/O.
    public void BirthEvent(uint pid, long born, uint parent, ulong sequence, ulong parentSequence) {
        if (births.Count >= MaxRows) { Loss("B09_ETW_BIRTH_LIMIT"); return; }
        var id = new Identity(pid, born);
        if (pid == 0 || born <= 0 || births.ContainsKey(id.Key) || (sequence != 0 && !birthSequences.Add(sequence))) {
            Loss("B09_ETW_BIRTH_INVALID"); return;
        }
        var row = new Birth { Id = id, ParentPid = parent, Sequence = sequence, ParentSequence = parentSequence };
        births.Add(id.Key, row);
        var handle = OpenProcess(QueryAndSynchronize, false, pid);
        try {
            long actual, exit, kernel, user;
            if (handle.IsInvalid) row.PinError = "B09_PROCESS_QUERY_HANDLE";
            else if (!GetProcessTimes(handle, out actual, out exit, out kernel, out user) || actual != born) row.PinError = "B09_PROCESS_HANDLE_IDENTITY";
            else row.Handle = handle;
        } finally { if (row.Handle == null) handle.Dispose(); }
    }
    public void StopEvent(uint pid, long born, ulong sequence, long exit, int code) {
        if (stops.Count >= MaxRows) { Loss("B09_ETW_STOP_LIMIT"); return; }
        var id = new Identity(pid, born);
        if (pid == 0 || born <= 0 || exit < born || stops.ContainsKey(id.Key)) { Loss("B09_ETW_STOP_INVALID"); return; }
        stops.Add(id.Key, new Death { Id = id, Sequence = sequence, Exit = exit, Code = code });
    }

    void SampleExit(Birth row) {
        if (row.Handle == null) return;
        uint wait = WaitForSingleObject(row.Handle, 0);
        if (wait == 258) return; // WAIT_TIMEOUT: this instance is still running.
        long born, exit, kernel, user;
        int code;
        if (wait != 0 || !GetProcessTimes(row.Handle, out born, out exit, out kernel, out user) ||
            born != row.Id.FileTime || exit < born || !GetExitCodeProcess(row.Handle, out code)) {
            row.PinError = "B09_PROCESS_EXIT_QUERY";
            return;
        }
        row.Exit = exit;
        row.ExitCode = code;
    }
    long ObservedExit(Birth row) {
        Death stop;
        return row.Exit != 0 ? row.Exit : stops.TryGetValue(row.Id.Key, out stop) ? stop.Exit : 0;
    }

    // Called after the source has drained. ETW versions with sequence numbers
    // bind the exact parent directly. Older versions must have one lifetime
    // consistent with the parent PID and child creation time.
    public Result Complete(Identity[] roots, long from, long until, long sourceLoss, string[] sourceErrors) {
        foreach (string error in sourceErrors) errors.Add(error);
        foreach (var row in births.Values) SampleExit(row);
        foreach (var stop in stops.Values) {
            if (stop.Id.FileTime >= from && stop.Id.FileTime <= until && !births.ContainsKey(stop.Id.Key)) Loss("B09_ETW_UNMATCHED_STOP");
        }
        var byPid = births.Values.ToLookup(row => row.Id.Pid);
        var selected = new HashSet<string>();
        var queue = new Queue<Birth>();
        foreach (var id in roots) {
            Birth row;
            if (!selected.Add(id.Key) || !births.TryGetValue(id.Key, out row) || id.FileTime < from || id.FileTime > until) { Loss("B09_ETW_ROOT_MISSING"); continue; }
            row.Depth = 0;
            queue.Enqueue(row);
        }
        var byParent = births.Values.ToLookup(row => row.ParentPid);
        while (queue.Count > 0) {
            var parent = queue.Dequeue();
            foreach (var child in byParent[parent.Id.Pid]) {
                if (child.Id.Key == parent.Id.Key || child.Id.FileTime > until) continue;
                bool sequenceBound = child.ParentSequence != 0 && parent.Sequence != 0;
                long parentExit = ObservedExit(parent);
                bool inLifetime = child.Id.FileTime >= parent.Id.FileTime && (parentExit == 0 || parentExit >= child.Id.FileTime);
                if (sequenceBound && child.ParentSequence != parent.Sequence) {
                    if (inLifetime) Loss("B09_ETW_PARENT_SEQUENCE");
                    continue;
                }
                if (!inLifetime) {
                    if (sequenceBound) Loss("B09_ETW_PARENT_TIMELINE");
                    continue;
                }
                if (!sequenceBound) {
                    int candidates = byPid[child.ParentPid].Count(candidate => candidate.Id.FileTime <= child.Id.FileTime &&
                        (ObservedExit(candidate) == 0 || ObservedExit(candidate) >= child.Id.FileTime));
                    if (candidates != 1) { Loss("B09_ETW_PARENT_AMBIGUOUS"); continue; }
                }
                if (selected.Contains(child.Id.Key)) { Loss("B09_ETW_ROOT_OR_PARENT_OVERLAP"); continue; }
                child.Parent = parent;
                child.Depth = parent.Depth + 1;
                selected.Add(child.Id.Key);
                queue.Enqueue(child);
            }
        }
        var events = new List<Event>();
        var remaining = new List<Identity>();
        foreach (var row in births.Values.Where(b => b.Depth >= 0)) {
            events.Add(new Event { Kind = "start", Process = row.Id, Parent = row.Parent == null ? null : row.Parent.Id, FileTime = row.Id.FileTime });
            if (row.PinError != null) { Loss(row.PinError); continue; }
            if (row.Exit == 0 || row.Exit > until) { remaining.Add(row.Id); Loss("B09_PROCESS_STILL_RUNNING"); continue; }
            Death stop;
            if (!stops.TryGetValue(row.Id.Key, out stop) || stop.Exit != row.Exit || stop.Code != row.ExitCode ||
                (stop.Sequence != 0 && row.Sequence != 0 && stop.Sequence != row.Sequence)) {
                Loss("B09_ETW_STOP_MISMATCH");
                continue;
            }
            events.Add(new Event { Kind = "exit", Process = row.Id, FileTime = row.Exit, ExitCode = row.ExitCode });
        }
        return new Result { DroppedEvents = sourceLoss + dropped, Errors = errors.OrderBy(e => e).ToArray(), Remaining = remaining.ToArray(),
            Events = events.OrderBy(e => e.FileTime).ThenBy(e => e.Kind == "start" ? births[e.Process.Key].Depth : int.MaxValue).ThenBy(e => e.Process.Pid).ToArray() };
    }

    public void Dispose() {
        foreach (var row in births.Values) if (row.Handle != null) row.Handle.Dispose();
    }
}
