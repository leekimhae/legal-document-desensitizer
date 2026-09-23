# run11：15e 定点窗口复测（修复后的构建）—— **一份有完整输出的运行走完 15e**

用户指令：在归因与证据处理、更新操作日志并提交之后，用**当前构建**再做**一次** 15e 定点窗口运行；
不重跑全量套件或其他验收板；独立保存 runId、完整日志、退出码与构建摘要；遇 FATAL 则归档后停止。

**结果一句话**（措辞已收窄）：**一份有完整输出的运行**（`runId 97f819d8`）**进入了 15e 并走完 ①–⑥**，
板子自己四项检查全为 `true`，`打不开乙` 的 `BUSY` 拒绝**不再出现**（六步全 `ok`）。
**同一模式下另有一份 `run-start`（`77e52bb0`）其输出未留存、结局未知——本文件不对它下任何结论**（见 §二）。
**WB-03 仍记为部分完成**（见 §六）。

> 本文件只做措辞与结论的更正；**本次运行的原始证据文件未被改写**：
> `window.log`、`exit-code.txt`、`timing.txt`、`prelaunch.json`、两份 `run-start`、
> `case-window-review-step.json` 与 `verification.json` 都保持 run11 当时写出的字节。

## 一、构建（复测必须打在含修复的构建上）

| 项 | 值 |
|---|---|
| 提交 | `87db21d`（`desktop/` 的修复：`workspace-inflight.ts` ＋ `ImportPanel`／`WorkspacePanel`／`App` 三处调用点） |
| 为什么重建 | 上一次产物（`06:45Z`）**早于**修复（源 `07:11Z` 前后）⇒ 不重建则复测对象不是修复后的产品。项目规定的替代做法是按 `pnpm acceptance:case` 启动（内含构建）；此处按同一规矩先重建 |
| 构建命令／结果 | `node node_modules/electron-vite/bin/electron-vite.js build --config desktop/electron.vite.config.ts` ⇒ `exit 0`，`✓ built in 987ms` |
| 新鲜度 | `out/main/case-acceptance.js`（`07:05:56Z`）**比 `desktop/`、`tools/acceptance/` 下所有被跟踪文件都新**（最新源 `App.tsx` `06:11:47Z`） |
| 主包摘要 | `out/main/case-acceptance.js` sha256 `e1e8c5223b0ca608a5973e6900327fdecadc16a70ed591438a40e1dfd5b68143`（**与 run10 同值**，主进程侧本来就没改） |
| 渲染包摘要 | `out/renderer/assets/index-D5HaYqmQ.js` sha256 `834eea28ee24340646230f95c3441129a8b00e843146d0f0c6faa62acb74a614`（名称已由 `index-iC8JSLci.js` 变化 ⇒ 确实是新构建） |
| 修复确实进包 | `noteWorkspaceRequestFinished` ×3、`workspaceRequestsInFlight` ×2（渲染包）；`noteWorkspaceGuard` ×4、`holderRequestId` ×3、`reviewSwitchOpenHolder` ×2、`reviewSwitchGuardRecords` ×1、`__wb02ImportTrace` ×1 均在位 |
| 原生宿主 | 四份齐全（`PathBroker`／`SidecarHost`／`MineruHost` 本轮随构建重建 `07:05:5x`；`SecretPrompt.exe` `09-22`） |

## 二、启动与归属

