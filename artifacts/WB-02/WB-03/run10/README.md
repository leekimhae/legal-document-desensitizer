# run10：15e「在途读取时切换案件」唯一一次定点窗口运行（2026-09-23 14:01–14:07）

用户指令：**只做一次** `WB02_REVIEW_STEP_ONLY=1`、`WB02_REVIEW_SWITCH=1` 的定点窗口运行；
启动前准备独立 runId、profile 与**完整原始日志**，并核对 `run-start` 的来源摘要。
**本次只跑了这一次，没有第二次，也没有换参数。**

> 与 run9 的区别：run9 的原始日志只从运行器判词里带回 tail，**不可复原**；本次的完整子进程输出
> 逐字节留存在本目录的 `window.log`（4350 字节），退出码单列在 `exit-code.txt`，不靠判词转述。

## 一、什么被替换、什么没有

| 项 | 值 |
|---|---|
| 入口 | `node tools/acceptance/run-case-window.mjs`（`pnpm acceptance:case` 调用的那个；`env -u ELECTRON_RUN_AS_NODE`） |
| 开关 | `WB02_REVIEW_STEP_ONLY=1 WB02_REVIEW_SWITCH=1`；**未加**任何实验开关（无 `WB02_DISABLE_HW_ACCEL`） |
| 子进程参数 | `tools/acceptance/case-index.js --user-data-dir=<本次 mkdtemp>/profile --disable-gpu`（运行器自己拼，未改） |
| profile | 运行器 `mkdtemp` 出的独立目录 `.wb02-case-window-sNRgME`（本次实际使用的那个） |
| 宿主形式 | 前台 ＋ 显式申请宿主执行权限；**回显 `⚠️ Sandbox bypassed (escalation-approved)`** ⇒ 这一条是"在沙箱外"的正向证据 |
| 来源摘要 | `WB02_SOURCE_SHA=70188c1`（见下节：这是 `docs/verification/WB-03-阻塞交接.md` §1 原配置里就有的字段，只写进 `run-start`，不改变产品行为） |
| 构建 | **未重建**。`out/main/case-acceptance.js` mtime `2026-09-23T04:45:35Z` 比 `desktop/`、`tools/acceptance/` 下所有被跟踪文件都新（最新源 `ImportPanel.tsx` `04:09:13Z`）；`git diff 8f61fdb HEAD -- desktop tools` 为空；仪表已核对落在产物里（`noteWorkspaceGuard` 4 处、`holderRequestId` 3 处、`reviewSwitchOpenHolder` 2 处、`reviewSwitchGuardRecords` 1 处、`__wb02ImportTrace` 1 处） |

## 二、`run-start` 的来源摘要（用户要求核对的那一项）

本次运行写了**两份** `run-start`，两份都记到了源码摘要：

| 文件 | 时刻 | profile | `sourceSha` | 模式 | 有无产物 |
|---|---|---|---|---|---|
| `run-start-6378753b-….json` | 06:01:13Z | `.wb02-case-window-sNRgME` | **`70188c1`** | `reviewStepOnly: true` ＋ `switchCases: true` | **有**（`runId 6378753b` 与失败产物一致） |
| `run-start-d0397885-….json` | 05:55:56Z | `.wb02-case-window-Be9W5B` | **`70188c1`** | 同上 | 无 |

⇒ 走 15e 的两个开关**确实生效**。**两条观察、不作断言**：①同一条命令产生两份 `run-start`，与
2026-09-22 §8 登记过的是同一现象；②前一份（05:55:56Z）的 profile 目录**已不存在**，其输出**没有留存**
（`window.log` 由后一次运行覆盖），因此**它是否运行过、结局如何，本次未取得读数，记为未知**。
本次的读数全部属于 `runId 6378753b`（与失败产物里的 `readings.runId` 逐字一致）。

## 三、本次是否执行到 15e —— **是**

`window.log` 的阶段行逐条走到 `[case] 15e in flight: hold 甲's read in its lock, leave the review
page, open 乙, then release 甲`，然后在**板子自己的一条断言**处中止（`Main refused the switch at
open: BUSY`），**没有结论行** ⇒ 按纪律：这不是"15e 通过"，是**15e 未通过且未定论**。
**GPU FATAL 本次没有出现**（日志里 `GPU process` 行 0 条）。

## 四、15e 各项判据的结果

板子把 15e 分成 ①–⑥ 六步。本次走到第 ③ 步的断言就中止，因此**只有 ①–③ 有读数**：

| 步 | 判据 | 结果 |
|---|---|---|
| ① | 甲的真实读取**进锁并被挂住**，"在途"是读出来的 | **通过**：`reviewSwitchInFlight.outstanding = 1` |
| — | 进入 `#review` 时「打开已有工作区」按钮可用性 | 读数 `"true"`（= 禁用），与 run3 一致 |
| ② | 正常导航离开复核页后，那次读取**仍然在途** | **通过**：`outstanding = 1`；按钮恢复可用 |
| ③ | 经按钮打开乙：4 组观察点 | **失败**：Main 在 `open` 一步**具名拒绝 `BUSY`** |
| ④ | 乙的案件身份与页面 | **未执行**（第 ③ 步断言先中止） |
| ⑤ | 放行甲、等终态记录（期望 `FORBIDDEN`） | **未执行** |
| ⑥ | 迟到结果落地后多次采样、按 `workspaceId` 计数 | **未执行** |

