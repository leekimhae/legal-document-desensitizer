import Foundation
import CoreFoundation
import Darwin

private typealias Object = [String: Any]
private let limit = 1_048_576
private let caseFrameLimit = 96 * 1024 * 1024
private let fm = FileManager.default
private let registry = "/private/tmp/com.caseredactor.grants.\(getuid())"
private let engine = URL(fileURLWithPath: CommandLine.arguments[0]).lastPathComponent == "MineruHost" ? "mineru" : "stdio"
private var interrupted: sig_atomic_t = 0

private enum Fault: String, Error {
    case wire = "HOST_PROTOCOL", state = "HOST_STATE", path = "HOST_PATH"
    case profile = "HOST_PROFILE", io = "HOST_IO", pipe = "HOST_PIPE"
    case busy = "HOST_BUSY", runtime = "HOST_RUNTIME", reap = "HOST_REAP", cleanup = "HOST_CLEANUP"
}

private func requireKeys(_ object: Object, _ keys: [String]) throws {
    guard Set(object.keys) == Set(keys) else { throw Fault.wire }
}

private func boolean(_ value: Any?) -> Bool? {
    guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
    return n.boolValue
}

private func integer(_ value: Any?) -> Int? {
    guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
          let exact = Int(exactly: n.doubleValue) else { return nil }
    return exact
}

private func object(_ data: Data) throws -> Object {
    guard data.first == 0x7b, let value = try JSONSerialization.jsonObject(with: data) as? Object else { throw Fault.wire }
    return value
}

private func uuid(_ value: Any?) throws -> String {
    guard let text = value as? String, let id = UUID(uuidString: text),
          text == id.uuidString.lowercased() else { throw Fault.wire }
    return text
}

private func unsignedBE(_ data: Data, _ i: Int = 0) -> Int {
    (Int(data[i]) << 24) | (Int(data[i+1]) << 16) | (Int(data[i+2]) << 8) | Int(data[i+3])
}

private func header(_ length: Int) -> Data {
    var big = UInt32(length).bigEndian
    return withUnsafeBytes(of: &big) { Data($0) }
}

private func nonblocking(_ fd: Int32) throws {
    let flags = fcntl(fd, F_GETFL)
    guard flags >= 0, fcntl(fd, F_SETFL, flags | O_NONBLOCK) == 0 else { throw Fault.pipe }
}

private func writeAll(_ data: Data, to fd: Int32) throws {
    try data.withUnsafeBytes { raw in
        guard let p = raw.baseAddress else { throw Fault.pipe }
        var offset = 0
        while offset < raw.count {
            let n = Darwin.write(fd, p + offset, raw.count - offset)
            if n > 0 { offset += n; continue }
            if n < 0 && errno == EINTR && interrupted == 0 { continue }
            if n < 0 && errno == EAGAIN {
                var poller = pollfd(fd: fd, events: Int16(POLLOUT), revents: 0)
                if poll(&poller, 1, 5_000) > 0 && interrupted == 0 { continue }
            }
            throw Fault.pipe
        }
    }
}

private func emit(_ body: Data, maximum: Int = limit) throws {
    guard (1...maximum).contains(body.count) else { throw Fault.wire }
    try writeAll(header(body.count), to: STDOUT_FILENO)
    try writeAll(body, to: STDOUT_FILENO)
}

private func event(_ kind: String, _ fields: Object = [:]) throws {
    var message = fields
    message["protocolVersion"] = 1
    message["type"] = "host"
    message["event"] = kind
    try emit(JSONSerialization.data(withJSONObject: message))
}

// Each fd has its own bounded incremental reader. A partial header or body on
// one pipe never blocks cancellation, worker output, or stderr draining.
private final class Frames {
    private var buffer = Data(count: 4)
    private var filled = 0
    private var readingBody = false
    private(set) var eof = false

    func next(_ fd: Int32, maximum: Int = limit) throws -> Data? {
        while true {
            let n = buffer.withUnsafeMutableBytes { raw in
                Darwin.read(fd, raw.baseAddress! + filled, raw.count - filled)
            }
            if n == 0 {
                guard !readingBody && filled == 0 else { throw Fault.wire }
                eof = true
                return nil
            }
            if n < 0 && errno == EINTR { continue }
            if n < 0 && errno == EAGAIN { return nil }
            guard n > 0 else { throw Fault.pipe }
            filled += n
            if filled != buffer.count { continue }
            filled = 0
            if readingBody {
                let body = buffer
                buffer = Data(count: 4)
                readingBody = false
                return body
            }
            let count = unsignedBE(buffer)
            guard (1...maximum).contains(count) else { throw Fault.wire }
            buffer = Data(count: count)
            readingBody = true
        }
    }

    deinit { buffer.resetBytes(in: 0..<buffer.count) }
}

