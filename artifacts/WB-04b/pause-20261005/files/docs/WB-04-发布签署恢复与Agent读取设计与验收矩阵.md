# WB-04 发布、签署、恢复与 Agent 读取设计及验收矩阵

**状态：设计已获批准；WB-04a（发布与 Agent 读取）已在本机 Windows 合成语料范围收口，见 [当前核验](verification/WB-04a-收口核验-20261004.md)。WB-04b（签署、恢复与审计读）进入 [验收](verification/WB-04b-验收.md)，十四动作已接通，真实窗口已启动，包与完整回归尚未运行；WB-04 整体仍为部分完成。**

> **执行说明（2026-09-27）**：以下各稿的“本轮只改文档”和 §7.3 的 `EBUSY` 是 2026-09-25 WorkBuddy 通道的历史记录，不描述当前 Codex 执行环境。当前实现及最终验收读数另见 [WB-04a 验收](verification/WB-04a-验收.md)；该文件只有在全量复核完成后才作为收口依据。

> **修订记录（第二稿，2026-09-25）**：上一稿（提交 `2912188`）经用户核对后，P1＝**乙（容器化）**、P2＝**A（04a／04b 分段）**、P3＝**沿用 WB-01 线框**且 `publish/` 纳入宿主完整性绑定的**方向原则认可**；**P4 暂不批准**，要求按 8 个检查点重新定义"取消／已提交／待恢复"的边界并明确 `access.grant` 的版本语义。本稿据此重写 §3.1、§3.3、§3.4，新增 §3.7，并**更正上一稿两处错误**（见 §2.2）。

> **修订记录（第三稿，2026-09-25，提交 `f9a959c` 之后）**：P4 **按本稿的分阶段取消边界有条件批准**；"版本已变"的**拒绝码定案为既有 `PATH_CHANGED`**（§3.3）。同时按用户要求在设计与矩阵中**新增一条硬门槛 `H-采纳`**：`adopt=true` 必须在案件锁内重算 `review.readiness` 与发布计划，并核对候选的 `releaseId`、清单及来源摘要；决定／策略／安全图片／报告已变化或无法证明同一候选 ⇒ **具名拒绝且指针零变化**，**律师确认不能代替这些检查**（§3.9、§6 第 23–25 条）。并明确 `adopt=false` 之后**重启仍须如实显示未完成状态**，既不静默认领、也不清掉待处置证据（§3.7 R-取消2）。§7.3 的通道结论按用户要求在措辞上收紧。

任务书对应：WB-04（[收口任务书](WorkBuddy交付收口任务书.md) §3），依赖 WB-03（已完成自有范围，见 [WB-03 收口核验](verification/WB-03-收口核验.md)），对应 T07.1–T07.5、T08.1–T08.4。
源码基线：`6d81efe`；上一稿文档提交 `2912188`。本轮仍**只改文档**：不改产品代码、不新增 IPC、不重建原生宿主、不动门禁、不 push。

> **读表纪律（与 WB-02／WB-03 同源）**：①"有实现"≠"有读数"；②"归在别处"≠"本轮不用做"；③本文件的任何计数都不作判据，判据是 §6 能逐条写出具名测试与失败模式。

## 1. 起点读数（每条可复算）

| # | 读数 | 复算（均在基线 `6d81efe` 上执行） |
| --- | --- | --- |
| 1 | **`release:v1` 信道已声明、14 个动作名已 pin，但零动作可应答** | `desktop/shared/release-contract.ts:19-21` 动作闭集；`:41-42` 请求只允许动作名、`:49-51` 响应**只有失败支**；`grep -rn "releaseChannel" desktop/electron/` ⇒ **0 命中** |
| 2 | **发布链四段引擎在 Python 侧完备，Main 一次都没调用** | `publish/` 六模块 5369 行；唯一调用方是 `tools/review/*_harness.py` 与契约测试；`grep -rln "publish/atomic_release\|publish/safe_markdown" desktop/` ⇒ 0 |
| 3 | **引擎只有一个 7 项方法表，三处同名单** | `sidecar_worker.py:59-61`／`SidecarHost.cs:289`／`sidecar-contract.ts:49-63`。发布组没有任何方法 |
| 4 | **宿主完整性绑定 43 条，不含 `publish/`** | `build-sidecar-host.mjs:37-40` ＝ 2 份运行时清单＋3 个 `.py`＋`pythonModules('sensitive')`（38 个 `.py`）；盘上 `out/native/SidecarIntegrity.cs` 实测 43、`publish` 0 |
| 5 | **发布的只读判据已接通、无人执行** | `review.readiness`（`case-controller.ts:1244-1293`）＋ 10 个阻断项闭集（`review-readiness-contract.ts:4-8`） |
| 6 | **Agent 授权原语已存在、无人使用** | `PathGrantService.grantAgent`（`path-grant-service.ts:107`）＋`publication` 资源（`:89`）；发布根名 `02_Agent脱敏材料`（`vault.py:74`） |
| 7 | **WB-02 已把提交与幂等机制做完** | `withCaseLock`（`commit-store.ts:382`）／`commitReplace`（:221）／`appendLine`（:195，`writeNew`／`append` 分离＋`expectedBytes`＋`expectedDigest` CAS）；原生 CAS `PathBroker.cs:168-194`；`COMMIT_KINDS` 三值含 `append-files`（`idempotency-ledger.ts:35`） |
| 8 | **引擎发布面不删除任何东西**（本稿更正上一稿） | `publish()` 文档原话"Nothing here deletes anything"（`atomic_release.py:1098`）；全文件只有两处删除：`shutil.rmtree` 在 `begin`（:815，清自己的残留暂存）与 `recover`（:1368）；`recover` 对未被引用的版本只**记录保留**（`ACTION_KEPT_UNREFERENCED`，:1402-1403） |
| 9 | **"取消＝整树回收"不能直接成立**（本稿更正上一稿） | 引擎 `publish` 不删候选；且 `recover` 在**无指针**且盘上**恰好一个完整版本**时会**补上指针**（`_repair_decision`：`atomic_release.py:1305-1318`，`recover` 的 `switch(root, target)`：:1398-1401）。首次发布时 `_read_pointer` 把 unpublished 指针读成 `None`（:904-905）⇒ 该分支**确实可达**。**既有板明确断言这一行为**：`tests/product/atomic-release-acceptance-contract.test.mjs:161`"One candidate and no pointer: the answer is knowable, and it is repaired." |
| 10 | **授权目前是"读时看指针"，不是"绑签发时的版本"**（本稿按 P4 更正设计） | `path-grant-service.ts:126-136`：仅当请求 `versions/...` 时读 `current.json` 并用 `isAgentReadPathAllowed(name, pointer.releaseId)` 判定；`:139` 只复核指针字节在这次读前后未变（`PATH_CHANGED`）。⇒ 指针一变，旧授权就读到新版本；`AGENTS.md`／`current.json` 两个名字不受版本约束 |
| 11 | **签署台账残余竞态仍在，归 WB-05** | `signature.py:811` 检查与 `:813` open 相隔 2 行。WB-04 **不得**写"竞态已消除" |
| 12 | **恢复的写盘方是引擎自己** | `recovery.py:365-374`：写 `recovered-mapping.json.staging` → `fsync` → `os.replace`。⇒ 容器化（乙）必须改引擎 |
| 13 | **本通道无法启动子进程（验收执行环境限制）** | 任何 `spawnSync`（含 `C:\Windows\System32\cmd.exe`、`where.exe`）均回 `status=null, error.code='EBUSY'`，带／不带 `NODE_OPTIONS` 相同；见 §7.3 |

