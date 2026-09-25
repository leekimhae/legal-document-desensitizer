# WB-04 发布、签署、恢复与 Agent 读取设计及验收矩阵

**状态：待用户审阅批准。未获批准前不实施。** 本文件是收口任务书 §2.5 要求的"可审阅材料"，**不是完成状态**，也不构成任何验收结论。

任务书对应：WB-04（[收口任务书](WorkBuddy交付收口任务书.md) §3），依赖 WB-03（已完成自有范围，见 [WB-03 收口核验](verification/WB-03-收口核验.md)），对应 T07.1–T07.5、T08.1–T08.4。
源码基线：HEAD `6d81efe`（`WB-03: close safe image and review readiness`）。本轮只产出本文件与一条操作日志，**不改产品代码、不新增 IPC、不重建原生宿主、不动门禁、不 push**。

> **读表纪律（与 WB-02／WB-03 同源）**：①"有实现"≠"有读数"；②"归在别处"≠"本轮不用做"；③本文件的任何计数都不作判据，判据是 §6 能逐条写出具名测试与失败模式。

## 1. 起点读数（每条可复算）

| # | 读数 | 复算（均在基线 `6d81efe` 上执行） |
| --- | --- | --- |
| 1 | **`release:v1` 信道已声明、14 个动作名已 pin，但零动作可应答** | `desktop/shared/release-contract.ts:19-21` 是动作闭集；`:41-42` 的请求只允许动作名、`:49-51` 的响应**只有失败支**。`grep -rn "releaseChannel" desktop/electron/` ⇒ **0 命中**（无控制器、无处理器） |
| 2 | **发布链四段引擎在 Python 侧完备，Main 一次都没调用** | `python-core/desensitizer_core/publish/` 六个模块（`safe_markdown` 999／`agent_index` 877／`release_allowlist` 697／`atomic_release` 1523／`agent_access` 1212／`__init__` 61 行）。唯一调用方是 `tools/review/*_harness.py` 与 `tests/product/*-contract/acceptance-contract.test.mjs`；`grep -rln "publish/atomic_release\|publish/safe_markdown" desktop/` ⇒ **0 命中** |
| 3 | **引擎只有一个方法表，且它是 7 个 case 方法** | `sidecar_worker.py:59-61` 的 `_CASE_METHODS` 7 项；`desktop/native/SidecarHost.cs:289` 的 `IsCaseMethod` 硬编码同样的 7 个名字；`desktop/shared/sidecar-contract.ts:49-63` 的判别联合同 7 项。**发布组没有任何一个方法** |
| 4 | **宿主完整性绑定 43 条，且不含 `publish/`** | `tools/windows/build-sidecar-host.mjs:37-40`：2 份运行时清单 ＋ `sidecar_worker.py`＋`markitdown_adapter.py`＋`markitdown_runtime.py`＋`pythonModules('sensitive')`（38 个 `.py`）＝ **43**；盘上 `out/native/SidecarIntegrity.cs` 实测 **43** 条、`publish` 命中 **0**。⇒ 改 `sidecar_worker.py` 必须重建宿主；改 `publish/*.py` **当前不进绑定** |
| 5 | **"能不能发布"的只读判据已经接通，只是没人执行它** | `review.readiness`（`case-controller.ts:1244-1293`）在案件锁内复算策略／扫描／分组／最终计划／预览／安全图片清单，返回 `ready`＋固定顺序 `blockers`；闭集 10 名见 `desktop/shared/review-readiness-contract.ts:4-8`。⇒ 发布阻断的**事实来源已存在**，缺的是**发布入口重算并据此拒绝** |
| 6 | **Agent 授权读取的原语已存在、无人使用** | `PathGrantService.grantAgent`（`path-grant-service.ts:107`）＋`publication` 资源（`:89`）＋`acl('read')`；`grep -rn "grantAgent" desktop/` ⇒ 只有服务自身与测试。发布根名＝`02_Agent脱敏材料`（`vault.py:74`） |
| 7 | **WB-02 已把提交与幂等机制做完** | `commit-store.ts`：`withCaseLock`（:382）／`commitReplace`（:221，`pending` 先于产物）／`appendLine`（:195，`writeNew` 与 `append` 分离，带 `expectedBytes`＋`expectedDigest` CAS）；`PathBroker.cs:168-194` 是 CAS 的原生实现；`COMMIT_KINDS = ['replace','append','append-files']`（`idempotency-ledger.ts:35`）。⇒ 签署的**写盘机制齐备**（判定在引擎、写盘在 Main 的形态可落地），**缺的是发布域的动作与处理器** |
| 8 | **签署台账的残余竞态仍在，归 WB-05** | `signature.py:761-821`：`_checked_ledger_path` 最后一次检查（:811）与 `open(target,'a')`（:813）相隔 2 行，写盘不走原生句柄。WB-01 §5.4 已定型消除方案，实施归 **WB-05**；WB-04 **不得**宣称"竞态已消除" |
| 9 | **U13 是 WB-01 明确留给 WB-04 的待裁定项** | `WB-01-接线与权限设计.md:1875、1933`：`recovery.run` 的产物侧绑定两条候选（甲 同伴文件／乙 容器化）**都未被选**，撕裂窗口也**未被接受**，"由你裁定（WB-04）" |