private func canonical(_ value: Any?) throws -> String {
    guard let path = value as? String, path.hasPrefix("/"), path.utf8.count < Int(PATH_MAX),
          !path.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
          let resolved = realpath(path, nil) else { throw Fault.path }
    defer { free(resolved) }
    let actual = String(cString: resolved)
    guard !actual.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else { throw Fault.path }
    return actual
}

private func privateDirectory(_ path: String, create: Bool = false) throws {
    if create && mkdir(path, 0o700) != 0 && errno != EEXIST { throw Fault.profile }
    var info = stat()
    guard lstat(path, &info) == 0, info.st_mode & mode_t(S_IFMT) == mode_t(S_IFDIR),
          info.st_uid == getuid(), info.st_mode & 0o077 == 0 else { throw Fault.profile }
}

private func withRootLock<T>(_ path: String, _ operation: () throws -> T) throws -> T {
    let fd = open(path, O_RDONLY | O_NOFOLLOW | O_DIRECTORY | O_CLOEXEC)
    guard fd >= 0 else { throw Fault.path }
    defer { close(fd) }
    let deadline = ProcessInfo.processInfo.systemUptime + 5
    while flock(fd, LOCK_EX | LOCK_NB) != 0 {
        guard (errno == EWOULDBLOCK || errno == EINTR), interrupted == 0,
              ProcessInfo.processInfo.systemUptime < deadline else { throw Fault.busy }
        usleep(10_000)
    }
    return try operation()
}

private func checkedInstall(_ value: Any?) throws -> String {
    let install = try canonical(value)
    let name = engine == "mineru" ? "MineruHost" : "SidecarHost"
    let exe = try canonical(Bundle.main.executableURL?.path ?? CommandLine.arguments[0])
    guard install != "/", exe == "\(install)/out/native/macos/\(name)" else { throw Fault.runtime }
    return install
}

private func sbString(_ path: String) -> String {
    "\"" + path.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
}

private func ancestorMetadata(_ path: String) -> [String] {
    var here = (path as NSString).deletingLastPathComponent
    var rules: [String] = []
    while !here.isEmpty {
        rules.append("(allow file-read-metadata (literal \(sbString(here))))")
        if here == "/" { break }
        here = (here as NSString).deletingLastPathComponent
    }
    return rules
}

// PathBroker creates these 0600 records after checking the grant and anchor by
// fd. Resolve and compare the object identity again just before sandbox launch.
private func jobRules(_ directory: String) throws -> Set<String> {
    var rules: Set<String> = []
    let names = try fm.contentsOfDirectory(atPath: directory)
    guard names.count <= 8192 else { throw Fault.profile }
    for name in names {
        let fd = open(directory + "/" + name, O_RDONLY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW)
        guard fd >= 0 else { throw Fault.profile }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        var record = stat()
        guard fstat(fd, &record) == 0, record.st_mode & mode_t(S_IFMT) == mode_t(S_IFREG),
              record.st_uid == getuid(), record.st_mode & 0o077 == 0, record.st_nlink == 1,
              (1...8192).contains(record.st_size) else { throw Fault.profile }
        guard let body = try handle.read(upToCount: 8193) else { throw Fault.profile }
        let grant = try object(body)
        try requireKeys(grant, ["path","identity","access"])
        let path = try canonical(grant["path"])
        var target = stat()
        guard path == grant["path"] as? String, lstat(path, &target) == 0,
              let access = grant["access"] as? String else { throw Fault.profile }
        let id = String(format: "%08x:%016llx", UInt32(bitPattern: target.st_dev), UInt64(target.st_ino))
        guard id == grant["identity"] as? String, name == id.replacingOccurrences(of: ":", with: "-") + ".json" else { throw Fault.profile }
        let p = sbString(path), directory = target.st_mode & mode_t(S_IFMT) == mode_t(S_IFDIR)
        let literal = "(literal \(p))", subtree = "(subpath \(p))"
        rules.formUnion(ancestorMetadata(path))
        switch (access, directory) {
        case ("read", _): rules.insert("(allow file-read* \(directory ? subtree : literal))")
        case ("anchor", true): rules.insert("(allow file-read-metadata \(literal))")
        case ("publish-list", true): rules.insert("(allow file-read* \(literal))")
        case ("publish-parent", true):
            rules.insert("(allow file-read* \(literal))")
            // A creation grant covers immediate children only. Existing files
            // need their own write grant for data, rename or deletion.
            rules.insert("(allow file-write-create (regex (string-append \"^\" (regex-quote \(p)) #\"/[^/]+$\")))")
        case ("publish-file", false): rules.insert("(allow file-read* file-write-data file-write-unlink \(literal))")
        case ("output", true):
            rules.insert("(allow file-read* file-write* \(subtree))")
            rules.insert("(deny file-write-unlink \(literal))")
        case ("publish-staging-remove", true): rules.insert("(allow file-read* file-write* \(subtree))")
        default: throw Fault.profile
        }
    }
    return rules
}

