# macOS DMG 真机验收

Mac 芯片 Apple M2 Pro (Virtual)（arm64）

macOS ProductName:		macOS<br>ProductVersion:		15.8.2<br>BuildVersion:		24H232

DMG 实测 SHA-256 7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb

DMG 预期 SHA-256 7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb，文件大小 519257913 字节。

构建 run 46690945822，artifact 15511581448，验收 run 46702870321。

云端 runner 无法关闭宿主机物理网卡。产品使用 sandbox-exec 的 (deny network*) 隔离 OCR 和引擎 worker；运行时观测见第 3 项。

| 测试项 | 通过／失败／受阻 | 实际现象 | 证据 |
| --- | --- | --- | --- |
| 1. DMG 摘要校验 | 通过 | 实测 SHA-256 与指定值一致，已记录芯片、架构、系统版本及文件大小。 | report.json 第 1 项（4 条） |
| 2. 挂载安装、系统评估与启动建案 | 失败 | Gatekeeper /usr/sbin/spctl 执行失败 /Applications/法律文书脱敏助手.app: rejected<br>source=no usable signature；签名信息 /usr/bin/codesign 执行失败 /Applications/法律文书脱敏助手.app: code object is not signed at all；外层入口 无法读取 WindowServer 窗口 execution error: Error: TypeError: ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter is not a function. (In 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=&gt;w.kCGWindowOwnerPID===2996 &amp;&amp; w.kCGWindowLayer===0)', 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter' is undefined) (-2700)<br>；中文页面 ETIMEDOUT window (60000ms) | report.json 第 2 项（21 条） |
| 3. 离线 OCR、敏感复核、导出与权限 | 失败 | TRANSPORT_ERROR mineru.initialize / TRANSPORT_ERROR | report.json 第 3 项（12 条） |
| 4. 图形口令弹窗与内存口令验证 | 失败 | 图形弹窗 失败（execution error: Error: TypeError: $.CGPreflightPostEventAccess is not a function. (In '$.CGPreflightPostEventAccess()', '$.CGPreflightPostEventAccess' is undefined) (-2700)<br>）。内存采集器 受阻（独立合成文本案准备 / scan.run / INTERNAL_ERROR / scan.run / INTERNAL_ERROR） | report.json 第 4 项（15 条） |
| 5. 卸载保留数据、重装并重开原案 | 受阻 | 已重开原案 ca335d93-b7c3-4b3d-85e4-c60765faeb21，材料 1 份；复核状态为「无扫描收据」。卸载和重装均保留了工作区目录树 SHA-256。 未产生可供卸载前后比对的材料或复核结果。 | report.json 第 5 项（18 条） |

### 1. DMG 摘要校验

<details><summary>查看测量记录与系统输出</summary>