## 2. 边界：WB-03 交出什么，WB-04 从哪里接手

| 项 | 归属 | 依据 |
| --- | --- | --- |
| 律师决定、批量、人工规则、安全 PNG、`review.readiness`（只读） | **WB-03 已交付自有范围** | `WB-03-收口核验.md`（1019/1019、安全页重启前后同摘要、就绪判据已接通） |
| 在**实际发布入口**重算并执行阻断（含"无当前安全图片"阻止图片发布） | **WB-04** | 任务书 `:77-78` |
| 原子发布、允许列表、索引、安全文本、签署、Agent 授权读取、受控恢复、审计读 | **WB-04** | 任务书 `:82-91`；`WB-03-收口核验.md` 末段 |
| 路径竞态消除（`ledger-append-race`／`ledger-cas`／`ledger-lock`） | **WB-05**（不在本轮） | WB-01 §5.4、§6.2 |
| 便携包重建与生产包旅程、正式案件门禁 | **WB-07／WB-08／WB-09**（不在本轮） | 任务书 §3 |

**本轮不做**：不新增云端能力、不改运行时／模型版本、不做全盘扫描、不开启 `productionReady`、不给"强制允许"开关；不因路径防护失败而放宽门禁。

## 3. 设计

### 3.1 发布：`release.plan` → `release.publish`（＋`release.status`／`release.rollback`／`release.recover`）

**落盘面（既有，不改形状）**：发布根 `02_Agent脱敏材料` 下的 `AGENTS.md`、`current.json`、`current.json.next`、`versions/<uuid>/`（含 `manifest.json`、`safety-report.json`、`案件材料索引.md`、`documents/`、`tables/`、`assets/`）、根专属发布日志 `.CaseRedactor.publish-state.json`、版本台账 `.CaseRedactor.release-ledger.json`（`atomic_release.py:100-116`）。这些由 `agent-policy.ts:16-35` 的固定策略逐路径允许，**策略只读、不可由调用方加载**。

**两段式（沿用 WB-03 的 `region.final-plan` → `region.render` 形态）**：