private final class Job {
    let id: String, sid: String, install: String, recovery: String, folder: String
    let grants: String, temp: String
    var lease: Int32 = -1
    private var ownsGrants = false
    private static var prefix: String { "mac-job-\(engine)-" }

    init(_ prepare: Object) throws {
        let optional = engine == "mineru" && prepare["structuredText"] != nil
        try requireKeys(prepare, ["type", "protocolVersion", "jobId", "installRoot", "recoveryRoot"] + (optional ? ["structuredText"] : []))
        if optional && boolean(prepare["structuredText"]) == nil { throw Fault.wire }
        id = try uuid(prepare["jobId"])
        install = try checkedInstall(prepare["installRoot"])
        recovery = try canonical(prepare["recoveryRoot"])
        let nonce = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
        sid = "darwin-sandbox-" + nonce
        folder = recovery + "/" + Self.prefix + id + "-" + nonce
        grants = registry + "/" + sid
        temp = folder + "/tmp"
        try withRootLock(recovery) {
            try privateDirectory(registry, create: true)
            guard mkdir(folder, 0o700) == 0 else { throw Fault.profile }
            do {
                lease = open(folder + "/lease", O_RDONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
                guard lease >= 0, flock(lease, LOCK_EX | LOCK_NB) == 0,
                      mkdir(temp, 0o700) == 0, mkdir(grants, 0o700) == 0 else { throw Fault.profile }
                ownsGrants = true
            } catch {
                try? fm.removeItem(atPath: folder)
                if lease >= 0 { close(lease); lease = -1 }
                throw error
            }
        }
    }

    func launchSpec(_ run: Object) throws -> (directory: String, argv: [String], env: [String]) {
        try requireKeys(run, ["type", "protocolVersion", "jobId"] + (engine == "stdio" ? ["workingDirectory"] : []))
        let cwd = engine == "stdio" ? try canonical(run["workingDirectory"]) : temp
        let runtime = install + "/.runtime/python"
        let python = try canonical(runtime + "/bin/python3")
        let worker = "\(install)/python-core/desensitizer_core/\(engine == "mineru" ? "mineru_worker" : "sidecar_worker").py"
        guard python.hasPrefix(runtime + "/"), try canonical(worker) == worker,
              access(python, X_OK) == 0, access("/usr/bin/sandbox-exec", X_OK) == 0 else { throw Fault.runtime }
        var rules = try jobRules(grants)
        rules.formUnion(ancestorMetadata(temp))
        rules.formUnion(ancestorMetadata(cwd))
        rules.insert("(allow file-read-metadata (literal \(sbString(cwd))))")
        rules.formUnion(ancestorMetadata(install))
        for root in ["/System/Library", "/System/Cryptexes/OS", "/System/Cryptexes/App",
                     "/System/Volumes/Preboot/Cryptexes/OS", "/System/Volumes/Preboot/Cryptexes/App/System",
                     "/usr/lib", "/usr/share", "/Library/Apple/System/Library", "/private/var/db/dyld",
                     runtime] {
            rules.insert("(allow file-read* file-map-executable (subpath \(sbString(root))))")
            rules.formUnion(ancestorMetadata(root))
        }
        var dataRoots = [install + "/python-core", install + "/references"]
        if engine == "mineru" {
            let paddle = install + "/.runtime/paddleocr-cpu"
            dataRoots.append(paddle + "/models")
            rules.insert("(allow file-read* (literal \(sbString(paddle + "/macos-runtime.json"))))")
            rules.insert("(allow dynamic-code-generation)")
            rules.insert("(allow process-info* (target self))")
            rules.insert("(allow ipc-posix-shm-read* (ipc-posix-name-prefix \"apple.shm.\"))")
            rules.insert("(allow file-read-data (literal \"/dev/dtracehelper\"))")
            rules.insert("(allow mach-lookup (global-name \"com.apple.system.opendirectoryd.libinfo\") (global-name \"com.apple.system.logger\"))")
        }
        for root in dataRoots {
            rules.insert("(allow file-read* (subpath \(sbString(root))))")
            rules.formUnion(ancestorMetadata(root))
        }
        // No process-fork permission: children cannot escape the private process
        // group. The sole exec permission is the fixed offline interpreter.
        let profile = """
        (version 1)
        (deny default)
        (deny network*)
        ; dyld opens the root directory itself when locating the system cache.
        (allow file-read-data (literal "/"))
        (allow signal (target self))
        (allow process-info-pidinfo (target self))
        (allow sysctl-read)
        (allow process-exec (literal \(sbString(python))))
        (allow file-read* file-write* (literal "/dev/null"))
        (allow file-read* (literal "/dev/urandom") (literal "/dev/random") (literal "/dev/zero"))
        (allow file-read* file-write* (subpath \(sbString(temp))))
        \(rules.sorted().joined(separator: "\n"))
        """
        let profilePath = folder + "/worker.sb"
        try Data(profile.utf8).write(to: URL(fileURLWithPath: profilePath), options: .withoutOverwriting)
        let env = ["PATH=/usr/bin:/bin", "LANG=en_US.UTF-8", "HOME=" + temp, "TMPDIR=" + temp,
                   "CASE_REDACTOR_SANDBOX_ID=" + sid, "CASE_REDACTOR_JOB_DIRECTORY=" + cwd,
                   "PYTHONNOUSERSITE=1", "PYTHONDONTWRITEBYTECODE=1", "OMP_NUM_THREADS=1",
                   "PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True", "HF_HUB_OFFLINE=1"]
        return (cwd, ["/usr/bin/sandbox-exec", "-f", profilePath, python, "-I", "-B", "-u", worker], env)
    }

    func clean() throws {
        try withRootLock(recovery) {
            if ownsGrants {
                // The worker has exited. Dropping the grant registry is safe
                // even when the Main process disconnected before revocation.
                try privateDirectory(grants)
                try fm.removeItem(atPath: grants)
                ownsGrants = false
            }
            try privateDirectory(folder)
            try fm.removeItem(atPath: folder)
        }
    }

    static func recover(_ control: Object) throws -> Int {
        try requireKeys(control, ["protocolVersion","type","installRoot","recoveryRoot"])
        _ = try checkedInstall(control["installRoot"])
        let recovery = try canonical(control["recoveryRoot"])
        return try withRootLock(recovery) {
            try privateDirectory(registry, create: true)
            var count = 0
            for name in try fm.contentsOfDirectory(atPath: recovery) where name.hasPrefix(prefix) {
                let identity = String(name.dropFirst(prefix.count))
                guard identity.count == 69, identity.dropFirst(36).first == "-",
                      (try? uuid(String(identity.prefix(36)))) != nil else { throw Fault.cleanup }
                let nonce = String(identity.suffix(32))
                guard nonce.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { throw Fault.cleanup }
                let folder = recovery + "/" + name
                try privateDirectory(folder)
                let children = try fm.contentsOfDirectory(atPath: folder)
                guard Set(children).isSubset(of: ["tmp", "lease", "worker.sb"]) else { throw Fault.cleanup }
                let fd = open(folder + "/lease", O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
                if fd < 0 && errno != ENOENT { throw Fault.cleanup }
                defer { if fd >= 0 { close(fd) } }
                // A live host and its worker share this open-file lock. Never
                // reap an unrelated (possibly recycled) PID from disk.
                if fd >= 0 {
                    var marker = stat()
                    guard fstat(fd, &marker) == 0, marker.st_uid == getuid(),
                          marker.st_mode & mode_t(S_IFMT) == mode_t(S_IFREG),
                          marker.st_nlink == 1, marker.st_size == 0 else { throw Fault.cleanup }
                    guard flock(fd, LOCK_EX | LOCK_NB) == 0 else { throw Fault.busy }
                }
                let grants = registry + "/darwin-sandbox-" + nonce
                var info = stat()
                if lstat(grants, &info) == 0 {
                    try privateDirectory(grants)
                    try fm.removeItem(atPath: grants)
                } else if errno != ENOENT { throw Fault.cleanup }
                try fm.removeItem(atPath: folder)
                count += 1
            }
            return count
        }
    }

    deinit { if lease >= 0 { close(lease) } }
}

private func makePipe() throws -> [Int32] {
    var fds = [Int32](repeating: -1, count: 2)
    guard Darwin.pipe(&fds) == 0 else { throw Fault.pipe }
    return fds
}

private func spawnCheck(_ rc: Int32) throws {
    if rc != 0 { throw Fault.runtime }
}

private func withCStrings<T>(_ strings: [String], _ action: (UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>) throws -> T) throws -> T {
    var argv = strings.map { strdup($0) }
    defer { argv.forEach { free($0) } }
    guard argv.allSatisfy({ $0 != nil }) else { throw Fault.runtime }
    argv.append(nil)
    return try argv.withUnsafeMutableBufferPointer { try action($0.baseAddress!) }
}

private final class Worker {
    var pid: pid_t = 0
    var input: Int32 = -1, output: Int32 = -1, errors: Int32 = -1
    private(set) var stderrBytes = 0
    let frames = Frames()
    private(set) var exitCode: Int?
    private(set) var treeReaped = false

    init(_ job: Job, _ run: Object) throws {
        let spec = try job.launchSpec(run)
        let fromMain = try makePipe()
        var owned = fromMain
        defer { owned.forEach { close($0) } }
        let toMain = try makePipe()
        owned += toMain
        let err = try makePipe()
        owned += err
        for fd in [fromMain[1], toMain[0], err[0]] { try nonblocking(fd) }

        var attr: posix_spawnattr_t?
        try spawnCheck(posix_spawnattr_init(&attr))
        defer { posix_spawnattr_destroy(&attr) }
        // POSIX_SPAWN_SETPGROUP performs setpgid(0, 0) before exec, avoiding a
        // window in which the child could run with the host's process group.
        try spawnCheck(posix_spawnattr_setpgroup(&attr, 0))
        try spawnCheck(posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_CLOEXEC_DEFAULT)))
        var actions: posix_spawn_file_actions_t?
        try spawnCheck(posix_spawn_file_actions_init(&actions))
        defer { posix_spawn_file_actions_destroy(&actions) }
        try spawnCheck(posix_spawn_file_actions_addchdir_np(&actions, spec.directory))
        for (source, target) in [(fromMain[0], STDIN_FILENO), (toMain[1], STDOUT_FILENO),
                                 (err[1], STDERR_FILENO), (job.lease, Int32(3))] {
            try spawnCheck(posix_spawn_file_actions_adddup2(&actions, source, target))
        }
        try withCStrings(spec.argv) { args in
            try withCStrings(spec.env) { env in
                try spawnCheck(posix_spawn(&pid, spec.argv[0], &actions, &attr, args, env))
            }
        }
        input = fromMain[1]; output = toMain[0]; errors = err[0]
        owned.removeAll { $0 == input || $0 == output || $0 == errors }
    }

