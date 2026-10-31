# G04 原规格与执行绑定独审

审查者：`gate_audit`。本次仅 Git、源码和定点元数据读取；没有执行组件、原生程序、模型、G、UI 或完整回归。新一次真实 G 的用户授权只允许在新的独立场景、generation、run 和 once 下执行，旧 C01/G03 失败及标记不变。

## Owning 入口与正式 reader

以下相对路径均属于固定源码 W2：`E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件`，业务提交 `dfe9f486feb7b93861dbcb953db14a9431309856`。

- 初始化：`tools/acceptance/generation-lifecycle-cli.mjs init --root <新的精确物理源码根>`。
- 唯一真实入口：`tools/acceptance/run-sidecar-contention.mjs`，没有 CLI flags；第14–19行禁止 node:test/loader 注入、要求 exact cwd 并先检查原输出不存在。由固定 Node 24.19.0 执行，不使用 test 名称过滤充当真实 producer。
- 原 capture：`tools/acceptance/capture-sidecar-contention.mjs`；原 worker：`tools/acceptance/sidecar-contention-worker.mjs`。
- 当前 reader：`tools/acceptance/sidecar-contention-generation.mjs:120–140` 的 `readCurrentContentionInputs({sourceRoot})`。
- 当前严格判定器：`tools/acceptance/sidecar-contention-proof.mjs:174–178` 的 `assertCurrentContention`。第169行 `inspectCurrentContention` 仅给结构/复现判定，不能替代正式 assert。
- 正式验收测试接线：`tests/product/sidecar-host-contention.test.mjs:42–46` 顺序调用当前 reader 与 assert；它读取既有本次 producer 原件，不是另一次 G 入口。

`desktop/electron/acceptance-generation.ts:9–13,221–224` 与 `tools/acceptance/generation-lifecycle.mjs:8,57–66` 固定 logical `generation-01` 和 `artifacts/WB-08/RG64-20261024/generation-01`。G04 是新物理根上的新资格，不能把原核心改成 generation-04，或改 reader 接收旧根原件。

## 正式 G 必须同时满足

1. 同一当前 source/config/binary/raw closure、同一 runId/generationId/bindingId，原 events 的连续 sequence、有效 UTC 与不倒退单调时钟。原 PS observer 的实际 raw SHA 纳入 closure。`proof:48–83`。
2. ordinary/MinerU 两个 recover 各有一次真实 recovered 与 close0，且均在第一个 prepare 之前结束。恰好四个 ordinary jobs 和一个 MinerU job，五个 jobId 唯一。`proof:84–99`。
3. 每个 job 都有唯一 prepare→prepared→host.run→started→真实业务 request→result terminal→exited→cleanup command→cleaned→transport close；job/transport/request/case 绑定一致，真实 worker PID，worker exit0/treeReaped，ACL removed/profile deleted/close0。ordinary 方法是 document.convert，MinerU 方法是 mineru.initialize。`proof:101–123`。
4. 四个独立 ordinary 格式必须是 TXT、DOCX、HTML、PDF。全部进度恰为 starting/checking/converting；metadata-only、输入/输出 SHA、私有正文内容、case/native journal 不存在等原业务断言全真。MinerU 必须真实 ready/cpu/productionReady=false，且 terminal 与结果绑定。`proof:125–138`；`capture:268–317`。不能用 1PDF+3TXT、组件探针或先前 run 替代。
5. profile 保持 `ordinary-prepare-dispatch-immediate-v4`。首个 ordinary 成功 prepare dispatch 是唯一触发原因；真实 MinerU prepare 随事件触发。原 ordinary prepared 必须紧接下一 sequence 以 native-prepared、null witness 立即交付，交付到 host.run 顺序不变；从 ordinary observer spawn 起至交付必须严格小于60000ms。新增 supervisor 安全 drain 没有放宽这一 G 条件。`proof:217–257`。
6. 两个不同 PID 的 job 专属 observer，各恰有 spawn/ready/first-ace/stopped/close 五事件，共10事件。SID 必须与对应真实 prepared SID 相同；ready/stopped SID absent，first-ace 恰有一个 rightsMask1179817、allow=true、inherited=false、inheritanceFlags=0、propagationFlags=0 的 ACE。observer 时钟/频率/DACL SHA 有效，真实 close0/signal null，stop 在对应 cleaned 之后。MinerU 首 ACE 在其 prepared 之前。`proof:217–255`。
7. 至少一个**同一个 ordinary job**同时满足两段 `30000 < ms < 120000`：exited→cleaned 与 cleanup-command→cleaned；同时满足 `M.prepare <= O.cleanup < M.prepared <= O.cleaned`；两方 first-ACE 的 sequence 都在该 O.cleanup 之前且单调时刻不晚于它。所有 ordinary 清理也必须小于120000ms。不能拼接不同格式 job、不同 run 或历史记录。`proof:151–166`。
8. 五项 cleanup 全真：ordinary/mineru/case journals absent、servicesClosed、ownedTemporaryRemoved；原 scratch Native 确定性重编五成员一致；receipt status passed。父进程实测 worker close 的原 terminal、stdout/stderr、receipt/events raw pins、worker IPC result 和 launcher 均闭合0，signal null/timedOut false；当前 reader 再次核当前源码/配置与真实原件，assert 无错误且 reproduced=true。`proof:66–70,174–178`；`generation:120–140`。