## 2. 边界

### 2.1 归属

| 项 | 归属 |
| --- | --- |
| 律师决定、批量、人工规则、安全 PNG、`review.readiness`（只读） | **WB-03 已交付自有范围** |
| 在**实际发布入口**重算并执行阻断（含"无当前安全图片"阻止图片发布） | **WB-04** |
| 原子发布、允许列表、索引、安全文本、签署、Agent 授权读取、受控恢复、审计读 | **WB-04** |
| 路径竞态消除（`ledger-append-race`／`ledger-cas`／`ledger-lock`） | **WB-05** |
| 便携包重建、生产包旅程、正式案件门禁 | **WB-07／WB-08／WB-09** |

### 2.2 上一稿的两处错误（按用户核对更正）

| # | 上一稿写的 | 事实 | 影响 |
| --- | --- | --- | --- |
| E1 | "取消＝整树回收"可直接成立，`recover` 负责清理 | 引擎 `publish` **不删除任何东西**；`recover` 是唯一删除方，且它在"无指针＋恰好一个完整版本"时会**补指针**（§1 读数 8、9） | 上一稿据此把取消写成"发终止信号再核回收"，**不成立**。本稿 §3.7 重写边界 |
| E2 | 交付／验收里写"取消后由 recover 清理暂存" | 该清理只在 `_repair_decision` **不补指针**时安全；在"首次发布已形成版本"那一格，同一个 `recover` 会**同时**清暂存**并**把候选认领为当前发布 | 这正是你点出的"重启后意外成为当前发布"。本稿把它做成**显式二选一**（§3.7） |

## 3. 设计

### 3.1 发布：`release.plan` → `release.publish`（＋`release.status`／`release.rollback`）

**预览确认补正（2026-09-26，已批准）**：律师在界面看到完整文本预览后，显式点击 `review.confirm-preview`；请求只回传当时看到的 `expectedPreviewDigest` 和幂等标识。Main 在案件锁内重算预览、最终遮挡计划、安全图片清单与复核状态，摘要相符且图片有效时，使用 WB-02 的 replace 容器和幂等台账提交 `00_任务配置/preview-confirmation.commit.json`。容器只保存 `previewDigest`、`contextDigest`、`renderDigest`，不存预览正文。重启后发布路径在同一案件锁内验证容器与台账属于同一次提交，再以当前盘上事实重算三项；缺失、单侧损坏或变化分别具名阻断。界面显示预览与确认是两个独立动作；重算摘要不能替代律师点击。`release.plan` 保持只读，确认记录由前置的案件写动作产生。

**计划作业最小权限**：Main 先在案件锁内由 case sidecar 生成仅案件内部的安全文本包并核对安全 PNG，再把具名摘要和原生身份交给独立 `publish.plan`。计划 worker 只获安全包和 PNG 的逐文件读取 ACL，目录为不继承的遍历 ACL；请求不含外部发布根，worker 不调用 `begin`／`publish`，也没有发布父目录的创建或写入权限。它复用发布引擎的同一套允许列表、报告和索引计划函数返回三摘要及预算读数。这里的“只读”指不改变权威案件记录或外部发布树；内部派生作业的暂存文件需按既有作业生命周期清理。`release.plan`／`release.publish`／显式 `release.recover(adopt=true)` 都回传律师确认时看到的 `expectedPreviewDigest`，Main 在案件锁内与耐久见证比对。

**落盘面（既有，不改形状）**：`02_Agent脱敏材料` 下的 `AGENTS.md`、`current.json`、`current.json.next`、`versions/<uuid>/`、根专属日志 `.CaseRedactor.publish-state.json`、版本台账 `.CaseRedactor.release-ledger.json`（`atomic_release.py:100-116`），由 `agent-policy.ts:16-35` 的固定策略逐路径允许，**策略只读、不可由调用方加载**。

**两段式**（沿用 WB-03 的 `region.final-plan` → `region.render` 形态）：

1. `release.plan`（**只读**）：Main 在案件锁内调用与 `review.readiness` **同一个** `deriveReadiness` 得到 `blockers`；**阻断项非空时仍返回成功但 `publishable:false`**（"还没准备好"不是错误）。`publishable` 为真时按引擎既有依赖顺序产出三份计划与摘要（允许列表 → 安全文本＋安全报告 → 索引），并签发一次性 `releaseId`；响应只报**摘要与计数**，不回传正文。WB-03 合法安全页如超过当前发布引擎的 **512 项／单文件 1 MiB** 预算，应在计划阶段提前具名拒绝，不暗中扩大发布上限。
2. `release.publish`（**写**）：请求回传该次计划的 `releaseId`＋`planDigest`＋`reviewer`＋`clientToken`。Main 在锁内验证这对 ID／摘要尚未使用，并**重算** readiness 与三份计划摘要，逐项比对：不符 ⇒ `SENSITIVE_RELEASE_PLAN_STALE`。通过后调用引擎 `atomic_release.publish(agent_root, release_id, fill, provenance, checkpoint)`，`fill` 的输入就是刚重算出的那份候选，`provenance` 三项取三份计划的摘要（`atomic_release.py:193`）。

**2026-09-26 输入边界补正（已批准）**：安全正文由仅有案件内读写权的 case sidecar 从当前 OCR、决定和人工规则生成并校验，再封成摘要与原生身份绑定的安全文本包。持有外部发布写权的 worker 只逐项读取这份安全文本包与当前安全 PNG，不读取原始 OCR／决定／人工规则。Main 在案件锁内用有界具名清单和小帧引用传递，worker 在实际读取时重验身份、长度、摘要与计划同一性；任一漂移即具名拒绝。这个补正不授权把原始案件树暴露给 publisher。

**"失败即关闭、旧可用版本不被替代"由引擎既有顺序保证**（`:1078-1135`）：日志先于候选、版本改名先于日志记账、指针最后替换、历史最后追加。**Main 不新增第二套发布顺序**，也**不新增任何删除动作**。

**检查点闭集的一处更正**：WB-01 §4.2.2 第 2 行写"四个检查点"，引擎常量是 **8 个**：`CHECKPOINTS = ('staging-created','candidate-filled','candidate-prepared','version-committed','pointer-written','pointer-switched','instructions-written','done')`（`:159-167`）。⇒ 以 8 个为闭集；进度阶段名在**宿主与 worker 两处**闭合；验收台**必须从引擎 `contract()` 读这张表**，不得自带一份。
补一处实现细节以免误读：`pointer-written` 与 `pointer-switched` 是 `switch()` 内**一次改名**的前后两点（`_write_by_single_rename(..., flushed='pointer-written', switched='pointer-switched')`，`:987-988`）——前者是临时文件已刷盘、后者是改名已生效。