    func drainErrors() throws {
        var buffer = [UInt8](repeating: 0, count: 8192)
        // Bound a single turn so a noisy child cannot starve termination.
        for _ in 0..<16 {
            let n = buffer.withUnsafeMutableBytes { Darwin.read(errors, $0.baseAddress, $0.count) }
            if n > 0 { stderrBytes += n; continue }
            if n == 0 { close(errors); errors = -1; return }
            if errno == EAGAIN || errno == EINTR { return }
            throw Fault.pipe
        }
    }

    func stop() throws {
        guard pid > 0 else { return }
        if killpg(pid, SIGKILL) == 0 || errno == ESRCH { return }
        // Darwin can report EPERM for a group containing only its zombie leader.
        // waitid proves this is our exited child while its PID remains reserved.
        // The caller must still reap it and prove the whole group disappeared.
        if errno == EPERM, try leaderExited() { return }
        throw Fault.reap
    }

    private func leaderExited() throws -> Bool {
        var info = siginfo_t()
        while waitid(P_PID, id_t(pid), &info, WEXITED | WNOHANG | WNOWAIT) != 0 {
            if errno != EINTR { throw Fault.reap }
        }
        return info.si_pid == pid
    }

    func checkExit() throws {
        guard pid > 0, try leaderExited() else { return }
        // Keep the leader waitable until killpg returns: the PGID cannot be
        // recycled underneath the kill. killpg takes a positive process group.
        try stop()
        let group = pid
        var status: Int32 = 0
        while waitpid(group, &status, 0) < 0 { if errno != EINTR { throw Fault.reap } }
        pid = 0
        guard killpg(group, 0) < 0 && errno == ESRCH else { throw Fault.reap }
        treeReaped = true
        exitCode = status & 0x7f == 0 ? Int((status >> 8) & 0xff) : 128 + Int(status & 0x7f)
        closeInput()
    }

