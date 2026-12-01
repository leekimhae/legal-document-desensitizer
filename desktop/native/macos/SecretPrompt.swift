import AppKit
import Darwin

private func writeAll(_ fd: Int32, _ buffer: UnsafeRawBufferPointer) -> Bool {
    guard let start = buffer.baseAddress else { return false }
    var offset = 0
    while offset < buffer.count {
        let count = Darwin.write(fd, start.advanced(by: offset), buffer.count - offset)
        if count < 0 && errno == EINTR { continue }
        guard count > 0 else { return false }
        offset += count
    }
    return true
}

@MainActor private func collect() -> Int32 {
    let secretFD: Int32 = 3
    var channel = stat()
    guard fstat(secretFD, &channel) == 0,
          [mode_t(S_IFIFO), mode_t(S_IFSOCK)].contains(channel.st_mode & mode_t(S_IFMT)) else { return 2 }
    defer { close(secretFD) }
    let purposes = [
        "migration-source": "请输入原工作区口令，以读取原映射。",
        "migration-target": "请为新副本设置口令，并妥善保管。",
        "migration-confirm": "请再次输入新副本口令。"
    ]
    let arguments = CommandLine.arguments.dropFirst()
    guard arguments.count <= 1, arguments.first.map({ purposes[$0] != nil }) ?? true else { return 2 }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.finishLaunching()
    let alert = NSAlert()
    alert.messageText = "法律文书脱敏助手 · 案件口令"
    alert.window.title = alert.messageText
    alert.informativeText = arguments.first.flatMap { purposes[$0] } ?? "请输入本案件的封印口令。"
    alert.addButton(withTitle: "确定")
    alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
    let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 26))
    alert.accessoryView = field
    alert.window.initialFirstResponder = field
    app.activate(ignoringOtherApps: true)
    while true {
        guard alert.runModal() == .alertFirstButtonReturn else {
            field.currentEditor()?.string = ""
            field.stringValue = ""
            print(#"{"ok":false,"code":"CANCELLED"}"#)
            return 3
        }
        let length = field.stringValue.utf8.count
        guard (1...4096).contains(length) else {
            field.currentEditor()?.string = ""
            field.stringValue = ""
            alert.informativeText = "请输入 1 至 4096 个 UTF-8 字节的口令。"
            continue
        }
        var bytes = Array(field.stringValue.utf8)
        field.currentEditor()?.string = ""
        field.stringValue = ""
        var header = UInt32(length).bigEndian
        let delivered = withUnsafeBytes(of: &header) { writeAll(secretFD, $0) }
            && bytes.withUnsafeBytes { writeAll(secretFD, $0) }
        bytes.withUnsafeMutableBytes { raw in
            if let base = raw.baseAddress { _ = memset_s(base, raw.count, 0, raw.count) }
        }
        guard delivered else { return 2 }
        print(#"{"ok":true,"bytes":\#(length)}"#)
        return 0
    }
}

signal(SIGPIPE, SIG_IGN)
exit(MainActor.assumeIsolated { collect() })
