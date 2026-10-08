# WB-05 全业务接线、发布与正式复验实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [ ]`). 用户已明确授权连续完成全部任务；不得完成一个内部阶段后等待再次确认。

**Goal:** 完成全部案件业务读写与 UI、Main 最终发布/签署/受控授权、显式副本迁移，并以当前来源完成 WB05-11/12 正式复验。

**Architecture:** 在 46ca062 的可信工作区注册及容器对账上增加显式受信存储会话，全部消费者通过同一受保护快照读写。追加协议保持独立 version 2 台账并跨协议拒绝 token 复用；发布使用原生持有源/目标材料并首建后继。v1 只读，新副本经过 worker 新身份重加密及验证后登记；默认产品入口只在完整链可用时启用 v2。

**Tech Stack:** Electron/TypeScript/Zod/React，NativePathBroker C#，隔离 Python worker，真实 Windows/IPC/包验证。

**Spec:** [已批准详细设计](../specs/2026-10-07-wb05-content-activation-design.md) §2–§11；用户最新指令明确全部后续范围。BASE 46ca062。

## Global Constraints

- 已有 44 个无关 tracked dirty 状态和既有 untracked 历史保留；只精确暂存本轮文件。每项完成配测试、操作日志和本地 commit，不推送 GitHub。
- v2 根只能来自 WorkspaceStore 持久注册的 identity/epoch/format SHA；发现磁盘锚点不能重新授信。普通未绑定 broker 仍拒绝 v2。
- 固定前驱/旧对象/候选内容至激活结束；一个前驱一个首建槽位；错误链不回退，已激活不删除，清理须持久所有权及实际身份。
- 单资源最长 4096 条；发布最多 512 材料、单文件最多 1048576 字节；原生保护不得为性能降级。量测最坏链/材料的句柄、时间、内存。
- 审计追加/不可变逐文件留痕不改为容器协议；独立追加台账仍严格版本化，不能把容器 version 3 交给旧 schema 解析器。
- 发布边界为精确清单允许集合；未知文件不能进入签署/授权。v2 禁用直接发布根目录授权和物理 current.json。
- v1 原件只读；显式迁移由 worker 旧身份认证解密、新身份/新盐/新口令重加密。Main 不接明文/口令持久化，不继承旧复核/签署。
- 无网络服务、Trusted Access 或全局权限调整。普通 Windows 原生检查按既有授权流程；原生测试串行，不与其他原生队列并发。
- 最终来源冻结后不编辑/重建；检查 exit/skip/cancel/cleanup/源码及二进制绑定。历史回执不改身份，不与新测试相加，不宣称生产就绪或进入 WB-06。

## Review Focus

- 真实 v2 controller body 读取多个资源、追加动作与容器交替：不能死锁、读旧固定路径或忽略另一协议的 token。
- 工作区注册被替换、台账被删、候选缺少归属、清理/关闭失败：不能重新授信或重复执行，未知结果必须保留操作身份。
- 发布准备后源/目标内容变化、额外名称及错误 predecessor：必须拒绝越界成果，未知额外项不进入允许集合。
- grant 存续时换头、签署依赖跨代、真实 AppContainer 尝试私有/未激活路径：只准同一已激活清单快照。
- 迁移口令/认证失败或中断、源字节变化、旧客户端打开新副本：原件不改，失败副本不登记，重加密身份与历史展示正确。

## Task 1: 可信业务存储会话与双协议台账

**Files:** 新建 `desktop/electron/case/case-storage.ts`；调整 `generation-commit-store.ts`、`commit-store.ts`、`append-store.ts`；`case-controller.ts`/共享 IPC 契约保留待确认操作编号；新增 `tests/product/wb05-case-storage.test.mjs`。

**Interfaces:** `withRegisteredCaseStorage(context,operation)` 固定可信根，绑定已有 Native broker；普通固定路径入口仍拒绝未绑定 v2。容器 body 的读取使用该次所有资源的保护快照。`readCaseLedger` 为只读证据投影；append 的磁盘 ledger 独立且 seq 连续，容器/追加相互校验 token 与版本。inspect 不写；mutating reconcile 才补终态。

