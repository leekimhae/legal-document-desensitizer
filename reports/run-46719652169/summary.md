# macOS DMG 真机验收

Mac 芯片 Apple M2 Pro (Virtual)（arm64）

macOS ProductName:		macOS<br>ProductVersion:		15.8.2<br>BuildVersion:		24H232

DMG 实测 SHA-256 51a5365dc9eb392291cb1e3fd6508f1ee3b993447b673c218a7eae2b093d9742

DMG 预期 SHA-256 51a5365dc9eb392291cb1e3fd6508f1ee3b993447b673c218a7eae2b093d9742，文件大小 518909862 字节。

构建 run 未取得，artifact macos-dmg-arm64，验收 run 46719652169。

云端 runner 无法关闭宿主机物理网卡。产品使用 sandbox-exec 的 (deny network*) 隔离 OCR 和引擎 worker；运行时观测见第 3 项。

| 测试项 | 通过／失败／受阻 | 实际现象 | 证据 |
| --- | --- | --- | --- |
| 1. DMG 摘要校验 | 通过 | 实测 SHA-256 与指定值一致，已记录芯片、架构、系统版本及文件大小。 | report.json 第 1 项（4 条） |
| 2. 挂载安装、系统评估与启动建案 | 失败 | 安装、启动及建案通过（DMG 挂载、复制至 /Applications、弹出、包清单、外层入口和中文窗口均已验证）。外层应用未做 Apple Developer ID 商业签名，Gatekeeper 拒绝（no usable signature），未取得公证通过证据。包内 Electron 严格验签失败（/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app: code has no resources but signature indicates they must be present） | report.json 第 2 项（24 条） |
| 3. 离线 OCR、敏感复核、导出与权限 | 通过 | 已核对离线 OCR 文本、真实扫描复核、发布文书中的逐项替换及 POSIX 权限。 | report.json 第 3 项（57 条） |
| 4. 图形口令弹窗与内存口令验证 | 通过 | 图形弹窗 通过（已点击取消和确定。取消未发送秘密字节，确认返回的 fd 3 帧与输入一致。）。内存采集器 通过（合成扫描案件取消返回缺钥错误。双次确认完成封印，重开同一案件后，同口令通过令牌、密文与案件绑定校验。） | report.json 第 4 项（16 条） |
| 5. 卸载保留数据、重装并重开原案 | 通过 | 已重开原案 59e5e61d-dfa1-41bf-91ad-f5c76276f717，材料 1 份；复核状态为「已有复核结果」。卸载和重装均保留了工作区目录树 SHA-256。 复核快照摘要及决定统计一致。 | report.json 第 5 项（18 条） |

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
  "expectedSha256": "51a5365dc9eb392291cb1e3fd6508f1ee3b993447b673c218a7eae2b093d9742",
  "sha256": "51a5365dc9eb392291cb1e3fd6508f1ee3b993447b673c218a7eae2b093d9742",
  "bytes": 518909862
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
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-9Y4xRT"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "Checksumming Protective Master Boot Record (MBR : 0)…\nProtective Master Boot Record (MBR :: verified   CRC32 $3736A9BF\nChecksumming GPT Header (Primary GPT Header : 1)…\n GPT Header (Primary GPT Header : 1): verified   CRC32 $92CEE163\nChecksumming GPT Partition Data (Primary GPT Table : 2)…\nGPT Partition Data (Primary GPT Tabl: verified   CRC32 $95BF220F\nChecksumming  (Apple_Free : 3)…\n                    (Apple_Free : 3): verified   CRC32 $00000000\nChecksumming disk image (Apple_HFS : 4)…\n          disk image (Apple_HFS : 4): verified   CRC32 $53FBE05C\nChecksumming  (Apple_Free : 5)…\n                    (Apple_Free : 5): verified   CRC32 $00000000\nChecksumming GPT Partition Data (Backup GPT Table : 6)…\nGPT Partition Data (Backup GPT Table: verified   CRC32 $95BF220F\nChecksumming GPT Header (Backup GPT Header : 7)…\n  GPT Header (Backup GPT Header : 7): verified   CRC32 $5AEE4874\nverified   CRC32 $88B35DED\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-9Y4xRT\n",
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
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-9Y4xRT/法律文书脱敏助手.app",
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
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-9Y4xRT"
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

包内 Electron 签名核验
{
  "command": [
    "/usr/bin/codesign",
    "--verify",
    "--deep",
    "--strict",
    "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app"
  ],
  "exit": 1,
  "signal": null,
  "stdout": "",
  "stderr": "/Applications/法律文书脱敏助手.app/Contents/Frameworks/Electron.app: code has no resources but signature indicates they must be present\n"
}

macos-manifest.json 全量重新计量
{
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22153,
  "totalBytes": 1377841474
}

窗口 GUI 会话
{
  "exit": 0,
  "signal": null
}

外层启动器的可见窗口
{
  "pid": 1873,
  "windows": [
    23
  ]
}

外层启动器退出
{
  "code": 0,
  "signal": null,
  "stderr": "2026-12-01 19:02:01.557 Electron Helper[1887:9779] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-01 19:02:01.557 Electron Helper[1887:9780] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-01 19:02:01.620 Electron Helper[1887:9779] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n"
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
  "stderr": ""
}

窗口入口已启动
{
  "electron": "44.1.1",
  "appReady": true
}

Electron 已就绪
{}

窗口已创建
{}

安装包内页面已加载
{}

安装内 Electron / window
{
  "exit": 0,
  "signal": null
}

实际窗口 DOM
{
  "title": "卷宗工作台",
  "lang": "zh-CN",
  "hasChinese": true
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
  "chunk": "window-CPei2_XI.js",
  "sha256": "cd47968221f848d580a328f1a5d29240f06f003ffb6f6da29a3cd81edec13899",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

新建合成案件
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "storageFormat": "activation-v2"
}

安装内 Electron / create
{
  "exit": 0,
  "signal": null
}

新建案件
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717"
}

安装功能与签名分项结果
{
  "installation": "通过",
  "outerSignature": "未签名",
  "electronSignature": "失败"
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
  "chunk": "window-CPei2_XI.js",
  "sha256": "cd47968221f848d580a328f1a5d29240f06f003ffb6f6da29a3cd81edec13899",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

合成扫描 PDF
{
  "pages": 1,
  "textCharacters": 0,
  "imageObjects": 1,
  "font": "STHeiti Medium.ttc",
  "sha256": "d1e0427dfe174a0ed941c94dcb8f0dbe124ef18681b15e2cc5b51b176a11caa1"
}

安全导入
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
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
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "directory": true
}

开始 mineru.initialize
{
  "materialId": "84e3ba52-5c24-4e1e-a144-d820c65d3f66"
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "prepared",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 5,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "grant-applied",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 6,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "run-sent",
  "outcome": "started",
  "code": null,
  "elapsedMs": 6,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "started",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 9,
  "pid": 1932,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": "none",
  "errno": null,
  "osError": null,
  "count": null
}

实测 worker.sb
{
  "host": "MineruHost",
  "sha256": "5159c96868adf0c50fb7384466fe7c33d27bcfbb91de65f1d296a5e74e5aad28",
  "networkDenied": true
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 108,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": 0
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 123,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": 10
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 298,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": 40
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 7937,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": 100
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "exited",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 7991,
  "pid": 1932,
  "exitCode": 0,
  "stderrBytes": 0,
  "terminalState": "result",
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "cleaned",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 7993,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "host-close",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 7993,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "final",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 7994,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

mineru.initialize / 网络隔离取证
{
  "host": "MineruHost",
  "observed": 1,
  "denyNetwork": true
}

mineru.initialize
{
  "engine": "mineru",
  "state": "ready",
  "device": "cpu",
  "modelRevision": "56e749da3e646b7ab3bd0b337bda9393fbbac8aff7faa2974ca756c183e3faf7",
  "productionReady": true
}

开始 mineru.ocr
{
  "materialId": "84e3ba52-5c24-4e1e-a144-d820c65d3f66"
}

实测 worker.sb
{
  "host": "MineruHost",
  "sha256": "adb7109318973360d6be5901ee68ca8169b2e1af6b1e931cc310751655a99642",
  "networkDenied": true
}

mineru.ocr / 网络隔离取证
{
  "host": "MineruHost",
  "observed": 1,
  "denyNetwork": true
}

mineru.ocr 路由结果
{
  "status": "succeeded",
  "attempts": [
    {
      "engine": "mineru",
      "engineVersion": "paddleocr-3.7.0",
      "durationMs": 11224,
      "status": "succeeded",
      "jobId": "3a7ba5a0-fc09-4a7d-9b96-cb840b21cc03"
    }
  ]
}

已核验的合成 OCR 文本
{
  "jobId": "3a7ba5a0-fc09-4a7d-9b96-cb840b21cc03",
  "characters": 70,
  "sha256": "684ceef5e817130dc6182d36b508a573761cf082482691267316a885830788df"
}

开始 sensitive.scan
{
  "materialId": "84e3ba52-5c24-4e1e-a144-d820c65d3f66"
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "main-scan-input",
  "outcome": "started",
  "code": null,
  "elapsedMs": 0,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "main-scan-input",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 190,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "main-grant",
  "outcome": "started",
  "code": null,
  "elapsedMs": 0,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "main-grant",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 111,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "main-bind-output",
  "outcome": "started",
  "code": null,
  "elapsedMs": 0,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "main-bind-output",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 7,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "prepared",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 5,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "grant-applied",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 13,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "run-sent",
  "outcome": "started",
  "code": null,
  "elapsedMs": 13,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "started",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 16,
  "pid": 2216,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": "none",
  "errno": null,
  "osError": null,
  "count": null
}

实测 worker.sb
{
  "host": "SidecarHost",
  "sha256": "7be4bc8506f5717c55c2fdc30acbd4e43ba1583d2e004529a34c0915c2bbe458",
  "networkDenied": true
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 128,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": 0
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 128,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": 10
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "exited",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 218,
  "pid": 2216,
  "exitCode": 0,
  "stderrBytes": 0,
  "terminalState": "result",
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "cleaned",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 222,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "host-close",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 223,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "final",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 223,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / 网络隔离取证
{
  "host": "SidecarHost",
  "observed": 1,
  "denyNetwork": true
}

sensitive.scan 已提交
{
  "scanDigest": "f5dccab81e5b9f599a9c05106473829f914cd130665c863bbb8b5ecf481849f6",
  "enabledCategories": [
    "id_card",
    "phone",
    "email",
    "name"
  ]
}

识别与分组
{
  "findings": 4,
  "hits": [
    {
      "category": "name",
      "fromOcr": true,
      "identified": true
    },
    {
      "category": "phone",
      "fromOcr": true,
      "identified": true
    },
    {
      "category": "id_card",
      "fromOcr": true,
      "identified": true
    },
    {
      "category": "email",
      "fromOcr": true,
      "identified": true
    }
  ]
}

已提交复核决定
{
  "rowCount": 4,
  "recordCount": 4,
  "undecidedCount": 0,
  "keptCount": 0,
  "settledCount": 4,
  "unplacedCount": 0,
  "unplacedSettledCount": 0,
  "revokedRecordCount": 0,
  "revisedRowCount": 0,
  "byKind": {
    "confirm": 4
  },
  "readyToPublish": true
}

区域计划
{
  "width": 2400,
  "height": 1121,
  "boxCount": 4,
  "coveredRows": 4
}

区域渲染
{
  "width": 2400,
  "height": 1121,
  "sha256": "2b3e4de81328632db6823fe5b61fb08432993b1e81db49374873cd4b015ae0b7",
  "changedPixelCount": 318596,
  "outsideChangedPixelCount": 0
}

发布计划
{
  "publishable": true,
  "blockers": [],
  "releaseId": "bcb55353-0ded-4152-9102-7f80f59d64f1"
}

发布扫描页回读
{
  "sha256": "2b3e4de81328632db6823fe5b61fb08432993b1e81db49374873cd4b015ae0b7",
  "bytes": 12160
}

本地输出 POSIX 权限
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
  },
  {
    "label": "本地发布版本目录",
    "raw": "40700 runner:staff",
    "expected": "0700",
    "matches": true
  },
  {
    "label": "导出文书",
    "raw": "100600 runner:staff",
    "expected": "0600",
    "matches": true
  },
  {
    "label": "导出扫描页",
    "raw": "100600 runner:staff",
    "expected": "0600",
    "matches": true
  }
]

导出逐项回读
{
  "path": "documents/d3b8a2f5-30fc-4722-b355-01ec07bc12f2.md",
  "sha256": "3d9ed819d810f1eff5ff10bd9b565748e2bc91671f94221fbc0b4d72f408b55c",
  "checks": [
    {
      "category": "name",
      "recognized": true,
      "detected": true,
      "originalAbsent": true,
      "replacementPresent": true
    },
    {
      "category": "phone",
      "recognized": true,
      "detected": true,
      "originalAbsent": true,
      "replacementPresent": true
    },
    {
      "category": "id_card",
      "recognized": true,
      "detected": true,
      "originalAbsent": true,
      "replacementPresent": true
    },
    {
      "category": "email",
      "recognized": true,
      "detected": true,
      "originalAbsent": true,
      "replacementPresent": true
    }
  ]
}

安装内 Electron / exercise
{
  "exit": 0,
  "signal": null
}

合成材料实测
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "materialId": "84e3ba52-5c24-4e1e-a144-d820c65d3f66",
  "findings": 4,
  "exportedDocumentSha256": "3d9ed819d810f1eff5ff10bd9b565748e2bc91671f94221fbc0b4d72f408b55c"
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
  "pid": 3518,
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
  "exit": 0,
  "signal": null,
  "pid": 3527,
  "stderr": "",
  "driver": {
    "exit": 0,
    "signal": null,
    "stdout": "AXPress 确定\n",
    "stderr": ""
  }
}

SecretPrompt.confirm.protocol
{
  "ok": true,
  "exit": 0,
  "fd3MatchesInput": true
}

图形弹窗
{
  "name": "图形弹窗",
  "status": "通过",
  "observation": "已点击取消和确定。取消未发送秘密字节，确认返回的 fd 3 帧与输入一致。"
}

安装包白盒接线
{
  "chunk": "window-CPei2_XI.js",
  "sha256": "cd47968221f848d580a328f1a5d29240f06f003ffb6f6da29a3cd81edec13899",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

vault.status.初始
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "initial": {
    "state": "missing",
    "resolutionDigest": "4036666c1fedd7b96d5ac79c4656e83170186606e10685c629dc543f318c3725"
  }
}

vault.seal.内存取消
{
  "refusal": "SENSITIVE_VAULT_KEY_UNAVAILABLE",
  "collectorCalls": 1,
  "afterCancel": {
    "state": "missing",
    "resolutionDigest": "4036666c1fedd7b96d5ac79c4656e83170186606e10685c629dc543f318c3725"
  }
}

vault.seal.内存确认
{
  "collectorCalls": 2,
  "state": "ready",
  "caseId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "recordCount": 4,
  "envelopeSha256": "b11226acf74e0f987cbc4ab56e8030d4426d6b84868694ca9b5831c26ed63ec5"
}

安装包白盒接线
{
  "chunk": "window-CPei2_XI.js",
  "sha256": "cd47968221f848d580a328f1a5d29240f06f003ffb6f6da29a3cd81edec13899",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

audit.verify.同口令重开
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "state": "ready",
  "collectorCalls": 1,
  "ok": true,
  "claims": {
    "tokens": true,
    "envelope": true,
    "binding": true
  },
  "issues": []
}

内存采集器
{
  "name": "内存采集器",
  "status": "通过",
  "observation": "合成扫描案件取消返回缺钥错误。双次确认完成封印，重开同一案件后，同口令通过令牌、密文与案件绑定校验。"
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
  "chunk": "window-CPei2_XI.js",
  "sha256": "cd47968221f848d580a328f1a5d29240f06f003ffb6f6da29a3cd81edec13899",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

卸载前原案
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "84e3ba52-5c24-4e1e-a144-d820c65d3f66",
      "sha256": "d1e0427dfe174a0ed941c94dcb8f0dbe124ef18681b15e2cc5b51b176a11caa1"
    }
  ],
  "review": {
    "state": "已有复核结果",
    "sha256": "f42de83ffcdcf699ebe08f5a21e8f2a1f0f0bff317b98b147a0d6087ab7662b1",
    "hits": 4,
    "decisions": {
      "rowCount": 4,
      "recordCount": 4,
      "undecidedCount": 0,
      "keptCount": 0,
      "settledCount": 4,
      "unplacedCount": 0,
      "unplacedSettledCount": 0,
      "revokedRecordCount": 0,
      "revisedRowCount": 0,
      "byKind": {
        "confirm": 4
      },
      "readyToPublish": true
    }
  }
}