1. `release.plan`（**只读**）：Main 在案件锁内调用与 `review.readiness` **同一个** `deriveReadiness`，得到 `blockers`；**阻断项非空时仍返回成功但 `publishable:false`**（"还没准备好"不是错误，与 `scan.receipt` 的既有取舍同族）。`publishable` 为真时，引擎按既有依赖顺序产出三份计划与摘要：允许列表计划（`release_allowlist`）→ 安全文本＋安全报告（`safe_markdown`）→ 索引（`agent_index`）；响应报**摘要与计数**，不回传任何正文。
2. `release.publish`（**写**）：请求带 `planDigest`＋`reviewer`＋`clientToken`。Main 在锁内**重算** readiness 与三份计划摘要，逐项与请求携带的 `planDigest` 比对：不符 ⇒ ＋`SENSITIVE_RELEASE_PLAN_STALE`（既有码）。通过后调用引擎的 `atomic_release.publish(agent_root, release_id, fill, provenance, checkpoint)`，其中 `fill` 的输入就是刚重算出的那份候选（引擎侧一次算、一次写），`provenance` 三项取自三份计划的摘要（`sourcePlanDigest`／`indexDigest`／`reportDigest`，`atomic_release.py:193`）。

**"失败即关闭、旧可用版本不被半成品替代"由引擎的既有顺序保证**（`atomic_release.py:1078-1135`）：日志先于候选、版本改名先于日志记账、指针最后替换、历史最后追加。**Main 不新增第二套"发布顺序"**。

**检查点闭集的一处更正（声明不符先判哪边错）**：WB-01 §4.2.2 第 2 行写"四个检查点读数"，而引擎的常量是 **8 个**（`CHECKPOINTS = ('staging-created','candidate-filled','candidate-prepared','version-committed','pointer-written','pointer-switched','instructions-written','done')`，`atomic_release.py:159-167`）。**判据（引擎常量 ＋ 已被 `run-atomic-release-acceptance.mjs` 绑定的崩溃矩阵）强于设计文档里的一格概括** ⇒ 以 **8 个**为闭集，进度阶段名在**宿主与 worker 两处**各自闭合（沿用 `SidecarHost.cs:319` 对 `progress.stage` 的既有做法）。验收台**必须从引擎的 `contract()` 读这张表**，不得自带一份。

**`release.recover` 幂等、不报错**：引用完整优先；指针悬空而恰好一个候选才补指针；两个候选 ⇒ 拒绝且**整棵树一个字节不改**（既有 T07.4 语义，本轮只是把它接到 IPC）。

### 3.2 签署：`release.sign`

**绑定四件事**：该 `releaseId` ＋ 同一份 `manifestSha256` ＋ 该版本的安全报告 ＋ **当时的有效复核状态**。请求：`releaseId`、`manifestSha256`、`safetyReportDigest`、`reviewer`、`clientToken`。

**形态＝"判定在引擎、写盘在 Main"**（WB-01 §5.4 已定型本项）：
- 引擎只做**纯判定**（无 I/O）：解析台账、算 clash、生成待追加行；拒绝 `SENSITIVE_SIGN_LEDGER_INVALID`／`SENSITIVE_SIGN_ALREADY_SIGNED`／`SENSITIVE_SIGN_REPORT_ABSENT`／`_REPORT_DRIFT`／`_REPORT_BLOCKED`。
- Main 用 **WB-02 已建成的** `appendLine` 形态写盘（`writeNew` 用于首次创建、`append` 带 `expectedBytes`＋`expectedDigest` CAS），**判定用的读与写入用的句柄在同一段临界区内**。本项只需把 `commit-store.ts:195` 的单一用途（幂等台账）泛化为"任意具名产物的 CAS 追加"，**不新增机制**。
- 三道重复签署防护＝锁内 clash ＋ CAS ＋ 幂等台账（WB-01 §5.4.1），**但"竞态已消除"的结论只能由 WB-05 出具**。

**口径**：`reviewer` 是**复核人标识**，不是身份认证、不是密码学签名（任务书 `:87`）。响应**不含正文**（`signature.py` 的 `RECORD_FIELDS`／`FIELD_RULES` 已把这条写进契约）。

**报告漂移与旧批准**：报告内容或发布版本被改写 ⇒ 签署具名拒绝；已签版本**不可改签**（第二次同 `releaseId` ⇒ `SENSITIVE_SIGN_ALREADY_SIGNED`），新事实只能签**新版本**（WB-01 §4.9 的失效表：已发布／已签署**不失效**）。

