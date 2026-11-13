# WB08 R4 组件原生隔离前置检查

此工具只检查固定候选 Native Host 的隔离生命周期。它不导入产品 Main、不创建案件、不读材料、不发送 worker request、不加载 MinerU 模型、不运行 OCR，也不读取或写入 G/full/once 预算标记。通过标识只有 `PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY`；所有业务、离线、功能、正式、分发和生产门禁仍为 false。

## 执行前门槛

执行由 Root 在源码独立审核、本地提交后单独进行。本轮开发只跑 fake child / pure tests，不启动真实 Host、Electron、VM 或模型。

当前只启用固定 `r4-component`，安装位置为 `C:\WB08独立验收-R4-20261113\WB08终测-20261112\软件\法律文书脱敏助手-便携版`。软件清单 SHA 为 `8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997`，Host 为 `4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789`，policy 为 `88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6`。这只是全新A4解压后覆盖四个已钉定软件payload的组件候选，未闭合外层素材、probe、网络和完整载体元数据，`completeCandidate=false`。

固定审计依据为 `native-policy-audit/new-host-and-component-independent-review.json`，SHA `03fe7c65b2eb055b2725e0bb0e03831513dd4b9f9f26f0489e675009a05302a8`：新Host13项IL字典与生成CS、来源输入逐项一致，4个组件payload及新清单差异/总数已核。源码中 `CANDIDATE_PIN_AUDIT.allConsistent=true` 仅绑定这些R4摘要，不证明部署或Native实际通过；没有传参覆写选项。main仍需核固定路径、源码/候选文件和实际PID token后才可创建Host。

历史 `a4-baseline` 仍为 `enabled=false`：原根 `C:\WB08独立验收-20261113\WB08终测-20261112\软件\法律文书脱敏助手-便携版`，清单SHA `893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4`。其Host `f8c0963720ebe8d03e2b8e7107fe28ce351cd5a51acd196174e41e694b10ad8e` 与旧policy `bbb3184e1699223fcf89f365fa46859a234a1baa113becd52094fc46da80b8cb` 虽匹配，13项编译字典中的 shared worker 期望 `b83d9ddd4c513065f99c875384c446b8f50ee89caa7471e80ea1279a151db7ed`，A4实际却为 `1312bd4d789af88b2a36d61bd842255e4544885692847fca6eb67eb1ad26b876`。故A4不可作为通过的隔离基线。

任何其他候选都需要独立只读审计、新manifest和固定scope源码更新、复核及本地提交，不能仅改布尔值。准入逐一核唯一 Host、worker、runtime-lock、ocr-policy 的字节数和SHA，也核承载客户端的固定 Electron 字节。安装目录及每级路径拒绝 junction/symlink/重定向。

`FIXED_SCOPES` 同时保留 `r3-historical`（禁用）作为历史记录：其目录为 `C:\WB08独立验收-R3-20261113\WB08终测-20261112\软件\法律文书脱敏助手-便携版`、清单 SHA 为 `2dd31d0e2b206e110f3850288fae002cedb15f56923d1f8fce70b2a7f66976b6`。该五元数据方案保留旧 Host，却把策略换成 `88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6`，与 Host 内置旧 pin 冲突。CLI 和 manifest 均拒绝 R3 或任意自定义 scope/root；没有运行时放宽选项。未来重建必须另行审核并修改固定源码，不能传参绕过。

R4组件前置即使实际通过，也仅提供对应软件组件的原生生命周期证据；不能运行本轮业务、不能补齐完整候选，也不解释原 T 失败阶段。

运行文件为 `main.mjs`、`lifecycle.mjs`、`policy.mjs`、`token-proof.ps1`、`run-limited.ps1` 五个，保持同目录。除随包 Electron 的 Node 模式、Windows PowerShell 和系统 API 外，无 npm/开发依赖。Root负责全新根的普通用户解压、四项覆盖、原字节核实及owner/WRITE_DAC部署证据；调度wrapper不解压、不改owner或DACL。不得用工具临时修改 candidate 文件解除保护。

Root 在宿主生成 UTF-8 QA manifest，并固定其原字节 SHA；其唯一字段如下（示例占位值需替换）：

```json
{
  "schemaVersion": 1,
  "task": "WB08-VM-NATIVE-PREFLIGHT-R4-COMPONENT-20261113",
  "scope": "r4-component",
  "runId": "11111111-1111-4111-8111-111111111111",
  "sourceCommit": "40位本地源码提交摘要",
  "reviewed": true,
  "softwareManifestSha256": "8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997",
  "files": {
    "main.mjs": "64位SHA256",
    "policy.mjs": "64位SHA256",
    "lifecycle.mjs": "64位SHA256",
    "token-proof.ps1": "64位SHA256",
    "run-limited.ps1": "64位SHA256"
  }
}
```

`reviewed/sourceCommit` 是 Root 的审核声明，guest 不会通过网络或 Git 自证宿主提交。manifest 不允许指定其他安装目录、方法或时间限制。客户端只接受 `--scope r4-component --qa-manifest <绝对路径> --qa-sha256 <原字节SHA>`。