**`release.recover` 的默认语义保持不动**：引用完整优先；指针悬空而恰好一个候选才补指针；两个候选 ⇒ 拒绝且整棵树一个字节不改。**但产品路径不再让它承担"自动启动恢复"这一角色**：自动路径由 §3.7 R-取消2 定义（不调用 `recover`、只如实报告）；`recover` 只在律师**显式处置**时被调用，且是否认领由 §3.9 的 `H-采纳` 闸门决定。

`release.status` 报**两个独立读数**：`current`（指针，可为空）与 `unclaimed`（盘上完整、指针未指向、台账也无 `published` 记录的版本），外加引擎自己的 `issues`（§3.7 已更正：旧稿把它们写成了互斥状态，于是"旧版本仍是当前 ＋ 同时有未认领候选"被判成不合法，与引擎矛盾）。未认领候选**不得**被写成"已发布"。

### 3.2 签署：`release.sign`

**绑定四件事**：该 `releaseId` ＋ 同一份 `manifestSha256` ＋ 该版本的安全报告 ＋ 当时的有效复核状态。请求：`releaseId`、`manifestSha256`、`safetyReportDigest`、`reviewer`、`clientToken`。

形态＝**判定在引擎、写盘在 Main**（WB-01 §5.4 已定型）：
- 引擎只做**纯判定**（无 I/O）：解析台账、算 clash、生成待追加行；拒绝 `SENSITIVE_SIGN_*`（含 `_ALREADY_SIGNED`／`_LEDGER_INVALID`／`_REPORT_ABSENT`／`_REPORT_DRIFT`／`_REPORT_BLOCKED`）。
- Main 用 WB-02 已建成的 CAS 追加写盘（`writeNew` 首次创建、`append` 带 `expectedBytes`＋`expectedDigest`），**判定用的读与写入用的句柄在同一临界区**；本项只把 `appendLine`（`commit-store.ts:195`）从"幂等台账专用"泛化为"任意具名产物的 CAS 追加"，**不新增机制**。
- 三道重复签署防护＝锁内 clash ＋ CAS ＋ 幂等台账；**"竞态已消除"的结论只能由 WB-05 出具**。
- `reviewer` 是**复核人标识**，不是身份认证、不是密码学签名；响应**不含正文**。

### 3.3 Agent 读取：`access.grant` → `access.read` → `access.revoke`（按 P4 重定义）

**定案：授权绑定签发时的那一版，不随 `current.json` 变化。** 理由：① 你的倾向；② 现状是"读时才查指针"（§1 读数 10），于是"为某次外发做的授权"会在下一次发布后**悄悄变成对新版本的授权**——授权范围不由签发者决定，这是本项要避免的；③ 固定版本使"授权 → 读到的字节"成为一个可复核的对应关系。

| 环节 | 规则 |
| --- | --- |
| `access.grant` | 从**当前指针**读出版本：`releaseId` ＋ `manifestSha256`，写进授权记录。指针为 unpublished ⇒ `SENSITIVE_ACCESS_POINTER_ABSENT`（既有码）。`ttlMs` 有上界、写死在契约里。响应报授权摘要（目录、**绑定版本**、到期时刻） |
| `access.read` | 每次读**先读 `current.json`**，与授权绑定的 `releaseId` 比对：不等 ⇒ **具名拒绝**。**覆盖该授权下的全部读取**（含 `AGENTS.md` 与 `current.json`）——授权是"这一版"的授权，要读新版必须重新 `access.grant` |
| 拒绝码（**已定案**） | **复用既有 `PATH_CHANGED`**（用户 2026-09-25 裁定；WB-01 §4.3.1 明示可复用、语义正是"我认识的那个对象变了"）。**不新增码**，因此 §4.3.1 的 18 码闭集与 pin 不变 |
| 指针变化后的主动处置 | `release.publish`／`release.rollback` 成功后 **Main 主动 revoke** 所有绑定到被取代版本的授权。撤权失败 ⇒ `PATH_RECOVERY`，且**不得**把该次发布报为"发布完成且授权已收敛"：`release.status` 必须如实并列"发布已生效"与"授权未清理"。**不回滚已生效的发布**（版本不可变、不可删除）。读时比对是第二道，即使 revoke 失败也读不到新版 |
| 白名单 | 仍由引擎的 `agent_access` 具名判定（`INTERNAL_NAMES`／`STAGING_PREFIX`／`ROOT_MARKERS`，`agent_access.py:101-113`）；原件、映射、恢复缓存、内部台账、未发布版本一律不在可读集内。**判据是引擎的具名拒绝，不是路径前缀比较** |
| `access.revoke` | 撤权；清理失败即 `PATH_RECOVERY`（不静默） |
| 渲染层 | 永远拿不到绝对路径：回报不出现盘符／UNC／`..` 段（WB-01 §3.1 的 D15 口径） |

**2026-09-26 逐文件 ACL 补正**：签发时绑定当前 `releaseId` 和清单摘要；发布根、`versions`、选中版本及必要子目录只获不继承的遍历权，原生只读 ACE 逐项给签署清单里的允许文件，并绑定签发时的原生身份。`AGENTS.md`／`current.json` 只经 Main 的 `access.read` 受控读取。v7 撤权/恢复日志按固定版本树有界扫描，目录被移走或身份漂移时保留日志并具名失败。真实 AppContainer 反例已覆盖签发后新增文件、跨版本文件、根标记文件直读拒绝；同字节替换和非法清单路径也已通过定向测试。

**剩余物理限制**：逐文件 ACE 阻断新文件与替换成新原生身份的文件，不阻止另一个已有写权的进程在授权期间原地改写同一文件身份。Main 的 `access.read` 会重新核对摘要，AppContainer 直接打开文件则绕过 Main。故“直读内容在整个租期持续不变”仍取决于发布版本目录的写入控制；未实现独立只读快照或写屏障前，不作更强承诺。撤权失败时旧版已授 ACL 也可能继续可读，应如实报告 `PATH_RECOVERY` 并阻断后续授权。

### 3.4 受控恢复：`recovery.warning` → `recovery.confirm` → `recovery.run`（＋`audit.read`／`audit.verify`）

- `recovery.warning`：由引擎**五项事实**渲染警示（`WARNING_FACTS`／`WARNING_TEMPLATES`，`recovery.py:87-101`）＋ `warningSha256`。
- `recovery.confirm`：回传 `warningSha256` ＋ `warningText` 比对；签发**一次性** `grantId`；同会话重复确认 ⇒ `SENSITIVE_RECOVERY_CONFIRMATION_REPLAY`。
- `recovery.run`：**凭据在任何秘密产生之前即标记 `spent`**（`recovery.py:355-357`，**不改**）；失败是关闭而非可重试。响应只有计数／目标／摘要，**无明文**。
- 明文三条硬约束：① 不经渲染进程（已批准强制边界）；② 不进发布根（`classify_target` 既已拒绝，`SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN`）；③ **不进日志／审计正文**。目标目录由 **Main 生成**（案件内固定目录），**渲染层不得传入任意路径**。
- `audit.read`／`audit.verify`：读既有 `04_审计与恢复/audit-log.jsonl` 与三类完整性断言；**审计的追加仍留在引擎**（迁 Main 属 WB-05），本轮**不新增审计写入方**。