- [x] RED：六资源/七动作、resolve 共槽、body 内跨资源读取、重放、身份/根拒绝、追加交替/跨协议 token/台账损坏；新增结果待确认编号契约 RED。
- [x] 实现统一会话和独立追加账本；只读 inspect 不补账，写入才对账；保存待确认编号到响应/任务 unknown。旧 v1 低层保留，产品只读切换在 Task 6。
- [x] 相关原生测试最终 53/53、来源前后 12 项一致、新增临时目录/PathBroker 进程 0；typecheck/lint/schema exit 0。回执 `artifacts/WB-05/business-storage-verification.json`；仅限此阶段，本地提交后继续 Task 2。

勾选的当前验收覆盖由 Task 8 正式结果确认；开发阶段的 RED 过程仍按历史检查点保留，不以本次 GREEN 回填旧失败运行。

## Task 2: 全部案件业务消费者及映射审计/恢复

**Files:** `case-controller.ts`、`review-readiness.ts`、workspace context；`release-audit-engine-session.ts`、`release-recovery-engine-session.ts`、`release-recovery-intent.ts`；Python sensitive container/verify/recovery 和 worker 必要契约；实际测试文件按模块导航定位。

- [x] 当前来源正常/拒绝对照：真实 v2 策略→扫描→归并/决定→映射密文→复核/批量/人工→区域→预览确认→计划上下文；掉账/跨代拒绝及重新打开。
- [x] 全部控制器 readCommitted/追加、导入、模块权限、审计和恢复密文读取接入受信会话。读取保留同代容器/台账句柄；v2 不再直接读 mapping.json；恢复输出沿用独立受控恢复协议，不能误作六个活跃容器之一。
- [x] 隔离引擎和控制器接线 GREEN、变异拒绝/正常对照、静态检查、日志及本地提交。

**历史接线检查点（最终门槛由 Task 8 补齐）**：本轮最终限定整组 95/95、exit 0，实际包含完整文本扫描/归并决定/加密/复核/批量/人工链（负向筛选未排除带文件名前缀的测试，原命令与日志保留）；23 份来源前后摘要一致，新临时根/原生进程 0。密文审计与受控恢复独立整组亦已通过。图像区域/预览确认、UI、发布、授权、迁移及最终冻结复验仍为必需门槛，不登记 Task 2 全产品完成。接线检查点提交后继续 Task 3。

## Task 3: 发布代次、原生材料构建与保护快照

**Files:** 新建 `desktop/electron/release/publication-generation-store.ts` / `publication-snapshot.ts`；扩展 `desktop/native/GenerationLeases.cs` / `PathBroker.cs` 与 `native-broker.ts`；共享/Python 激活清单契约及针对测试。

- [x] 当前来源正常/拒绝对照：实际源/目标句柄、精确允许集合、内容变化/多链接/路径别名/竞争后继拒绝、正常激活、历史回滚、缺损不回退。
- [x] Native 一个请求内固定所有候选和祖先、首建最终材料/清单并同句柄验证、最后首建 publication 后继；不移动整个目录。
- [x] 所有权与中断恢复、最大 4096 链/512 材料资源量测；真实原生串行 GREEN、构建复现及本地提交。

**历史发布基础检查点（最终门槛由 Task 8 补齐）**：单次 Native 目标事实重建清单、前驱/激活对象核验、首建最小 DACL、按原句柄按需读取、历史回滚和归属清理已限定验证。33/33、最大容量 1/1、Python 5/78/38 项均 exit 0，28 项来源前后一致、清理 0。完整业务/UI/真实 SID/中断攻击复验仍待后续 Task 4–8；此处不宣布 Task 3 全产品门槛完成。

## Task 4: Main 发布计划/提交/回滚/接管