未取到的读数（**明确缺失，不推算**）：`reviewSwitchBeforeRelease`、`reviewSwitchLateJiaAnswer`、
`reviewSwitchAfterLateSamples`、`reviewSwitchInFlightCounts`、`reviewSwitchScreenshots`。

## 五、「打开乙」的实际产品应答、等待点，与持有者（本次要取的那一项）

点击时刻的读数（全部来自页面自己或守卫自己）：

| 读数 | 值 | 出处 |
|---|---|---|
| 点击时按钮可用性 `buttonBefore` | `"false"`（**按钮可用**） | 页面 DOM |
| 点击是否真的发出请求 | `sent: true`（`run()` 记录了 `requestId 6d4bb388`） | 面板自己的 trace |
| Main 的四步 | `received → beginDraining: ok → reclaimAll: ok → open: **refused / BUSY**` | `out/main` 的步进记录 |
| 页面收到的应答 | `ok: false`，`code: BUSY`；页面自己的话：`工作区正在处理另一项操作，请稍后重试。（BUSY）`，面板 `data-workspace-state = "empty"` | 页面 DOM ＋ trace |
| **持有者** `holderAction` | **`list-imports`** | **守卫自己在拒绝处写的** |
| **持有者** `holderRequestId` | **`a781cdde-9db9-472b-adb9-d58d5c8ad227`** | 同上 |
| 持有者已持有时长 `holderHeldMs` | `311` | 同上 |
| 持有者能否在页面上认领 | `known: true`，`action: list-imports`，点击时 `settledAt` 仍为 `null`（`unsettledAtClick: true`） | 与导入面板自己的 trace 按同一个 `requestId` 对齐 |
| 守卫记录是否完整 | `guardDropped = 0`；`seq 1..29` 连续，含 `27 held(list-imports a781cdde)`、`28 refused(list-imports 491c8311 ← 持有者 a781cdde)`、`29 refused(open 6d4bb388 ← 持有者 a781cdde)` | 守卫自己的记录 |

⇒ **"打开乙没有落地"的直接原因是产品侧可读的**：点击时占着工作区控制器**单飞守卫**的，是
**页面自己发出去的 `list-imports`**（导入面板在 `#workspace` 上的挂载副作用），而**同一条守卫在
点击时被告知"不忙"**——按钮被渲染为可用，点击随即被同一个持有者具名拒绝。
**这不涉及 15e 挂在锁里的那次甲读取**：那是案件通道的锁，与工作区通道的守卫是两条路。

**明确写为未知的三项**（不从页面未切换、也不从日志先后顺序推断）：
1. `491c8311` 这条 `list-imports` 是**哪一个组件实例**发出的（一次面板实例的 `pending.current` 在
   自己的请求未结算时不可能再发第二次；本次没有逐实例仪表，**实例归属未取到读数**）；
2. 点击时刻 `App` 的 `importBusy` **直接读数**没有采集（只有它派生的按钮读数）；
3. 05:55:56Z 那份 `run-start` 对应进程的结局（见 §2）。

## 六、GPU 与清理状态（本次核过）

| 项 | 结果 |
|---|---|
| GPU FATAL | **无**（`GPU process exited unexpectedly` 0 条、`GPU process isn't usable` 0 条） |
| 运行器退出码 | **1**（`exit-code.txt`）；结束方式＝子进程断言失败，非超时、非信号 |
| 运行器判词 | 有（`Case acceptance failed after stage "15e …" (exit code 1; no verdict line was printed)`）；**本档案不拿它替代原始日志**，`window.log` 是子进程原文 |
| 耗时 | `06:01:12Z → 06:07:28Z`，约 6 分 16 秒 |
| Electron 残进程 | **0** |
| 临时目录 | `.wb02-case-window-sNRgME`（`[safe-delete] 操作失败 … Some operations were aborted`）、`.wb02-case-window-UORdWH`（`SAFE_DELETE_BULK_CONFIRM_REQUIRED count=82`）**两个未删**，保留为证据；工作区累计 `.wb02-case-window-*` **142** 个未删（守卫拒绝，**未绕过、未拆批**） |
| 产物 | `case-window-review-step.json` **未更新**（仍是 09-22 22:46 的旧件）；`case-window-review-step-failure.json` **已更新为本轮**（14:07，32224 字节），即本档案的同名副本 |

## 七、由本次读数定位到的问题与最小修复