**P1 定案（乙：容器化）与旧格式规则**：
- `recovered-mapping.json` 内容改为容器，**路径不变**；写入方仍是引擎（`recovery.py:365-374`，本项唯一的引擎改动点之一）。容器闭集沿用 §4.7.4.2（`schemaVersion`／`action`／`operationId`／`requestDigest`／`inputDigest`／`preStateDigest`／`containerSha256`／`resultPayload`／`stableDigest`／`payload`），`payload` ＝ 今天那份 `{caseId, recoveryVersion, records}` **逐字**，容器内**不得**出现描述自身整文件属性的字段。
- **旧格式规则＝具名拒绝，不做形状探测**（你要求"补充旧格式的兼容**或**具名拒绝规则"，本设计选后者，理由同 §8.2 第 11 项对 `vault.seal` 的论证）：产品侧**从未通过该路径写过**（`release:v1` 零接线 ⇒ 产品不存在历史文件），因此**没有需要兼容的对象**；历史产物只存在于 `artifacts/T08.2/**` 与验收夹具里，处置是**不动、不迁移、不当作当前契约的证据**。
- 具名码：读取方遇到"裸 payload（无容器键）"⇒ **`SENSITIVE_RECOVERY_INPUT_INVALID`**（既有码；语义正是"输入不是本层写的形状"，而不是"目标不对"或"解密失败"）。**不新增恢复码**。
- 由此**撕裂窗口消失**：容器与"提交／台账"属于同一次使结果可见的写。

### 3.5 权限、数据边界与失效（复用既有批准，不重立）

| 项 | 规则 | 出处 |
| --- | --- | --- |
| 调用权限 | 全部动作下限 `W`；`W·案` 要求 `workspaceId` 与活动工作区一致；`recovery.run` 另需一次性凭据 | WB-01 §4.2 |
| 写动作三项公共权限 | 带读过的摘要 ＋ `clientToken` ＋ `workspaceId` 一致；缺一即 `INVALID_REQUEST` | WB-01 §4.7.1 |
| 失效传递 | `D`／`R`／`G` 任一变化 ⇒ 预览、发布批准、`scopeDigest` 失效；已发布版本与已签署记录**不失效** | WB-01 §4.9 |
| 旧批准 | 不沿用：`planDigest` 是唯一批准凭证，发布时重算比对 | WB-01 §4.9.3 |
| 安全图片 | `imageState ∈ {missing,stale}` ⇒ 阻断；**只有标记或预览遮罩时不得称为安全出图** | WB-03 交付要求第 4 条 |
| 会话与切换 | 与 `case:v1` **共享同一个** `CaseSessionRegistry`；先取消、再回收、才改代数 | WB-01 §4.11 |

### 3.6 界面（P3 认可，沿用 WB-01 §2.2）

发布阶段四个标签页（发布／签署／授权读取／恢复），文案与类名取自 `shell-model.ts` 与既有面板；**不新增配色、不改 `styles.css`、不改四步 rail 与 `stages` 的 `id`**。第四座冻结桥 `caseRelease` 与既有三座同形。§3.7 的"未完成发布"需要一处**处置界面**：显示该版本的存在与未认领状态，提供"认领为当前发布""丢弃候选"两个动作（**两个动作都不删除版本目录**）。

### 3.7 【P4：有条件批准】取消、已提交与待恢复的边界（按 8 个检查点重定义）

**先分清"读数"与"状态机"——这一段在 2026-09-26 改过，因为旧写法与引擎矛盾。**
上一稿把三件事写成了三种互斥状态（`published`／`unpublished-with-candidate`／`unpublished`），于是"**旧版本仍是当前、同时有一个待处置的新候选**"被判成不合法。引擎的读数不是这样：`_state_of`（`atomic_release.py:1222-1279`）把 `current`（指针，可为 `null`）与盘上的版本目录**分开报**，一次"已提交版本、指针未切换"的中断留下的正是"旧版本 current ＋ 新版本未认领"。⇒ 契约改为**两个独立读数**（`current` 与 `unclaimed`，后者＝指针未指向、且台账无 `published` 记录，由 Main 按 §3.7 R-取消3 判定），三名字降为**叙述用名**而非状态机：

| 叙述名 | 判据（盘上事实，由 Main 复算） | 谁写 |
| --- | --- | --- |
| **已提交（committed）** | **指针** `current.json` 的 `releaseId` ＝ 该次发布的 `releaseId` | 引擎 `switch` |
| **未完成（incomplete／unclaimed）** | 版本目录已在 `versions/<releaseId>` 且可通过 `_verify_version`，但指针**未**指向它、台账也没有它的 `published` 记录 | 引擎 `commit` |
| **待恢复（pending-cleanup）** | 存在暂存目录（`.CaseRedactor.publish-staging-*`）或 `.next` 残留，或任务在非终态被杀 | 引擎 `begin`／`_write_by_single_rename` |

**三者可以并存**：已提交与未完成是**两个不同的版本**上的事实，`release.status` 必须能同时报出它们；`pointerRepaired: false` 也**不代表**没有已发布版本——补指针分支没跑，恰恰包含"本来就一致且已发布"这一格（`atomic_release.py:1398-1401`）。

**8 个检查点逐个定义**（"可承认的取消"＝此时取消能被如实报告为已取消）：

| # | 检查点 | 盘上事实 | 取消能否被承认 | 取消后由谁清理、清什么 | 重启后的期望 |
| --- | --- | --- | --- | --- | --- |
| 1 | `staging-created` | 日志已写、暂存目录已建 | **可以**（无版本形成） | `recover` 清暂存（`begin`:815 只管自己的残留，主清理方是 `recover:1365-1378`） | 回到"未发布"；暂存为 0 |
| 2 | `candidate-filled` | 暂存内已有候选文件 | **可以**（候选不是版本） | 同上 | 同上 |
| 3 | `candidate-prepared` | 候选已校验（清单已算） | **可以** | 同上 | 同上 |
| 4 | `version-committed` | 版本目录已进 `versions/<uuid>`，日志 `state='committed'`，**指针未动** | **不可以**：此时没有可回收的半成品，版本是已提交产物 | **不删除该版本**（`recover` 只把它记为 `unreferenced`） | **关键风险格**：指针原本为 unpublished（首次发布）⇒ `recover` 会**补指针**把它认领为当前发布（`_repair_decision`→`switch`）；指针指向旧版本 ⇒ 指针不动，候选留在 unreferenced |
| 5 | `pointer-written` | 指针临时文件已刷盘、改名未发生 | **不可以** | `recover` 删 `.next` 残留（`ROOT_STRAYS` 与 journal／ledger 的 `.next`，`:1379-1392`）；指针仍是旧值 | 指针保持旧值（或 unpublished）；候选留在 unreferenced |
| 6 | `pointer-switched` | 改名已生效 ⇒ **已是当前发布** | **不可以**（发布已生效） | 无（后续只有 `instructions-written` 与历史追加） | 视为**已完成**发布；换版本只能 `release.rollback` |
| 7 | `instructions-written` | 根 `AGENTS.md` 已写 | 不可以 | 无 | 同上 |
| 8 | `done` | 日志回 `idle`，台账追加 `published` | 不可以 | 无 | 同上 |