固定QA部署结构为 `C:\Users\Public\Documents\WB08-Acceptance\tools\native-preflight-r4\<runId>\`，manifest必须同目录且名为 `qa-manifest.json`。main和wrapper均拒绝其他QA目录或名称。`run-limited.ps1 -QaManifestPath <该路径> -QaManifestSha256 <原字节SHA>` 在固定账号 `Interactive/Limited` 临时任务中运行固定候选Electron的Node模式及Main。只在子进程环境设 `ELECTRON_RUN_AS_NODE=1`，清除开发注入环境；不启动Electron GUI。不得把默认 elevated guestops直接执行当普通桌面。Main查询实际Electron PID token，必须为 `DESKTOP-NTBK127\小李`、profile `C:\Users\小李`、session 1、medium RID8192、非提升、管理员角色未启用、interactive；不要求账户移出管理员组。

wrapper只观察900秒；若客户端尚未自然结束则返回 `PENDING`（exit3），保留任务、PID、证据和主客户端锁，不kill、不Stop、不重试；任务无系统执行时间限制。自然终态与两流完成后才回收本次任务。结果保留 `results\native-preflight-r4-<runId>.wrapper.json`、`.worker.json`、`.stdout.bin`、`.stderr.bin`；PENDING应按输出只读观察既有任务，不创建第二个任务。两流按原字节保存，不能把进程已启动或900秒到期当通过。

若Windows自带PowerShell策略阻止直接 `-File`，不改策略或添加Bypass。Root可先核文件SHA，再以 `Parser.ParseFile(wrapperPath).GetScriptBlock()` 的文件AST调用原入口并传上述两个参数；此方式已用独立临时context脚本验证保留 `PSScriptRoot/PSCommandPath`。不能用无文件上下文的 `ScriptBlock.Create` 加载整个外层wrapper后假定其相对路径有效。内部任务自身使用小于25K的gzip/EncodedCommand，只包含已核固定函数与参数。

## 唯一允许的链

```text
host.prepare(installRoot固定, recoveryRoot独立, jobId新UUID)
  → prepared(sid) → host.run(jobId)
  → started(pid) → host.terminate(jobId)
  → exited(exitCode=125, treeReaped=true) → host.cleanup(jobId)
  → cleaned(runtimeAclRemoved=true, profileDeleted=true)
  → Host 自然 close，exitCode=0、无 signal