| 项 | 值 |
|---|---|
| 入口／开关 | `env -u ELECTRON_RUN_AS_NODE WB02_SOURCE_SHA=87db21d WB02_REVIEW_STEP_ONLY=1 WB02_REVIEW_SWITCH=1 node tools/acceptance/run-case-window.mjs`（**未加**任何实验开关、未延超时、未绕过按钮） |
| 宿主形式 | 前台 ＋ 显式申请宿主执行权限；**有** `⚠️ Sandbox bypassed (escalation-approved)` 回显（只作正向证据） |
| 产出产物的那次 runId | **`97f819d8-e060-4f88-8359-093e8112ad5b`**（`run-start-97f819d8-….json`：`sourceSha: 87db21d`，`reviewStepOnly: true` ＋ `switchCases: true`，profile `.wb02-case-window-cobGO9`） |
| 另一份 run-start | `77e52bb0-a896-4b97-bea0-533b2caf4370`（`at 07:06:21.320Z`，profile `.wb02-case-window-GXBuOD`，同开关、同 `sourceSha`）——**它的输出没有留存，结局未取得读数，记为未知**；本文件**不猜**它为何出现、也不猜"为什么启动了两次"（`timing.txt` 记的开始时刻是 `07:07:23Z`，这是一条可核的时序观察，不是因果解释） |
| 完整原始日志 | `window.log`（3052 字节，本目录内，逐字节留存；**不是**运行器判词的 tail） |
| 耗时 | `07:07:23Z → 07:13:08Z`，约 5 分 45 秒 |

## 三、15e 逐项结果（①–⑥ 全部取到读数）

| 步 | 判据 | 本次读数 |
|---|---|---|
| ① | 甲的真实读取进锁并被挂住，"在途"是**读出来的** | **通过**：`reviewSwitchInFlight.outstanding = 1`；在 `#review` 上按钮 `disabled = "true"` |
| ② | 正常导航离开复核页后，那次读取**仍在途** | **通过**（板子在 ② 断言 `outstanding` 仍为 1 后才继续；否则会像 run10 那样在此中止） |
| ③ | 经**工作区按钮**打开乙 | **通过**：按钮 `buttonBefore = "false"`（可用）、`sent: true`；Main 走完整序列 **`received → beginDraining: ok → reclaimAll: ok → open: ok → settle: ok → answered: ok`**；**无拒绝**（`reviewSwitchOpenHolder = null`，`guardDropped = 0`）；点击后面板 `data-workspace-state = "ready"`、`label = "切换案件乙"`、错误文案为空 |
| ④ | 乙的案件身份与页面 | **通过**：`caseId = d6da6360-a997-49bf-9b54-aa1ca43f75a1`（＝乙的 workspaceId），1 行且状态全为 `undecided`（**没有甲的行**），此时 **甲的读取仍在途**（`outstandingJia = 1`） |
| ⑤ | 放行甲、等终态记录 | **通过**：终态 `thrown / FORBIDDEN`（`requestId a01483c7-0043-4532-aabe-9e7af02e9055`），`outstanding = 0` |
| ⑥ | 迟到结果落地后多次采样、按 `workspaceId` 计数 | **通过**：放行后 6 次采样，页面始终停在乙（`d6da6360…`）且行内容逐次相同；计数 `jia = {attempts: 1, complete: true, gapless: true, withoutId: 0, withoutWorkspace: 0}`、`yi = {attempts: 1, complete: true}`（`foreign` 报出对方案件，不判不完整） |
| 附 | 15a–15d | 甲 `048ae918-911c-4225-b92b-30eb107d36ff`／乙 `d6da6360-…`／回到甲同 ID，各 1 行 |

板子自己的判词行（原文）：

```json
{"task":"WB-02","mode":"review-step-only","status":"partial","checks":{"reviewStepCaseIsPreparedThroughTheProduct":true,"reviewStepReadsThroughTheRenderer":true,"reviewStepScreenshotCaptured":true,"reviewSwitchStaysOnTheCurrentCase":true}}
```

`reviewSwitchStaysOnTheCurrentCase` 是 15 节**全部断言之后**才写入的 ⇒ 它的 `true` 就是"15e 走完"。

## 四、退出码（两个不同的读数，不许混）

| 读数 | 值 | 依据 |
|---|---|---|
| 子进程退出码 | **0** | 运行器自己的话：`ended without a verdict … (exit code 0)` |
| 运行器进程退出码 | **1** | `exit-code.txt` |