**据此定五条规则（本项对 P4 的回答）：**

**R-取消1（可承认边界）**：只有检查点 1–3 的取消可报 `cancelled`，且**必须以"作业整树回收完成 ＋ 暂存经复核为 0"为完成条件**；未达成 ⇒ `ISOLATION_REQUIRED`，任务态可为终态但**界面不得显示"已取消"**。检查点 4 及以后**一律不得报 `cancelled`**：第 4–5 报具名"**版本已形成、未切换**"，第 6–8 报"**已发布**"。

**R-取消2（自动路径既不认领也不清理，只如实报告）**：
- **自动启动恢复不调用 `release.recover`**：存在"未完成"状态或未收敛的发布意图时，Main 只**如实报告**（`release.status` 报未完成 ＋ 候选 `releaseId`），**既不补指针、也不清理**——暂存目录、`.next` 残留、journal、ledger 与候选版本目录**全部原样保留**（待处置证据不得被清掉）。
- **`adopt` 输入只在律师显式处置时使用**：给 `recover` 增加具名输入 `adopt`（默认 `true` ⇒ **今天的行为不变**，`atomic-release-acceptance-contract.test.mjs:161` 那条既有断言**继续绿**，不必改旧判据）。律师选"认领" ⇒ `adopt=true`，但**必须先过 §3.9 的 `H-采纳` 闸门**；律师选"丢弃" ⇒ `adopt=false`（**此时才**清暂存／stray，**不补指针、不删除任何版本目录**）。
- **`adopt=false` 之后的重启语义**：该案件**仍处于"未完成"状态**，`release.status` **必须继续如实显示**未完成与候选 `releaseId`；**不得**静默认领，**不得**把残留当成"已清理"（丢弃只发生在律师显式动作那一刻，且不产生任何"已发布"读数）。
- 被否掉的一支：新增独立动作 `release.discard-candidate` 重写清理段——**否**，会在同一件事上造出第二套清理逻辑（U12 同族的理由）。

**R-取消3（对账落点）**：把 `release.publish` 的**产物面定义为指针文件**（`current.json`）。于是"发布是否完成"的三态判定有唯一答案：指针指向该 `releaseId` ⇒ `committed`；指针不指向它而版本目录在 ⇒ **不是 `committed`、也不是 `not-applied`**（树已不等于 `preStateDigest`）⇒ **`indeterminate`** ⇒ 按 §4.8 的既有闸门**阻塞该动作**并要求人工处置，**不得自动补记、不得删除证据**。处置＝律师二选一：**"认领"**（`adopt=true` 走 `recover`）或**"丢弃"**（`adopt=false`：暂存／stray 清掉、**版本目录保留为 unreferenced**、指针保持 unpublished）。

**R-取消4（旧可用版本不动）**：取消、丢弃、恢复、回滚全程，`versions/` 下的版本目录集合**单调不减**（逐名比对，§6 第 18 条）。这是引擎既有性质（`recover` 只记 `unreferenced`），本项只把它做成**断言**。

**R-取消5（授权联动）**：因 §3.3 的固定版本语义，第 6–8 格之后旧授权即失效；`release.publish`／`release.rollback` 成功后 Main 主动 revoke 并在 `release.status` 中如实反映（含撤权失败）。

### 3.8 必须新增的面与代价（P3 已认可方向）

| # | 面 | 改动 | 判据／代价 |
| --- | --- | --- | --- |
| 1 | worker 方法表 | `sidecar_worker.py` 新增发布组方法及参数／结果校验（与 `_CASE_METHODS` 同族、不同表）；`recover` 增加 `adopt` 输入 | 该文件在绑定内 ⇒ 必须重建宿主 |
| 2 | 原生宿主 | `SidecarHost.cs` 放行新方法名、参数形状、结果形状与**进度阶段闭集**（`IsCaseMethod`／`ValidateCaseParams`／`ValidateCaseResult`，`:282-322`） | 本机可编译：`pnpm build:native` 四份产物（path-broker → sidecar-host → mineru-host → **secret-prompt**），漏一份会让台子静默停住 |
| 3 | 完整性绑定 | `build-sidecar-host.mjs:37-40` 加入 `pythonModules('python-core/desensitizer_core/publish')`（**43 → 49**） | 方向原则已认可；代价＝改一行＋重建 |
| 4 | 引擎（本项两处） | ① `recovery.py` 写容器（§3.4）；② `recover` 的 `adopt` 输入（§3.7） | 两处都在绑定内，与上一行同一次重建 |
| 5 | 跨语言契约 | `desktop/shared/{release,atomic-release,agent-access,agent-index,release-allowlist,safe-markdown}-contract.ts` 与 `sidecar-contract.ts` 的判别联合扩项；`contracts/ipc/release-request-v1.json`／`release-response-v1.json` 重生成 | `pnpm schema:check` exit 0；**不得手改 pin** |
| 6 | Main 侧 | 发布控制器（与 `case-controller` 同族）；`appendLine` 泛化；`release.publish` 的**产物面＝指针文件**并入对账；授权记录增加 `releaseId`／`manifestSha256` 并在读时比对；发布／回滚后主动 revoke | 复用既有锁／台账／幂等机制 |
| 7 | Renderer 侧 | 第四座桥 `caseRelease` ＋ 四个标签页 ＋ §3.7 的处置界面 | 见 §3.6 |
| 8 | 测试与运行器 | 见 §6；新文件**全部登记进 `tools/regression/categories.mjs`** | 登记后 `MEMBERSHIP` 各文件只允许出现 1 次 |

**连带代价（事先说清）**：改建宿主后，凡绑定 `sidecar_worker.py`／`publish/`／`recovery.py`／`SidecarHost.cs` 的既有证据全部过期，须按 §6 重跑；`contracts/ipc/*.json` 与 `contracts/publish/*.json` 的 pin 变化须同步登记。

### 3.9 【硬门槛，用户 2026-09-25 要求】`H-采纳`：`adopt=true` 的准入条件

**律师的"确认"只表示"我要认领这一个候选"这一意图，不构成任何事实判断。** 认领之前必须先由 Main 在**案件锁内**把事实重算一遍；**律师确认不能代替下列任何一条检查**。全部通过才允许调用 `recover(adopt=true)`；任一不通过 ⇒ **具名拒绝 + 指针零变化**（逐字节比对 `current.json` 前后摘要 ⇒ 相等）＋ **候选目录不被删除**。

