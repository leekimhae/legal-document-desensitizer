import Foundation
import CoreFoundation
import CryptoKit
import Darwin

typealias Object = [String: Any]
private let mib = 1 << 20
private let caseContainerMaxBytes = 132 * mib
private let maxSourceFileBytes = 1024 * mib
private let leaseLimit = 20480
private let maxPublicationEntries = 4352
private let maxPublicationFile = 32 * mib
private let maxPublicationManifest = 4 * mib
private let maxPublicationOwnership = 8 * mib
private let applied = ["applied": true]

enum Failure: String, Error {
    case invalid = "PATH_INVALID", denied = "PATH_DENIED", link = "PATH_LINK"
    case changed = "PATH_CHANGED", collision = "PATH_COLLISION", limit = "PATH_LIMIT"
    case busy = "PATH_BUSY", io = "PATH_IO", proto = "PATH_PROTOCOL"
    case expired = "PATH_EXPIRED", revoked = "PATH_REVOKED", recovery = "PATH_RECOVERY"
}

private func osError(_ code: Int32 = errno) -> Failure {
    switch code {
    case ELOOP: return .link
    case EEXIST, ENOTEMPTY: return .collision
    case EWOULDBLOCK, EBUSY: return .busy
    case EACCES, EPERM, EROFS: return .denied
    case EMFILE, ENFILE, EFBIG, ENAMETOOLONG: return .limit
    case ENOTDIR, EINVAL: return .invalid
    default: return .io
    }
}

private extension Dictionary where Key == String, Value == Any {
    func string(_ key: String) throws -> String {
        guard let value = self[key] as? String else { throw Failure.proto }
        return value
    }
    func optional(_ key: String) throws -> String? { try self[key] == nil ? nil : string(key) }
    func number(_ key: String, _ range: ClosedRange<Int>) throws -> Int {
        guard let n = self[key] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
              n.doubleValue == Double(n.int64Value) else { throw Failure.proto }
        guard let i = Int(exactly: n.int64Value), range.contains(i) else { throw Failure.limit }
        return i
    }
    func data(_ key: String = "data", limit: Int = mib) throws -> Data {
        guard let value = Data(base64Encoded: try string(key)) else { throw Failure.proto }
        guard value.count <= limit else { throw Failure.limit }
        return value
    }
    func hash(_ key: String) throws -> String {
        let value = try string(key)
        guard value.utf8.count == 64, value.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
        else { throw Failure.proto }
        return value
    }
}

private func hex(_ digest: SHA256.Digest) -> String { digest.map { String(format: "%02x", $0) }.joined() }
private func digest(_ bytes: Data) -> String { hex(SHA256.hash(data: bytes)) }
private func uuid() -> String { UUID().uuidString.lowercased() }
private func identity(_ st: stat) -> String {
    String(format: "%08x:%016llx", UInt32(bitPattern: st.st_dev), UInt64(st.st_ino))
}
private func directory(_ st: stat) -> Bool { (st.st_mode & S_IFMT) == S_IFDIR }
private let noFollow = O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK

private final class FD {
    let raw: Int32
    init(_ descriptor: Int32) throws {
        guard descriptor >= 0 else { throw osError() }
        raw = descriptor
    }
    deinit { _ = Darwin.close(raw) }
    func status() throws -> stat {
        var st = stat()
        guard fstat(raw, &st) == 0 else { throw osError() }
        if !directory(st) {
            guard (st.st_mode & S_IFMT) == S_IFREG else { throw Failure.denied }
            guard st.st_nlink == 1 else { throw Failure.link }
        }
        guard st.st_size >= 0, st.st_size <= 9_007_199_254_740_991 else { throw Failure.limit }
        return st
    }
    func lock(_ kind: Int32) throws {
        guard flock(raw, kind | LOCK_NB) == 0 else { throw osError() }
    }
}

private func checkedParts(_ path: String) throws -> [String] {
    guard path.hasPrefix("/"), path.utf8.count < Int(PATH_MAX),
          !path.utf8.contains(where: { $0 < 32 || $0 == 127 }) else { throw Failure.invalid }
    if path == "/" { return [] }
    let parts = path.dropFirst().split(separator: "/", omittingEmptySubsequences: false)
    guard parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && $0.utf8.count <= Int(NAME_MAX) })
    else { throw Failure.invalid }
    return parts.map(String.init)
}

private struct Anchor {
    let path: String
    let id: String
    let parts: [String]
    init?(_ q: Object, _ pathKey: String = "anchor", _ idKey: String = "anchorIdentity") throws {
        let pathValue = try q.optional(pathKey), idValue = try q.optional(idKey)
        if pathValue == nil && idValue == nil { return nil }
        guard let p = pathValue, let i = idValue else { throw Failure.proto }
        path = p; id = i; parts = try checkedParts(p)
    }
}

private func verifyIdentity(_ file: FD, _ expected: String?) throws -> stat {
    let st = try file.status()
    if let expected, identity(st) != expected { throw Failure.changed }
    return st
}

private func openChild(_ parent: FD, _ name: String, _ flags: Int32, mode: mode_t = 0o600) throws -> FD {
    var before = stat()
    let existed = fstatat(parent.raw, name, &before, AT_SYMLINK_NOFOLLOW) == 0
    if existed {
        let kind = before.st_mode & S_IFMT
        if kind == S_IFLNK || (kind == S_IFREG && before.st_nlink != 1) { throw Failure.link }
        guard kind == S_IFREG || kind == S_IFDIR else { throw Failure.denied }
    } else if errno != ENOENT { throw osError() }
    let value = openat(parent.raw, name, flags | noFollow, mode)
    if value < 0 {
        let code = errno
        // O_DIRECTORY | O_NOFOLLOW may report ENOTDIR for a symlink on Darwin.
        var st = stat()
        if (code == ENOTDIR || code == EEXIST), fstatat(parent.raw, name, &st, AT_SYMLINK_NOFOLLOW) == 0,
           (st.st_mode & S_IFMT) == S_IFLNK { throw Failure.link }
        throw osError(code)
    }
    let result = try FD(value)
    _ = try verifyIdentity(result, existed ? identity(before) : nil)
    return result
}