**为什么运行器仍报失败（既往机制、非本次引入）**：`case-window-report.mjs:23` 的判词正则只认
`# tests` 或 `"status":"passed"`，而 `case-acceptance.ts:1566` 对 `WB02_REVIEW_STEP_ONLY=1`
**按设计**写 `status: "partial"` ⇒ 这个模式下运行器**永远**认为"没有判词"。
**本次不改它**：`run-case-window.mjs` 是 WB-02 两块板的绑定源，改它会让那两块板的证据摘要过期；
且本轮用户限定只做这一件事。**记为一处待办**：要么让运行器认识该模式自己的判词行，要么该模式改走
专用启动器（§8 的忙碌两分支当时用的就是专用启动器）。

> **后续（2026-09-23 同日，"续十"）**：该缺陷**已修复**——`caseWindowOutcome` 现在只在
> **明确是 `review-step-only` 模式**（两侧都认同这一模式）、最终判词结构合法、**该运行自己的检查全为 `true`**、
> 子进程退出 0、且无 GPU FATAL／超时的情况下，才把这个模式的判词识别为"**定点场景成功结束**"；
> 运行器同时改为读**本模式自己的产物**，并明确打印 `scope`（定点场景，**不是** WB-02／WB-03 完整验收）。
> **本文件不改写 run11 的退出码读数**——那一次确实退出了 1，因为那时运行器还不会认这个判词。
> `verification.json` 里的 `exitCodes.note` 记录的是当时的实现，保持原样。

## 五、GPU 与清理

| 项 | 结果 |
|---|---|
| GPU FATAL | **无**（日志里 GPU 行 0 条） |
| 超时／信号 | 无（未触发运行器 600 s 上限） |
| Electron 残进程 | **0** |
| 临时目录 | `.wb02-case-window-cobGO9` 未删（`SAFE_DELETE_BULK_CONFIRM_REQUIRED count=82`），保留为证据；工作区累计 `.wb02-case-window-*` **144** 个（**未绕过、未拆批**） |
| 已跟踪产物 | 本次**未**改动任何已跟踪产物（`git status` 在 `artifacts/` 下无 `M`）——与上面 §三 的结论一致：这一步现在真的走到了收尾 |

## 六、这次读数**确立**了什么、**没有**确立什么

**确立**：在同一条命令、同一场景、同一入口下，**修复后的构建**上**一份有完整输出的运行**走完 15e，
且它的六个判据都取到了正向读数；"打开乙"不再被 `BUSY` 拒绝。

**没有确立**（不写过头）：
- 我们手上是**一份有完整输出的运行**（同一模式下另有一份 `run-start` 无输出可核，结局未知）。
  **没有**做"同条件下关掉修复再跑一次"的对照 ⇒ **不能**把走通说成"由这次修复唯一导致"；
  与 run10（修复前，同一场景、被 `BUSY` 拒绝）并列，只能算**弱对照**，且两次运行的日期／时段不同。
- 本次模式是 `review-step-only`，板子按设计写 `status: "partial"` ⇒ **不构成** WB-02／WB-03 的完整验收。
- **WB-03 仍为部分完成**：数据变化场景、**原配置下的完整窗口验收**仍未做；T01.3 的 `package.json`
  证据失效仍开放；因本次修复而过期的证据摘要（`App.tsx`／`ImportPanel.tsx`／`WorkspacePanel.tsx` 绑定的
  T01.4、T02.1、T02.2、T04.4(routing-window)）**必须重跑才能重新取得读数，不得手改哈希**。
- 本次**未**跑全量套件、**未**跑任何其他验收板、**未**推送远端。
- **一处状态变化（如实记）**：`artifacts/WB-02/case-window-review-step.json` 的证据摘要由**过期转为当前**——
  本次运行重写了它，其 **16 个绑定源与盘上（LF 归一化）逐份相符（16/16，无过期）**；
  但 `status = "partial"`（该模式的设计值），所以**这不等于该板通过**，也不改变 §6 的结论。