### 3.3 Agent 读取：`access.grant` → `access.read` → `access.revoke`

- `access.grant`：Main 用既有 `grantAgent`（`path-grant-service.ts:107`）签发**只读**授权，资源＝**当前指针指向的那一版**（`versionSelection: 'current-pointer-only'`）。响应报授权摘要与到期时刻。`ttlMs` 有上界、写死在契约里。
- `access.read`：请求是**发布根内的相对路径**，由引擎的 `agent_access` 做白名单判定（`INTERNAL_NAMES`／`STAGING_PREFIX`／`ROOT_MARKERS`，`agent_access.py:101-113`）并**拒绝内部记账名**。原件、映射、恢复缓存、内部台账、未发布版本一律不在可读集内——**判据是引擎的具名拒绝，不是路径前缀比较**。
- `access.revoke`：撤权；清理失败即报 `PATH_RECOVERY`（不静默）。
- **渲染层永远拿不到绝对路径**：D15 口径（回报里不出现盘符／UNC／`..` 段）沿用 WB-01 §3.1。

### 3.4 受控恢复：`recovery.warning` → `recovery.confirm` → `recovery.run`（＋`audit.read`／`audit.verify`）

- `recovery.warning`：由引擎的**五项事实**渲染警示（`WARNING_FACTS`／`WARNING_TEMPLATES`，`recovery.py:87-101`）＋ `warningSha256`。
- `recovery.confirm`：`warningSha256` ＋ `warningText` 回传比对；签发**一次性** `grantId`。同会话重复确认 ⇒ `SENSITIVE_RECOVERY_CONFIRMATION_REPLAY`。
- `recovery.run`：`grantId` ＋ `clientToken`。**凭据在任何秘密产生之前即标记 `spent`**（`recovery.py:355-357` 的既有顺序，**不改**）；失败是关闭而不是可重试。响应只有计数／目标／摘要，**无明文**。
- **恢复明文的三条硬约束**：① 不经渲染进程（WB-01 已批准为强制边界，不做可切换设置）；② 不进入发布根 `02_Agent脱敏材料`（引擎侧 `classify_target` 既已拒绝）；③ **不进入日志／审计正文**。目标目录由 **Main 生成**（案件内固定目录），**渲染层不得传入任意路径**——这一条是本项与"越权读取"验收直接挂钩的设计选择。
- `audit.read`／`audit.verify`：读既有 `04_审计与恢复/audit-log.jsonl` 与三类完整性断言；**审计的追加仍留在引擎**（迁到 Main 属 WB-05，WB-01 §5.4 末段）。本轮**不新增审计写入方**。

### 3.5 权限、数据边界与失效（复用既有批准，不重立）

| 项 | 规则 | 出处 |
| --- | --- | --- |
| 调用权限 | 全部动作下限 `W`；`W·案` 要求 `workspaceId` 与活动工作区一致；`recovery.run` 另需一次性凭据 `W·凭` | WB-01 §4.2 |
| 写动作三项公共权限 | 带读过的摘要 ＋ `clientToken` ＋ `workspaceId` 一致；缺一即 `INVALID_REQUEST`（不进处理器） | WB-01 §4.7.1 |
| 失效传递 | `D`／`R`／`G` 任一变化 ⇒ **预览、发布批准、`scopeDigest`** 失效（已发布版本与已签署记录**不失效**） | WB-01 §4.9 失效表 |
| 旧批准 | **不沿用**：`release.plan` 的 `planDigest` 是唯一批准凭证，发布时重算比对 | WB-01 §4.9.3 ＋ 本文件 §3.1 |
| 安全图片 | `imageState ∈ {missing,stale}` ⇒ `IMAGE_NOT_RENDERED`／`IMAGE_STALE` 阻断；**只有标记或预览遮罩时不得称为安全出图** | WB-03 交付要求第 4 条 |
| 新增落盘面 | **本项不新增任何落盘面**：签署台账、审计日志、恢复产物、发布区全部已存在并已登记 | WB-01 §4.9.4 的白名单表 |
| 会话与切换 | 信道与 `case:v1` **共享同一个** `CaseSessionRegistry`；切案须"先取消、再回收、才改代数" | WB-01 §4.11 |

