# WB-04a 耗时诊断与优化方案

> **状态**：并行只读诊断产物，**不含任何源码改动**。由协助方在 Codex 执行取消矩阵（g10）期间独立完成；全部结论按「日志实证 / 代码推演 / 推测」三级区分。方案 A/B/C/D **均未落地**，待 Codex 当前验收序列（g10 取消矩阵 → g11–g13 → final 25 → 整分支评审收口）结束后，由 Codex 统一改源码 + 统一重跑受影响板。诊断基线 `3e08122`；不手改任何哈希/摘要，不覆盖 Codex 现场，不触发任何 spawn 型验收。

## 0. 结论摘要

| # | 根因 | 级别 | 证据等级 | 建议 |
|---|---|---|---|---|
| 1.1 | 逐作业原生宿主 teardown ≈22s/次，真 CPU 仅 ~120–250ms | 主导 | **日志实证** | 方案 C（单独立项） |
| 1.2 | 锁内 `region.final-plan` 重复重推（6 次调用 → 可省 3 次） | 次要 | **代码推演** | 方案 A（推荐，零语义变化） |
| 1.3 | 安全文本包 plan 算完即弃、publish 再算 | 次要 | **代码推演** | 方案 B（降级，需评审） |
| 1.4 | 安全出图为纯 Python PNG 编解码（潜伏，真案会爆） | 潜伏 | **代码推演** | 方案 D（单独立项） |

整体判断：耗时瓶颈**不是产品逻辑错误**，而是「逐作业宿主 teardown 固定成本」被「锁内重复重推 + 两段式重复准备」放大；取消矩阵 26 个真实阶段里每个 cancel 阶段都为此付出约 10 分钟级墙钟。

---

## 1. 已确认耗时点（文件/行号 + 日志证据）

### 1.1 根因一：每个 Python 引擎作业起全新原生宿主，teardown ≈22s/次

**证据（日志实证）**：`artifacts/WB-04/release-prepare-*.json` 的 `diagnosticTimeline`（对任意 prepare 阶段结构成立，样本读数取 `310343ba` 那次，120 事件 / 15 个宿主作业）。逐作业形态一致：

| 阶段 | prepared→started | started→exited（真 CPU） | exited→cleaned（teardown） |
|---|---|---|---|
| sensitive.scan | ~130ms | **119ms** | **≈21.6s** |
| sensitive.resolve | ~128ms | 117ms | ≈21.7s |
| region-final-plan ×6 / manual ×6 / region-render ×1 | ~130ms | ~120–150ms | ≈21.5–22.3s |

即 **15 个作业 teardown ≈ 330s**，占 prepare 阶段总墙钟（~697s）近一半；「cleaned」事件对应 `runtimeAclRemoved + profileDeleted`。

**落点（代码）**：`desktop/electron/paths/path-grant-service.ts` 的 `applyAcl`(:655) → `recoverAcl`(:813) → `checkAclAbsent`(:819) 与 AppContainer profile 删除。`recoverAcl` 逐文件循环（`:813` 的 `for (const page of before)`）——文件越多越慢。

### 1.2 根因二：锁内 `region.final-plan` 重复重推（6 次调用 → 可省 3 次）

**证据（代码推演）**：`desktop/electron/release/publication-lock.ts:60` `runPublicationInLock` 在**同一次锁回调**内依次触发：

| # | 调用点 | 触发链 | 是否可缓存 |
|---|---|---|---|
| 1 | `verifyPreviewWitnessInLock`(:70) | `previewWitnessInLock`→`reviewReadinessInLock`(:1259)→`finalPlanInLock`(:1291) | 首次，必算 |
| 2 | `readinessInLock`(:75) | 同上 | **可命中**（与 #1 之间无写） |
| 3a | `prepareInLock`(:81)→`finalPlanInLock`(:1459) | 直接 | **可命中** |
| 3b | `preparePublishSafeTextInLock`(:1385)→`regionFinalInputInLock`(:1388)+`finalPlanInLock`(:1389) | 直接 | **可命中** |
| 3d | `verifyReleasePlanJob` 的「after」→`finalPlanInLock`(:1413) | 检测 safe-text 作业期间漂移 | **不可缓存**（刻意） |
| 4 | `verifyPreviewWitnessInLock`(:89) | 检测锁持有期间 durable confirmation 漂移 | **不可缓存**（刻意） |

其中 `finalPlanInLock`（`case-controller.ts:1164`）跑 `runCaseJob('region.final-plan')`；`regionFinalInputInLock`（`:1116`）内部经 `manualSnapshotInLock` 跑 `runManual('manual.state')`（`:1156`）——**各是一个 ~22s 宿主作业**，故每次「readiness/plan 重推」≈ 2 × 22s ≈ 44s，与 prepare 日志里 `path-grant.applyAcl` 的 ~44s 间隔吻合。

