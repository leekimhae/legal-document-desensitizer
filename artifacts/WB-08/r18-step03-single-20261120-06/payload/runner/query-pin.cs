namespace Wb08.P2Recorder
{
    using System;
    using System.Collections;
    using System.Collections.Generic;
    using System.Collections.Specialized;
    using System.ComponentModel;
    using System.Diagnostics;
    using System.Globalization;
    using System.Management.Automation;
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
        public sealed class ExitProofFields
        {
            public bool Exited { get; internal set; }
            public object ExitUtc { get; internal set; }
            public string CheckedUtc { get; internal set; }
            public DateTime CheckedAt { get; internal set; }
        }

        public sealed class NativeExitBracket
        {
            public long BeforeMs { get; private set; }
            public DateTime BeforeUtc { get; private set; }
            public PinExitProof Proof { get; private set; }
            public DateTime AfterUtc { get; private set; }
            public long AfterMs { get; private set; }
            public string FieldCode { get; private set; }

            public Hashtable Read(Stopwatch clock, QueryPin pin, long maxCallMs)
            {
                FieldCode = "BEFORE_CLOCK";
                BeforeMs = clock.ElapsedMilliseconds;
                FieldCode = "BEFORE_UTC";
                BeforeUtc = NativeUtcClock.Now();
                FieldCode = "PIN";
                Proof = pin.ExitProof();
                FieldCode = "AFTER_UTC";
                AfterUtc = NativeUtcClock.Now();
                FieldCode = "AFTER_CLOCK";
                AfterMs = clock.ElapsedMilliseconds;
                return TryReadNativeExit(BeforeMs, BeforeUtc, pin, Proof, AfterUtc, AfterMs, maxCallMs);
            }
        }

        private static bool TryClock(object value, out long milliseconds)
        {
            if (value is long) { milliseconds = (long)value; return true; }
            if (value is int) { milliseconds = (int)value; return true; }
            milliseconds = 0;
            return false;
        }

        private static bool TryUtc(object value, out DateTime utc)
        {
            utc = DateTime.MinValue;
            return value is string && DateTime.TryParseExact((string)value, "o", CultureInfo.InvariantCulture,
                DateTimeStyles.RoundtripKind, out utc) && utc.Kind == DateTimeKind.Utc;
        }

        // Validate the already sampled bracket. A failed projection leaves the same
        // observations available to the caller for diagnostics, without another read.
        public static Hashtable TryReadNativeExit(object beforeClock, object beforeWall, QueryPin pin,
            PinExitProof proof, object afterWall, object afterClock, long maxCallMs)
        {
            long beforeMs, afterMs;
            if (!TryClock(beforeClock, out beforeMs) || !TryClock(afterClock, out afterMs) || beforeMs < 0 ||
                afterMs < beforeMs || afterMs - beforeMs > maxCallMs || !(beforeWall is DateTime) ||
                !(afterWall is DateTime)) return null;

            DateTime beforeUtc = (DateTime)beforeWall, afterUtc = (DateTime)afterWall;
            if (beforeUtc.Kind != DateTimeKind.Utc || afterUtc.Kind != DateTimeKind.Utc || afterUtc < beforeUtc)
                return null;
            double wallMs = (afterUtc - beforeUtc).TotalMilliseconds;
            if (wallMs > maxCallMs || Math.Abs(wallMs - (afterMs - beforeMs)) > maxCallMs ||
                beforeUtc < pin.BirthUtc() || proof == null || !proof.Checked) return null;

            DateTime checkedAt = beforeUtc;
            if (proof.Exited)
            {
                DateTime exitedAt;
                if (!TryUtc(proof.ExitUtc, out exitedAt) || exitedAt > afterUtc) return null;
                checkedAt = afterUtc;
            }
            return new Hashtable(StringComparer.OrdinalIgnoreCase) {
                { "checked", true }, { "exited", proof.Exited }, { "exitUtc", proof.ExitUtc },
                { "checkedUtc", checkedAt.ToString("o", CultureInfo.InvariantCulture) }
            };
        }

        public static ExitProofFields TryReadExitProof(Hashtable proof)
        {
            if (proof == null || proof.GetType() != typeof(Hashtable) || !(proof["checked"] is bool) ||
                !(bool)proof["checked"] || !(proof["exited"] is bool) || !proof.ContainsKey("exitUtc")) return null;
            string checkedUtc = proof["checkedUtc"] as string;
            DateTime checkedAt;
            if (!TryUtc(checkedUtc, out checkedAt)) return null;
            return new ExitProofFields {
                Exited = (bool)proof["exited"], ExitUtc = proof["exitUtc"], CheckedUtc = checkedUtc, CheckedAt = checkedAt
            };
        }

        public static bool TryVerifyExitProof(DateTime checkedAt, object birth, DateTime nowUtc, bool exited, object exitUtc)
        {
            DateTime born, exitedAt;
            return checkedAt.Kind == DateTimeKind.Utc && nowUtc.Kind == DateTimeKind.Utc && checkedAt <= nowUtc &&
                TryUtc(birth, out born) && born <= checkedAt &&
                (exited ? TryUtc(exitUtc, out exitedAt) && born <= exitedAt && exitedAt <= checkedAt : exitUtc == null);
        }

        private static PSObject CopyRow(Hashtable row)
        {
            var copy = new PSObject();
            copy.Properties.Add(new PSNoteProperty("pid", row["pid"]));
            copy.Properties.Add(new PSNoteProperty("parentPid", row["parentPid"]));
            copy.Properties.Add(new PSNoteProperty("name", row["name"]));
            return copy;
        }

        private static PSObject RecordFields(params object[] pairs)
        {
            var item = new PSObject();
            for (int i = 0; i < pairs.Length; i += 2)
                item.Properties.Add(new PSNoteProperty((string)pairs[i], pairs[i + 1]));
            return item;
        }

        private static void AppendRecord(OrderedDictionary state, ScriptBlock onOverflow, string kind, int pid)
        {
            var records = (List<object>)state["records"];
            if (records.Count >= Convert.ToInt64(((Hashtable)state["config"])["maxRecords"]))
            {
                onOverflow.InvokeReturnAsIs(state, kind, pid);
                return;
            }
            records.Add(RecordFields("sequence", records.Count + 1, "kind", kind, "pid", pid, "atMs", state["lastClock"]));
        }

        private static object Unwrap(object value)
        {
            var wrapper = value as PSObject;
            return wrapper == null ? value : wrapper.BaseObject;
        }

        private static long ReadRecorderClock(OrderedDictionary state, Hashtable provider, long? before,
            Hashtable diagnostic, ScriptBlock onInvalidClock)
        {
            var clock = (ScriptBlock)provider["Clock"];
            object value = Unwrap(clock.InvokeReturnAsIs());
            long now, last, start, frame;
            var config = (Hashtable)state["config"];
            if (!TryClock(value, out now) || now < 0 ||
                (state["lastClock"] != null && (!TryClock(state["lastClock"], out last) || now < last)) ||
                (before.HasValue && now - before.Value > Convert.ToInt64(config["maxCallMs"])) ||
                (state["captureStart"] != null && (!TryClock(state["captureStart"], out start) ||
                 now - start >= Convert.ToInt64(config["maxCaptureMs"]) ||
                 (state["lastFrame"] != null && (!TryClock(state["lastFrame"], out frame) ||
                  now - frame > Convert.ToInt64(config["maxGapMs"]))))))
                return (long)Unwrap(onInvalidClock.InvokeReturnAsIs(state, value, before, diagnostic));
            state["lastClock"] = now;
            return now;
        }

        private static object CallRecorderSource(OrderedDictionary state, Hashtable provider, string method,
            object[] arguments, string key, Hashtable row, ScriptBlock onInvalidClock)
        {
            Hashtable diagnostic = null;
            string substage = null;
            bool exit = method == "Exit" || method == "UtcNow";
            state["stage"] = exit ? "EXIT" : method.ToUpperInvariant();
            if (method == "Metadata")
            {
                substage = "metadataSubstage";
                diagnostic = new Hashtable(StringComparer.OrdinalIgnoreCase) {
                    { substage, "CALL_PRECHECK" }, { "reasonCode", "SOURCE_EXCEPTION" },
                    { "fieldCode", "CLOCK" }, { "observedClrType", null }, { "sourceNote", null },
                    { "cachedSnapshotPid", row["pid"] }, { "cachedSnapshotParentPid", row["parentPid"] },
                    { "cachedSnapshotName", row["name"] }, { "cachedPinStartedUtc", null }
                };
                state["metadataDiagnostic"] = diagnostic;
            }
            else if (exit)
            {
                substage = "exitSubstage";
                diagnostic = new Hashtable(StringComparer.OrdinalIgnoreCase) {
                    { substage, "CALL_PRECHECK" }, { "reasonCode", "SOURCE_EXCEPTION" },
                    { "exitOperation", method == "Exit" ? "EXIT_PROOF" : "UTC_NOW" },
                    { "fieldCode", "CLOCK" }, { "observedClrType", null }, { "sourceNote", null }
                };
                state["exitDiagnostic"] = diagnostic;
            }
            long before = ReadRecorderClock(state, provider, null, diagnostic, onInvalidClock);
            if (diagnostic != null) { diagnostic[substage] = "PROVIDER_CALL"; diagnostic["fieldCode"] = "PROVIDER"; }
            object value;
            try { value = Unwrap(((ScriptBlock)provider[method]).InvokeReturnAsIs(arguments)); }
            catch (RuntimeException error)
            {
                if (method == "Metadata" || method == "Exit")
                {
                    var lookup = provider[method + "FailureLookup"] as ScriptBlock;
                    if (lookup != null) try { diagnostic["sourceNote"] = Unwrap(lookup.InvokeReturnAsIs(error.ErrorRecord)); }
                    catch (RuntimeException) { /* Keep the original provider error. */ }
                }
                throw;
            }
            if (method == "Pin" && value != null)
                ((Hashtable)state["pins"])[key] = new Hashtable(StringComparer.OrdinalIgnoreCase) {
                    { "pin", value }, { "row", row }, { "node", null }, { "released", false }
                };
            if (diagnostic != null) { diagnostic[substage] = "CALL_POSTCHECK"; diagnostic["fieldCode"] = "CLOCK"; }
            ReadRecorderClock(state, provider, before, diagnostic, onInvalidClock);
            return value;
        }

        public static void ReadCandidates(OrderedDictionary state, Hashtable provider, List<object> candidates,
            bool baseline, ScriptBlock onInvalidClock, ScriptBlock diagnoseNode, ScriptBlock record, string systemRoot)
        {
            var config = (Hashtable)state["config"];
            var pins = (Hashtable)state["pins"];
            var nodes = (List<object>)state["nodes"];
            var acquired = new List<Hashtable>(candidates.Count);
            foreach (Hashtable row in candidates)
            {
                int pid = (int)row["pid"];
                string key = pid.ToString(CultureInfo.InvariantCulture);
                if (pins.Count >= Convert.ToInt64(config["maxPins"])) throw new InvalidOperationException("P2_RECORDER_PIN_LIMIT");
                state["activePid"] = pid;
                state["stage"] = "PIN";
                var pin = CallRecorderSource(state, provider, "Pin", new object[] { CopyRow(row) }, key, row, onInvalidClock) as QueryPin;
                if (pin == null || pin.Pid != pid) throw new InvalidOperationException("P2_RECORDER_PIN_IDENTITY_INVALID");
                acquired.Add((Hashtable)pins[key]);
                AppendRecord(state, record, "PIN", pid);
            }
            foreach (Hashtable entry in acquired)
            {
                var row = (Hashtable)entry["row"];
                var pin = (QueryPin)entry["pin"];
                int pid = (int)row["pid"];
                state["activePid"] = pid;
                object metadata = CallRecorderSource(state, provider, "Metadata", new object[] { pin, CopyRow(row) }, null, row, onInvalidClock);
                var native = metadata as Hashtable;
                var fields = native == null ? null : TryNativeNode(native, pin, row, (string)config["account"],
                    Convert.ToInt64(config["session"]), systemRoot, Unwrap(config["nativeElectronPath"]) as string,
                    (long)state["lastClock"]);
                object node;
                if (fields == null) node = diagnoseNode.InvokeReturnAsIs(state, metadata, pin, row);
                else
                {
                    var projected = new PSObject();
                    foreach (DictionaryEntry field in fields)
                        projected.Properties.Add(new PSNoteProperty((string)field.Key, field.Value));
                    node = projected;
                }
                if (baseline) throw new InvalidOperationException("P2_RECORDER_BASELINE_CANDIDATE_PRESENT");
                entry["node"] = node;
                nodes.Add(node);
                AppendRecord(state, record, "METADATA", pid);
            }
        }

        private static readonly string[] WindowIdentityFields = {
            "mainPid", "startedUtc", "parentPid", "account", "session", "exe", "role", "argumentKind"
        };

        private static bool MatchesWindowIdentity(PSObject old, OrderedDictionary fresh)
        {
            foreach (string field in WindowIdentityFields)
                if (!Object.Equals(Note(old, field), fresh[field])) return false;
            return true;
        }

        public static void RefreshWindows(OrderedDictionary state, Hashtable provider, List<object> refresh,
            ScriptBlock onInvalidClock, ScriptBlock diagnoseWindow, ScriptBlock record, string systemRoot)
        {
            var config = (Hashtable)state["config"];
            foreach (Hashtable item in refresh)
            {
                var entry = (Hashtable)item["entry"];
                var row = (Hashtable)item["row"];
                int pid = (int)row["pid"];
                state["activePid"] = pid;
                object held = entry["pin"];
                object metadata = CallRecorderSource(state, provider, "Metadata", new[] { held, CopyRow(row) },
                    null, row, onInvalidClock);
                var old = entry["node"] as PSObject;
                var pin = held as QueryPin;
                var native = metadata as Hashtable;
                var fresh = native == null || pin == null ? null : TryNativeNode(native, pin, row,
                    (string)config["account"], Convert.ToInt64(config["session"]), systemRoot,
                    Unwrap(config["nativeElectronPath"]) as string, (long)state["lastClock"]);
                var handle = old == null ? null : old.Properties["handle"] as PSNoteProperty;
                var visible = old == null ? null : old.Properties["visible"] as PSNoteProperty;
                var observedMs = old == null ? null : old.Properties["observedMs"] as PSNoteProperty;
                if (fresh == null || handle == null || visible == null || observedMs == null ||
                    !MatchesWindowIdentity(old, fresh))
                {
                    // Diagnose the same observation without reentering the provider.
                    diagnoseWindow.InvokeReturnAsIs(state, entry["node"], metadata, held, row);
                    continue;
                }

                handle.Value = fresh["handle"];
                visible.Value = fresh["visible"];
                observedMs.Value = state["lastClock"];
                AppendRecord(state, record, "WINDOW_REFRESH", pid);
            }
        }

        public static void ReadExits(OrderedDictionary state, Hashtable provider, ScriptBlock onInvalidClock,
            ScriptBlock onInvalidFields, ScriptBlock onInvalidUtc, ScriptBlock onInvalidOrder, ScriptBlock record)
        {
            var pins = (Hashtable)state["pins"];
            foreach (PSObject node in (List<object>)state["nodes"])
            {
                if (Object.Equals(node.Properties["exited"].Value, true)) continue;
                int pid = (int)node.Properties["mainPid"].Value;
                state["activePid"] = pid;
                var entry = (Hashtable)pins[pid.ToString(CultureInfo.InvariantCulture)];
                object proof = CallRecorderSource(state, provider, "Exit", new[] { entry["pin"] }, null, null, onInvalidClock);
                var diagnostic = (Hashtable)state["exitDiagnostic"];
                diagnostic["exitSubstage"] = "PROOF_VALIDATE";
                diagnostic["reasonCode"] = "P2_RECORDER_EXIT_UNAVAILABLE";
                ExitProofFields fields = TryReadExitProof(proof as Hashtable);
                if (fields == null)
                {
                    var parsed = (Hashtable)Unwrap(onInvalidFields.InvokeReturnAsIs(proof, diagnostic));
                    fields = new ExitProofFields {
                        CheckedAt = (DateTime)parsed["CheckedAt"], CheckedUtc = (string)parsed["CheckedUtc"],
                        Exited = (bool)parsed["Exited"], ExitUtc = parsed["ExitUtc"]
                    };
                }
                object wall = CallRecorderSource(state, provider, "UtcNow", new object[0], null, null, onInvalidClock);
                var utcDiagnostic = (Hashtable)state["exitDiagnostic"];
                if (!(wall is DateTime) || ((DateTime)wall).Kind != DateTimeKind.Utc)
                    onInvalidUtc.InvokeReturnAsIs(wall, utcDiagnostic);
                state["exitDiagnostic"] = diagnostic;
                object birth = node.Properties["startedUtc"].Value;
                if (!TryVerifyExitProof(fields.CheckedAt, birth, (DateTime)wall, fields.Exited, fields.ExitUtc))
                    onInvalidOrder.InvokeReturnAsIs(fields.CheckedAt, birth, wall, fields.Exited, fields.ExitUtc, diagnostic);
                diagnostic["exitSubstage"] = "RECORD";
                diagnostic["reasonCode"] = "P2_RECORDER_RECORD_LIMIT";
                diagnostic["fieldCode"] = "RECORD";
                AppendRecord(state, record, "EXIT_CHECK", pid);
                node.Properties["exited"].Value = fields.Exited;
                node.Properties["exitUtc"].Value = fields.ExitUtc;
                node.Properties["exitCheckedUtc"].Value = fields.CheckedUtc;
                node.Properties["exitSource"].Value = "RETAINED_QUERY_PIN_EXIT_CONTRACT";
            }
            if (Object.Equals(state["stage"], "EXIT"))
            {
                var diagnostic = (Hashtable)state["exitDiagnostic"];
                diagnostic["exitSubstage"] = "FRAME_POSTCHECK";
                diagnostic["reasonCode"] = "SOURCE_EXCEPTION";
                diagnostic["fieldCode"] = "CLOCK";
            }
            state["activePid"] = null;
        }

        public static bool MatchesCmdRole(string line, string cmd)
        {
            string exe = Regex.Escape(cmd);
            return Regex.IsMatch(line, "^\\s*(?:\"" + exe + "\"|" + exe + ")\\s+/d\\s+/c\\s+start-portable\\.cmd\\s*$");
        }

        private static bool MatchesElectronArgument(string line, string prefix, string argument)
        {
            string escaped = Regex.Escape(argument);
            return Regex.IsMatch(line, prefix + "(?:\"" + escaped + "\"|" + escaped + ")\\s*$");
        }

        private static string ArgumentKind(string role)
        {
            switch (role)
            {
                case "CMD": return "START_PORTABLE";
                case "BOOTSTRAP": return "PORTABLE_START";
                case "GUI": return "INSTALL_ROOT";
                case "IGNORE": return "CHROMIUM_CHILD";
                default: return null;
            }
        }

        private static object Note(PSObject value, string field)
        {
            var property = value.Properties[field] as PSNoteProperty;
            return property == null ? null : property.Value;
        }

        private static bool MatchesBoundRow(PSObject row, Hashtable value, string imageName)
        {
            if (row == null) return true;
            object pid, parent, name;
            var table = row.BaseObject as Hashtable;
            if (table != null && table.GetType() == typeof(Hashtable))
            {
                pid = table["pid"]; parent = table["parentPid"]; name = table["name"];
            }
            else if (row.BaseObject is PSCustomObject)
            {
                pid = Note(row, "pid"); parent = Note(row, "parentPid"); name = Note(row, "name");
            }
            else return false;
            return Object.Equals(pid, value["pid"]) && Object.Equals(parent, value["parentPid"]) &&
                String.Equals(name as string, imageName, StringComparison.OrdinalIgnoreCase);
        }

        // The provider has already validated the typed metadata against the retained pin.
        public static Hashtable TryBoundNativeMetadata(Hashtable value, QueryPin pin, string birth,
            string cmd, string electron, string portable, string install, PSObject row)
        {
            string exe = value["exe"] as string, line = value["commandLine"] as string;
            if (exe == null || String.IsNullOrWhiteSpace(line)) return null;
            string role;
            if (String.Equals(exe, cmd, StringComparison.OrdinalIgnoreCase))
            {
                if (!MatchesBoundRow(row, value, "cmd.exe") || !MatchesCmdRole(line, cmd)) return null;
                role = "CMD";
            }
            else
            {
                if (!String.Equals(exe, electron, StringComparison.OrdinalIgnoreCase) ||
                    String.IsNullOrEmpty(portable) || String.IsNullOrEmpty(install) ||
                    !MatchesBoundRow(row, value, "electron.exe")) return null;
                string escaped = Regex.Escape(electron);
                string prefix = "^\\s*(?:\"" + escaped + "\"|" + escaped + ")\\s+";
                if (MatchesElectronArgument(line, prefix, portable)) role = "BOOTSTRAP";
                else if (MatchesElectronArgument(line, prefix, install)) role = "GUI";
                else if (Regex.IsMatch(line, prefix) && Regex.IsMatch(line,
                    "(?i)(?:^|\\s)--type(?:=|\\s)(?:renderer|gpu-process|utility|crashpad-handler)(?:\\s|$)")) role = "IGNORE";
                else return null;
            }

            return new Hashtable(StringComparer.OrdinalIgnoreCase) {
                { "mainPid", pin.Pid }, { "startedUtc", birth }, { "parentPid", value["parentPid"] },
                { "account", value["account"] }, { "session", value["session"] }, { "exe", exe },
                { "role", role }, { "argumentKind", ArgumentKind(role) },
                { "handle", value["handle"] }, { "visible", value["visible"] }
            };
        }

        public static OrderedDictionary TryNativeNode(Hashtable metadata, QueryPin pin, Hashtable row,
            string account, long session, string systemRoot, string electron, long observedMs)
        {
            if (metadata.GetType() != typeof(Hashtable) || (row != null && row.GetType() != typeof(Hashtable))) return null;
            string role = metadata["role"] as string, kind = ArgumentKind(role);
            if (kind == null || !String.Equals(metadata["argumentKind"] as string, kind, StringComparison.Ordinal)) return null;
            string expectedExe = electron;
            if (role == "CMD")
            {
                if (String.IsNullOrEmpty(systemRoot)) return null;
                expectedExe = System.IO.Path.Combine(systemRoot, @"System32\cmd.exe");
            }

            object pid = metadata["mainPid"], parent = metadata["parentPid"], sessionValue = metadata["session"];
            string birth = metadata["startedUtc"] as string, exe = metadata["exe"] as string;
            object handle = metadata["handle"], visible = metadata["visible"];
            DateTime born;
            if (!(pid is int) || (int)pid <= 0 || (int)pid != pin.Pid ||
                !(parent is int) || (int)parent < 0 ||
                birth == null || birth != pin.StartedUtc ||
                !DateTime.TryParseExact(birth, "o", CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out born) ||
                born.Kind != DateTimeKind.Utc ||
                !String.Equals(metadata["account"] as string, account, StringComparison.Ordinal) ||
                !(sessionValue is int) || (int)sessionValue != session ||
                exe == null || !String.Equals(exe, expectedExe, StringComparison.OrdinalIgnoreCase) ||
                !(visible is bool) || (!(handle is int) && !(handle is long)) || Convert.ToInt64(handle) < 0)
                return null;
            if (row != null && (!Object.Equals(pid, row["pid"]) || !Object.Equals(parent, row["parentPid"]) ||
                !String.Equals(System.IO.Path.GetFileName(exe), row["name"] as string, StringComparison.OrdinalIgnoreCase)))
                return null;

            return new OrderedDictionary(StringComparer.OrdinalIgnoreCase) {
                { "mainPid", pid }, { "startedUtc", birth }, { "parentPid", parent }, { "account", account },
                { "session", sessionValue }, { "exe", exe }, { "role", role }, { "argumentKind", kind },
                { "handle", handle }, { "visible", visible },
                { "pinSource", "PROVIDER_QUERY_PIN_BEFORE_METADATA" }, { "pinRetained", true },
                { "pinRetainedAtObservation", true }, { "observedMs", observedMs }, { "exitUtc", null },
                { "exitCheckedUtc", null }, { "exitSource", "NOT_CHECKED" }, { "exited", null }
            };
        }

        private static bool HasProvenParent(PSObject child, PSObject parent)
        {
            if (parent == null) return false;
            object id = Note(parent, "mainPid"), exited = Note(parent, "exited");
            DateTime born, parentBorn, parentBound;
            return id is int && Object.Equals(Note(child, "parentPid"), id) && exited is bool &&
                TryUtc(Note(child, "startedUtc"), out born) && TryUtc(Note(parent, "startedUtc"), out parentBorn) &&
                TryUtc(Note(parent, (bool)exited ? "exitUtc" : "exitCheckedUtc"), out parentBound) &&
                born >= parentBorn && born <= parentBound;
        }

        // Reportable failures are handled by PowerShell on the original state.
        public static bool TryResolveChain(OrderedDictionary state)
        {
            var launcher = state["launcher"] as PSObject;
            var nodes = state["nodes"] as List<object>;
            if (launcher == null || nodes == null) return false;
            PSObject cmd = null, bootstrap = null, gui = null;
            foreach (object entry in nodes)
            {
                var node = entry as PSObject;
                if (node == null) return false;
                switch (Note(node, "role") as string)
                {
                    case "CMD": if (cmd != null) return false; cmd = node; break;
                    case "BOOTSTRAP": if (bootstrap != null) return false; bootstrap = node; break;
                    case "GUI": if (gui != null) return false; gui = node; break;
                    case "IGNORE": break;
                    default: return false;
                }
            }
            if (!Object.ReferenceEquals(cmd, launcher) ||
                (bootstrap != null && !HasProvenParent(bootstrap, cmd)) ||
                (gui != null && !HasProvenParent(gui, bootstrap))) return false;
            if (gui == null) return true;

            object visible = Note(gui, "visible"), exited = Note(gui, "exited");
            long handle;
            if (!(visible is bool) || !(exited is bool) || !TryClock(Note(gui, "handle"), out handle)) return false;
            if (handle > 0 && (bool)visible && !(bool)exited)
            {
                state["guiCandidate"] = gui;
                state["status"] = "CAPTURED";
            }
            return true;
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
