# 固定LEE宿主预算与有界GUI提交

2026-11-14用户已明确要求继续推进、次数控制在5次。本轮按总计5次执行：旧d843为第1次，最多再执行4次。Root将该原始指令绑定到每次具体run/manifest；范围内不再逐次询问。工具不生成用户原文、不把准备检查视为授权。

新模式使用manifest `attemptLimit=5`、`attemptNumber=2..5`，每run仍只提交一次。批准decision为`APPROVE_UP_TO_FIVE_IMPORT_PARSE`并绑定`attemptLimit=5`和原始ledger SHA；宿主保留`scan-<sha>.once.json`作为第1次，独占追加编号02–05的ledger并验证前序。原`APPROVE_SINGLE_IMPORT_PARSE`与legacy模式保持。未知/缺前序/漂移/重复/第6次均拒绝，不换目录或清空旧账。下文单次提交与封存步骤仍逐run适用。

五次批准另绑定`previousLedgerSha256`，由Root先核上一ledger与已封存Git原件一致后填写；第2次此值等于legacy SHA。内部连续哈希链与该外部锚共同保护前序。跨编号串行由Root执行编排保证：前一任务真实终态、清理和诊断收回后才准备下一编号，本工具不自动循环、不提供跨编号任务锁。

`host-adapter.mjs` 固定本机 `LEE\29628`、SID尾1001及注册表BIOS `ASUS / PRIME Z790-P D4`，不依赖不可用的CIM。真实ledger固定 `C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113\host-budget`；Root在消费前创建该普通目录并核祖先无重解析，VM快照不得回滚它。不接受UNC、可选宿主目录或目标VM身份。

`prepareFixedHostIntegration()` 接受原字节 `manifestBytes/manifestSha256`、`approvalBytes/approvalSha256`、`reviewBytes/reviewSha256` 和 `userBytes`。review为schema1、runId、manifestSha256、reviewed=true、blockingFindings=0。approval必须另含decision=`APPROVE_SINGLE_IMPORT_PARSE`、origin=`NEW_EXPLICIT_USER_APPROVAL`、非空sourceReference及原始userBytes的sourceEvidenceSha256；runId/manifestSha256须完全一致。软件只能核字节来源，Root必须独立核对确为新用户批准，禁止工具自行填写肯定批准来解锁。原始run manifest schema不增加字段。

准备函数只返回既有 `consumeAndSubmit()` 的固定参数与seal函数，自己不消费、不提交。seal将六个原字节文件独占写入本项目 `artifacts/WB-08/r4-full-candidate-20261113/business-run/<runId>/`：run-manifest.json、approval.json、user-approval-source.txt、admission-review.json、host-ledger.json、host-receipt.json。仅stage/commit这六个owned路径，保留其他已暂存内容，随后逐个git show blob SHA回读及工作区SHA核对。沿用父目录tracked `* -text`，否则拒绝。任何写入、commit、blob或后续传输失败均保留已消费ledger，不回滚、不重试，不另建Git仓库。

`host-submit.mjs` 的 `createFixedBrokerSubmit()` 接受同一manifest原字节/SHA及Root生成、审核过的launch-manifest原字节/SHA，先核当前driver5+helpers3及wrapper原字节。它返回真实固定broker端口；创建端口不发送请求。最终接线只有：

```js
const ports = prepareFixedHostIntegration(approvedOriginalBytes);
const submit = createFixedBrokerSubmit(reviewedLaunchOriginalBytes);
const result = await consumeAndSubmit({ ...ports, submit });
```

这段接线只能在Root完成源码独审/本地提交、候选与七件素材只读准入、新用户批准原文和精确清单SHA全部固定后执行。没有默认runId、自动生成批准、自动运行或重试CLI。

提交端口在seal后校原receipt，先写宿主durable `submission-<runId>.once.json`，复制到Outbox新文件，再stage至guest `results\host-budget-<runId>.json`，与已冻结run manifest完全一致。只发一次run-guest/noWait，短EncodedCommand先核wrapper SHA，再用PS5文件AST调用其四个固定manifest参数；不改执行策略，不直接让elevated guestops启动GUI。

固定client `Invoke-GuestConnection.ps1` SHA为e203c5a7078b4c2315aa8870531d2c6a497bdf7ff8ce4dfebbb4dee5f11087a2，固定当前Codex捆绑pwsh路径。client已经独立核requestId与响应文件名；端口仍核JSON requestId格式、ok=true、data.exitCode=0以及原始stderr为空，不能凭client exit0或VIX NoWait返回当任务成功。每次传输的原始stdout/stderr/元数据独占保存到该run档案的transport子目录。

随后最多60秒仅fetch只读ACK，每次用Inbox新UUID快照，绝不重发启动。ACK来自guest `results\business-gui-r4-<runId>.wrapper.json`，须schema1/task=`WB08-VM-BUSINESS-GUI-SCHEDULER-R4-20261113`/scope=`r4-business-gui`，runId、runManifestSha256、launchManifestSha256、hostBudgetReceiptSha256和taskName全部吻合，dispatchAccepted=true；status仅TASK_DISPATCH_ACCEPTED/COMPLETE/PENDING，businessPassed/ocrPassed均false。如此只返回accepted=true/acceptance=TASK_DISPATCH_ONLY，不代表业务通过。无ACK、未知响应、任何失败均保留消费，不重试。broker自身无durable去重，重播必须由guest wrapper的CreateNew runId claim/同名Task拒绝保护。

guest wrapper是独立固定普通Interactive/Limited GUI调度入口，清除ELECTRON_RUN_AS_NODE与开发环境，保持八文件相对依赖闭包；900秒仍运行则PENDING且保留task，不Stop/Kill，不把等待自然终态当dispatch ACK。Task自然终态和两流完成后才按原注册定义回收。源码独审与真实用户批准之前，所有端口仅可用fake测试，禁止真实broker/Guest/Electron/OCR。