| # | 检查（全部在案件锁内、由 Main 重算） | 不通过时 |
| --- | --- | --- |
| H1 | **重算 `review.readiness`**（与 `review.readiness` 同一个 `deriveReadiness`）⇒ 无阻断项 | 阻断项**逐名**回报（不是笼统失败）：`POLICY_SCAN_STALE`／`SCAN_RESOLUTION_STALE`／`OCR_SOURCE_CHANGED`／`MANUAL_SPAN_SPLIT`／`UNRESOLVED_CONFLICT`／`UNDECIDED`／`PREVIEW_NOT_CONFIRMED`／`PREVIEW_STALE`／`IMAGE_NOT_RENDERED`／`IMAGE_STALE` |
| H2 | **重算发布计划**（允许列表／安全文本＋安全报告／索引三份）⇒ 摘要与待认领候选的 `provenance` 三项逐一相符（`sourcePlanDigest`／`indexDigest`／`reportDigest`） | `SENSITIVE_RELEASE_PLAN_STALE`（决定／策略／安全图片任一变化都会走到这里） |
| H3 | **核对所选候选的 `releaseId`、清单摘要与来源摘要**：候选目录必须可通过 `_verify_version` 背书，其 `manifest` 的 `releaseId`／`contentDigest`／`provenance` 与请求所指的候选**同一** | 候选不是本层能背书的版本 ⇒ `SENSITIVE_PUBLISH_NO_VERSION`；候选内容与清单／来源摘要不符 ⇒ `SENSITIVE_PUBLISH_CANDIDATE_DRIFT` |
| H4 | **候选内安全报告未漂移**：`safety-report.json` 的内容与重算所得的报告一致 | `SENSITIVE_PUBLISH_CANDIDATE_DRIFT` |
| H5 | **"同一候选"可证明**：候选目录名 ＝ `releaseId`、清单与来源摘要三项齐备且可比对；缺任一项即视为**无法证明** | **具名拒绝**（`SENSITIVE_PUBLISH_CANDIDATE_DRIFT`），**不得**"按最接近的那个候选"认领 |
| H6 | **写前复核指针**：调用 `recover` 之前再读一次 `current.json`，其字节与 H1 开始时读到的**逐字节相同** | `SENSITIVE_PUBLISH_POINTER_DRIFT` |

**补充口径**：① H1 重算用的输入必须取自**盘上当下事实**，不得取自 `release.plan` 时读到的缓存值——这正是"旧批准失效"在认领路径上的落点；② 检查失败**不产生任何副作用**（不写日志行之外的东西、不删候选、不动指针），因此"拒绝后重试"与"先修好再认领"都是干净的；③ **`adopt=false`（丢弃）不需要过 H 门槛**——它不改指针，只清暂存／stray。

## 4. 裁定记录与仍在等待的事项

| # | 事项 | 你的裁定 | 本设计如何落实 |
| --- | --- | --- | --- |
| P1 | `recovery.run` 产物侧绑定 | **乙：容器化**；不接受同伴文件撕裂窗口；要求补旧格式兼容**或**具名拒绝 | §3.4：容器化 ＋ **具名拒绝**（`SENSITIVE_RECOVERY_INPUT_INVALID`；不探测、不迁移、不新增码） |
| P2 | 是否分段 | **A：WB-04a／04b 分段**；04b 完成前**不得**写 WB-04 已完成 | §7：04a＝发布＋读取（含 §3.7 取消边界）；04b＝签署＋恢复＋审计读；**编号状态直到 04b 收口前只写"部分完成"** |
| P3 | 界面与绑定 | 沿用 WB-01 线框；`publish/` 纳入宿主完整性绑定的**方向原则认可** | §3.6、§3.8 第 3 行 |
| P4 | 取消／已提交／待恢复边界 ＋ `access.grant` 版本语义 | **按本稿的分阶段取消边界"有条件批准"**（条件＝ 本稿 §3.9 的 `H-采纳` 硬门槛与 §3.7 R-取消2 的 `adopt=false` 重启语义已写入） | §3.7（五条规则）＋ §3.3（固定版本）＋ §3.9（`H-采纳`） |
| — | `access.read` 命中"版本已变"的拒绝码 | **定案：复用既有 `PATH_CHANGED`** | §3.3：不新增码 ⇒ §4.3.1 的 18 码闭集与 pin 不变 |

**不属 P4 的两条遗留**（本项不代它决定）：U9（`SENSITIVE_SIGN_LEDGER_TRUNCATED` 与既有 `LEDGER_INVALID` 的分工复核，属 WB-05）；U11 已按 WB-01 §8.2 第 11 项的 (i) 容器化在 WB-02 落地，本项只沿用。

## 5. 与既有批准的关系

| 内容 | 依据 | 是否需新批准 |
| --- | --- | --- |
| `release:v1` 信道、14 个动作名、失败闭合 | WB-01 §4.1／§4.2.2（2026-09-18 已批准） | 否 |
| 恢复明文不经渲染进程 | WB-01 §8.1 第 2 条 | 否 |
| 判定在引擎、写盘在 Main（含 `append`＋CAS） | WB-01 §8.1 第 3 条＋WB-02 已实现 | 否 |
| 发布阶段用标签页 | WB-01 §8.1 第 4 条 | 否 |
| 新增发布组引擎方法＋宿主改造＋绑定扩到 `publish/`（方向） | 本轮答复 | 方向已认可，**具体改动面仍待实施批准** |
| P1／P2／P3 | 本轮答复 | 是（已裁定，见 §4） |
| **P4：取消边界＋授权固定版本** | 本稿 §3.3／§3.7／§3.9 | **有条件批准**（条件已落实为 §3.9 与 §3.7 R-取消2） |
| `access.read` 版本已变的拒绝码 | 本稿 §3.3 | **已定案**：复用 `PATH_CHANGED` |

## 6. 验收矩阵（每条都能失败；判据先落到具名运行器）

**统一口径**：① 走**真实 UI → IPC → Main → SidecarHost → 引擎 → 文件系统**，不 mock、不由渲染层伪造完成状态；② 每个运行器在**运行前后各算一次**其依赖源码的行尾归一化 SHA-256 并写进产物；③ 退出码必须为 0，且**必须出现结论行**（TAP `# tests`／`# pass`／`# fail`）；④ 只含合成语料，截图不得含真实案件信息。