private func walk(_ parts: [String], _ anchor: Anchor?) throws -> FD {
    if let anchor, !parts.starts(with: anchor.parts) { throw Failure.denied }
    var fd = try FD(open("/", O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC))
    if let anchor, anchor.parts.isEmpty { _ = try verifyIdentity(fd, anchor.id) }
    for (index, part) in parts.enumerated() {
        fd = try openChild(fd, part, O_RDONLY | O_DIRECTORY)
        if let anchor, index + 1 == anchor.parts.count { _ = try verifyIdentity(fd, anchor.id) }
    }
    return fd
}

private struct Leaf {
    let parent: FD
    let name: String
    init(_ path: String, _ anchor: Anchor?) throws {
        let parts = try checkedParts(path)
        guard let last = parts.last else { throw Failure.denied }
        parent = try walk(Array(parts.dropLast()), anchor); name = last
    }
    init(parent: FD, name: String) { self.parent = parent; self.name = name }
    func open(_ flags: Int32 = O_RDONLY) throws -> FD { try openChild(parent, name, flags) }
    func missing() throws -> Bool {
        var st = stat()
        if fstatat(parent.raw, name, &st, AT_SYMLINK_NOFOLLOW) == 0 { return false }
        if errno == ENOENT { return true }
        throw osError()
    }
    func matches(_ file: FD) throws {
        let st = try file.status()
        var current = stat()
        guard fstatat(parent.raw, name, &current, AT_SYMLINK_NOFOLLOW) == 0,
              current.st_dev == st.st_dev, current.st_ino == st.st_ino else { throw Failure.changed }
    }
    func erase(_ file: FD) throws {
        try matches(file)
        let flags = try directory(file.status()) ? AT_REMOVEDIR : 0
        // A name may change after fstatat. Claim it under a fresh private name,
        // then compare against the open handle again before unlinking anything.
        let claimed = Leaf(parent: parent, name: ".case-remove-" + uuid())
        guard renameatx_np(parent.raw, name, parent.raw, claimed.name, UInt32(RENAME_EXCL)) == 0 else { throw osError() }
        do {
            try claimed.matches(file)
            guard unlinkat(parent.raw, claimed.name, flags) == 0 else { throw osError() }
        } catch {
            guard renameatx_np(parent.raw, claimed.name, parent.raw, name, UInt32(RENAME_EXCL)) == 0 else { throw Failure.recovery }
            throw error
        }
    }
    func mkdir(existingOK: Bool = false) throws -> FD {
        if mkdirat(parent.raw, name, 0o700) != 0 && !(existingOK && errno == EEXIST) { throw osError() }
        return try open(O_RDONLY | O_DIRECTORY)
    }
}

private func openPath(_ path: String, _ anchor: Anchor?, _ flags: Int32 = O_RDONLY) throws -> FD {
    if path == "/" { return try walk([], anchor) }
    if let anchor, path == anchor.path {
        // A verified TXT source can be its own anchor. Walk its parents as
        // directories and bind the opened leaf (file or directory) to the grant.
        let file = try Leaf(path, nil).open(flags)
        _ = try verifyIdentity(file, anchor.id)
        return file
    }
    return try Leaf(path, anchor).open(flags)
}

private func info(_ st: stat) -> Object {
    ["identity": identity(st), "directory": directory(st), "readonly": (st.st_mode & 0o222) == 0, "bytes": st.st_size]
}

private func children(_ fd: FD) throws -> [String] {
    guard try directory(fd.status()) else { throw Failure.denied }
    let copy = openat(fd.raw, ".", O_RDONLY | O_CLOEXEC | O_DIRECTORY)
    guard copy >= 0 else { throw osError() }
    guard let stream = fdopendir(copy) else { let e = errno; close(copy); throw osError(e) }
    defer { closedir(stream) }
    var result = [String]()
    while true {
        errno = 0
        guard let item = readdir(stream) else {
            if errno != 0 { throw osError() }
            return result.sorted()
        }
        let capacity = Int(item.pointee.d_namlen) + 1
        let name = withUnsafePointer(to: &item.pointee.d_name) {
            $0.withMemoryRebound(to: CChar.self, capacity: capacity) { String(validatingUTF8: $0) }
        }
        guard let name else { throw Failure.invalid }
        if name == "." || name == ".." { continue }
        guard result.count < 8192 else { throw Failure.limit }
        result.append(name)
    }
}

private func readPart(_ file: FD, _ offset: Int64, _ count: Int, limit: Int = mib) throws -> Data {
    guard (0...limit).contains(count) else { throw Failure.limit }
    var result = Data(count: count)
    try result.withUnsafeMutableBytes { (buf: UnsafeMutableRawBufferPointer) in
        var used = 0
        while used < count {
            let n = pread(file.raw, buf.baseAddress!.advanced(by: used), count - used, offset + Int64(used))
            if n < 0 && errno == EINTR { continue }
            guard n > 0 else { throw n == 0 ? Failure.changed : osError() }
            used += n
        }
    }
    return result
}

private func size(_ file: FD, limit: Int) throws -> Int {
    let st = try file.status()
    guard !directory(st) else { throw Failure.denied }
    guard st.st_size <= Int64(limit) else { throw Failure.limit }
    return Int(st.st_size)
}

private func fileDigest(_ file: FD, count: Int, normalize: Bool = false, copyingTo destination: FD? = nil) throws -> String {
    var hash = SHA256(), pendingCR = false
    var offset: Int64 = 0
    let length = Int64(count)
    while offset < length {
        let bytes = try readPart(file, offset, Int(min(64 * 1024, length - offset)))
        offset += Int64(bytes.count)
        if let destination { try writeAll(destination.raw, bytes) }
        if !normalize { hash.update(data: bytes); continue }
        var normalized = Data()
        for byte in bytes {
            if pendingCR {
                normalized.append(10); pendingCR = false
                if byte == 10 { continue }
            }
            if byte == 13 { pendingCR = true } else { normalized.append(byte) }
        }
        hash.update(data: normalized)
    }
    if pendingCR { hash.update(data: Data([10])) }
    guard try file.status().st_size == count else { throw Failure.changed }
    return hex(hash.finalize())
}