**关键结论（不是「缓存 6 次」）**：#2/#3a/#3b 与上一次计算之间**无任何写动作**，输入（scan/resolve/manual/policy 提交态）在同一锁内不变，`region.final-plan` 是这些提交态的纯函数，故这 3 次是纯冗余、可安全命中缓存。**#3d 与 #4 是刻意的漂移检测**（`plan-job-cleanup.ts:39-56` 注释、`publication-lock.ts:86-92` 注释均明文要求重读），缓存它们等于删掉安全检查。

### 1.3 根因三：安全文本包「算完即弃」

**证据（代码推演）**：`release.plan` 经 `withReleasePlanSnapshot`（`case-controller.ts:1427`）的 `prepareInLock` 跑 `publish.safe-text`（`sidecar_worker.py:796`）产出安全文本包，plan 结束即由 `cleanupPreparedInLock`→`cleanupReleasePlanJob`（`plan-job-cleanup.ts:15`）删除；`release.publish` 经 `withPublicationLock`（`:1498`）再跑一遍同一个 `publish.safe-text`。两段式里该包被算两次。

**但注意（降低方案 B 优先级的关键）**：每次 `runCaseJob` 生成新 `caseJobId`，safe-text 落在 `02_解析中间产物/<caseJobId>/publish-safe-text` 下，plan 与 publish 是**两个不同的作业树**；「复用」不等于「不删」，而需要把 safe-text 从「派生作业暂存」提升为「可复用提交记录」，触及 `commit-store` 记录语义与「plan 后未 publish 就重启」的残留生命周期——**不再是严格零语义变化**。

### 1.4 根因四（潜伏）：安全出图是纯 Python PNG 编解码

**证据（代码推演）**：`python-core/desensitizer_core/sensitive/regions.py` `decode_image`(:223)、`encode_image`(:290) 为纯 Python 逐像素实现，无 PIL/numpy；`regions.py:118-121` 自述上限「20 页、每页 2400px」。合成样例仅 2 小页故 CPU ~120ms；真案 20 页量级会到 ~40s/页 × 20 ≈ 十几分钟/次 render，且会因 1.2 的重推再放大。

---

## 2. 尚缺的耗时数据

1. **cancel/seed/observe 阶段无逐事件耗时**：`cancel-matrix-cancel-0-*.log` 只有 `native job started/cleaned`（无 elapsedMs），不像 prepare 阶段有 `diagnosticTimeline`。故 1.2 的「6 次调用」实测耗时是**代码推演**、非日志直读。
2. **22s teardown 未拆到子系统**：`profileDeleted` 与 `runtimeAclRemoved` 各占多少、`recoverAcl` 逐文件循环实际扫了多少文件，均无读数。
3. **单次 `release.plan`/`release.publish` 端到端墙钟**只有预算（cancel 阶段 `budgetMs=3800000`）无实测值——只知「没超时」、不知「到底多久」。

---

## 3. 最小改进方案与安全边界

### 方案 A（推荐，零语义变化）：锁内缓存 region.final-plan（可直接照抄）

> 行号均为 Codex 改后（当前工作区）版本；`publication-lock.ts` 关键调用点：`verifyPreviewWitnessInLock` :70（首次）/:89（锁末见证）、`readinessInLock` :75、`prepareInLock` :81。

**改动 1｜缓存类型 + `finalPlanInLock` 缓存**（`case-controller.ts:1178`）

在 `finalPlanInLock` 附近定义 `type LockedPlanCache = Map<string, Awaited<ReturnType<typeof finalPlanInLock>>>;`，给 `finalPlanInLock` 加第 5 参数 `planCache?`：
- `const region = staged ?? await regionFinalInputInLock(...)` 之后，取 `key = sha256(canonical(region.payload))`（现 :1183 已作为 `sourceSha256` 计算，无需重算）；
- `const hit = planCache?.get(key); if (hit) return hit;`
- 未命中才跑 `region.final-plan` 作业，校验后 `planCache?.set(key, plan)` 再返回。

**改动 2｜透传（命中）**
- `reviewReadinessInLock`(:1273) 加第 5 参 `planCache?`，:1305 改为 `finalPlanInLock(..., region, planCache)`。
- `preparePublishSafeTextInLock`(:1399) 加第 5 参 `planCache?`，:1403 传入；**:1427 的 `after = finalPlanInLock(...)` 不传**（强制重算，保留漂移检测）。

**改动 3｜创建 + 只传给 readiness/prepare**
- `withReleasePlanSnapshot`(:1463)：在 `running.add(controller)` 后建 `const planCache: LockedPlanCache = new Map()`；`readinessInLock`(:1491)/`prepareInLock`(:1494) 闭包传 `planCache`；**`verifyPreviewWitnessInLock`(:1487) 闭包不传**（其内部 `previewWitnessInLock`→`reviewReadinessInLock`→`finalPlanInLock` 不带缓存，强制重算）。
- `withPublicationLock`(:1534) 同样处理（`readinessInLock` :1566 / `prepareInLock` :1569 传，`verifyPreviewWitnessInLock` :1562 不传）。