### 3.6 必须新增的面与代价（供批准时一并确认）

发布域的动作**没有任何一条能不复用引擎**：材料净化、索引、允许列表、原子切换、读取白名单、恢复判定与审计都在 Python 侧。产品唯一的引擎通道是 `SidecarHost → sidecar_worker.py`，因此必须新增固定方法。

| # | 面 | 改动 | 判据／代价 |
| --- | --- | --- | --- |
| 1 | worker 方法表 | `sidecar_worker.py` 新增发布组方法及其参数／结果校验（与 `_CASE_METHODS` 同族、不同表） | 该文件在完整性绑定内 ⇒ 必须重建宿主（下一行） |
| 2 | 原生宿主 | `SidecarHost.cs` 放行新方法名、参数形状、结果形状与**进度阶段闭集**（`IsCaseMethod`／`ValidateCaseParams`／`ValidateCaseResult` 三处，`SidecarHost.cs:282-322`） | 本机可编译：`pnpm build:native` 四份产物（path-broker → sidecar-host → mineru-host → **secret-prompt**），漏一份会让台子静默停住 |
| 3 | 完整性绑定 | **建议把 `pythonModules('python-core/desensitizer_core/publish')` 加入 trusted（43 → 49）** | 理由：发布是唯一把材料写进 Agent 可读区的路径；当前绑定覆盖 `sensitive/` 却不覆盖 `publish/`，等于最关键的模块可被替换而绑定不变。代价＝改 `build-sidecar-host.mjs:37-40` ＋重建 |
| 4 | 跨语言契约 | `desktop/shared/{release,atomic-release,agent-access,agent-index,release-allowlist,safe-markdown}-contract.ts` 与 `sidecar-contract.ts` 的判别联合扩项；`contracts/ipc/release-request-v1.json`／`release-response-v1.json` 重生成 | 判据：`pnpm schema:check` exit 0；**不得手改 pin** |
| 5 | Main 侧 | 新增发布控制器（与 `case-controller` 同族：`handle(raw, alive)` ＋ `cancelActive()` ＋ 共享会话）；把 `appendLine` 泛化为"任意具名产物的 CAS 追加" | 复用既有锁／台账／幂等机制，不新造 |
| 6 | Renderer 侧 | 第四座冻结桥 `caseRelease` ＋ 发布阶段的四个标签页（发布／签署／授权读取／恢复），文案与类名取自 `shell-model.ts` 与既有面板，**不新增配色、不改 `styles.css`** | 与 WB-01 §2.2 的线框一致 |
| 7 | 测试与运行器 | 见 §6；新测试文件**全部登记进 `tools/regression/categories.mjs`** | 登记后 `MEMBERSHIP` 各文件只允许出现 1 次 |

**已知的连带代价（必须事先说清）**：改建宿主后，**凡是绑定到 `sidecar_worker.py`／`publish/`／`SidecarHost.cs` 的既有证据全部过期**，须按 §6 的清单重跑；`contracts/ipc/*.json` 与 `contracts/publish/*.json` 的 pin 份数变化须同步登记。

## 4. 待你裁定的事项

**P1（U13，WB-01 明确留给本项）——`recovery.run` 的产物侧绑定。**