private func writeAll(_ fd: Int32, _ bytes: Data) throws {
    try bytes.withUnsafeBytes { (buffer: UnsafeRawBufferPointer) in
        var offset = 0
        while offset < buffer.count {
            let n = Darwin.write(fd, buffer.baseAddress!.advanced(by: offset), buffer.count - offset)
            if n < 0 && errno == EINTR { continue }
            guard n > 0 else { throw osError() }
            offset += n
        }
    }
}

private func syncFD(_ file: FD) throws {
    while fsync(file.raw) != 0 { if errno != EINTR { throw osError() } }
}

// Stage in the pinned parent. RENAME_EXCL makes first publication create-only.
private func publishFile(_ leaf: Leaf, replacing old: FD? = nil, readonly: Bool = false, write: (FD) throws -> Void) throws -> FD {
    let stage = Leaf(parent: leaf.parent, name: ".case-stage-" + uuid())
    let fd = try stage.open(O_RDWR | O_CREAT | O_EXCL)
    var staged = true
    defer { if staged { try? stage.erase(fd) } }
    try write(fd)
    if readonly, fchmod(fd.raw, 0o400) != 0 { throw osError() }
    try syncFD(fd); try stage.matches(fd)
    if let old {
        try leaf.matches(old)
        guard renameatx_np(stage.parent.raw, stage.name, leaf.parent.raw, leaf.name, UInt32(RENAME_SWAP)) == 0 else { throw osError() }
        staged = false
        do { try stage.matches(old) } catch {
            try leaf.matches(fd)
            guard renameatx_np(stage.parent.raw, stage.name, leaf.parent.raw, leaf.name, UInt32(RENAME_SWAP)) == 0
            else { throw Failure.recovery }
            staged = true; throw Failure.changed
        }
        try stage.erase(old)
    } else {
        guard renameatx_np(stage.parent.raw, stage.name, leaf.parent.raw, leaf.name, UInt32(RENAME_EXCL)) == 0 else { throw osError() }
        staged = false
    }
    try leaf.matches(fd)
    try syncFD(leaf.parent)
    return fd
}

private func publishBytes(_ leaf: Leaf, _ bytes: Data, replacing old: FD? = nil) throws -> FD {
    try publishFile(leaf, replacing: old) { try writeAll($0.raw, bytes) }
}

private final class Held {
    let fd: FD, path: String, anchor: Anchor, id: String, mayDelete: Bool, chunkReadable: Bool
    var count: Int, hash: String
    init(_ fd: FD, _ path: String, _ anchor: Anchor, _ count: Int, _ hash: String, mayDelete: Bool, chunkReadable: Bool) throws {
        self.fd = fd; self.path = path; self.anchor = anchor; self.id = try identity(fd.status())
        self.count = count; self.hash = hash; self.mayDelete = mayDelete
        self.chunkReadable = chunkReadable
        try fd.lock(LOCK_SH); try verify()
    }
    func verifyIdentityAndSize() throws {
        try Leaf(path, anchor).matches(fd)
        guard try fd.status().st_size == count else { throw Failure.changed }
    }
    func verify() throws {
        try verifyIdentityAndSize()
        guard try fileDigest(fd, count: count) == hash else { throw Failure.changed }
    }
    func result(_ leaseId: String) -> Object { ["leaseId": leaseId, "identity": id, "bytes": count, "sha256": hash] }
}

private final class HeldUpload {
    let id = uuid()
    let path: String, anchor: Anchor, parent: FD, count: Int, hash: String
    var bytes = Data()
    init(_ path: String, _ anchor: Anchor, _ parent: FD, _ count: Int, _ hash: String) {
        self.path = path; self.anchor = anchor; self.parent = parent; self.count = count; self.hash = hash
        bytes.reserveCapacity(count)
    }
}

private final class Broker {
    private var held = [String: Held]()
    private var upload: HeldUpload?
    private var locks = [String: FD]()
    private var ownedGrants = Set<String>()
    private let allowedKeys: Set<String> = [
        "id","op","path","identity","anchor","anchorIdentity","maxBytes","prefixBytes","offset","chunkBytes",
        "data","sid","access","destination","destinationAnchor","destinationAnchorIdentity","expectedSha256",
        "expectedBytes","expectedDigest","leaseId","leases","sourceAnchor","sourceAnchorIdentity","files",
        "manifestData","activationData","activationPath","operationPath"
    ]

