# macOS DMG 真机验收

Mac 芯片 Apple M1 (Virtual)（arm64）

macOS ProductName:		macOS<br>ProductVersion:		15.8.3<br>BuildVersion:		24H241

DMG 实测 SHA-256 4c046cd2d19f2b7d0d141d1c470ba3e8e43ca4e1eaae74aed1345d0730bd509b

DMG 预期 SHA-256 4c046cd2d19f2b7d0d141d1c470ba3e8e43ca4e1eaae74aed1345d0730bd509b，文件大小 520334755 字节。

构建 run 49137984404，artifact 16686955179，验收 run 49137984404。

签名验收模式 adhoc。

云端 runner 无法关闭宿主机物理网卡。产品使用 sandbox-exec 的 (deny network*) 隔离 OCR 和引擎 worker；运行时观测见第 3 项。

| 测试项 | 通过／失败／受阻 | 实际现象 | 证据 |
| --- | --- | --- | --- |
| 1. DMG 摘要校验 | 通过 | 实测 SHA-256 与指定值一致，已记录芯片、架构、系统版本及文件大小。 | report.json 第 1 项（4 条） |
| 2. 挂载安装、系统评估与启动建案 | 通过 | 安装、启动及建案通过（DMG 挂载、复制、弹出、清单、外层入口及中文窗口均已验证）。外层应用严格验签 通过。外层应用 ad-hoc 签名类型 通过。包内 Electron严格验签 通过。包内 Electron ad-hoc 签名类型 通过。应用 Gatekeeper 拒绝（/Applications/材料脱敏助手.app: rejected）。ad-hoc 内测签名通过，未做 Apple Developer ID 商业签名/公证（正式对外发布待配置证书） | report.json 第 2 项（31 条） |
| 3. 离线 OCR、敏感复核、导出与权限 | 通过 | 已核对离线 OCR 文本、真实扫描复核、发布文书中的逐项替换及 POSIX 权限。 | report.json 第 3 项（57 条） |
| 4. 图形口令弹窗与内存口令验证 | 通过 | 图形弹窗 通过（已点击取消和确定。取消未发送秘密字节，确认返回的 fd 3 帧与输入一致。）。内存采集器 通过（合成扫描案件取消返回缺钥错误。双次确认完成封印，重开同一案件后，同口令通过令牌、密文与案件绑定校验。） | report.json 第 4 项（16 条） |
| 5. 卸载保留数据、重装并重开原案 | 通过 | 已重开原案 e68b2aff-6637-4a86-8d84-69145ed54e53，材料 1 份；复核状态为「已有复核结果」。卸载和重装均保留了工作区目录树 SHA-256。 复核快照摘要及决定统计一致。 | report.json 第 5 项（21 条） |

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
  "stdout": "ProductName:\t\tmacOS\nProductVersion:\t\t15.8.3\nBuildVersion:\t\t24H241\n",
  "stderr": ""
}

DMG 字节计量
{
  "expectedSha256": "4c046cd2d19f2b7d0d141d1c470ba3e8e43ca4e1eaae74aed1345d0730bd509b",
  "sha256": "4c046cd2d19f2b7d0d141d1c470ba3e8e43ca4e1eaae74aed1345d0730bd509b",
  "bytes": 520334755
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
    "/Users/runner/work/_temp/dmg-artifact/材料脱敏助手-0.1.2-macOS-arm64.dmg",
    "-mountpoint",
    "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-FtZ4o8"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "Checksumming Protective Master Boot Record (MBR : 0)…\nProtective Master Boot Record (MBR :: verified   CRC32 $155313F7\nChecksumming GPT Header (Primary GPT Header : 1)…\n GPT Header (Primary GPT Header : 1): verified   CRC32 $11274ECC\nChecksumming GPT Partition Data (Primary GPT Table : 2)…\nGPT Partition Data (Primary GPT Tabl: verified   CRC32 $E6B2B4BE\nChecksumming  (Apple_Free : 3)…\n                    (Apple_Free : 3): verified   CRC32 $00000000\nChecksumming disk image (Apple_HFS : 4)…\n          disk image (Apple_HFS : 4): verified   CRC32 $AF949E19\nChecksumming  (Apple_Free : 5)…\n                    (Apple_Free : 5): verified   CRC32 $00000000\nChecksumming GPT Partition Data (Backup GPT Table : 6)…\nGPT Partition Data (Backup GPT Table: verified   CRC32 $E6B2B4BE\nChecksumming GPT Header (Backup GPT Header : 7)…\n  GPT Header (Backup GPT Header : 7): verified   CRC32 $D1D3134D\nverified   CRC32 $539DBBB5\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-FtZ4o8\n",
  "stderr": ""
}