    func closeInput() {
        if input >= 0 { close(input); input = -1 }
    }

    func abort() {
        if pid > 0 {
            let group = pid
            guard (try? stop()) != nil else { return }
            var status: Int32 = 0
            while waitpid(group, &status, 0) < 0 {
                if errno != EINTR { return }
            }
            pid = 0
            treeReaped = killpg(group, 0) < 0 && errno == ESRCH
        }
    }
    deinit { abort(); for fd in [input, output, errors] where fd >= 0 { close(fd) } }
}

private final class Outbound {
    private let length: Data
    private var body = Data()
    private var offset = 0
    init(_ payload: inout Data) {
        length = header(payload.count)
        swap(&payload, &body)
    }
    func flush(_ fd: Int32) throws -> Bool {
        while offset < 4 + body.count {
            let n: Int
            if offset < 4 {
                n = length.withUnsafeBytes { Darwin.write(fd, $0.baseAddress! + offset, 4 - offset) }
            } else {
                n = body.withUnsafeBytes { Darwin.write(fd, $0.baseAddress! + (offset - 4), $0.count - (offset - 4)) }
            }
            if n < 0 && errno == EINTR { continue }
            if n < 0 && errno == EAGAIN { return false }
            guard n > 0 else { throw Fault.pipe }
            offset += n
        }
        return true
    }
    deinit { body.resetBytes(in: 0..<body.count) }
}