**Files:** release engine/publish/plan/recover/rollback/adoption/pointer-intent 控制器和 session；Python publish/atomic_release、sidecar_worker 与边界测试。

- [x] 当前来源正常/拒绝对照：prepare 不能自证发布、依赖头漂移、候选内容变化、真实阶段停止后一次对账、已激活后取消不删成果。
- [x] worker 只准备私有候选；Main 预建并记录候选叶身份，校验独立计划/允许材料和全部案件头、Native 提交、独立观察后回执；被动状态不写 current.json。旧路径写入口识别格式并拒绝。
- [x] 限定发布/回滚、显式重新校验接管/归属丢弃及缺损拒绝检查通过。回执 `artifacts/WB-05/publication-integration-verification.json`：相关 169/169、真实隔离准备 1/1、Python 6/5/6/1，静态/契约检查 exit 0，642 份来源一致，新根/原生进程 0。保存本地检查点后继续 Task 5。

历史范围说明：此处恢复检查使用持久停止作业夹具，未替代真实进程终止、取消后已激活成果保留或全业务正式复验；第一项中的这些门槛仍待 Task 8。候选归属记录完成前的未知对象保持不删；受控 current.json 投影随 Task 5 授权接线。

## Task 5: 同代签署与受控 Agent 授权

**Files:** release sign job/session/controller/intent、access engine/controller、path-grant-service；Python signature/agent_access/release_allowlist、Agent 指引与测试。

- [x] RED：签署绑定 epoch/head/manifest/plan，换头时授权失效；真实 SID 不能读私有状态、未激活目录或额外名称；允许文件读取正常。功能检查点通过，最终冻结复验仍在 Task 8。
- [x] v2 签署独立 schema，签署/授权全程持有同代材料；不授整个发布根，不使用目录枚举/通配读取；撤销/到期释放。
- [x] 真实授权/签署变异与正常对照 GREEN，源码/契约/生产者更新，日志及本地提交。

**历史签署后端子检查点（最终门槛由 Task 8 补齐）**：独立 v2 schema/pin 与纯引擎绑定 workspace/epoch/head/plan、实际清单及材料；Main 同代保护、最终案件头复核、跨协议 token 排斥与丢回包对账已接线。Python 新旧签署 91/91，相关通道/控制器/导航 56/56，Main 当前五项 5/5、实际宿主请求校验 1/1；真实 v2 隔离计算失败后定向复验 1/1。旧链在前次组合检查通过，组合仍保留最初 v2 失败，不改写成整组通过。本阶段非来源冻结正式复验；授权/到期释放、完整生产者及 UI 仍待完成。

## Task 6: 产品 UI、v1 只读及显式副本迁移

**Files:** workspace contract/controller/store、preload/register、WorkspacePanel/App/业务面板；新 migration coordinator/session/journal、worker 重加密操作、相应 TS/Python/UI 测试。

- [x] RED：新版默认创建 v2；v1 产品写入口拒绝并展示只读/迁移；明确选择目标和旧/新口令，取消不改源。低层兼容夹具保留显式 v1 writer。
- [x] 新身份随机盐/nonce 重加密只在 worker；复制允许原材料和只读历史，不继承复核/签署；最终目标认证及 provenance 校验后才登记。来源最多 2048 个受保护文件、每个原材料/历史材料最多 32 MiB；超界拒绝，不截断迁移。
- [x] 中断/错误口令/源变化/旧客户端拒绝矩阵与重新扫描提示通过；真实迁移 UI 控件/截图使用受控 IPC 响应，真实 Main/Native 迁移独立验证，二者范围分列，不宣称打包迁移 UI 全链路。静态/导航/日志及本地检查点已完成；当前来源由 Task 8 复核。

## Task 7: 一次独立整体复审和重要问题修复