卷内结构
{
  "app": "材料脱敏助手.app",
  "applicationsLink": "/Applications"
}

挂载后 macos-manifest.json 重新计量
{
  "appBundle": "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-FtZ4o8/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.2",
  "synthetic": false,
  "fileCount": 22234,
  "totalBytes": 1388811829
}

ditto
{
  "command": [
    "/usr/bin/ditto",
    "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-FtZ4o8/材料脱敏助手.app",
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
  "appVersion": "0.1.2",
  "synthetic": false,
  "fileCount": 22234,
  "totalBytes": 1388811829
}

hdiutil detach
{
  "command": [
    "/usr/bin/hdiutil",
    "detach",
    "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-FtZ4o8"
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
  "pid": 2049,
  "windows": [
    24
  ]
}

外层启动器退出
{
  "code": 0,
  "signal": null,
  "stderr": "2026-12-13 17:12:17.166 Electron Helper[2059:9771] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-13 17:12:17.167 Electron Helper[2059:9772] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n2026-12-13 17:12:17.174 Electron Helper[2059:9771] XPC error for connection com.apple.backupd.sandbox.xpc: Connection invalid\n[2049:1213/171217.219518:ERROR:base/process/process_mac.cc:53] task_policy_set TASK_CATEGORY_POLICY: (os/kern) invalid argument (4)\n[2049:1213/171217.219638:ERROR:base/process/process_mac.cc:98] task_policy_set TASK_SUPPRESSION_POLICY: (os/kern) invalid argument (4)\n"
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
  "chunk": "window-BktDmdhu.js",
  "sha256": "5d8c8ef8bb6b02f2a4ce5122cec215f672205f61141474069f056d6e489e6493",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

新建合成案件
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "storageFormat": "activation-v2"
}

安装内 Electron / create
{
  "exit": 0,
  "signal": null
}

新建案件
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53"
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
  "stderr": "Executable=/Applications/材料脱敏助手.app/Contents/MacOS/材料脱敏助手\nIdentifier=com.caseredactor.legal-desensitizer\nFormat=app bundle with Mach-O thin (arm64)\nCodeDirectory v=20400 size=508 flags=0x2(adhoc) hashes=9+3 location=embedded\nVersionPlatform=1\nVersionMin=851968\nVersionSDK=984320\nHash type=sha256 size=32\nCandidateCDHash sha256=bd7e8d0cfb7cdab586cc87d3f45f1139eefb5bd3\nCandidateCDHashFull sha256=bd7e8d0cfb7cdab586cc87d3f45f1139eefb5bd3740d54d23ac1e226c186bd67\nHash choices=sha256\nCMSDigest=bd7e8d0cfb7cdab586cc87d3f45f1139eefb5bd3740d54d23ac1e226c186bd67\nCMSDigestType=2\nExecutable Segment base=0\nExecutable Segment limit=16384\nExecutable Segment flags=0x1\nPage size=4096\nCDHash=bd7e8d0cfb7cdab586cc87d3f45f1139eefb5bd3\nSignature=adhoc\nInfo.plist entries=15\nTeamIdentifier=not set\nSealed Resources version=2 rules=13 files=21956\nInternal requirements count=0 size=12\n"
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
  "chunk": "window-BktDmdhu.js",
  "sha256": "5d8c8ef8bb6b02f2a4ce5122cec215f672205f61141474069f056d6e489e6493",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

合成扫描 PDF
{
  "pages": 1,
  "textCharacters": 0,
  "imageObjects": 1,
  "font": "STHeiti Medium.ttc",
  "sha256": "f821502c0852c927cfc1a64b8a873e475c6b81512b1bc8618f3bd8b9a6091bfd"
}

安全导入
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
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
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "directory": true
}

开始 mineru.initialize
{
  "materialId": "6e2ba026-dc73-4735-921a-e2648a88f7b7"
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "prepared",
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
  "phase": "grant-applied",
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

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "run-sent",
  "outcome": "started",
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

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "started",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 11,
  "pid": 2456,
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
  "sha256": "61b746a1fea66a5c7930698cc27dc6aa9a446b2cb2de42963cc8aca5e65f0e67",
  "networkDenied": true
}

mineru.initialize / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 117,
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
  "elapsedMs": 142,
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
  "elapsedMs": 460,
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
  "elapsedMs": 11936,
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
  "elapsedMs": 11989,
  "pid": 2456,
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
  "elapsedMs": 11993,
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
  "elapsedMs": 11993,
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
  "elapsedMs": 11994,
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
  "materialId": "6e2ba026-dc73-4735-921a-e2648a88f7b7"
}