| # | 验收条件 | 判据落点 | 读数与退出码 | 源码绑定 | 覆盖的失败模式 |
| --- | --- | --- | --- | --- | --- |
| 1 | release 信道请求／响应**双侧**拒绝：未知动作、未知字段、越界 `ttlMs`、跨动作应答、`workspaceId` 不符 | `tests/product/release-ipc-contract.test.mjs`（新） | exit 0；通过／失败数入日志 | 契约文件清单摘要 | 越权读取（信封层） |
| 2 | 码集恒等式；`contracts/ipc/*.json` 与源码一致 | 同上 ＋ `pnpm schema:check` | exit 0 | pin 与源码双向 | 契约漂移 |
| 3 | **真实 Main → 真实引擎**（不 mock）：`release.plan` → `publish` → 签署判定＋追加 → `access.read` → `recovery.*` 各一次 | `tests/product/release-engine-integration.test.mjs`（新） | exit 0；`# pass`／`# fail` | 引擎与宿主文件摘要 | 接口不通、形状不符 |
| 4 | 发布后**重启**仍能打开工作区并读到批准材料 | `tests/product/release-ipc-window.test.mjs`（新）＋ `tools/acceptance/run-release-window.mjs`（新，两进程） | 两进程各 exit 0；`n/n + 1/1` | 运行前后各一次、逐文件摘要入产物 | 重启后读不回、指针丢失 |
| 5 | **旧批准失效**：陈旧 `planDigest` 发布 ⇒ 具名拒绝且发布区**零字节变化** | #3／#4 ＋ 重跑 `run-atomic-release-acceptance.mjs` | exit 0；拒绝码入产物 | 既有台绑定 | 旧批准失效 |
| 6 | **安全图片失效**：无当前安全结果 ⇒ `IMAGE_NOT_RENDERED`／`IMAGE_STALE` 阻断，`publish` 被挡下 | `release.plan` 的 `blockers` 读数 | exit 0；`publishable:false` 与阻断项逐名 | 就绪契约源码摘要 | 安全图片失效 |
| 7 | **写入中断**：8 个检查点逐个杀进程，重启后 `recover` 幂等；两个候选 ⇒ 拒绝且整树零改动；旧可用版本仍可读 | #3 ＋ `run-atomic-release-acceptance.mjs` 崩溃矩阵（种子从引擎 `contract()` 读） | exit 0；逐检查点状态读数 | 同上 | 写入中断 |
| 8 | **失败清理**：取消／超时／崩溃后无残留暂存、无残留进程、无半成品指针；不可回收 ⇒ `ISOLATION_REQUIRED` | #4 的清理断言 ＋ `run-sidecar-native-tree.mjs` 形态 | exit 0；`cleanup.absent=true` 一类 | 窗口运行器源码清单 | 失败清理 |
| 9 | **越权读取**：原件／映射／恢复缓存／内部台账／未发布版本／`.CaseRedactor.*` 全部具名拒绝；拒绝后授权根外零写入 | #3 ＋ 重跑 `run-agent-access-acceptance.mjs` | exit 0；拒绝码与外部字节读数 | 既有台绑定 | 越权读取 |
| 10 | **权限失效**：授权到期、撤权、过期／已消耗 `grantId` ⇒ `PATH_EXPIRED`／`PATH_REVOKED`／`SENSITIVE_RECOVERY_GRANT_SPENT` | #3 ＋ 重跑 `run-recovery-acceptance.mjs` | exit 0 | 既有台绑定 | 越权读取、失败清理 |
| 11 | **重复签署**：同 `releaseId` 第二次 ⇒ `SENSITIVE_SIGN_ALREADY_SIGNED`，台账只有一行该记录 | #3 ＋ 重跑 `run-signature-acceptance.mjs` | exit 0；行数读数 | 既有台绑定 | 重复签署 |
| 12 | **报告漂移**：`safety-report.json` 或版本内容改一字节 ⇒ `SENSITIVE_SIGN_REPORT_DRIFT`／发布面阻断 | #3 篡改用例 | exit 0；具名码 | 同上 | 旧批准失效 |
| 13 | **隐私**：渲染层可见面、发布产物、日志、IPC 响应的秘密扫描；恢复明文不进 Agent 区／日志；回报不含盘符／UNC／`..` | `tests/product/renderer-secret-surface.test.mjs` | exit 0；扫描计数 | 扫描器与产物 | 越权读取、隐私泄漏 |
| 14 | **AUD-0918 三项探针保持通过** | 既有三套探针重跑 | 各 exit 0 | 既有绑定 | 历史回归 |
| **15** | **首次发布在 `version-committed` 之后取消／中断 ⇒ 重启后不得意外成为当前发布**：`release.status` 的 `current` 仍为空（指针 unpublished），候选出现在 `unclaimed` 里且未被认领 | `release-ipc-window`（重启进程）＋ `release-engine-integration` 的定点注入 | exit 0；指针字节与 `status` 逐字段 | 运行前后摘要 | 意外发布 |
| **16** | **显式处置两条路径**：认领（`adopt=true`）⇒ 指针补上并记 `ACTION_REPAIRED_POINTER`；丢弃（`adopt=false`）⇒ 只清暂存／stray、**版本目录保留**、指针仍 unpublished | 同上 ＋ `python-core/tests/test_atomic_release.py` 扩写 | exit 0；`actions`／`unreferenced` 读数 | 引擎测试绑定 | 意外发布、失败清理 |
| **17** | **取消语义**：可承认的取消仅限检查点 1–3 且须"整树回收＋暂存为 0"；第 4 格及以后 ⇒ **不得**返回 `cancelled`，报"版本已形成、未切换"；未回收 ⇒ `ISOLATION_REQUIRED` | `release-ipc-window` ＋ `run-sidecar-native-tree.mjs` | exit 0；任务态与回收读数 | 同上 | 取消被误报 |
| **18** | **旧可用版本不被删除**：取消／丢弃／恢复／回滚全程 `versions/` 版本目录集合**单调不减**（逐名比对） | #7／#16／#17 的断言段 | exit 0；集合差为空 | 引擎测试绑定 | 版本被删 |
| **19** | **授权固定版本**：grant 后发生 publish／rollback ⇒ 旧授权**任一**读取（含 `AGENTS.md`／`current.json`）被拒；重新 grant 后新版可读；发布／回滚后 Main 主动 revoke 的读数 | #3 ＋ `release-ipc-window` | exit 0；拒绝码与 revoke 计数 | 授权服务与契约摘要 | 越权读取（版本漂移） |
| **20** | **容器化与旧格式**：`recovered-mapping.json` 必须是容器；裸 payload（旧形状）⇒ `SENSITIVE_RECOVERY_INPUT_INVALID`；容器内无描述自身整文件属性的字段；`resultPayload` 无明文 | `python-core/tests/test_sensitive_recovery*.py` 扩写 ＋ 隐私扫描 | exit 0；具名码 | 引擎测试绑定 | 旧格式混入、隐私泄漏 |
| 21 | **变异**：每处交付要求至少一处变异瞄准；判据＝**失败集恰好等于事前声明集**；留 1 处 clean-control；收尾**逐字节还原**并跑回全绿 | `run-atomic-release-acceptance.mjs` 变异段（WB-04 扩写） | 变异报告 `passed`、0 非预期差异 | 变异前后摘要 | 检查失效 |
| 22 | **治理**：新测试登记进 `categories.mjs` 且成员归属唯一；`pnpm lint`／`typecheck`／`schema:check`／`git diff --check`；T09.1 六类回归 fresh 全量 | `tools/regression/run-full-regression.mjs --fresh` | 各 exit 0；20/20 聚合、0 pending | 输入摘要与盘上一致 | 测试未被运行 |
| **23** | **`H-采纳` 正向（§3.9）**：事实未变时认领成功——指针补上并记 `ACTION_REPAIRED_POINTER`，`release.status` 由"未完成"转为"已发布"，候选成为当前版本 | `python-core/tests/test_atomic_release.py` 扩写 ＋ `tests/product/release-engine-integration.test.mjs` | exit 0；`actions`／指针读数逐字段 | 引擎与集成台绑定 | 认领路径不可用 |
| **24** | **`H-采纳` 反例集（逐条具名拒绝，且每条都断言 `current.json` 逐字节未变、候选目录未被删除）**：① 决定变化后认领 ⇒ `SENSITIVE_RELEASE_PLAN_STALE`；② 策略变化 ⇒ 同上；③ 安全图片缺失／陈旧 ⇒ H1 阻断项逐名；④ 候选内 `safety-report.json` 漂移 ⇒ `SENSITIVE_PUBLISH_CANDIDATE_DRIFT`；⑤ 候选不完整／清单摘不符 ⇒ `SENSITIVE_PUBLISH_NO_VERSION` 或 `_CANDIDATE_DRIFT`；⑥ **无法证明同一候选**（来源摘要缺失或不可比对）⇒ `_CANDIDATE_DRIFT`，**不得**按最接近者认领；⑦ 认领判定与写之间指针被他方改动 ⇒ `SENSITIVE_PUBLISH_POINTER_DRIFT` | 同上（每条一个注入点） | exit 0；7 条拒绝码逐条断言 | 同上 | 旧批准被沿用、意外发布 |
| **25** | **`adopt=false` 后的重启仍如实显示未完成**：丢弃不当场认领；重启后 `release.status` 报未完成 ＋ 候选 `releaseId`；且**在律师未选择丢弃前**，暂存／`.next`／journal／ledger／候选目录的**数量与摘要均未变**（待处置证据未被静默清掉） | `tests/product/release-ipc-window.test.mjs`（重启进程） | exit 0；逐项数量与摘要差为空 | 运行前后摘要 | 静默认领、证据被清 |