    func run(_ q: Object) throws -> Object {
        guard Set(q.keys).isSubset(of: allowedKeys) else { throw Failure.proto }
        let op = try q.string("op"), path = try q.string("path"), anchor = try Anchor(q)
        let expected = try q.optional("identity")
        switch op {
        case "held-stats": return try statistics()
        case "release-lease", "release-held", "read-held-bytes", "read-held-chunk", "delete-held":
            let id = try q.string("leaseId")
            guard UUID(uuidString: id) != nil else { throw Failure.proto }
            if op == "release-held" || op == "release-lease" { held.removeValue(forKey: id); return applied }
            guard let item = held[id] else { throw Failure.expired }
            if op == "delete-held" {
                guard item.mayDelete else { throw Failure.denied }
                try item.verify()
                try item.fd.lock(LOCK_EX)
                try Leaf(item.path, item.anchor).erase(item.fd); held.removeValue(forKey: id)
                return applied
            }
            if op == "read-held-chunk" {
                guard item.chunkReadable else { throw Failure.denied }
                let offset = try q.number("offset", 0...caseContainerMaxBytes), count = try q.number("chunkBytes", 1...mib)
                guard offset + count <= item.count else { throw Failure.limit }
                try item.verifyIdentityAndSize()
                return ["data": try readPart(item.fd, Int64(offset), count).base64EncodedString()]
            }
            guard item.count <= mib else { throw Failure.limit }
            try item.verify()
            return ["data": try readPart(item.fd, 0, item.count).base64EncodedString()]
        case "begin-held-upload", "write-held-upload", "finish-held-upload", "cancel-held-upload":
            return try uploadOperation(op, path, anchor, q)
        case "hold-file", "hold-source-file", "hold-owned-file", "read-held-file", "open-held-file", "create-held-file", "activate-held":
            guard let anchor, path != anchor.path else { throw Failure.denied }
            return try generation(op, path, anchor, q)
        case "copy-publication", "commit-publication-held":
            guard let anchor else { throw Failure.proto }
            return try publication(path, anchor, q)
        case "mkdir", "ensure-dir":
            return try info(Leaf(path, anchor).mkdir(existingOK: op == "ensure-dir").status())
        case "write", "atomic-write", "write-atomic":
            let data = try q.data(), leaf = try Leaf(path, anchor)
            let access = try op == "write" ? "create" : q.string("access")
            var old: FD?
            if access == "replace" {
                guard expected != nil else { throw Failure.proto }
                let file = try leaf.open()
                try file.lock(LOCK_EX)
                let st = try verifyIdentity(file, expected), bytes = try q.number("expectedBytes", 0...1_073_741_824)
                guard !directory(st), st.st_size == bytes, try fileDigest(file, count: bytes) == q.hash("expectedSha256") else { throw Failure.changed }
                old = file
            } else {
                guard access == "create", expected == nil, q["expectedBytes"] == nil, q["expectedSha256"] == nil else { throw Failure.proto }
            }
            let fd = try publishBytes(leaf, data, replacing: old)
            if op == "write" { return ["bytes": data.count] }
            return ["bytes": data.count, "identity": try identity(fd.status())]
        case "copy-new", "copy-source-new":
            guard let destAnchor = try Anchor(q, "destinationAnchor", "destinationAnchorIdentity") else { throw Failure.proto }
            let source = try openPath(path, anchor)
            try source.lock(LOCK_SH)
            _ = try verifyIdentity(source, expected)
            let sourceImport = op == "copy-source-new"
            let maximum = try q.number("maxBytes", 1...(sourceImport ? maxSourceFileBytes : maxPublicationFile))
            let count = try size(source, limit: maximum)
            guard sourceImport || count > 0 else { throw Failure.limit }
            let hash = try q.hash("expectedSha256")
            let dest = try Leaf(q.string("destination"), destAnchor)
            let fd = try publishFile(dest, readonly: sourceImport) { target in
                guard try fileDigest(source, count: count, copyingTo: target) == hash else { throw Failure.changed }
            }
            return ["bytes": count, "sha256": hash, "identity": try identity(fd.status())]
        case "inspect", "list-names", "read", "read-file", "hash", "read-chunk", "append", "append-verified",
             "move-new", "remove", "remove-empty", "set-readonly", "lock", "unlock",
             "acl-grant", "acl-revoke", "acl-check", "acl-recover": break
        default: throw Failure.proto
        }

        let append = op == "append" || op == "append-verified"
        let fd = try openPath(path, anchor, append ? O_RDWR | O_APPEND : O_RDONLY)
        let st = try verifyIdentity(fd, expected)
        switch op {
        case "inspect": return info(st)
        case "list-names": return ["names": try children(fd)]
        case "read", "read-file", "hash", "read-chunk":
            try fd.lock(LOCK_SH)
            let largeChunkRead = (op == "read-chunk" || op == "hash") && (path.hasSuffix("/ocr.json") || op == "read-chunk")
            let readLimit = largeChunkRead ? 64 * mib : (op == "hash" ? maxSourceFileBytes : 32 * mib)
            let max = try q["maxBytes"] != nil ? q.number("maxBytes", 1...readLimit) : mib
            let count = try size(fd, limit: max)
            if op == "hash" { return ["sha256": try fileDigest(fd, count: count)] }
            var offset = 0, length = count
            if op == "read-chunk" {
                offset = try q.number("offset", 0...1_073_741_824); length = try q.number("chunkBytes", 1...mib)
            } else if q["prefixBytes"] != nil { length = try q.number("prefixBytes", 1...1024) }
            guard length <= mib, offset + length <= count else { throw Failure.limit }
            return ["data": try readPart(fd, Int64(offset), length).base64EncodedString()]
        case "append", "append-verified":
            let bytes = try q.data(), count = try q.number("expectedBytes", 0...1_073_741_824)
            try fd.lock(LOCK_EX)
            guard !directory(st), try fd.status().st_size == count,
                  try fileDigest(fd, count: count, normalize: true) == q.hash("expectedDigest") else { throw Failure.changed }
            do { try writeAll(fd.raw, bytes); try syncFD(fd) } catch {
                if ftruncate(fd.raw, off_t(count)) != 0 { throw Failure.recovery }
                try syncFD(fd); throw error
            }
            return ["bytes": bytes.count, "identity": identity(st)]
        case "move-new":
            let a = try Leaf(path, anchor), b = try Leaf(q.string("destination"), anchor)
            guard try identity(a.parent.status()) == identity(b.parent.status()) else { throw Failure.denied }
            try fd.lock(LOCK_EX); try a.matches(fd)
            if q["expectedBytes"] != nil || q["expectedDigest"] != nil {
                let count = try q.number("expectedBytes", 0...maxPublicationFile)
                guard try Int(fd.status().st_size) == count,
                      try fileDigest(fd, count: count) == q.hash("expectedDigest") else { throw Failure.changed }
            }
            guard renameatx_np(a.parent.raw, a.name, b.parent.raw, b.name, UInt32(RENAME_EXCL)) == 0 else { throw osError() }
            do { try b.matches(fd) } catch {
                guard renameatx_np(b.parent.raw, b.name, a.parent.raw, a.name, UInt32(RENAME_EXCL)) == 0 else { throw Failure.recovery }
                throw error
            }
            return applied
        case "remove", "remove-empty":
            guard anchor != nil, path != anchor?.path, expected != nil else { throw Failure.denied }
            var plan = [(Leaf, String)]()
            func collect(_ leaf: Leaf, _ item: FD, depth: Int) throws {
                guard depth <= 32, plan.count < 8192 else { throw Failure.limit }
                let current = try item.status()
                if op == "remove", directory(current) {
                    for name in try children(item) {
                        let child = Leaf(parent: item, name: name)
                        try collect(child, child.open(), depth: depth + 1)
                    }
                }
                plan.append((leaf, identity(current)))
            }
            try collect(Leaf(path, anchor), fd, depth: 0)
            for (leaf, id) in plan {
                let item = try leaf.open()
                try item.lock(LOCK_EX); _ = try verifyIdentity(item, id); try leaf.erase(item)
            }
            return applied
        case "set-readonly":
            guard !directory(st) else { throw Failure.denied }
            try fd.lock(LOCK_EX)
            guard fchmod(fd.raw, st.st_mode & 0o555) == 0 else { throw osError() }
            return applied
        case "lock", "unlock": return try lockOperation(op, st, q)
        case "acl-grant", "acl-check", "acl-revoke", "acl-recover": return try acl(op, path, st, q)
        default: throw Failure.proto
        }
    }