实测 worker.sb
{
  "host": "MineruHost",
  "sha256": "5120136064b53cceaf86ef2b568f54c1b23c9fbce59c5f75f6868ef3b32b2c9f",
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
      "durationMs": 16486,
      "status": "succeeded",
      "jobId": "a37dd5af-81e3-401d-a051-dcd0f12f7580"
    }
  ]
}

已核验的合成 OCR 文本
{
  "jobId": "a37dd5af-81e3-401d-a051-dcd0f12f7580",
  "characters": 70,
  "sha256": "684ceef5e817130dc6182d36b508a573761cf082482691267316a885830788df"
}

开始 sensitive.scan
{
  "materialId": "6e2ba026-dc73-4735-921a-e2648a88f7b7"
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
  "elapsedMs": 194,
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
  "elapsedMs": 113,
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
  "phase": "prepared",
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

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "grant-applied",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 24,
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
  "elapsedMs": 24,
  "pid": null,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": null,
  "errno": null,
  "osError": null,
  "count": null
}

实测 worker.sb
{
  "host": "SidecarHost",
  "sha256": "fdba28b1b375e8fe9e61308b861c350be6e8fcdf8ab1d22924b2769efe764475",
  "networkDenied": true
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "started",
  "outcome": "passed",
  "code": null,
  "elapsedMs": 28,
  "pid": 2825,
  "exitCode": null,
  "stderrBytes": null,
  "terminalState": "none",
  "errno": null,
  "osError": null,
  "count": null
}

sensitive.scan / worker 诊断
{
  "source": "main",
  "phase": "worker-progress",
  "outcome": "observed",
  "code": null,
  "elapsedMs": 208,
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
  "elapsedMs": 208,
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
  "elapsedMs": 264,
  "pid": 2825,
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
  "elapsedMs": 269,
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
  "elapsedMs": 269,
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
  "elapsedMs": 270,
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
  "scanDigest": "958eb7dd8946730091b9aa386a0b9a39a4734ca022176831648b43fbb520f6c3",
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
  "sha256": "50fafd25c117195a3cbbf1a27adb03b6ffc97010064c3b95ff2960683232f313",
  "changedPixelCount": 318596,
  "outsideChangedPixelCount": 0
}

发布计划
{
  "publishable": true,
  "blockers": [],
  "releaseId": "9ffd4ac2-8c15-4673-9415-b8f3ebe00e81"
}

发布扫描页回读
{
  "sha256": "50fafd25c117195a3cbbf1a27adb03b6ffc97010064c3b95ff2960683232f313",
  "bytes": 13637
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
  "path": "documents/96b9afd4-2f69-4713-9c41-3c806ba2267c.md",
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
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "materialId": "6e2ba026-dc73-4735-921a-e2648a88f7b7",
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
  "pid": 3922,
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
  "pid": 3930,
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
  "chunk": "window-BktDmdhu.js",
  "sha256": "5d8c8ef8bb6b02f2a4ce5122cec215f672205f61141474069f056d6e489e6493",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

vault.status.初始
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "initial": {
    "state": "missing",
    "resolutionDigest": "11ef5effa5efec99c01a7fc3c930bcffaf9562e4fb82bbbb244b61cb0c72c085"
  }
}

vault.seal.内存取消
{
  "refusal": "SENSITIVE_VAULT_KEY_UNAVAILABLE",
  "collectorCalls": 1,
  "afterCancel": {
    "state": "missing",
    "resolutionDigest": "11ef5effa5efec99c01a7fc3c930bcffaf9562e4fb82bbbb244b61cb0c72c085"
  }
}

vault.seal.内存确认
{
  "collectorCalls": 2,
  "state": "ready",
  "caseId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "recordCount": 4,
  "envelopeSha256": "01e86d77480dbcc522b2c9cfbc858cfce0614b05ff7f93bf8f55de91e2ebd2f5"
}