**必须重跑的既有板**：`safe-markdown`／`agent-index`／`release-allowlist`／`atomic-release`／`agent-access` 五套；`signature`／`recovery`／`audit` 三套；以及受 `sidecar_worker.py`／`recovery.py` 影响、`.runtime/wb03-stale-window-boards.md` 里现役的窗口板条目。**不手改任何哈希**；定向补测只记"该范围的定向复核"，**不得写成一次全量通过**。

## 7. 产物、归属与执行环境

### 7.1 产物与提交

- 新测试：`tests/product/release-ipc-contract.test.mjs`、`tests/product/release-engine-integration.test.mjs`、`tests/product/release-ipc-window.test.mjs`、`tests/product/renderer-secret-surface.test.mjs`（WB-01 §6.2 指定），**全部登记进 `categories.mjs`**。
- 新运行器：`tools/acceptance/run-release-window.mjs`（窗口产物必须有独立运行器）。
- 新证据目录：`artifacts/WB-04/`。
- 交付文档：`docs/verification/WB-04a-验收.md`、`docs/verification/WB-04b-验收.md`；`docs/操作日志.md` 置顶；README 与任务书"当前阶段"行按同一句同步（**逐字一致**）。
- **分段提交（P2）**：04a、04b 各自至少一个含编号的本地提交；**04b 收口前，任何文档／README／任务书里都不得出现"WB-04 已完成"**，只写"部分完成"。**未经同意不 push。**

### 7.2 量级与顺序

04a＝发布（`plan`／`publish`／`status`／`rollback`／`recover`）＋ Agent 读取（`grant`／`read`／`revoke`）＋ 取消边界；04b＝签署＋恢复＋审计读。**两段各自可独立验收**：04a 的验收不依赖签署与恢复动作；04b 以 04a 的产物为输入。

### 7.3 验收执行环境（**本通道观察**，不是通用结论）

**结论按用户 2026-09-25 的要求收紧：下文的 `EBUSY` 只是本会话通道的观察，不得当作通用结论，也不得据此指认产品缺陷。**

- **本通道观察**：本会话通道内无法创建子进程——任何 `spawnSync`（含 `C:\Windows\System32\cmd.exe`、`where.exe`、以及同一个 node 自身）均返回 `status=null, error.code='EBUSY'`，带／不带 `NODE_OPTIONS` 相同、`shell:true` 相同。
- **本通道的两组读数（仍记为本通道的失败，不得写成"已跑绿"）**：
  - 四份治理测试：**退出码 1、`# tests 18 / # pass 6 / # fail 12`**（红的是 spawn 的 12 项，不 spawn 的 6 项全绿）。日志：[复跑汇总](../artifacts/WB-04/ebusy-rerun.json)、[沙箱内](../artifacts/WB-04/ebusy-rerun-sandboxed.log)、[去 `NODE_OPTIONS`](../artifacts/WB-04/ebusy-rerun-no-node-options.log)。
  - 构建入口第一步 `node tools/windows/build-path-broker.mjs`：**退出码 1**，报 `Native broker build failed: undefined undefined`（内层 spawn 无 stdout／stderr）；**`out/native/` 四份产物与时间戳前后未变 ⇒ 未产生半成品**。日志：[构建尝试](../artifacts/WB-04/build-attempt-path-broker.log)。
  - 可用：纯 node、不 spawn 的检查可以跑通（如 `node tools/ipc/export-schemas.mjs --check` ⇒ **exit 0，`IPC JSON Schemas verified: 15`**，[日志](../artifacts/WB-04/schema-check-in-channel.log)）。
- **通道外的独立读数（用户方提供，不是本通道的读数）**：Codex 已在原生 Windows **独立复跑四份治理测试 ⇒ exit 0、21/21**。两条读数**用例总数不同**（本通道 18／通道外 21），因此**不把两者当作同一次命令的对照**；通道外读数为准，本通道读数仅作为"该通道不可用于验收"的证据保留。
- **后果（对 WB-04 的硬约束）**：本项**全部窗口／集成／引擎台都依赖 spawn**，因此**都必须在本通道之外运行**；本通道内只能做只读核查、文档与纯 node 检查。**任何"可提交单元"都必须先在能启动子进程的环境完成测试**，否则不得提交、不得写"完成"。
- 本轮对这 12 项的处置：**既不写成"环境问题所以不算"，也不写成产品缺陷**；本通道读数与通道外读数并列记录（§8 第 4 条）。

## 8. 口径纪律（本文件自己也受它约束）

1. 本文件**不出现**"已接通""已消除""已可用"这类没有读数的断言；§1 每条都给复算方式。
2. §3.1 的"8 个检查点"、§3.8 的"43 → 49"、§6 的板数均为**易腐计数**，实施中变动须**全文回搜同步**。
3. **不得**把"设计写清"写成"判据已被验证"：本文件**没有任何一行产品代码因它变动**，§6 的 22 条**一条都还没跑过**。
4. **不得**把本通道的 `EBUSY` 写成"环境问题所以不算"，也**不得**据此指认产品缺陷；它必须被限定为"**本通道观察**"；通道外的 21/21 **不是本通道的读数**，**不得**写成"我已跑绿"；**定向复核**与**全量通过**在措辞上必须分开。
5. **不得**把路径竞态写成"已消除"（WB-05 的结论）；**不得**把 `reviewer` 写成身份认证或密码学签名。
6. **P4 已有条件批准** ⇒ §3.7 的取消边界与 §3.3 的固定版本授权可以落地，但**必须与 §3.9 的 `H-采纳` 门槛一并实现**（不得先做认领、后补检查）；**任何路径都不得跳过 `H-采纳`**，`adopt=false` 之后也不得让残留看上去"已清理"。
7. **不得**为通过而在本通道内盲跑：本通道不能构建、不能跑 spawn 型验收 ⇒ 停在可复现状态并交回代码、日志与卡点（§7.3）。