    private func privateDir(_ path: String, create: Bool = false) throws -> FD {
        let leaf = try Leaf(path, nil)
        let dir = try create ? leaf.mkdir(existingOK: true) : leaf.open(O_RDONLY | O_DIRECTORY)
        let st = try dir.status()
        guard st.st_uid == geteuid(), (st.st_mode & 0o777) == 0o700 else { throw Failure.denied }
        return dir
    }

    private func lockOperation(_ op: String, _ st: stat, _ q: Object) throws -> Object {
        let access = try q.string("access")
        guard directory(st), ["workspace","acl","creation"].contains(access) else { throw Failure.denied }
        let key = identity(st).replacingOccurrences(of: ":", with: "-") + "-" + access
        if op == "unlock" {
            guard locks.removeValue(forKey: key) != nil else { throw Failure.denied }
        } else {
            guard locks[key] == nil, locks.count < 8 else { throw Failure.busy }
            // Do not add a lock file to a case root or to the publication tree.
            let folder = try privateDir("/private/tmp/com.caseredactor.locks.\(geteuid())", create: true)
            let file = try openChild(folder, key, O_RDWR | O_CREAT)
            let lockStat = try file.status()
            guard !directory(lockStat), lockStat.st_uid == geteuid(), (lockStat.st_mode & 0o777) == 0o600 else { throw Failure.denied }
            try file.lock(LOCK_EX); locks[key] = file
        }
        return applied
    }

    private func acl(_ op: String, _ path: String, _ st: stat, _ q: Object) throws -> Object {
        let sid = try q.string("sid")
        guard sid.range(of: #"^darwin-sandbox-[0-9a-f]{16,64}$"#, options: .regularExpression) != nil else { throw Failure.denied }
        let base = "/private/tmp/com.caseredactor.grants.\(geteuid())"
        let folder = base + "/" + sid
        if op == "acl-recover" {
            guard q["identity"] != nil, q["anchor"] != nil, !locks.isEmpty else { throw Failure.denied }
        }
        if try Leaf(base, nil).missing() {
            if op == "acl-grant" { throw Failure.revoked }
            return applied
        }
        _ = try privateDir(base)
        if try Leaf(folder, nil).missing() {
            if op == "acl-grant" { throw Failure.revoked }
            return applied
        }
        let handle = try privateDir(folder), id = identity(st)
        let grant = Leaf(parent: handle, name: id.replacingOccurrences(of: ":", with: "-") + ".json")
        let key = sid + "/" + id
        if op == "acl-grant" {
            let access = try q.string("access")
            let modes = directory(st) ? ["read","output","anchor","publish-parent","publish-list","publish-staging-remove"] : ["read","publish-file"]
            guard modes.contains(access) else { throw Failure.denied }
            if directory(st), ["read","output","publish-staging-remove"].contains(access) {
                var count = 0
                func validateTree(_ dir: FD, depth: Int) throws {
                    guard depth <= 32 else { throw Failure.limit }
                    for name in try children(dir) {
                        count += 1
                        guard count <= 8192 else { throw Failure.limit }
                        let child = try openChild(dir, name, O_RDONLY)
                        if try directory(child.status()) { try validateTree(child, depth: depth + 1) }
                    }
                }
                let root = try openPath(path, Anchor(q))
                _ = try verifyIdentity(root, id)
                try validateTree(root, depth: 0)
            }
            let bytes = try JSONSerialization.data(withJSONObject: ["path":path, "identity":id, "access":access])
            _ = try publishBytes(grant, bytes)
            ownedGrants.insert(key); return applied
        }
        if try grant.missing() { ownedGrants.remove(key); return applied }
        if op == "acl-check" { throw Failure.collision }
        if op == "acl-recover" || ownedGrants.contains(key) {
            let file = try grant.open()
            let object = try JSONSerialization.jsonObject(with: readPart(file, 0, size(file, limit: 8192))) as? Object
            guard object?["identity"] as? String == id, object?["path"] as? String == path else { throw Failure.changed }
            try grant.erase(file); ownedGrants.remove(key)
        }
        return applied
    }

    private func statistics() throws -> Object {
        var vm = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout.size(ofValue: vm) / MemoryLayout<integer_t>.size)
        let status = withUnsafeMutablePointer(to: &vm) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        guard status == KERN_SUCCESS else { throw Failure.io }
        let fdDir = try FD(open("/dev/fd", O_RDONLY | O_DIRECTORY | O_CLOEXEC))
        return ["leases": held.count, "handles": max(0, try children(fdDir).count - 2),
                "privateBytes": vm.phys_footprint, "workingSet": vm.resident_size, "peakWorkingSet": vm.resident_size_peak]
    }

    private func addHeld(_ fd: FD, _ path: String, _ anchor: Anchor, _ count: Int, _ hash: String,
                         mayDelete: Bool = false, chunkReadable: Bool = false) throws -> String {
        guard held.count < leaseLimit else { throw Failure.limit }
        let id = uuid()
        held[id] = try Held(fd, path, anchor, count, hash, mayDelete: mayDelete, chunkReadable: chunkReadable)
        return id
    }

    private func verifyLeases(_ ids: [String]) throws {
        guard !ids.isEmpty, ids.count <= leaseLimit, Set(ids).count == ids.count else { throw Failure.proto }
        for id in ids {
            guard let item = held[id] else { throw Failure.expired }
            try item.verify()
        }
    }