<pre>
chip
{
  "command": [
    "/usr/sbin/sysctl",
    "-n",
    "machdep.cpu.brand_string"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "Apple M2 Pro (Virtual)\n",
  "stderr": ""
}

architecture
{
  "command": [
    "/usr/bin/uname",
    "-m"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "arm64\n",
  "stderr": ""
}

macOS
{
  "command": [
    "/usr/bin/sw_vers"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "ProductName:\t\tmacOS\nProductVersion:\t\t15.8.2\nBuildVersion:\t\t24H232\n",
  "stderr": ""
}

DMG 字节计量
{
  "expectedSha256": "7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb",
  "sha256": "7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb",
  "bytes": 519257913
}

</pre>

</details>

### 2. 挂载安装、系统评估与启动建案

<details><summary>查看测量记录与系统输出</summary>

<pre>
hdiutil
{
  "command": [
    "/usr/bin/hdiutil",
    "attach",
    "-nobrowse",
    "-readonly",
    "/Users/runner/work/_temp/dmg-artifact/法律文书脱敏助手-0.1.0-macOS-arm64.dmg",
    "-mountpoint",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-gw8vGJ"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "Checksumming Protective Master Boot Record (MBR : 0)…\nProtective Master Boot Record (MBR :: verified   CRC32 $1FA51642\nChecksumming GPT Header (Primary GPT Header : 1)…\n GPT Header (Primary GPT Header : 1): verified   CRC32 $8A467075\nChecksumming GPT Partition Data (Primary GPT Table : 2)…\nGPT Partition Data (Primary GPT Tabl: verified   CRC32 $5DFDCDD6\nChecksumming  (Apple_Free : 3)…\n                    (Apple_Free : 3): verified   CRC32 $00000000\nChecksumming disk image (Apple_HFS : 4)…\n          disk image (Apple_HFS : 4): verified   CRC32 $2961813D\nChecksumming  (Apple_Free : 5)…\n                    (Apple_Free : 5): verified   CRC32 $00000000\nChecksumming GPT Partition Data (Backup GPT Table : 6)…\nGPT Partition Data (Backup GPT Table: verified   CRC32 $5DFDCDD6\nChecksumming GPT Header (Backup GPT Header : 7)…\n  GPT Header (Backup GPT Header : 7): verified   CRC32 $18B15F44\nverified   CRC32 $F7DFED22\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-gw8vGJ\n",
  "stderr": ""
}

卷内结构
{
  "app": "法律文书脱敏助手.app",
  "applicationsLink": "/Applications"
}

ditto
{
  "command": [
    "/usr/bin/ditto",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-gw8vGJ/法律文书脱敏助手.app",
    "/Applications/法律文书脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

hdiutil detach
{
  "command": [
    "/usr/bin/hdiutil",
    "detach",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-gw8vGJ"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "\"disk5\" ejected.\n",
  "stderr": ""
}

spctl
{
  "command": [
    "/usr/sbin/spctl",
    "--assess",
    "--verbose=4",
    "--type",
    "execute",
    "/Applications/法律文书脱敏助手.app"
  ],
  "exit": 3,
  "signal": null,
  "stdout": "",
  "stderr": "/Applications/法律文书脱敏助手.app: rejected\nsource=no usable signature\n"
}

Gatekeeper
{
  "error": "/usr/sbin/spctl 执行失败 /Applications/法律文书脱敏助手.app: rejected\nsource=no usable signature"
}

codesign
{
  "command": [
    "/usr/bin/codesign",
    "-dvv",
    "/Applications/法律文书脱敏助手.app"
  ],
  "exit": 1,
  "signal": null,
  "stdout": "",
  "stderr": "/Applications/法律文书脱敏助手.app: code object is not signed at all\n"
}

签名信息
{
  "error": "/usr/bin/codesign 执行失败 /Applications/法律文书脱敏助手.app: code object is not signed at all"
}

macos-manifest.json 全量重新计量
{
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22152,
  "totalBytes": 1377819005
}

CGWindowList
{
  "command": [
    "/usr/bin/osascript",
    "-l",
    "JavaScript",
    "-e",
    "ObjC.import('CoreGraphics'); JSON.stringify(ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=&gt;w.kCGWindowOwnerPID===2996 &amp;&amp; w.kCGWindowLayer===0).map(w=&gt;({id:w.kCGWindowNumber,title:w.kCGWindowName&#124;&#124;null})))"
  ],
  "exit": 1,
  "signal": null,
  "stdout": "",
  "stderr": "execution error: Error: TypeError: ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter is not a function. (In 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=&gt;w.kCGWindowOwnerPID===2996 &amp;&amp; w.kCGWindowLayer===0)', 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter' is undefined) (-2700)\n"
}

外层启动器退出
{
  "code": null,
  "signal": "SIGTERM",
  "stderr": ""
}

外层入口
{
  "error": "无法读取 WindowServer 窗口 execution error: Error: TypeError: ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter is not a function. (In 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=&gt;w.kCGWindowOwnerPID===2996 &amp;&amp; w.kCGWindowLayer===0)', 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter' is undefined) (-2700)\n"
}

Electron
{
  "command": [
    "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
    "/Applications/法律文书脱敏助手.app/Contents/Resources/app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "{\"event\":\"t01.1-ready\",\"mode\":\"production\"}\n",
  "stderr": "2026-12-01 17:26:10.981 Electron Helper[3101:14632] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-01 17:26:10.981 Electron Helper[3101:14633] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-01 17:26:10.986 Electron Helper[3101:14632] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n"
}

安装内 Electron / window
{
  "exit": null,
  "signal": "SIGKILL",
  "error": "ETIMEDOUT window (60000ms)",
  "stderr": ""
}

中文页面
{
  "error": "ETIMEDOUT window (60000ms)"
}

后台验收入口
{
  "executable": "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-n2_fKjCq.js",
  "sha256": "21138c8af158ad3a395a6a5d4db8377ad343f37e819996441d57b9b1e8ccc73e",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

新建合成案件
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "storageFormat": "activation-v2"
}

安装内 Electron / create
{
  "exit": 0,
  "signal": null
}

新建案件
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21"
}

失败
{
  "error": "Gatekeeper /usr/sbin/spctl 执行失败 /Applications/法律文书脱敏助手.app: rejected\nsource=no usable signature；签名信息 /usr/bin/codesign 执行失败 /Applications/法律文书脱敏助手.app: code object is not signed at all；外层入口 无法读取 WindowServer 窗口 execution error: Error: TypeError: ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter is not a function. (In 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=&gt;w.kCGWindowOwnerPID===2996 &amp;&amp; w.kCGWindowLayer===0)', 'ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter' is undefined) (-2700)\n；中文页面 ETIMEDOUT window (60000ms)"
}

</pre>

</details>

### 3. 离线 OCR、敏感复核、导出与权限

<details><summary>查看测量记录与系统输出</summary>

<pre>
后台验收入口
{
  "executable": "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-n2_fKjCq.js",
  "sha256": "21138c8af158ad3a395a6a5d4db8377ad343f37e819996441d57b9b1e8ccc73e",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

合成扫描 PDF
{
  "pages": 1,
  "textCharacters": 0,
  "imageObjects": 1,
  "font": "STHeiti Medium.ttc",
  "sha256": "692fdf2d4c342e6a2b0755395484ff74921adbce862a727dd83656420234fc9d"
}

安全导入
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "count": 1,
  "rejected": []
}

私有案件 POSIX 权限
[
  {
    "label": "案件目录",
    "raw": "40700 runner:staff",
    "expected": "0700",
    "matches": true
  },
  {
    "label": "案件配置",
    "raw": "100600 runner:staff",
    "expected": "0600",
    "matches": true
  }
]

PathBroker
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "directory": true
}

开始 mineru.initialize
{
  "materialId": "ed223c17-3992-4220-a6d2-acce0ff32a64"
}

实测 worker.sb
{
  "host": "MineruHost",
  "sha256": "f9ecb070fabed64f47718aa89c78f60604c821125b2e2eecea40e6381f98902a",
  "networkDenied": true
}

mineru.initialize / 网络隔离取证
{
  "host": "MineruHost",
  "observed": 1,
  "denyNetwork": true
}

mineru.initialize / 阶段失败
[
  {
    "code": "TRANSPORT_ERROR",
    "message": "通信连接不可用。"
  }
]

安装内 Electron / exercise
{
  "exit": 1,
  "signal": null,
  "stderr": ""
}

失败
{
  "error": "TRANSPORT_ERROR mineru.initialize / TRANSPORT_ERROR"
}

</pre>

</details>

### 4. 图形口令弹窗与内存口令验证

<details><summary>查看测量记录与系统输出</summary>

<pre>
后台验收入口
{
  "executable": "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

SecretPrompt.Mach-O
{
  "format": {
    "exit": 0,
    "signal": null,
    "stdout": "Mach-O 64-bit executable arm64\n",
    "stderr": ""
  },
  "arm64": {
    "exit": 0,
    "signal": null,
    "stdout": "",
    "stderr": ""
  }
}

SecretPrompt.GUI会话
{
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

SecretPrompt.cancel
{
  "exit": 3,
  "signal": null,
  "pid": 4733,
  "stderr": "",
  "driver": {
    "exit": 0,
    "signal": null,
    "stdout": "AXPress 取消\n",
    "stderr": ""
  }
}

SecretPrompt.cancel.protocol
{
  "ok": false,
  "exit": 3,
  "code": "CANCELLED",
  "fd3Empty": true
}

SecretPrompt.confirm
{
  "exit": null,
  "signal": "SIGKILL",
  "pid": 4741,
  "stderr": "",
  "driver": {
    "exit": 1,
    "signal": null,
    "stdout": "",
    "stderr": "execution error: Error: TypeError: $.CGPreflightPostEventAccess is not a function. (In '$.CGPreflightPostEventAccess()', '$.CGPreflightPostEventAccess' is undefined) (-2700)\n"
  }
}

图形弹窗
{
  "name": "图形弹窗",
  "status": "失败",
  "observation": "execution error: Error: TypeError: $.CGPreflightPostEventAccess is not a function. (In '$.CGPreflightPostEventAccess()', '$.CGPreflightPostEventAccess' is undefined) (-2700)\n"
}

安装包白盒接线
{
  "chunk": "window-n2_fKjCq.js",
  "sha256": "21138c8af158ad3a395a6a5d4db8377ad343f37e819996441d57b9b1e8ccc73e",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

vault.status.初始
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "initial": {
    "state": "missing",
    "resolutionDigest": null
  }
}

独立合成文本案准备
{
  "originalWorkspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "workspaceId": "ccbe83fa-d514-44c2-a97a-133f71b2943d",
  "reason": "扫描案件没有可封印的复核实体"
}

安装包白盒接线
{
  "chunk": "window-n2_fKjCq.js",
  "sha256": "21138c8af158ad3a395a6a5d4db8377ad343f37e819996441d57b9b1e8ccc73e",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

独立合成文本案导入
{
  "workspaceId": "ccbe83fa-d514-44c2-a97a-133f71b2943d",
  "accepted": 1,
  "rejected": [],
  "materialId": "865fb7be-c8d6-4bf0-a352-622ecf0c52b2"
}

独立合成文本案准备.错误
{
  "code": "INTERNAL_ERROR",
  "message": "scan.run / INTERNAL_ERROR"
}

内存采集器
{
  "name": "内存采集器",
  "status": "受阻",
  "code": "INTERNAL_ERROR",
  "stage": "独立合成文本案准备 / scan.run",
  "observation": "独立合成文本案准备 / scan.run / INTERNAL_ERROR / scan.run / INTERNAL_ERROR"
}

安装内 Electron / vault
{
  "exit": 0,
  "signal": null
}

</pre>

</details>

### 5. 卸载保留数据、重装并重开原案

<details><summary>查看测量记录与系统输出</summary>

<pre>
后台验收入口
{
  "executable": "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-n2_fKjCq.js",
  "sha256": "21138c8af158ad3a395a6a5d4db8377ad343f37e819996441d57b9b1e8ccc73e",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

卸载前原案
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "ed223c17-3992-4220-a6d2-acce0ff32a64",
      "sha256": "692fdf2d4c342e6a2b0755395484ff74921adbce862a727dd83656420234fc9d"
    }
  ],
  "review": {
    "state": "无扫描收据",
    "stale": true
  }
}

卸载前安装目录下的运行进程
{
  "pids": []
}

卸载前工作区树
{
  "sha256": "d9fb81be75ece4f6b2cc3469ce8384970965b13d3afa8bb4565b10a8a6a060b6",
  "files": 27,
  "directories": 66
}

仅删除应用后
{
  "appAbsent": true,
  "workspaces": {
    "sha256": "d9fb81be75ece4f6b2cc3469ce8384970965b13d3afa8bb4565b10a8a6a060b6",
    "files": 27,
    "directories": 66
  }
}

重装前再次读取同一 DMG
{
  "sha256": "7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb"
}

hdiutil
{
  "command": [
    "/usr/bin/hdiutil",
    "attach",
    "-nobrowse",
    "-readonly",
    "/Users/runner/work/_temp/dmg-artifact/法律文书脱敏助手-0.1.0-macOS-arm64.dmg",
    "-mountpoint",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-aEWfro"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "expected   CRC32 $F7DFED22\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-aEWfro\n",
  "stderr": ""
}

卷内结构
{
  "app": "法律文书脱敏助手.app",
  "applicationsLink": "/Applications"
}

ditto
{
  "command": [
    "/usr/bin/ditto",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-aEWfro/法律文书脱敏助手.app",
    "/Applications/法律文书脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

hdiutil detach
{
  "command": [
    "/usr/bin/hdiutil",
    "detach",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-Wb9DBp/volume-aEWfro"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "\"disk5\" ejected.\n",
  "stderr": ""
}

macos-manifest.json 全量重新计量
{
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22152,
  "totalBytes": 1377819005
}

重装后、重开前工作区树
{
  "sha256": "d9fb81be75ece4f6b2cc3469ce8384970965b13d3afa8bb4565b10a8a6a060b6",
  "files": 27,
  "directories": 66
}

后台验收入口
{
  "executable": "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-n2_fKjCq.js",
  "sha256": "21138c8af158ad3a395a6a5d4db8377ad343f37e819996441d57b9b1e8ccc73e",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

从重装应用重开后的原案
{
  "workspaceId": "ca335d93-b7c3-4b3d-85e4-c60765faeb21",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "ed223c17-3992-4220-a6d2-acce0ff32a64",
      "sha256": "692fdf2d4c342e6a2b0755395484ff74921adbce862a727dd83656420234fc9d"
    }
  ],
  "review": {
    "state": "无扫描收据",
    "stale": true
  }
}

</pre>

</details>