private let stdioMethods: Set<String> = [
    "core.status","sensitive.scan","sensitive.resolve","sensitive.vault-seal","sensitive.manual",
    "sensitive.region-plan","sensitive.region-final-plan","sensitive.region-render","sensitive.publish-safe-text",
    "sensitive.signature","sensitive.recovery-session","sensitive.migrate-vault","sensitive.audit-read",
    "sensitive.audit-verify","agent.read-material","publish.inspect","publish.recover","publish.rollback",
    "publish.publish","publish.plan","publish.prepare"
]
private let mineruMethods: Set<String> = ["mineru.initialize","mineru.ocr"]
private let largeCaseMethods: Set<String> = ["sensitive.scan","sensitive.resolve","sensitive.vault-seal","sensitive.manual","sensitive.region-plan","sensitive.region-final-plan","sensitive.region-render","sensitive.publish-safe-text","sensitive.signature",
    "sensitive.recovery-session","sensitive.audit-verify","publish.inspect","publish.recover","publish.plan","publish.prepare","publish.publish"]

private func validateResult(_ reply: Object, _ method: String, pdfOCR: Bool) throws {
    func hasDigest(_ key: String) -> Bool {
        guard let text = reply[key] as? String else { return false }
        return text.utf8.count == 64 && text.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
    let resultEngine = reply["engine"] as? String, state = reply["state"] as? String
    switch method {
    case "core.status":
        try requireKeys(reply, ["core"])
        guard reply["core"] as? String == "ready" else { throw Fault.wire }
    case "mineru.initialize":
        try requireKeys(reply, ["engine","state","device","modelRevision","productionReady"])
        guard resultEngine == "mineru", state == "ready", reply["device"] as? String == "cpu",
              boolean(reply["productionReady"]) != nil, hasDigest("modelRevision") else { throw Fault.wire }
    case "mineru.ocr":
        try requireKeys(reply, ["engine","state","output","sha256","bytes","sourceSha256","pageCount","quality","productionReady"])
        guard resultEngine == "mineru", state == "ocr-complete", reply["output"] as? String == "ocr.json",
              hasDigest("sha256"), hasDigest("sourceSha256"), reply["quality"] is Object,
              (1...67_108_864).contains(integer(reply["bytes"]) ?? 0), (1...(pdfOCR ? 1000 : 20)).contains(integer(reply["pageCount"]) ?? 0),
              boolean(reply["productionReady"]) != nil else { throw Fault.wire }
    case "agent.read-material":
        try requireKeys(reply, ["engine","state","operation","productionReady","material","headingOrigin"])
        guard resultEngine == "agent", state == "complete", boolean(reply["productionReady"]) == false,
              reply["operation"] as? String == "read-material", reply["material"] is Object,
              let origin = reply["headingOrigin"] as? String, ["none","markdown","first-paragraph"].contains(origin)
              else { throw Fault.wire }
    default:
        let parts = method.components(separatedBy: ".")
        let hasOperation = parts[0] == "publish" || method == "sensitive.publish-safe-text"
        try requireKeys(reply, ["engine","state","receipt","productionReady"] + (hasOperation ? ["operation"] : []))
        guard resultEngine == parts[0], state == "complete", reply["receipt"] is Object,
              boolean(reply["productionReady"]) == false,
              !hasOperation || reply["operation"] as? String == parts.last else { throw Fault.wire }
    }
}

private func validateError(_ reply: Object) throws {
    try requireKeys(reply, ["code","message"])
    guard let code = reply["code"] as? String, let message = reply["message"] as? String else { throw Fault.wire }
    let messages = [
        "PROTOCOL_ERROR":"通信协议校验失败。", "INTERNAL_ERROR":"操作未能完成。", "RESOURCE_LIMIT":"请求数量已达上限。",
        "CANCELLED":"操作已取消。", "TIMEOUT":"操作已超时。", "RUNTIME_INTEGRITY":"运行环境完整性校验失败。",
        "MODEL_LOAD_FAILED":"模型加载失败。", "ISOLATION_REQUIRED":"缺少必要的进程隔离。", "MEMORY_LIMIT":"运行内存不足。",
        "DOCUMENT_CONVERSION_FAILED":"文档无效或无法解析。",
        "DOCUMENT_LIMIT_EXCEEDED":"文档页数或体积超出单份处理上限（当前单份 PDF 最多 1000 页），请拆分后再导入。",
        "PDF_ENCRYPTED":"PDF 已加密，请先解除打开密码后再导入。",
        "INVALID_PDF":"PDF 文件损坏或格式不受支持，无法解析。",
        "UNSUPPORTED_TEXT_ENCODING":"无法识别文本编码。"
    ]
    if let known = messages[code] { guard message == known else { throw Fault.wire }; return }
    guard code.range(of: #"^SENSITIVE_[A-Z0-9_]{3,63}$"#, options: .regularExpression) != nil,
          message == "操作未能完成。" else { throw Fault.wire }
}

private final class Session {
    var job: Job?
    var worker: Worker?
    private let upstream = Frames()
    private var queue: [Outbound] = []
    private var requestID: String?, caseID: String?, method: String?
    private var pdfOCR = false
    private var sequence = 0, recoveryPhase = 0
    private var secretSent = false, terminal = false, exited = false, done = false
    private var disconnectDeadline: TimeInterval?

    private func process(_ body: inout Data) throws {
        if body.starts(with: "SEN1".utf8) {
            defer { body.resetBytes(in: 0..<body.count) }
            guard engine == "stdio", (worker?.input ?? -1) >= 0, !exited, !secretSent, !terminal, body.count >= 16,
                  method != "sensitive.recovery-session" || recoveryPhase == 3,
                  (1...4096).contains(unsignedBE(body, 12)), body.count == 16 + unsignedBE(body, 12)
            else { throw Fault.wire }
            secretSent = true
            queue.append(Outbound(&body))
            return
        }
        let control = try object(body)
        guard integer(control["protocolVersion"]) == 1, let type = control["type"] as? String else { throw Fault.wire }
        if body.count > limit {
            guard type == "request", let name = control["method"] as? String,
                  largeCaseMethods.contains(name) else { throw Fault.wire }
        }
        if job == nil {
            switch type {
            case "host.prepare":
                let prepared = try Job(control)
                job = prepared
                try event("prepared", ["jobId": prepared.id, "sid": prepared.sid])
            case "host.recover":
                try event("recovered", ["jobs": try Job.recover(control)])
                done = true
            default: throw Fault.state
            }
            return
        }
        guard let j = job, control["jobId"] as? String == j.id else { throw Fault.wire }
        switch type {
        case "host.run":
            guard worker == nil else { throw Fault.state }
            let child = try Worker(j, control)
            worker = child
            try event("started", ["jobId": j.id, "pid": Int(child.pid)])
        case "host.cleanup":
            try requireKeys(control, ["type","protocolVersion","jobId"])
            guard worker == nil || exited else { throw Fault.state }
            try j.clean()
            job = nil
            try event("cleaned", ["jobId": j.id, "runtimeAclRemoved": true, "profileDeleted": true])
            done = true
        case "host.terminate":
            try requireKeys(control, ["type","protocolVersion","jobId"])
            try worker?.stop()
        case "request","cancel","recovery.command":
            guard (worker?.input ?? -1) >= 0, !terminal, !exited else { throw Fault.state }
            let rid = try uuid(control["requestId"]), cid = try uuid(control["caseId"])
            if type == "request" {
                try requireKeys(control, ["protocolVersion","type","requestId","caseId","jobId","method","params","timeoutMs"])
                guard requestID == nil, let name = control["method"] as? String,
                      let params = control["params"] as? Object,
                      (engine == "mineru" ? mineruMethods : stdioMethods).contains(name),
                      !secretSent || name != "sensitive.recovery-session" else { throw Fault.wire }
                pdfOCR = name == "mineru.ocr" && params["format"] as? String == "pdf"
                let timeoutLimit = pdfOCR ? 86_400_000 : (engine == "mineru" ? 840_000 : 1_800_000)
                guard (1...timeoutLimit).contains(integer(control["timeoutMs"]) ?? 0) else { throw Fault.wire }
                requestID = rid; caseID = cid; method = name
            } else {
                guard rid == requestID, cid == caseID else { throw Fault.wire }
                let common = ["protocolVersion","type","requestId","caseId","jobId"]
                if type == "cancel" {
                    try requireKeys(control, common + ["reason"])
                    guard let reason = control["reason"] as? String, ["CANCELLED","TIMEOUT"].contains(reason) else { throw Fault.wire }
                } else {
                    try requireKeys(control, common + ["stage","data"])
                    guard method == "sensitive.recovery-session", control["data"] is Object,
                          let stage = control["stage"] as? String, [1:"confirm", 2:"run", 4:"commit"][recoveryPhase] == stage
                    else { throw Fault.wire }
                }
            }
            queue.append(Outbound(&body))
        default: throw Fault.wire
        }
    }

    private func workerMessage(_ body: Data) throws {
        let value = try object(body)
        guard !terminal, let request = requestID, let id = job?.id,
              integer(value["protocolVersion"]) == 1,
              value["requestId"] as? String == request, value["caseId"] as? String == caseID,
              value["jobId"] as? String == id, integer(value["sequence"]) == sequence + 1,
              sequence < 1_000_000, let kind = value["type"] as? String else { throw Fault.wire }
        let maximum = kind == "result" && largeCaseMethods.contains(method ?? "") ? caseFrameLimit : limit
        guard body.count <= maximum else { throw Fault.wire }
        let keys = ["protocolVersion","requestId","caseId","jobId","type","sequence"]
        switch kind {
        case "progress":
            try requireKeys(value, keys + ["stage","percent"])
            let stages = ["starting","checking","converting","loading-model","ready","rendering","recognizing","writing",
                          "staging-created","candidate-filled","candidate-prepared","version-committed","pointer-written",
                          "pointer-switched","instructions-written","done","recovered","complete"]
            guard let stage = value["stage"] as? String, stages.contains(stage),
                  let pct = integer(value["percent"]), (0...100).contains(pct) else { throw Fault.wire }
        case "result","error":
            try requireKeys(value, keys + [kind])
            guard let reply = value[kind] as? Object, let method else { throw Fault.wire }
            if kind == "error" { try validateError(reply) }
            else { try validateResult(reply, method, pdfOCR: pdfOCR) }
            terminal = true
        case "recovery.state":
            try requireKeys(value, keys + ["stage","data"])
            let stages = ["warning","confirmed","secret-required","staged"]
            guard method == "sensitive.recovery-session", recoveryPhase < stages.count,
                  value["stage"] as? String == stages[recoveryPhase], value["data"] is Object else { throw Fault.wire }
            recoveryPhase += 1
        default: throw Fault.wire
        }
        sequence += 1
        // Main applies sidecarMessageSchema and SidecarConversation to the
        // original bytes (including duplicate-key checks). Never forward an
        // unframed stream, stderr, or a worker-supplied host lifecycle event.
        try emit(body, maximum: maximum)
    }

    func run() throws {
        try nonblocking(STDIN_FILENO)
        try nonblocking(STDOUT_FILENO)
        while !done {
            guard interrupted == 0 else { throw Fault.pipe }
            let w = worker
            var fds = [
                pollfd(fd: upstream.eof || queue.count >= 4 ? -1 : STDIN_FILENO, events: Int16(POLLIN), revents: 0),
                pollfd(fd: w?.output ?? -1, events: Int16(POLLIN), revents: 0),
                pollfd(fd: w?.errors ?? -1, events: Int16(POLLIN), revents: 0),
                pollfd(fd: queue.isEmpty ? -1 : w?.input ?? -1, events: Int16(POLLOUT), revents: 0)
            ]
            let rc = fds.withUnsafeMutableBufferPointer { poll($0.baseAddress, nfds_t($0.count), 50) }
            if rc < 0 && errno == EINTR { continue }
            guard rc >= 0 else { throw Fault.pipe }
            let requestMaximum = engine == "stdio" && w != nil && requestID == nil && !exited ? caseFrameLimit : limit
            if fds[0].revents != 0, var body = try upstream.next(STDIN_FILENO, maximum: requestMaximum) { try process(&body) }
            if let w {
                if fds[1].revents != 0 {
                    let resultMaximum = !terminal && largeCaseMethods.contains(method ?? "") ? caseFrameLimit : limit
                    if let body = try w.frames.next(w.output, maximum: resultMaximum) { try workerMessage(body) }
                    if w.frames.eof { close(w.output); w.output = -1 }
                }
                if fds[2].revents != 0 { try w.drainErrors() }
                if fds[3].revents != 0, let first = queue.first, try first.flush(w.input) { queue.removeFirst() }
                try w.checkExit()
                if let code = w.exitCode, !exited && w.frames.eof && w.errors < 0 {
                    exited = true
                    queue.removeAll()
                    if let j = job { try event("exited", ["jobId": j.id, "exitCode": code, "stderrBytes": w.stderrBytes, "treeReaped": true]) }
                }
            }
            if upstream.eof && !done {
                if queue.isEmpty { worker?.closeInput() }
                if worker == nil || exited {
                    if let j = job { try j.clean(); job = nil }
                    return
                }
                let now = ProcessInfo.processInfo.systemUptime
                disconnectDeadline = disconnectDeadline ?? now + 30
                if let until = disconnectDeadline, now >= until { try worker?.stop() }
            }
        }
    }

    func fail(_ cause: Error) {
        worker?.abort()
        if let j = job, worker == nil || worker?.treeReaped == true { try? j.clean() }
        try? event("failed", ["code": (cause as? Fault ?? .io).rawValue])
    }
}

umask(0o077)
signal(SIGPIPE, SIG_IGN)
signal(SIGTERM, { _ in interrupted = 1 })
signal(SIGINT, { _ in interrupted = 1 })
private let session = Session()
do { try session.run() }
catch { session.fail(error); exit(1) }