    private func uploadOperation(_ op: String, _ path: String, _ anchor: Anchor?, _ q: Object) throws -> Object {
        if op == "begin-held-upload" {
            guard upload == nil else { throw Failure.busy }
            guard let anchor, path != anchor.path else { throw Failure.denied }
            let leaf = try Leaf(path, anchor)
            let count = try q.number("expectedBytes", (mib + 1)...caseContainerMaxBytes)
            let transfer = HeldUpload(path, anchor, leaf.parent, count, try q.hash("expectedSha256"))
            upload = transfer
            return ["leaseId": transfer.id]
        }
        let id = try q.string("leaseId")
        guard UUID(uuidString: id) != nil else { throw Failure.proto }
        guard let transfer = upload, transfer.id == id else { throw Failure.expired }
        if op == "cancel-held-upload" { upload = nil; return applied }
        if op == "write-held-upload" {
            guard try q.number("offset", 0...caseContainerMaxBytes) == transfer.bytes.count else { throw Failure.changed }
            let part = try q.data()
            guard !part.isEmpty, part.count <= transfer.count - transfer.bytes.count else { throw Failure.limit }
            transfer.bytes.append(part)
            return ["bytes": transfer.bytes.count]
        }
        upload = nil
        guard transfer.bytes.count == transfer.count, digest(transfer.bytes) == transfer.hash else { throw Failure.changed }
        let leaf = try Leaf(transfer.path, transfer.anchor)
        guard try identity(leaf.parent.status()) == identity(transfer.parent.status()) else { throw Failure.changed }
        return try generation("create-held-file", transfer.path, transfer.anchor, q, uploaded: transfer.bytes, pinnedLeaf: leaf)
    }

    private func generation(_ op: String, _ path: String, _ anchor: Anchor, _ q: Object,
                            uploaded: Data? = nil, pinnedLeaf: Leaf? = nil) throws -> Object {
        guard held.count < leaseLimit else { throw Failure.limit }
        let leaf = try pinnedLeaf ?? Leaf(path, anchor)
        let chunked = op == "open-held-file"
        let observed = chunked || op == "read-held-file"
        if observed, try leaf.missing() { return ["present": false] }
        let creating = op == "create-held-file" || op == "activate-held"
        let fd: FD, hash: String, count: Int
        if creating {
            let bytes = try uploaded ?? q.data(limit: op == "activate-held" ? 4096 : mib)
            if op == "activate-held" {
                guard !bytes.isEmpty, let ids = q["leases"] as? [String] else { throw Failure.proto }
                try verifyLeases(ids)
            }
            fd = try publishBytes(leaf, bytes); hash = digest(bytes); count = bytes.count
        } else {
            fd = try leaf.open()
            let maximum = chunked ? try q.number("maxBytes", 1...caseContainerMaxBytes) : (op == "hold-source-file" ? maxSourceFileBytes : (observed ? mib : maxPublicationFile))
            count = try size(fd, limit: maximum)
            if observed {
                _ = try verifyIdentity(fd, q.optional("identity"))
                hash = try fileDigest(fd, count: count)
            }
            else {
                _ = try verifyIdentity(fd, q.string("identity"))
                guard try count == q.number("expectedBytes", 0...maximum) else { throw Failure.changed }
                hash = try q.hash("expectedSha256")
            }
        }
        do {
            let key = try addHeld(fd, path, anchor, count, hash,
                                  mayDelete: op == "create-held-file" || op == "hold-owned-file", chunkReadable: chunked || op == "hold-file")
            var result = held[key]!.result(key)
            if observed { result["present"] = true }
            if observed && !chunked {
                do {
                    let bytes = try readPart(fd, 0, count)
                    guard digest(bytes) == hash else { throw Failure.changed }
                    result["data"] = bytes.base64EncodedString()
                } catch { held.removeValue(forKey: key); throw error }
            }
            return result
        } catch {
            if op == "create-held-file" { try leaf.erase(fd) }
            throw error
        }
    }
}

// Publication documents hash canonical JSON with ordinally sorted keys. Foundation's
// sortedKeys uses collation, which would give a different ledger on some locales.
private func canonical(_ value: Any, depth: Int = 0) throws -> String {
    guard depth <= 12 else { throw Failure.proto }
    if let s = value as? String {
        var result = "\""
        for c in s.unicodeScalars {
            switch c.value {
            case 34: result += "\\\""
            case 92: result += "\\\\"
            case 8: result += "\\b"
            case 12: result += "\\f"
            case 10: result += "\\n"
            case 13: result += "\\r"
            case 9: result += "\\t"
            case 0..<32: result += String(format: "\\u%04x", c.value)
            default: result.unicodeScalars.append(c)
            }
        }
        return result + "\""
    }
    if let map = value as? Object {
        let keys = map.keys.sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }
        return "{" + (try keys.map { try canonical($0) + ":" + canonical(map[$0]!, depth: depth + 1) }.joined(separator: ",")) + "}"
    }
    if let array = value as? [Any] {
        return "[" + (try array.map { try canonical($0, depth: depth + 1) }.joined(separator: ",")) + "]"
    }
    if let n = value as? NSNumber {
        if CFGetTypeID(n) == CFBooleanGetTypeID() { return n.boolValue ? "true" : "false" }
        guard n.doubleValue == Double(n.int64Value) else { throw Failure.proto }
        return String(n.int64Value)
    }
    if value is NSNull { return "null" }
    throw Failure.proto
}

private func document(_ data: Data) throws -> Object {
    guard let map = try JSONSerialization.jsonObject(with: data) as? Object,
          try Data(canonical(map).utf8) == data else { throw Failure.changed }
    return map
}

private func checkKeys(_ object: Object, _ names: String...) throws {
    guard Set(object.keys) == Set(names) else { throw Failure.proto }
}

private func matchingNames(_ root: String, _ relative: [String], _ anchor: Anchor) throws {
    var names: [String: Set<String>] = [root: []]
    for path in relative {
        var parent = root
        for part in try checkedParts("/" + path) {
            names[parent, default: []].insert(part)
            parent += "/" + part
        }
    }
    for (path, expected) in names {
        let actual = try children(openPath(path, anchor))
        guard actual.count == expected.count, Set(actual) == expected else { throw Failure.changed }
    }
}

