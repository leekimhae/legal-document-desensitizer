# WB08 Authorized Formal G03 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Root alone commits and executes the single formal G.

**Goal:** 应用已独审的私有选择器修复并完成静态集成；按用户新增授权执行一次原规格正式G，真正通过后才接同版本完整回归。

**Architecture:** UI工具复制到版本化control-02，旧control/失败/marker完全不动，UI运行预算0。正式G复用已恢复且未运行过G的独立7b sourceRoot，在其原固定generation-01首次init；外部formal-G03标记只允许一次init→原G，无旧E02 boot替代或额外UI批次。

**Tech Stack:** pinned Node24.19.0/Git、原generation lifecycle/current G CLI、原v4协调器与proof、system CSC、node:test。

**Spec:** 用户本轮新增一次授权及其明确选择“先准备原规格G资格批次，再执行一次”；固定7b的tools/acceptance/sidecar-contention-{generation,proof,coordination}.mjs与原CLI；旧UI设计只用于候选修复，不作为正式G替代。

## Global Constraints

- 业务源固定7b59e84c4de3c500e41376752c944cc3a1739638；sourceRoot为E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件。已存在managed隔离，不新建/重建工作树。
- 旧UI01、旧正式G/E02、所有失败/标记/运行目录与主目录原25改动保留；不push。
- 新预算仅formal G=1，UI诊断=0；资格once使用wx，放在sourceRoot外。任何已启动阶段失败即保留停止，不更换根/清标记重试。
- 原profile ordinary-prepare-dispatch-immediate-v4、4格式、真实convert/initialize、60秒协调、所有请求/cleanup预算与双job专属观察器不变。
- 同一ordinary任务两清理区间严格30000<d<120000ms，Mprepare≤Ocleanup<Mprepared≤Ocleaned，双first-ACE先于同cleanup；全部原reader/proof义务必须通过。
- 不加hold/负载/padding/cache操作/命令重排；不把历史不同run、UI诊断或不同job拼接；不把已有产物复核写成新production build。
- 复用已核33项构建/5runtime和plain zod。原G内部scratch重编三Native并匹配5项pin仍强制执行；不重装Node依赖或额外重建production。
- generation ID与逻辑目录保持原generation-01（config4541B/SHA a75db16a28d75923583f7ce5e32f66989bf8f43e6d14dd027c2f9306d1c2e0f1）；formal-G03只是外部资格名。该source内generation当前不存在，首次建立新来源实例。
- 目标机功能复验等能开机；独立干净机/WB08/WB09与分发/生产门禁不自动提升。

## Review Focus

1. C02确实加载第二参options和新增helper；required pins包含helper，旧C01/config82/marker不变。
2. C02 canonical sourceRoot须与runtime/build收据字面相同；逻辑scope01保留，UI静态结果不发布执行配置。
3. 正式G外层只允许原init与无flags原G；原scope/profile/fixtures不变，旧Q2固定boot不能借用。
4. once先于init，init非零不得调用G；G非零/exit2原样保留。不会因新外部标签重置失败次数。
5. reader、assertCurrentContention和独立同job复算全部通过才能接full，core或四格式业务单项通过均不足。

## Files and Interfaces

- W2 = E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件。
- C02 = W2/artifacts/WB-08/RG64-20261024/batch-observation-01/control-02；从C01独立复制但排除config.actual.json。
- 复用候选 = 主目录artifacts/WB-08/closeout-20261031/dialog-interface-fix。
- 新记录 = 主目录artifacts/WB-08/formal-g03-20261031；授权/spec/admission/control-lock/once/execution分别独占新文件。

### Task 1: Apply reviewed UI candidate, static integration only

- [x] Root保存C01原字节清单，独立复制C02（不含运行配置）。
- [x] 应用已核main.after和dialog-interface；使用真实source-options夹具/既有候选红绿，增加helper缺pin、C01路径混入、canonical sourceRoot与收据字面漂移的红测。
- [x] 只修改C02 prepare-scene及测试：receiptTask01与预备attemptTask02分开；run/materials/marker02白名单；required10包含helper。运行全部C02纯测试、语法/惰性import和只读实物集成。
- [x] 不写config.actual、不创建UI marker、不启动Electron。独审后Root本地提交。

### Task 2: Formal G qualification preparation

- [x] 以原目录与旧标记pin保存本次授权；限定formalG=1/UI=0。
- [x] 新薄外层控制spec/admit/run：固定source7b、Node/Git/CSC、原config、原入口、fresh generation/TEMP/recordRoot、原样本和既有runtime/build复核来源。
- [x] TDD覆盖错source/config/profile/flags、旧generation/once碰撞、init失败G=0、G退出2不改绿、执行总次数1；真实admit只做文件/元数据/纯导入/路径投影，不初始化模型或Native。
- [x] 复核当前runtime目标身份/精确集合、33构建raw、原源码/锁闭包、3原fixture和PDF生成器raw、235/259路径预算、系统CSC及新TEMP owner。原件或身份变更必须定因后补相关raw核验，不泛化沿用旧通过。
- [x] 新鲜独审，Root提交全部控制及准入事实；停掉本任务其他准备IO，确认产品Native和Git后台维护为空。

### Task 3: Root single original G and strict review

- [x] wx claim qualification-once（绑定授权/spec SHA/source/config/toolchain），创建自有TEMP与日志。
- [x] 同source cwd、同Node且无loader/test注入，执行 `tools/acceptance/generation-lifecycle-cli.mjs init --root <sourceRoot>`；保存原始stdout/stderr/close，非零即停。
- [x] 仅一次执行 `tools/acceptance/run-sidecar-contention.mjs`，不传flags，不改变原producer/worker/proof；保存真实parent/child与外层终态。
- [x] 原G为0时，用同root原 `readCurrentContentionInputs({sourceRoot})` + `assertCurrentContention(input)`；独立核同run/profile/four-format/初始化/双权限/时钟/清理。非零、未复现、缺证或reader拒收均保留失败，不接full。
- [x] 原始receipt/events/parent stdout/stderr/terminal、外层日志、关闭后检与独审封存并Root本地提交。

### Task 4: Conditional same-version full

- [ ] 只有Task3正式G通过，才按该source版本核最终候选、完整依赖/所需历史输入和原canonical隔离full入口；不直接借旧full结果。
- [ ] 依序补当前候选所需前置并只跑约定的一次同版完整回归，保留非零/原始失败；按实际结果收尾，不提前提升WB08/干净机/目标机/WB09。

## Ledger

初始：Task1已获候选与8项绑定纯测；C02未创建。Task2两个独立只读审查确认现source可直接原G，无需重装或production重建。Task3尚未claim/init/G；Task4受正式G前置阻止。

最终：Task1/Task2已完成，修复cf1a1d93，准备6c2e89c2。Task3唯一G自然exit1，run4748b7e4-e26c-43a5-ae28-8f3f81f801c6，原收据ordinary-txt/ISOLATION_REQUIRED，正式独审FAIL，原reader拒绝。60原件/64ZIP成员逐件回读、8/8封存守卫，G/full/WB08/WB09均false。Task4前置失败，未启动；目标机与干净机仍待。