| 支 | 做法 | 代价 |
| --- | --- | --- |
| 甲 | 同伴文件 `recovered-mapping.commit.json`，不改引擎 | 撕裂窗口**保留**（两个不同路径的文件不可能被同一次改名提交），与"提交点＝一次使结果可见的写"直接冲突 |
| **乙** | 容器化：`recovered-mapping.json` 内容改成容器，写入方是引擎（要改 `recovery.py:365-374`） | 改引擎 ＋ 重建宿主。**但宿主重建已是本轮必需项**（§3.6 第 1–2 行）⇒ **乙的边际成本比 WB-01 撰写时估计的低** |

**倾向乙**，并请你在批准时明确是不是"接受该撕裂窗口"（若不接受，只能走乙）。

**P2——是否把 WB-04 切成两次交接。** 本项含 14 个动作 ＋ 新增原生方法 ＋ 新面板 ＋ 新窗口运行器，明显大于 WB-03。
- 备选 A（**倾向**）：一次批准、两段交付——**WB-04a**＝`release.plan`／`publish`／`status`／`rollback`／`recover` ＋ `access.*`（发布与读取，含"旧批准／安全图片失效"阻断）；**WB-04b**＝`release.sign` ＋ `recovery.*` ＋ `audit.*`。两段各自独立提交与验收，**WB-04 编号在 04b 完成前不写"完成"**。
- 备选 B：一次做完再验。风险是大改动集中在一处，故障注入的归因面变宽。

**P3——发布阶段界面的标签页与文案**是否沿用 WB-01 §2.2 的线框（发布／签署／授权读取／恢复），不新增配色、不改 `styles.css`。

**P4——"可取消集合"里的发布动作**：WB-01 §4.5 把 `release.publish` 列为可取消。引擎的发布是"多检查点顺序写"，取消必须满足"整树回收"，否则报 `ISOLATION_REQUIRED`。请确认**取消语义按"取消＝整树回收"执行**（而不是"发出终止信号即算取消"）。

## 5. 与既有批准的关系（哪些是已批准方向，哪些是新需批准）

| 内容 | 依据 | 本轮是否需要新批准 |
| --- | --- | --- |
| `release:v1` 信道、14 个动作名、失败闭合 | WB-01 §4.1／§4.2.2（2026-09-18 已批准信道划分） | 否 |
| 恢复明文不经渲染进程 | WB-01 §8.1 第 2 条（已批准、强制边界） | 否 |
| 判定在引擎、写盘在 Main（含 `append`＋CAS） | WB-01 §8.1 第 3 条（已批准方向）＋ WB-02 已实现 | 否 |
| 发布阶段用标签页、不改 rail／`styles.css` | WB-01 §8.1 第 4 条 | 否 |
| **新增发布组引擎方法 ＋ 宿主改造 ＋ 完整性绑定扩到 `publish/`** | 本文件 §3.6 | **是** |
| **U13 的产物侧绑定（P1）** | WB-01 `:1875、:1933` 明确留给 WB-04 | **是** |
| 范围切分（P2）与取消语义（P4） | 本文件 §4 | **是** |

## 6. 验收矩阵（每条都能失败；判据先落到具名运行器）

**统一口径**：① 全部走**真实 UI → IPC → Main → SidecarHost → 引擎 → 文件系统**，不 mock、不由渲染层伪造完成状态；② 每个窗口／集成运行器在**运行前后各算一次**它所依赖源码的 SHA-256（绑定＝行尾归一化后的 SHA-256），并写进产物；③ 退出码必须为 0 且**必须出现结论行**（TAP `# tests`／`# pass`／`# fail`）；④ 只含合成语料，截图不得含真实案件信息。