**安全边界（写死）**
1. `planCache` 生命周期 = 单次 `withReleasePlanSnapshot`/`withPublicationLock` 调用，函数返回即丢弃，天然不跨锁、不跨 `release.plan`/`release.publish` 两个 IPC 请求。
2. 只命中「锁内无写动作」段（`readinessInLock`、`prepareInLock` 前段）；`after` 回查(:1427) 与锁末见证（`publication-lock.ts:89`）不传 cache。
3. key = `region.payload` 的 canonical SHA-256，涵盖 policy/scan/resolve/decision/materials/manualDraft 全部输入；任一提交态变化 ⇒ 不命中 ⇒ 自动重算。
4. 纯去重：不改任何拒绝码/产物摘要、不触碰 `publish.safe-text` 作业本身。

**预期收益（修正后，比方向稿保守）**：region.final-plan 作业 6 → 4 次（#1 首次、#3d after、#4 锁末见证仍各算一次，#2/#3a/#3b 命中），约省 2 × 22s ≈ 44s/动作；8 检查点 cancel 阶段 ≈ 12 分钟。manual 作业暂不缓存（仍 6 次）。

**验收判据**：改后重跑绑定 `case-controller.ts`/`publication-lock.ts`/`plan-job-cleanup.ts` 的板（`release-engine-integration`、`release-ipc-window`、`release-material-path`、`release-pointer-intent` 等），断言**失败集与改动前一致**（纯去重不得改变任何拒绝码/产物摘要）；并核对 #3d/#4 的漂移检测用例（IMAGE_STALE/PREVIEW_STALE/SENSITIVE_RELEASE_PLAN_STALE）仍红（证明安全检测未被缓存掉）。

**可选升级（A-full，收益翻倍，单独评估）**：`regionFinalInputInLock`(:1130) 同样缓存，跳过 `runManual('manual.state')`(:1170)——key 用步骤 1-6 便宜读结果（policy/scan/resolve/decision/materials/manualSnapshot）的 canonical 摘要；需把函数拆成「算输入 → 查缓存 → 跑作业」三段，改动大于 A-min。

### 方案 B（降级，需评审）：安全文本包跨 plan→publish 复用

**原因**：见 1.3——「复用」需把 safe-text 从「派生作业暂存」提升为「可复用提交记录」，触及 `commit-store` 记录语义与「plan 后未 publish 就重启」的残留生命周期，**不是零语义变化**。建议单独立项，由 Codex 在 04a 收口后评估，不并入本轮最小改动。

### 方案 C（单独立项）：拆解 22s teardown

**方向**：先补齐 §2-2 的测量（profile 删除 vs 逐文件 ACL 回收各占多少），再决定是否可批量化/暖宿主。**严禁**为省时合并作业或复用宿主——逐作业 AppContainer 隔离是本设计的安全核心，改动须单独走审查。

### 方案 D（单独立项）：PNG 编解码换 PIL/OpenCV

**方向**：`regions.py:223/290` 用已有依赖加速。**安全边界**：契约判据是「解码后像素 + 遮挡盒」，不是文件字节（`regions.py:294-297` 已注明），故换编解码器不影响跨语言一致性；但仍需重跑 `mineru-ocr-evidence`/区域质量板确认像素级一致。

---

## 4. 剩余门禁中的明确遗漏

对照设计矩阵 §6 与 `WB-04a-20260928进度核验.md`「收口前仍须完成」，当前 g10 及之后的门禁里，以下**尚未有齐备证据**：

1. **关键按钮点击的真实控件台**：现有包内 IPC 旅程用 Main/preload/renderer **bridge 调用**，进度文档明写「关键按钮点击仍需独立真实控件台，不能以 bridge 调用覆盖」。
2. **三份过期证据刷新**：T04.3 OCR（仍 `running`）、T04.5 质量（绑旧宿主）、T09.4 交付旅程（绑旧发布引擎）——**禁止手改哈希**，须按当前源码重跑。
3. **7 类 H-采纳反例的 UI→IPC 全链独立读数**：「决定与策略不得合并冒充两类」，全链独立读数尚未齐备。
4. **完整真实窗口「回滚 + 撤权联动」**：控制器/固定版本测试已有，完整真实窗口联动证据尚未齐备。
5. **最终 `--fresh` 六类全量回归**（final-25 收口项：0 失败 0 pending + 源码绑定有效），尚未开始。

---

## 5. 交接说明

- 本文件为**独立诊断交付**，不进共享入口、不触发导航/回归测试、不影响 Codex 队列。
- 方案 A 的「可缓存 4 处 / 不可缓存 2 处」划分与安全边界可直接作为 Codex 落地 diff 的依据；具体 diff 由 Codex 在 g10 收尾后细化并自跑受影响板。
- 本文件未修改任何源码/产物/现场，未创建 git 提交；由 Codex 在收尾时一并 stage/commit。