```

帧格式、完整字段与控制参数固定对照 R2 `1eb769746b6c912c5fffdbf18dc20f22035c0c38` 的 `host-transport.ts`、`mineru-diagnostics.ts`、`ipc-contract.ts`、`strict-json.ts`、`supervisor.ts` 和 `SidecarHost.cs`，不从当前 Main 漂移源码推断该 Host 的协议。UInt32BE 四字节长度 + UTF-8 JSON，Host 事件完整 identity、字段和顺序均严格检查；独立 Node 解码器移植该版 strictJson 的重复键（含转义同名键）和32层深度拒绝。不存在 ready/capability/request 捷径。worker 在首次 `read_message` 后才进入初始化；客户端永远不向它发送请求。

合法 `diagnostic` 帧允许夹在生命周期事件间，严格要求七个外层字段和八个 payload 字段，所有 nullable 字段也必须出现。枚举、数值范围、code白名单均与上述固定R2一致；`native`、`worker`各自从1连续递增，最大128。帧单独保存到 outcome.diagnostics 和 kind=diagnostic 的证据，不进入 outcome.events，不发送控制、不推进阶段、不延长时限、不据 outcome=failed/passed 决定生命周期成败；elapsedMs也不另加全局单调或当前阶段一致要求。真实prepared/started/exited/cleaned仍全部必要。异步fake peer覆盖实际Run02首帧、正常九条Native诊断、两来源交错及恶意字段/序号/重复键变体。

`prepared` 证明 profile/候选完整性/运行时代码 ACL 准备成功，未证明 Job。`started` 根据已钉定 Host 的 Check 调用顺序，证明 Job 创建及限制、零 capability AppContainer CreateProcess、AssignProcessToJob 均已被系统接受。这是生产代码控制流推导的事实，不是另一次 worker token 或网络拒绝观测。未测试模型初始化、socket 拒绝、材料 grant 或 OCR；不据此确定旧 `ISOLATION_REQUIRED` 的来源。

## 限时、并发与失败

固定各阶段上限：prepare 600s、run 30s、terminate 15s、cleanup 180s、Host 自然退出 10s；故障终止等待最多再 5s。不扩大生产 prepare/cleanup 限制。prepare 会读取并核验运行时/模型文件的完整性，也会临时改候选 runtime ACL；读取/哈希不等于把模型载入推理引擎。

必须确保同机没有其他 Native 任务。客户端用 `scratch\native-preflight.active.json` 独占文件阻止同工具并行，启动前还要求 `MineruHost/SidecarHost` 进程数为零；它无法阻止不合作的其他程序在随后并发启动。生产 Host 自身仍使用 `Global\CaseRedactor.SidecarAcl`，故 Root 需保持整轮串行。

每次创建全新 `C:\Users\Public\Documents\WB08-Acceptance\scratch\native-preflight-<runId>\recovery`，不引用 app dataRoot/workspaces。任何既有 run 根或 active lock 都拒绝使用。发生错误事件、越序/坏帧、超时、非零/提前退出或清理不完整即失败，不重试；只可终止本客户端创建的那个 Host，不按进程名杀其他进程。故障时保留 scratch、journal、所有证据及 active lock，交给人工审核后决定恢复，不自动重跑/清除。

成功需整链、Host 自然 exit0、recovery 目录为空，并成功移除本次 active lock。成功也保留证据。仅收到 cleaned、杀进程退出、截断输出或 fake 测试通过都不能记真实前置通过。

Run02 `dc9d2c16-db0e-4c09-b979-a5e37c08d2c9` 因旧QA拒绝合法首条diagnostic而终止Host，是真实Host已启动、尚无prepared/worker证据的QA失败；不是生产隔离失败结论。原始0字节journal和active lock保留。固定R2 `host.recover` 会严格解析journal，无法恢复0字节记录；不能补写虚构intent、删除journal或清锁后称Native清理通过。应先只读核精确同名profile/派生SID及Host覆盖目标的对应ACE，并记录未知项；任何恢复、现场保全/隔离或新运行需Root另审，工具无自动恢复/重试路径，完整候选build仍被实际失败阻断。

## 证据

独立 run 根保留 `native-frames.jsonl` 和原子更新的 `native-preflight.json`。summary schemaVersion=1，含 task/runId/sourceCommit/QA manifest SHA、candidate pins、实际 PID token、固定 deadlines、jobId、控制及事件、退出码/signal、forcedTermination、cleanup、recoveryEntries 和始终关闭的业务门禁。每条 JSONL 有 UTC、相对毫秒、stage/kind；控制原 JSON 和完整 wireBase64、Host stdout 分块原字节及 stderr 原字节均保留，通道不承载密码。`nativeFacts` 区分 Host 报告与由候选实现推导的事实。若在证据目录建立前准入失败，安全 summary 仍打印到 stdout，Root 调度器应保留其输出和进程终态。

token查询在Native scratch建立之前另保留 `results\native-preflight-r4-<runId>.token-probe.{stdout.bin,stderr.bin,json}`。三个名字先以独占方式预留，每流按原bytes落盘并fsync，记录nonce/目标PID、exitCode/signal/killed、字节数及SHA；随后才解析和校验。每流捕获上限沿用1MiB，超限/超时/非零退出均失败。producer只设进程内 `ProgressPreference=SilentlyContinue` 阻止PS5模块进度污染；任何非空stderr仍拒绝，不识别或吞掉未知CLIXML。

首次实际QA准入失败的公开worker/observer记录可能停留STARTING/SCHEDULING：PS5 `$null` 备份参数会被绑定成非法空路径，现以 `[NullString]::Value` 做真正.NET null；原onStarted的GetNewClosure也会在嵌套gzip worker中丢失局部writer函数。现在移除整项非必要进度回调，worker保留STARTING，待真实进程及两流自然结束才发布captured PID/exit/终态，避免通过动态回调写文件。运行中应读任务状态、Main自身scratch或token-probe记录，不能仅从STARTING断言进程活性。新增真实PS5临时文件及完整gzip/EncodedCommand假worker回归，不能只凭global dot-source测试判断运行期通过。旧runId、任务、claim及原始失败快照保留；只有Root审核/提交后明确批准的新runId才可执行，工具没有重试入口。

模拟测试入口：

```text
node --test tests/product/wb08-vm-native-preflight-admission.test.mjs tests/product/wb08-vm-native-preflight.test.mjs
```

它们只启动 Node fake Host，通过真正异步管道、分片帧和完整生产结构验证控制序列及失败路径。不要把这个命令替换为 `run-mineru-service`、旧 journey main、native-tree、旧 G/full 或真实 OCR 验收入口。

调度器测试另为 `tests/product/wb08-vm-native-preflight-scheduler.test.mjs`，仅纯函数、替身ScheduledTask命令和fake PowerShell/Node进程，不注册真实任务。自然终态后注销前还核对注册时规范化的Principal与关键Settings；遇到任务定义漂移一律保留。

运行期兼容回归为 `wb08-vm-native-preflight-ps5-compat.test.mjs`、`wb08-vm-native-preflight-token-runtime.test.mjs`。前者仅临时JSON和serialized fake进程，后者只读查询本机测试PID token并保留原始流；均不访问VM、注册任务或运行真实Native/OCR。

`runNativeLifecycle` 的有效调用在运行期错误时 resolve 失败 outcome；非法 jobId/deadlines 属于调用方编程前置错误，会 throw。正式 main 在创建 Host 前固定这些参数，用户 manifest 无法覆写。