**问题（读数支撑，非推断）**：工作区面板的按钮可用性只由各面板**自己的** `busy` 声明决定，而
`ImportPanel` 会在"自己发的请求仍在途"时把该声明降下来 —— ①挂载副作用发出的 `list-imports`
在被卸载后不会再清（其 `finally` 里的清理受 `live()` 门控），清理落在**卸载时无条件执行的那一句**
上；②被 `BUSY` 拒绝时它也把 `busy` 降为 false，而 `BUSY` 的定义恰恰是"锁仍被别人持有"。
于是页面提供了引擎必然拒绝的动作。

**最小修复**（新增 1 个模块、改 3 处调用点，**未动按钮路径、未动锁、未动任何页面判据**）：
`desktop/renderer/src/workspace-inflight.ts` 按 **requestId** 计数"工作区通道在途请求"，
在请求自己的 `finally` 里释放（**与 `live()` 无关**，所以面板卸载不会丢），`App` 把它并进
`disabled` 表达式。这样板子本来就有的"等按钮可用再点"会等到守卫真的空出来，而不是等到某个面板
自己觉得不忙。

**验证**（不依赖窗口）：
- 新增 `tests/product/workspace-channel-busy.test.mjs` **6/6**；
- **变异 4 处、事前声明、失败集恰好相等**（clean control 无变异 6/6）：
  M2 把释放挪进 `live()` ⇒ `{判据3, 判据6}`；M3 把计数移到抑制判据之前 ⇒ `{判据3}`；
  M4 从 `App` 的 `disabled` 里去掉通道项 ⇒ `{判据5}`；M5 让释放不再幂等 ⇒ `{判据1}`；
  收尾逐字节还原（比对 sha256）。*M2/M4 的**声明**第一次写错（M2 集合不全、M4 撇号转义），按实测重填后复跑为精确相等——见 `操作日志` 同日条。*
- 既有相关套件 **40/40**（含 `import-panel-trace`、`renderer-shell`、`case-switch-while-reading`、
  `workspace-switch-{guard-contention,guard-holder,steps}`、`workspace-ipc`）；
  `import-panel-trace.test.mjs` 的编译夹具**补了一条 import 重写**（否则它编译出的副本加载不到新模块，
  三条判据会因"副本没加载起来"而红——那是夹具缺陷，不是判据放宽，判据文字一字未动）；
- 双端 `tsc --noEmit` exit 0。

**是否需要一次定点复测：需要，但本次不跑**（用户限定本指令只做一次窗口运行）。理由是修复改变的
正是那次点击的等待点（"按钮何时可用"），只有窗口能证明 15e 的 ③ 之后能走通。

## 八、仍然没做到的（不得写成通过）

- 15e 的 ④⑤⑥ **未取得窗口读数**；切案的"迟到返回"仍**无窗口读数**；
- 数据变化场景、**原配置下的完整窗口验收**：仍未做（13c、忙碌两分支、切案 15a–15d 的 `status` 依设计都是 `partial`）；
- **WB-03 整体仍为部分完成**；本档案**不构成** 15e 通过、也不构成整体门禁通过；
- 换过源的板子一律**过期**，刷新只能靠重跑，**不得手改哈希**（清单与入口见 `.runtime/wb03-stale-window-boards.md`）。
  按**全 `artifacts/` 扫描**（不按目录猜），绑定本次改过的 `App.tsx`／`ImportPanel.tsx`／`WorkspacePanel.tsx`
  的产物共四个：**T01.4、T02.1、T02.2、T04.4（routing-window）**。其中 **T01.4 是本轮新过期的**
  （`artifacts/T01.4/shell-acceptance.json` 绑定 `App.tsx`，而它此前不在过期清单里；全量套件里
  `T01.4 real Electron journeys and screenshots match the current shell sources` 因此转红）——
  本档案 §8 的初稿曾写"没有新增过期板"，**此处更正**。T02.1／T02.2／T04.4(routing-window) 在本轮之前
  就已过期，本轮不给它们新的状态变化。
- **全量产品套件**（本轮唯一一次，已跑完、未重跑）：**946 项、916 通过、30 失败**（约 33 分钟）。
  **逐条归因见同目录 `suite-failures.md`**（按测试编号列出、互不重叠）：**A 因本次改动而过期的证据摘要 1 条
  （#865 T01.4，绑 `App.tsx`；只说明证据过期，不等于产品行为回归）**；**B 本轮之前即已过期 8 条
  （#288／#333／#334／#341／#342／#351／#542／#913，T09.1 产物记 177 个测试文件而盘上现 200）**；
  **C 未归因 21 条**（未做基线对照 ⇒ 既不说本次改坏了它，也不说与本次无关）。
  **更正**：初稿把 `renderer-shell` 的失败（#614）写成"纯逻辑／已证实的环境假红"，**错**——日志里是
  真实 Electron 窗口加载 `artifacts/T04.4/task3-ui/index.html` 的 `ERR_FAILED` 与两条 GPU 子进程退出行；
  单跑 14/14 只表示**未稳定复现**。详见 `suite-failures.md` 第二、三节（含该截图被改写与逐字节还原的取证）。