NOT_REPRODUCED/exit2、failed/exit1、缺原 terminal、外层人工终止、未完整清理，均不能转正式 G PASS。G 正式 reader/assert 和独审均通过之后，才进入同版本完整回归；目标机及干净机证据未完成前不冻结 WB08/WB09。

## 当前物理绑定的实测缺口

- W2 HEAD 为 dfe9f486，业务 scope tracked/staged clean。其旧 generation descriptor 仍记录 `C:/Users/29628/.codex/worktrees/wb08-rg64-current-02/...`，初始化源为 `fa797f87bfe4585f918bc3874eb848c475d21b3e`（2026-10-24）；不是 G04 fresh generation。虽然原 G 的五输出及 work 当前都不存在，仍不得重用此旧 generation。
- W2 `.runtime` 和 `out` 根均存在且为普通目录；这里只证明存在，没有重新核完整运行库。W2 root/out 的旧三 exe 与 main/index raw 不等于 build03 新候选：例如旧 PathBroker `c1ded2df...`，新候选 `3d595d08...`；旧 SidecarHost `22b73610...`，新候选 `9fa8ee24...`；旧 MineruHost `87d4cf1b...`，新候选 `f74fb34a...`；旧 main/index `9e698441...`，新候选 `c63f1e2a...`。不能启动旧 out 冒充修复候选。
- 静态候选 ZIP 的33成员不是运行包，没有完整 runtime，原 G 不从外置候选目录取 binary。`generation:68–85` 固定读取 owning root/out 的五 Native/Integrity 成员；`generation:112–115` 在本次 private native-build 使用原三个 builder 重编并逐件比 pin。
- Native PE pin 的 seed 使用实际输入路径。新物理根必须先闭合在**该根**的 baseline Native 五成员及新的构建/复制 provenance；不能仅复制旧 exe 后把旧收据 sourceRoot 改名。原 internal scratch rebuild 仍必须执行，不能绕过。
- 新场景还须核 fixed dfe9 source clean、原配置4541B/SHA a75db16a...、五 runtime exact30144/6120074386B/99 pins 与目录、plain 独立文件、zod828、实际工具 pins、四样本与 PDF generator、原 closure 分域及新根 path-budget<=259；这些尚不是 G04 当前准入通过声明。

## 必须更新的外层控制适配

原 G03 外层 `artifacts/WB-08/formal-g03-20261031/qualification.mjs:7–9,24–36,45–68` 固定旧 Source7b、旧 recordRoot、旧 authorization/admission/control pins、旧 TEMP/once/result 路径；`admission-readonly.mjs` 也固定旧源与旧 runtime receipt/target identities。不得直接改旧文件或复制旧 PASS 字段。

G04 应新建版本化控制文件，钉死新 managed root 与 dfe9、新授权、独立 record/once/TEMP/owner/result、新 admission facts/verifier pins、在新根闭合的 source/build/runtime/zod/toolchain/fixture/core closure。外层只能适配来源、路径及本次证据，不能改 profile、60秒 prepared 准入、120秒清理、同 job >30秒/重叠/双ACE 或原 fixture/proof/reader。

执行前所有准备 IO 结束，必要 Native 清场证据、完整当前静态准入和 preserved-old 原件 pins 完成；先 wx/fsync 新 once claim，再 init一次，init0才允许 G一次；不自动再试、不自动滚 root，不覆写旧失败/标记。实际自然退出后封原父/子终态与所有原流；G 未正式独审 PASS 时禁止 full。

## 新物理根路线更新

原 managed `wb08-g04` 创建长期未闭合，Root 已明确不用该 ownerless native 路径。新的本地独立仓库物理根固定为 `E:/CodexData/Projects/WB08G04-20261031`，由本地 Git 对象建立，没有网络同步；ordinary repository 允许，原入口要求的是 canonical Git root、真实提交与业务 scope clean，并未要求 linked worktree。最终源提交须采用 Root 完成 regression-membership 单行修正后的完整 HEAD，dfe9 仅为产品修复基线，不冒充最终新场景 HEAD。

本审查者尚未访问仍在补齐 checkout 的新根。复制器的旧目标版本/测试/原日志已放在 `scene-before-target-change/`，新的目标常量及红绿差异单独保留；在最终 HEAD 钉死与 Root 确认 checkout clean 之前，实际 `--check/--copy` 不执行。

随后 Root 已完成 missing-only checkout 并封存来源提交，新 root 的最终 HEAD 是 `22642772a40daa7119657db4a26029c430c7acb0`（dfe9 加 regression-membership/操作日志），复制器已钉死该完整提交，非作者窄审通过。前述 creating/UNBOUND 状态为历史阶段；本审查者仍未调用实际场景检查/复制或 G。普通仓库资格、原配置和全部 G 条件保持不变。