卸载前安装目录下的运行进程
{
  "pids": []
}

卸载前工作区树
{
  "sha256": "a0507e92d32db0aebf3bee1a78a22fe1368188ff001b98a8aa822feb3d7c1ad7",
  "files": 57,
  "directories": 88
}

仅删除应用后
{
  "appAbsent": true,
  "workspaces": {
    "sha256": "a0507e92d32db0aebf3bee1a78a22fe1368188ff001b98a8aa822feb3d7c1ad7",
    "files": 57,
    "directories": 88
  }
}

重装前再次读取同一 DMG
{
  "sha256": "51a5365dc9eb392291cb1e3fd6508f1ee3b993447b673c218a7eae2b093d9742"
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
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-uF93OD"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "expected   CRC32 $88B35DED\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-uF93OD\n",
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
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-uF93OD/法律文书脱敏助手.app",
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
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-usCsit/volume-uF93OD"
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
  "fileCount": 22153,
  "totalBytes": 1377841474
}

重装后、重开前工作区树
{
  "sha256": "a0507e92d32db0aebf3bee1a78a22fe1368188ff001b98a8aa822feb3d7c1ad7",
  "files": 57,
  "directories": 88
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
  "chunk": "window-CPei2_XI.js",
  "sha256": "cd47968221f848d580a328f1a5d29240f06f003ffb6f6da29a3cd81edec13899",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

从重装应用重开后的原案
{
  "workspaceId": "59e5e61d-dfa1-41bf-91ad-f5c76276f717",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "84e3ba52-5c24-4e1e-a144-d820c65d3f66",
      "sha256": "d1e0427dfe174a0ed941c94dcb8f0dbe124ef18681b15e2cc5b51b176a11caa1"
    }
  ],
  "review": {
    "state": "已有复核结果",
    "sha256": "f42de83ffcdcf699ebe08f5a21e8f2a1f0f0bff317b98b147a0d6087ab7662b1",
    "hits": 4,
    "decisions": {
      "rowCount": 4,
      "recordCount": 4,
      "undecidedCount": 0,
      "keptCount": 0,
      "settledCount": 4,
      "unplacedCount": 0,
      "unplacedSettledCount": 0,
      "revokedRecordCount": 0,
      "revisedRowCount": 0,
      "byKind": {
        "confirm": 4
      },
      "readyToPublish": true
    }
  }
}

</pre>

</details>