安装包白盒接线
{
  "chunk": "window-BktDmdhu.js",
  "sha256": "5d8c8ef8bb6b02f2a4ce5122cec215f672205f61141474069f056d6e489e6493",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

audit.verify.同口令重开
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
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
  "chunk": "window-BktDmdhu.js",
  "sha256": "5d8c8ef8bb6b02f2a4ce5122cec215f672205f61141474069f056d6e489e6493",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

卸载前原案
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "6e2ba026-dc73-4735-921a-e2648a88f7b7",
      "sha256": "f821502c0852c927cfc1a64b8a873e475c6b81512b1bc8618f3bd8b9a6091bfd"
    }
  ],
  "review": {
    "state": "已有复核结果",
    "sha256": "e27f926faae319b4cb562f39fe3dfc66e79ec875761a17496ab88b8db5291424",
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
  "sha256": "9efeeb9509eede3721ce3fea860b21223465a02a266a4d4b66318192a3402949",
  "files": 57,
  "directories": 88
}

业务验收后、卸载前 macos-manifest.json 重新计量
{
  "appBundle": "/Applications/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.2",
  "synthetic": false,
  "fileCount": 22234,
  "totalBytes": 1388811829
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
    "sha256": "9efeeb9509eede3721ce3fea860b21223465a02a266a4d4b66318192a3402949",
    "files": 57,
    "directories": 88
  }
}

重装前再次读取同一 DMG
{
  "sha256": "4c046cd2d19f2b7d0d141d1c470ba3e8e43ca4e1eaae74aed1345d0730bd509b"
}

hdiutil
{
  "command": [
    "/usr/bin/hdiutil",
    "attach",
    "-nobrowse",
    "-readonly",
    "/Users/runner/work/_temp/dmg-artifact/材料脱敏助手-0.1.2-macOS-arm64.dmg",
    "-mountpoint",
    "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-28ESit"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "expected   CRC32 $539DBBB5\n/dev/disk5          \tGUID_partition_scheme          \t\n/dev/disk5s1        \tApple_HFS                      \t/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-28ESit\n",
  "stderr": ""
}

卷内结构
{
  "app": "材料脱敏助手.app",
  "applicationsLink": "/Applications"
}

挂载后 macos-manifest.json 重新计量
{
  "appBundle": "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-28ESit/材料脱敏助手.app",
  "schemaVersion": 2,
  "arch": "arm64",
  "appVersion": "0.1.2",
  "synthetic": false,
  "fileCount": 22234,
  "totalBytes": 1388811829
}

ditto
{
  "command": [
    "/usr/bin/ditto",
    "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-28ESit/材料脱敏助手.app",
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
  "appVersion": "0.1.2",
  "synthetic": false,
  "fileCount": 22234,
  "totalBytes": 1388811829
}

hdiutil detach
{
  "command": [
    "/usr/bin/hdiutil",
    "detach",
    "/private/var/folders/h1/3fttc54x7z3g2knkcdc1ckch0000gn/T/dmg-accept-xOjP3c/volume-28ESit"
  ],
  "exit": 0,
  "signal": null,
  "stdout": "\"disk5\" ejected.\n",
  "stderr": ""
}

重装后、重开前工作区树
{
  "sha256": "9efeeb9509eede3721ce3fea860b21223465a02a266a4d4b66318192a3402949",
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
  "chunk": "window-BktDmdhu.js",
  "sha256": "5d8c8ef8bb6b02f2a4ce5122cec215f672205f61141474069f056d6e489e6493",
  "method": "只在验收进程内增加固定导出声明，调用原始实现"
}

安装内 Electron / snapshot
{
  "exit": 0,
  "signal": null
}

从重装应用重开后的原案
{
  "workspaceId": "e68b2aff-6637-4a86-8d84-69145ed54e53",
  "materialCount": 1,
  "materials": [
    {
      "materialId": "6e2ba026-dc73-4735-921a-e2648a88f7b7",
      "sha256": "f821502c0852c927cfc1a64b8a873e475c6b81512b1bc8618f3bd8b9a6091bfd"
    }
  ],
  "review": {
    "state": "已有复核结果",
    "sha256": "e27f926faae319b4cb562f39fe3dfc66e79ec875761a17496ab88b8db5291424",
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