| # | 验收条件 | 判据落点（运行器／测试文件） | 读数与退出码 | 源码绑定 | 覆盖的失败模式 |
| --- | --- | --- | --- | --- | --- |
| 1 | release 信道请求／响应**双侧**拒绝：未知动作、未知字段、越界 `ttlMs`、跨动作应答、`workspaceId` 不符 | `tests/product/release-ipc-contract.test.mjs`（新） | exit 0；通过数／失败数写进日志 | 契约文件清单摘要 | 越权读取（信封层） |
| 2 | 码集恒等式：release 契约的码集**恰等于** `case-contract.ts` 的共享表；`contracts/ipc/*.json` 与源码一致 | 同上 ＋ `pnpm schema:check` | exit 0 | pin 与源码双向 | 契约漂移 |
| 3 | **真实 Main → 真实引擎**（不 mock）：`release.plan` → `release.publish` → 签署判定＋追加 → `access.read` → `recovery.*` 各一次 | `tests/product/release-engine-integration.test.mjs`（新） | exit 0；`# pass`／`# fail` | 引擎与宿主文件摘要 | 接口不通、形状不符 |
| 4 | 发布后**重启**仍能打开工作区并读到批准材料 | `tests/product/release-ipc-window.test.mjs`（新）＋ `tools/acceptance/run-release-window.mjs`（新，两进程：发布进程 → 重启进程） | 两进程各 exit 0；`n/n + 1/1` | 运行前后各一次、逐文件摘要写进产物 | 重启后读不回、指针丢失 |
| 5 | **旧批准失效**：用陈旧 `planDigest` 发布 ⇒ 具名拒绝，且发布区**零字节变化** | 矩阵 #3／#4 的拒绝用例 ＋ `tools/review/run-atomic-release-acceptance.mjs`（重跑） | exit 0；拒绝码写入产物 | 既有台绑定 | 旧批准或安全图片失效 |
| 6 | **安全图片失效**：无当前安全结果（未出图／图陈旧／材料被换）⇒ `IMAGE_NOT_RENDERED`／`IMAGE_STALE` 阻断，`release.publish` 被挡下 | `release.plan` 的 `blockers` 读数 ＋ 既有 `review.readiness` 用例延续 | exit 0；`publishable:false` 与阻断项逐名 | 就绪契约源码摘要 | 旧批准或安全图片失效 |
| 7 | **写入中断**：在引擎的 8 个检查点逐个杀进程，重启后 `release.recover` 幂等；指针悬空而**恰好一个**候选才补；**两个候选** ⇒ 拒绝且整树零改动；旧可用版本仍可读 | 矩阵 #3 ＋ `tools/review/run-atomic-release-acceptance.mjs` 的崩溃矩阵（种子从引擎 `contract()` 读） | exit 0；逐检查点的状态读数 | 同上 | 写入中断 |
| 8 | **失败清理**：取消／超时／崩溃后无残留暂存目录、无残留进程、无半成品指针；不可回收时报 `ISOLATION_REQUIRED` 而不是"已取消" | 矩阵 #4 的清理断言 ＋ 既有 `run-sidecar-native-tree.mjs` 形态 | exit 0；`cleanup.absent=true` 一类判据 | 窗口运行器源码清单 | 失败清理 |
| 9 | **越权读取**：原件／映射／恢复缓存／内部台账／未发布版本／`.CaseRedactor.*` ⇒ 全部具名拒绝；拒绝后**授权根外零写入** | 矩阵 #3 ＋ `tools/review/run-agent-access-acceptance.mjs`（重跑） | exit 0；拒绝码与外部字节读数 | 既有台绑定 | 越权读取 |
| 10 | **权限失效**：授权到期、撤权、过期 `grantId` ⇒ `PATH_EXPIRED`／`PATH_REVOKED`／`SENSITIVE_RECOVERY_GRANT_SPENT` | 矩阵 #3 ＋ `tools/sensitive/run-recovery-acceptance.mjs`（重跑） | exit 0 | 既有台绑定 | 越权读取、失败清理 |
| 11 | **重复签署**：同 `releaseId` 第二次 ⇒ `SENSITIVE_SIGN_ALREADY_SIGNED`，且台账**只有一行**该版本记录 | 矩阵 #3 ＋ `tools/sensitive/run-signature-acceptance.mjs`（重跑） | exit 0；行数读数 | 既有台绑定 | 重复签署 |
| 12 | **报告漂移**：`safety-report.json` 或版本内容被改一字节 ⇒ `SENSITIVE_SIGN_REPORT_DRIFT`／发布面阻断 | 矩阵 #3 的篡改用例 | exit 0；具名码 | 同上 | 旧批准失效 |
| 13 | **隐私**：渲染层可见面、发布产物、日志、IPC 响应的秘密扫描；恢复明文不进 Agent 区／日志；回报不含盘符／UNC／`..` | `tests/product/renderer-secret-surface.test.mjs`（WB-04 归属，WB-01 §6.2） | exit 0；扫描计数 | 扫描器与产物 | 越权读取、隐私泄漏 |
| 14 | **AUD-0918 三项探针保持通过**（`AUD-0918-01/02/03`） | 既有三套探针重跑 | 各 exit 0 | 既有绑定 | 历史回归 |
| 15 | **变异**：每处交付要求至少一处变异瞄准；判据＝**失败集恰好等于事前声明集**；留 1 处 clean-control；收尾**逐字节还原**并跑回全绿 | `tools/review/run-atomic-release-acceptance.mjs` 的变异段（WB-04 扩写） | 变异报告 `passed`、0 非预期差异 | 变异前后的文件摘要 | 检查失效 |
| 16 | **治理**：新测试登记进 `tools/regression/categories.mjs` 且成员归属唯一；`pnpm lint`／`typecheck`／`schema:check`／`git diff --check`；T09.1 六类回归 fresh 全量 | `tools/regression/run-full-regression.mjs`（`--fresh`） | 各 exit 0；20/20 聚合检查、0 pending | 输入摘要与盘上一致 | 测试未被运行 |