- [x] fresh 只读 reviewer 审查本计划完整改动与 Review Focus；不与原生检查并发运行原生。基线 46ca062..5b84c05，5 项 Important，无 Critical/Minor。
- [x] 分级复核，Critical/Important 仅一轮 TDD RED→GREEN 修复，延期 Minor/全部 rulings 记录；整组 GREEN，不请求重复复审。修复组 47/47，定点补充 6/6；类型/lint/schema exit 0。最终来源冻结在 Task 8 工具和全部测试就绪后执行。
- [x] 维护每项来源及本地提交、冻结最终候选源码/二进制。2026-10-08 当前完整包 4ddf7ccc 四阶段正常退出，303 项来源/358 项交付内容严格核对通过；ZIP 摘要 75731a69bfbb013b…，来源冻结后进入 Task 8 新的完整回归。

## Task 8: 当前来源 WB05-11/12 正式复验及交付

**Files:** `tools/wb05/` 正式生产者/严格登记器/看板、`tests/product/` 证据反例、WB-05 文档/任务状态和操作日志。

- [x] 先旧失败反例与新的实际保护动作正常/拒绝对照；全消费者、真实 IPC/隔离/打包链、取消/崩溃/授权/迁移和精确清理。
- [x] 复验前重采仍适用于当前功能的来源失效证据；v1 八阶段发布、直接文件系统授权及旧签署窗口等已被 v2 产品协议替代的回执，按 d107490402575f937692a7cbe052f3b28731cdc1 冻结版本核验，仅登记历史证据完整性。历史核验须同时要求当前 v2 真实包全链及实际源码/构建/包摘要一致，不能以旧回执替代当前 v2 正常/拒绝、取消/崩溃/迁移或完整回归；正式总回执分列两类范围。
- [x] 本次候选完整所需回归、lint/typecheck/schema/导航及原生构建复现；前后源码/二进制/包绑定一致，exit 0、无超时/取消/异常跳过/新残留。
- [x] 真实断电试验与进程终止分开记录；不能获得实测则保留设计既有断电持久性限制，不能捏造通过。
- [x] 严格登记 WB05-11/12 当前结论，保持历史回执不变；更新看板、截图、任务状态与日志，本地提交；未满足任何要求则明确保留未收口。


### Task 8 历史检查点（2026-10-09，f5ad530f incomplete）

正式运行 f5ad530f 绑定 ef658ff，六类回归 413/413 项文件检查、3,483/3,483 用例及 20/20 收口检查通过，类型/lint/schema 均 exit 0；1,357 项来源前后相同，原生进程为零。但最终出现 Node 编译缓存及 wb03 恢复副本两处新临时项，总验收保持 incomplete、closed=false，失败目录和原始回执保留。修复仅覆盖三个 QA 文件：Node 缓存置于预建自有缓存根，恢复副本使用身份绑定目录及 after 清理，新增实际 Node 缓存和恢复场景反例。修复前 2/2 失败对照、修复后串行相关检查 77/77；实际三项静态检查在独立 Temp 内均正常退出，根和缓存删除。产品及当前包 303 项来源未变；下一步重新冻结并执行正式复验。 Task 8 勾选仍须严格总回执和外层清理共同通过。真实断电未实测。

### Task 8 当前收口（2026-10-09）

正式运行 `6df70263-514d-49f8-a68a-bf1e6c21698f` 绑定 `39217c0`，六类 fresh 回归 413/413 文件、3,485/3,485 用例、20/20 收口自检，四项步骤及外层进程均 exit 0；1,357 项来源一致，原生前后为 0，自有根/缓存删除，无新残留。严格当前核验 current=true、closed=true；WB05-11/12 正常/拒绝对照及全部见证通过。当前实际包 303 项来源/358 项内容有效。前置历史 v1 回执仍只登记冻结历史完整性，本次 v2 正常/拒绝及实际包独立核验。迁移 UI 与实际 Native 迁移范围分列；真实断电未实测，继续 powerLossTested=false、productionReady=false。文档/看板和截图已同步，收口回执随本地提交保存，不进入 WB-06、不推送 GitHub。
