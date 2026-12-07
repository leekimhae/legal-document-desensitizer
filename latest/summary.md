# macOS DMG 真机验收

Mac 芯片 Apple M1 (Virtual)（arm64）

macOS ProductName:		macOS<br>ProductVersion:		15.8.2<br>BuildVersion:		24H232

DMG 实测 SHA-256 f8f73783e48415fcb0db4b39f9b5a4d63b9f94d0117f5390cbc8afecca6e8676

DMG 预期 SHA-256 f8f73783e48415fcb0db4b39f9b5a4d63b9f94d0117f5390cbc8afecca6e8676，文件大小 521908569 字节。

构建 run 47805224015，artifact 16053822583，验收 run 47805224015。

签名验收模式 adhoc。

云端 runner 无法关闭宿主机物理网卡。产品使用 sandbox-exec 的 (deny network*) 隔离 OCR 和引擎 worker；运行时观测见第 3 项。

| 测试项 | 通过／失败／受阻 | 实际现象 | 证据 |
| --- | --- | --- | --- |
| 1. DMG 摘要校验 | 通过 | 实测 SHA-256 与指定值一致，已记录芯片、架构、系统版本及文件大小。 | report.json 第 1 项（4 条） |
| 2. 挂载安装、系统评估与启动建案 | 通过 | 安装、启动及建案通过（DMG 挂载、复制、弹出、清单、外层入口及中文窗口均已验证）。外层应用严格验签 通过。外层应用 ad-hoc 签名类型 通过。包内 Electron严格验签 通过。包内 Electron ad-hoc 签名类型 通过。应用 Gatekeeper 拒绝（/Applications/材料脱敏助手.app: rejected）。ad-hoc 内测签名通过，未做 Apple Developer ID 商业签名/公证（正式对外发布待配置证书） | report.json 第 2 项（31 条） |
| 3. 离线 OCR、敏感复核、导出与权限 | 通过 | 已核对离线 OCR 文本、真实扫描复核、发布文书中的逐项替换及 POSIX 权限。 | report.json 第 3 项（57 条） |
| 4. 图形口令弹窗与内存口令验证 | 通过 | 图形弹窗 通过（已点击取消和确定。取消未发送秘密字节，确认返回的 fd 3 帧与输入一致。）。内存采集器 通过（合成扫描案件取消返回缺钥错误。双次确认完成封印，重开同一案件后，同口令通过令牌、密文与案件绑定校验。） | report.json 第 4 项（16 条） |
| 5. 卸载保留数据、重装并重开原案 | 通过 | 已重开原案 106cbfb1-6b73-4f29-bc78-d4aa4d144236，材料 1 份；复核状态为「已有复核结果」。卸载和重装均保留了工作区目录树 SHA-256。 复核快照摘要及决定统计一致。 | report.json 第 5 项（21 条） |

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
  "stdout": "Apple M1 (Virtual)\n",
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
  "expectedSha256": "f8f73783e48415fcb0db4b39f9b5a4d63b9f94d0117f5390cbc8afecca6e8676",
  "sha256": "f8f73783e48415fcb0db4b39f9b5a4d63b9f94d0117f5390cbc8afecca6e8676",
  "bytes": 521908569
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
    "/Users/runner/work/_temp/dmg-artifact/材料脱敏助手-0.1.0-macOS-arm64.dmg",
    "-mountpoint",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-gTnlqb"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "Checksumming Protective Master Boot Record (MBR : 0)…\nProtective Master Boot Record (MBR :: verified   CRC32 $0040F0FE\nChecksumming GPT Header (Primary GPT Header : 1)…\n GPT Header (Primary GPT Header : 1): verified   CRC32 $9609BE6B\nChecksumming GPT Partition Data (Primary GPT Table : 2)…\nGPT Partition Data (Primary GPT Tabl: verified   CRC32 $115A8057\nChecksumming  (Apple_Free : 3)…\n                    (Apple_Free : 3): verified   CRC32 $00000000\nChecksumming disk image (Apple_HFS : 4)…\n          disk image (Apple_HFS : 4): verified   CRC32 $B1005005\nChecksumming  (Apple_Free : 5)…\n                    (Apple_Free : 5): verified   CRC32 $00000000\nChecksumming GPT Partition Data (Backup GPT Table : 6)…\nGPT Partition Data (Backup GPT Table: verified   CRC32 $115A8057\nChecksumming GPT Header (Backup GPT Header : 7)…\n  GPT Header (Backup GPT Header : 7): verified   CRC32 $D9CEAF63\nverified   CRC32 $1460DA90\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-gTnlqb\n",
  "stderr": ""
}

卷内结构
{
  "app": "材料脱敏助手.app",
  "applicationsLink": "/Applications"
}

挂载后 macos-manifest.json 重新计量
{
  "appBundle": "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-gTnlqb/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22156,
  "totalBytes": 1387787637
}

ditto
{
  "command": [
    "/usr/bin/ditto",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-gTnlqb/材料脱敏助手.app",
    "/Applications/材料脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

复制至 /Applications 后 macos-manifest.json 重新计量
{
  "appBundle": "/Applications/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22156,
  "totalBytes": 1387787637
}

hdiutil detach
{
  "command": [
    "/usr/bin/hdiutil",
    "detach",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-gTnlqb"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "\"disk5\" ejected.\n",
  "stderr": ""
}

窗口 GUI 会话
{
  "exit": 0,
  "signal": null
}

外层启动器的可见窗口
{
  "pid": 2546,
  "windows": [
    23
  ]
}

外层启动器退出
{
  "code": 0,
  "signal": null,
  "stderr": "2026-12-07 11:20:49.248 Electron Helper[2559:11655] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-07 11:20:49.260 Electron Helper[2559:11654] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-07 11:20:49.268 Electron Helper[2559:11654] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n"
}

外层入口
{
  "status": "通过"
}

Electron
{
  "command": [
    "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
    "/Applications/材料脱敏助手.app/Contents/Resources/app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "{\"event\":\"t01.1-ready\",\"mode\":\"production\"}\n",
  "stderr": ""
}

生产窗口就绪
{
  "status": "通过"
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
  "title": "材料脱敏助手",
  "lang": "zh-CN",
  "hasChinese": true
}

中文页面
{
  "status": "通过"
}

后台验收入口
{
  "executable": "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-BYvXb9bA.js",
  "sha256": "44ede8bc44d37f93b8bd89f390b8db5236cc2404edd9ee23a7fc815f0546b923",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

新建合成案件
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "storageFormat": "activation-v2"
}

安装内 Electron / create
{
  "exit": 0,
  "signal": null
}

新建案件
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236"
}

创建合成案件
{
  "status": "通过"
}

外层应用严格验签
{
  "command": [
    "/usr/bin/codesign",
    "--verify",
    "--deep",
    "--strict",
    "/Applications/材料脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

外层应用 ad-hoc 签名类型
{
  "command": [
    "/usr/bin/codesign",
    "--display",
    "--verbose=4",
    "/Applications/材料脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": "Executable=/Applications/材料脱敏助手.app/Contents/MacOS/材料脱敏助手\nIdentifier=com.caseredactor.legal-desensitizer\nFormat=app bundle with Mach-O thin (arm64)\nCodeDirectory v=20400 size=508 flags=0x2(adhoc) hashes=9+3 location=embedded\nVersionPlatform=1\nVersionMin=851968\nVersionSDK=984320\nHash type=sha256 size=32\nCandidateCDHash sha256=ca4e3976e4a2d608f201fa078f92f7f701c2693a\nCandidateCDHashFull sha256=ca4e3976e4a2d608f201fa078f92f7f701c2693a649c984df273bf86941611c8\nHash choices=sha256\nCMSDigest=ca4e3976e4a2d608f201fa078f92f7f701c2693a649c984df273bf86941611c8\nCMSDigestType=2\nExecutable Segment base=0\nExecutable Segment limit=16384\nExecutable Segment flags=0x1\nPage size=4096\nCDHash=ca4e3976e4a2d608f201fa078f92f7f701c2693a\nSignature=adhoc\nInfo.plist entries=15\nTeamIdentifier=not set\nSealed Resources version=2 rules=13 files=21878\nInternal requirements count=0 size=12\n"
}

包内 Electron严格验签
{
  "command": [
    "/usr/bin/codesign",
    "--verify",
    "--deep",
    "--strict",
    "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

包内 Electron ad-hoc 签名类型
{
  "command": [
    "/usr/bin/codesign",
    "--display",
    "--verbose=4",
    "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": "Executable=/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron\nIdentifier=com.github.Electron\nFormat=app bundle with Mach-O thin (arm64)\nCodeDirectory v=20400 size=492 flags=0x2(adhoc) hashes=9+3 location=embedded\nVersionPlatform=1\nVersionMin=851968\nVersionSDK=1705216\nHash type=sha256 size=32\nCandidateCDHash sha256=6b6d40a87bdb6df8953a2110c8e290f1d44a2547\nCandidateCDHashFull sha256=6b6d40a87bdb6df8953a2110c8e290f1d44a2547b4fd3f81b831e015a36edda0\nHash choices=sha256\nCMSDigest=6b6d40a87bdb6df8953a2110c8e290f1d44a2547b4fd3f81b831e015a36edda0\nCMSDigestType=2\nExecutable Segment base=0\nExecutable Segment limit=16384\nExecutable Segment flags=0x1\nPage size=4096\nCDHash=6b6d40a87bdb6df8953a2110c8e290f1d44a2547\nSignature=adhoc\nInfo.plist entries=31\nTeamIdentifier=not set\nSealed Resources version=2 rules=13 files=10\nInternal requirements count=0 size=12\n"
}

应用 Gatekeeper
{
  "command": [
    "/usr/sbin/spctl",
    "--assess",
    "--verbose=4",
    "--type",
    "execute",
    "/Applications/材料脱敏助手.app"
  ],
  "exit": 3,
  "signal": null,
  "stdout": "",
  "stderr": "/Applications/材料脱敏助手.app: rejected\n"
}

安装功能与签名分项结果
{
  "installation": "通过",
  "outerSignature": "通过",
  "outerIdentity": "通过",
  "electronSignature": "通过",
  "electronIdentity": "通过",
  "appGatekeeper": "拒绝"
}

</pre>

</details>

### 3. 离线 OCR、敏感复核、导出与权限

<details><summary>查看测量记录与系统输出</summary>

<pre>
后台验收入口
{
  "executable": "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-BYvXb9bA.js",
  "sha256": "44ede8bc44d37f93b8bd89f390b8db5236cc2404edd9ee23a7fc815f0546b923",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

合成扫描 PDF
{
  "pages": 1,
  "textCharacters": 0,
  "imageObjects": 1,
  "font": "STHeiti Medium.ttc",
  "sha256": "104b41ba61563a8db5111852d96aa726d6a61eb784caf919dd327ad19075d2de"
}

安全导入
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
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
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "directory": true
}

开始 mineru.initialize
{
  "materialId": "52f79f1d-0cd6-40c7-a6cb-61ffac0c9453"
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "prepared",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 10,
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
  "elapsedMs": 12,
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
  "elapsedMs": 12,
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
  "elapsedMs": 19,
  "pid": 3482,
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
  "sha256": "d83bd47c7efc6ea0f5269d76824bc5e61bb9f632b9d31f40676458c9338bb58a",
  "networkDenied": true
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 134,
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
  "elapsedMs": 155,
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
  "elapsedMs": 469,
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
  "elapsedMs": 14597,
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
  "elapsedMs": 14697,
  "pid": 3482,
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
  "elapsedMs": 14700,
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
  "elapsedMs": 14701,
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
  "elapsedMs": 14701,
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
  "materialId": "52f79f1d-0cd6-40c7-a6cb-61ffac0c9453"
}

实测 worker.sb
{
  "host": "MineruHost",
  "sha256": "e6b07f5368b49041b321853149955c320eeaf5ec6bb0c4d2fee97e4f59d60c49",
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
      "durationMs": 21214,
      "status": "succeeded",
      "jobId": "31343e7d-865f-4fa2-815d-55e318676469"
    }
  ]
}

已核验的合成 OCR 文本
{
  "jobId": "31343e7d-865f-4fa2-815d-55e318676469",
  "characters": 70,
  "sha256": "684ceef5e817130dc6182d36b508a573761cf082482691267316a885830788df"
}

开始 sensitive.scan
{
  "materialId": "52f79f1d-0cd6-40c7-a6cb-61ffac0c9453"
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
  "elapsedMs": 226,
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
  "elapsedMs": 181,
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
  "elapsedMs": 10,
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
  "elapsedMs": 10,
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
  "elapsedMs": 25,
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
  "elapsedMs": 26,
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
  "elapsedMs": 30,
  "pid": 4295,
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
  "sha256": "acb5b774df123213c695285a9e1480f4cddec0ecf78d36c32181d0d65b474539",
  "networkDenied": true
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 304,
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
  "elapsedMs": 305,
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
  "elapsedMs": 375,
  "pid": 4295,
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
  "elapsedMs": 382,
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
  "elapsedMs": 382,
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
  "elapsedMs": 382,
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
  "scanDigest": "a949f3975075d6c7f160f6bda2681b952a3f1beb2e76d28e58ccccc38abd965f",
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
  "releaseId": "ea649586-0e0f-4ff1-85fa-2e228348368a"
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
  "path": "documents/467c60c0-2dc0-4bb3-84a7-6b6fd27cc157.md",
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
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "materialId": "52f79f1d-0cd6-40c7-a6cb-61ffac0c9453",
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
  "executable": "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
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
  "pid": 5845,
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
  "pid": 5952,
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
  "chunk": "window-BYvXb9bA.js",
  "sha256": "44ede8bc44d37f93b8bd89f390b8db5236cc2404edd9ee23a7fc815f0546b923",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

vault.status.初始
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "initial": {
    "state": "missing",
    "resolutionDigest": "30c87f3164725011454ad9c0efa1d5091236922ccff12022ef3b87c3fe17ab56"
  }
}

vault.seal.内存取消
{
  "refusal": "SENSITIVE_VAULT_KEY_UNAVAILABLE",
  "collectorCalls": 1,
  "afterCancel": {
    "state": "missing",
    "resolutionDigest": "30c87f3164725011454ad9c0efa1d5091236922ccff12022ef3b87c3fe17ab56"
  }
}

vault.seal.内存确认
{
  "collectorCalls": 2,
  "state": "ready",
  "caseId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "recordCount": 4,
  "envelopeSha256": "b3d303d94b39277e92dcb102d0456a07222ffbadfa0daa36167cc9fe8d727681"
}

安装包白盒接线
{
  "chunk": "window-BYvXb9bA.js",
  "sha256": "44ede8bc44d37f93b8bd89f390b8db5236cc2404edd9ee23a7fc815f0546b923",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

audit.verify.同口令重开
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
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
  "executable": "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-BYvXb9bA.js",
  "sha256": "44ede8bc44d37f93b8bd89f390b8db5236cc2404edd9ee23a7fc815f0546b923",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

卸载前原案
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "52f79f1d-0cd6-40c7-a6cb-61ffac0c9453",
      "sha256": "104b41ba61563a8db5111852d96aa726d6a61eb784caf919dd327ad19075d2de"
    }
  ],
  "review": {
    "state": "已有复核结果",
    "sha256": "8756c7aad0a925c1542938a98f472a5a07e971b3201570d4f5f1c411371f26bd",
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
  "sha256": "ac2be53a1df0d6eb9843f8a6616b48c8836c6bc5c40162b3d4872a008c512096",
  "files": 57,
  "directories": 88
}

业务验收后、卸载前 macos-manifest.json 重新计量
{
  "appBundle": "/Applications/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22156,
  "totalBytes": 1387787637
}

codesign
{
  "command": [
    "/usr/bin/codesign",
    "--verify",
    "--deep",
    "--strict",
    "/Applications/材料脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

仅删除应用后
{
  "appAbsent": true,
  "workspaces": {
    "sha256": "ac2be53a1df0d6eb9843f8a6616b48c8836c6bc5c40162b3d4872a008c512096",
    "files": 57,
    "directories": 88
  }
}

重装前再次读取同一 DMG
{
  "sha256": "f8f73783e48415fcb0db4b39f9b5a4d63b9f94d0117f5390cbc8afecca6e8676"
}

hdiutil
{
  "command": [
    "/usr/bin/hdiutil",
    "attach",
    "-nobrowse",
    "-readonly",
    "/Users/runner/work/_temp/dmg-artifact/材料脱敏助手-0.1.0-macOS-arm64.dmg",
    "-mountpoint",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-A7Wg4W"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "expected   CRC32 $1460DA90\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-A7Wg4W\n",
  "stderr": ""
}

卷内结构
{
  "app": "材料脱敏助手.app",
  "applicationsLink": "/Applications"
}

挂载后 macos-manifest.json 重新计量
{
  "appBundle": "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-A7Wg4W/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22156,
  "totalBytes": 1387787637
}

ditto
{
  "command": [
    "/usr/bin/ditto",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-A7Wg4W/材料脱敏助手.app",
    "/Applications/材料脱敏助手.app"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "",
  "stderr": ""
}

复制至 /Applications 后 macos-manifest.json 重新计量
{
  "appBundle": "/Applications/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.0",
  "synthetic": false,
  "fileCount": 22156,
  "totalBytes": 1387787637
}

hdiutil detach
{
  "command": [
    "/usr/bin/hdiutil",
    "detach",
    "/private/var/folders/9d/l02zfgrs7c16twd3wbpdmhkc0000gn/T/dmg-accept-LmPkPR/volume-A7Wg4W"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "\"disk5\" ejected.\n",
  "stderr": ""
}

重装后、重开前工作区树
{
  "sha256": "ac2be53a1df0d6eb9843f8a6616b48c8836c6bc5c40162b3d4872a008c512096",
  "files": 57,
  "directories": 88
}

后台验收入口
{
  "executable": "/Applications/材料脱敏助手.app/Contents/Frameworks/Electron.app/Contents/MacOS/Electron",
  "electron": "44.1.1",
  "node": "24.19.0",
  "mode": "Node 模式。GUI 弹窗独立调用 AppKit helper；案件、原生宿主与引擎使用安装包内实现。"
}

安装包白盒接线
{
  "chunk": "window-BYvXb9bA.js",
  "sha256": "44ede8bc44d37f93b8bd89f390b8db5236cc2404edd9ee23a7fc815f0546b923",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

从重装应用重开后的原案
{
  "workspaceId": "106cbfb1-6b73-4f29-bc78-d4aa4d144236",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "52f79f1d-0cd6-40c7-a6cb-61ffac0c9453",
      "sha256": "104b41ba61563a8db5111852d96aa726d6a61eb784caf919dd327ad19075d2de"
    }
  ],
  "review": {
    "state": "已有复核结果",
    "sha256": "8756c7aad0a925c1542938a98f472a5a07e971b3201570d4f5f1c411371f26bd",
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