private extension Broker {
    func validatePublication(_ manifestBytes: Data, _ activationBytes: Data, _ entries: [Object],
                             _ target: String, _ anchor: Anchor, _ activationPath: String, _ journalPath: String,
                             predecessors: [String]) throws {
        var manifest = try document(manifestBytes)
        try checkKeys(manifest, "schemaVersion","releaseVersion","workspaceId","epochId","releaseId","entries","counts","contentDigest","provenance")
        let workspace = try manifest.string("workspaceId"), epoch = try manifest.string("epochId"), release = try manifest.string("releaseId")
        guard try manifest.number("schemaVersion", 2...2) == 2,
              try manifest.string("releaseVersion") == "wb05-publication-v2", target == anchor.path + "/versions/" + release,
              UUID(uuidString: workspace)?.uuidString.lowercased() == workspace,
              UUID(uuidString: epoch)?.uuidString.lowercased() == epoch,
              let provenance = manifest["provenance"] as? Object else { throw Failure.changed }
        try checkKeys(provenance, "sourcePlanDigest","indexDigest","reportDigest")
        for key in provenance.keys { _ = try provenance.hash(key) }
        let paths = try entries.map { try $0.string("path") }
        guard paths.contains("案件材料索引.md"), paths.contains("safety-report.json") else { throw Failure.changed }
        let byteCount = try entries.reduce(0) { try $0 + $1.number("byteSize", 0...maxPublicationFile) }
        let contentDigest = try digest(Data(canonical(entries).utf8))
        manifest["entries"] = entries
        manifest["counts"] = ["entryCount": entries.count, "byteCount": byteCount]
        manifest["contentDigest"] = contentDigest
        guard try Data(canonical(manifest).utf8) == manifestBytes else { throw Failure.changed }

        let activation = try document(activationBytes)
        try checkKeys(activation, "schemaVersion","protocol","workspaceId","epochId","resourceKey","sequence","predecessorDigest","operationId","tokenDigest","requestDigest","object")
        let predecessor = try activation.hash("predecessorDigest"), op = try activation.string("operationId")
        let seq = try activation.number("sequence", 1...4096)
        _ = try activation.hash("tokenDigest"); _ = try activation.hash("requestDigest")
        guard try activation.number("schemaVersion", 2...2) == 2, try activation.string("protocol") == "wb05-activation-v2",
              try activation.string("workspaceId") == workspace, try activation.string("epochId") == epoch,
              try activation.string("resourceKey") == "publication", UUID(uuidString: op)?.uuidString.lowercased() == op,
              activationPath == anchor.path + "/activation-v2/successors/next-" + predecessor + ".json",
              journalPath == anchor.path + "/activation-v2/operations/" + op + ".jsonl" else { throw Failure.changed }
        let object: Object = ["kind":"publication","releaseId":release,"manifestSha256":digest(manifestBytes),"contentDigest":contentDigest,
                              "entryCount":entries.count,"byteCount":byteCount,"sourcePlanDigest":try provenance.hash("sourcePlanDigest")]
        guard let actual = activation["object"] as? Object, try canonical(actual) == canonical(object) else { throw Failure.changed }
        try verifyLeases(predecessors)
        for id in predecessors {
            guard let item = held[id] else { throw Failure.expired }
            if seq == 1, item.path == anchor.path + "/publication-format.v2.json",
               digest(Data(("WB05-GENESIS\n" + item.hash + "\npublication").utf8)) == predecessor {
                let format = try document(readPart(item.fd, 0, item.count))
                if try format.string("workspaceId") == workspace, try format.string("epochId") == epoch,
                   try format.string("rootRole") == "publication" { return }
            } else if seq > 1, item.hash == predecessor, item.path.hasPrefix(anchor.path + "/activation-v2/successors/") {
                let previous = try document(readPart(item.fd, 0, item.count))
                if try previous.string("workspaceId") == workspace, try previous.string("epochId") == epoch,
                   try previous.string("resourceKey") == "publication", try previous.number("sequence", 1...4096) == seq - 1 { return }
            }
        }
        throw Failure.changed
    }