**必须重跑的既有板（因为被绑定源会变）**：`safe-markdown`／`agent-index`／`release-allowlist`／`atomic-release`／`agent-access` 五套契约与验收台；`signature`／`recovery`／`audit` 三套；以及 `.runtime/wb03-stale-window-boards.md` 里现役的**七块窗口板（八份产物）**中受 `sidecar_worker.py` 影响的条目。**不手改任何哈希**；定向补测只记"该范围的定向复核"，**不得写成一次全量通过**。

## 7. 产物与归属

- 新测试：`tests/product/release-ipc-contract.test.mjs`、`tests/product/release-engine-integration.test.mjs`、`tests/product/release-ipc-window.test.mjs`、`tests/product/renderer-secret-surface.test.mjs`（WB-01 §6.2 指定），**全部登记进 `categories.mjs`**。
- 新运行器：`tools/acceptance/run-release-window.mjs`（非窗口台漏 `*-window.json` 是本仓老问题，窗口产物必须有独立运行器）。
- 新证据目录：`artifacts/WB-04/`（窗口产物、崩溃矩阵、变异报告、隐私扫描）。
- 交付文档：`docs/verification/WB-04-验收.md`；`docs/操作日志.md` 置顶一条；README 与任务书的"当前阶段"行按同一句同步（**逐字一致**）。
- 本地提交按 §4-P2 的分段（若选备选 A：04a／04b 各至少一个提交，提交信息含编号）。**未经同意不 push。**

## 8. 口径纪律（本文件自己也受它约束）

1. 本文件**不出现**"已接通""已消除""已可用"这类没有读数的断言；§1 的每条读数都给了复算方式。
2. §3.1 的"四个检查点"更正、§3.6 的"43 → 49"、§6 的板数均为**易腐计数**，实施中若变动须**全文回搜同步**，不得只改一处。
3. **不得**把"设计写清"写成"判据已被验证"：本文件**没有任何一行产品代码因它变动**，§6 的 16 条**一条都还没跑过**。
4. **不得**把路径竞态的现状写成"已消除"（那是 WB-05 的结论）；**不得**把 `reviewer` 写成身份认证或密码学签名。
5. 未获答复的 P1–P4 **一律视为未批准**；其中 P1 未答复前 `recovery.run` **不得按任一支先行落地**。