    func publication(_ target: String, _ anchor: Anchor, _ q: Object) throws -> Object {
        guard let source = try Anchor(q, "sourceAnchor", "sourceAnchorIdentity"),
              !source.parts.starts(with: anchor.parts), !anchor.parts.starts(with: source.parts),
              try Array(checkedParts(target).dropLast()) == anchor.parts + ["versions"] else { throw Failure.denied }
        guard let files = q["files"] as? [Object], (1...maxPublicationEntries).contains(files.count),
              held.count + 2 * files.count + 3 <= leaseLimit, let predecessors = q["leases"] as? [String] else { throw Failure.limit }
        let manifest = try q.data("manifestData", limit: maxPublicationManifest), activation = try q.data("activationData", limit: 4096)
        let activationPath = try q.string("activationPath"), journalPath = try q.string("operationPath")
        var ids = [String](), sources = [Held](), relative = [String](), sourceRelative = [String](), entries = [Object]()
        var names = Set<String>(), identities = Set<String>()
        var completed = false
        defer { if !completed { for id in ids { held.removeValue(forKey: id) } } }

        for f in files {
            try checkKeys(f, "relative","path","identity","bytes","sha256")
            let name = try f.string("relative"), sourcePath = try f.string("path"), parts = try checkedParts("/" + name)
            guard !parts.isEmpty, !name.contains("\\"), name.utf8.count <= 800 else { throw Failure.invalid }
            guard name.lowercased() != "manifest.json", names.insert(name.lowercased()).inserted else { throw Failure.collision }
            let fd = try Leaf(sourcePath, source).open(), count = try f.number("bytes", 0...maxPublicationFile), hash = try f.hash("sha256")
            let st = try verifyIdentity(fd, f.string("identity"))
            guard !directory(st), identities.insert(identity(st)).inserted else { throw Failure.link }
            let key = try addHeld(fd, sourcePath, source, count, hash)
            ids.append(key); sources.append(held[key]!); relative.append(name)
            sourceRelative.append(String(sourcePath.dropFirst(source.path.count + 1)))
            entries.append(["path":name, "byteSize":count, "digest":hash])
        }
        try matchingNames(source.path, sourceRelative, source)
        try validatePublication(manifest, activation, entries, target, anchor, activationPath, journalPath, predecessors: predecessors)

        func create(_ path: String, _ data: Data) throws -> String {
            let fd = try publishBytes(Leaf(path, anchor), data)
            let id = try addHeld(fd, path, anchor, data.count, digest(data), chunkReadable: true)
            ids.append(id); return id
        }
        let journalId = try create(journalPath, Data())
        let journal = held[journalId]!
        var journalDigest = SHA256()
        func record(_ entry: Object) throws {
            var data = try JSONSerialization.data(withJSONObject: entry, options: [.withoutEscapingSlashes])
            data.append(10)
            guard journal.count + data.count <= maxPublicationOwnership else { throw Failure.limit }
            try journal.verifyIdentityAndSize()
            guard lseek(journal.fd.raw, off_t(journal.count), SEEK_SET) == journal.count else { throw Failure.io }
            try writeAll(journal.fd.raw, data); try syncFD(journal.fd)
            journal.count += data.count
            journalDigest.update(data: data)

        }
        try record(["kind":"intent","target":target,"rootIdentity":anchor.id,"activationPath":activationPath,
                    "activationSha256":digest(activation),"manifestSha256":digest(manifest)])
        var dirs = [String: FD]()
        func createDirectory(_ path: String) throws {
            let fd = try Leaf(path, anchor).mkdir()
            dirs[path] = fd
            try record(["kind":"directory","path":path,"identity":try identity(fd.status())])
        }
        func recordFile(_ path: String, _ key: String) throws {
            let file = held[key]!
            try record(["kind":"file","path":path,"identity":file.id,"bytes":file.count,"sha256":file.hash])
        }
        try createDirectory(target)
        var materials = [Object]()
        for (index, name) in relative.enumerated() {
            var parent = target
            for part in try checkedParts("/" + name).dropLast() {
                parent += "/" + part
                if dirs[parent] == nil { try createDirectory(parent) }
            }
            let input = sources[index], path = target + "/" + name
            try input.verify()
            let bytes = try readPart(input.fd, 0, input.count, limit: maxPublicationFile)
            guard digest(bytes) == input.hash else { throw Failure.changed }
            let id = try create(path, bytes)
            var material = held[id]!.result(id)
            material["relative"] = name; materials.append(material); try recordFile(path, id)
        }
        let manifestPath = target + "/manifest.json"
        let manifestId = try create(manifestPath, manifest)
        try recordFile(manifestPath, manifestId)
        for (path, fd) in dirs { try Leaf(path, anchor).matches(fd) }
        try matchingNames(target, relative + ["manifest.json"], anchor)
        try matchingNames(source.path, sourceRelative, source)
        var checkpointDigest = journalDigest
        journal.hash = checkpointDigest.finalize().map { String(format: "%02x", $0) }.joined()
        try verifyLeases(predecessors + ids)
        let activationId = try create(activationPath, activation)
        let successor = held[activationId]!
        try record(["kind":"activated","path":activationPath,"sha256":successor.hash,"identity":successor.id])
        journal.hash = journalDigest.finalize().map { String(format: "%02x", $0) }.joined()
        try journal.verify()
        let metrics = try statistics()
        completed = true
        return ["leases":ids,"materials":materials,"manifest":held[manifestId]!.result(manifestId),
                "activation":successor.result(activationId),"ownership":journal.result(journalId),"resources":metrics]
    }
}

private let frameLimit = 2 * mib
private let publicationFrameLimit = 12 * mib
private func reply(_ line: Data, _ broker: Broker) throws {
    var id: Any = NSNull()
    let response: Object
    var replyLimit = frameLimit
    do {
        guard let q = try JSONSerialization.jsonObject(with: line) as? Object else { throw Failure.proto }
        let requestId = try q.string("id")
        guard UUID(uuidString: requestId) != nil else { throw Failure.proto }
        id = requestId
        if try q.string("op") == "commit-publication-held" { replyLimit = publicationFrameLimit }
        if line.count > replyLimit { throw Failure.limit }
        response = ["id":id,"ok":true,"result":try broker.run(q)]
    } catch {
        response = ["id":id,"ok":false,"code":(error as? Failure ?? .proto).rawValue]
    }
    var data = try JSONSerialization.data(withJSONObject: response, options: [.withoutEscapingSlashes])
    if data.count >= replyLimit {
        data = try JSONSerialization.data(withJSONObject: ["id":id, "ok":false, "code":Failure.limit.rawValue])
    }
    data.append(10); try writeAll(STDOUT_FILENO, data)
}

private func serve() throws {
    // A publication holds both its sources and its copies until activation.
    // A normal interactive login may start with a 256-descriptor soft limit.
    var limits = rlimit()
    if getrlimit(RLIMIT_NOFILE, &limits) == 0 {
        let initial = limits.rlim_cur
        var proposed = min(limits.rlim_max, rlim_t(leaseLimit + 256))
        while proposed > initial {
            limits.rlim_cur = proposed
            if setrlimit(RLIMIT_NOFILE, &limits) == 0 { break }
            proposed /= 2
        }
    }
    let broker = Broker()
    var line = Data(), chunk = [UInt8](repeating: 0, count: 32 * 1024)
    while true {
        let n = chunk.withUnsafeMutableBytes { Darwin.read(STDIN_FILENO, $0.baseAddress!, $0.count) }
        if n < 0 && errno == EINTR { continue }
        guard n >= 0 else { throw Failure.io }
        if n == 0 { if !line.isEmpty { throw Failure.proto }; return }
        var start = 0
        for index in 0..<n where chunk[index] == 10 {
            guard line.count + index - start < publicationFrameLimit else { throw Failure.limit }
            line.append(contentsOf: chunk[start..<index])
            try autoreleasepool { try reply(line, broker) }
            line.removeAll(keepingCapacity: true); start = index + 1
        }
        guard line.count + n - start < publicationFrameLimit else { throw Failure.limit }
        line.append(contentsOf: chunk[start..<n])
    }
}

do { try serve() } catch { exit(2) }
