# run9：唯一一次获准的 15e 窗口运行（2026-09-23 12:45）—— **GPU FATAL，已停止**

用户指令：**只用当前构建做一次获准宿主启动的 15e 窗口运行**；若 FATAL，归档本次启动、日志与退出状态后停止。
本文件即该归档。**未**跑第二次。

> ## ⚠️ 证据缺口（2026-09-23 13:2x 补记，如实登记，**不重构**）
>
> **本次运行没有独立保存的完整原始日志。** 既往各轮（run5/run6/run7/run8）都把子进程整段输出
> 落到 `.runtime/wb03-run<N>-window.log`；**run9 没有这个文件**（`.runtime/` 里只有 run6/7/8 的窗口日志）。
> 本归档第四节的日志片段是从**运行器判词**里带回的 tail（`case-window-report.mjs:33-37` 的 `tail(output, 40)`），
> **不是**一份独立留存的原始日志。
>
> **本文件不重构一份称作"原始日志"的文件，也不用任何其他运行的日志去补它。**
> 若后续需要 run9 的逐字节原始输出，只能靠**重新运行**取得（须另行获准），而 run9 的原始字节**已不可复原**。
>
> **来源绑定缺失**：`run-start-b8cba0de….json` 的 `"sourceSha": null` ⇒ 本次运行**未记源码摘要**，
> 故 run9 **无法**与某一版源码做哈希绑定。这是既成事实，**不手填**、不推算。
>
> **并记（不混入本归档）**：本轮调查中发生过一次**误启动**（12:52–12:54，**非 run9**），
> 其日志已改名为 `.runtime/wb03-mislaunch-2026-09-23-1254-window.log`，归属记录见
> `.runtime/wb03-mislaunch-2026-09-23.md`。**该次输出的任何内容都不属于 run9。**

## 一、启动前状态

| 项 | 值 |
|---|---|
| 提交 | `8f61fdb`（含路由核对、守卫仪表、`__wb02ImportTrace`） |
| `pnpm build:native` 四份产物 | 齐全（`PathBroker.exe`／`SidecarHost.exe`／`MineruHost.exe`／`SecretPrompt.exe`，10:59） |
| electron 产物 | **本轮重建**（改源在 12:4x，原产物 10:59 ⇒ 先重建） |
| 重建入口 | `node node_modules/electron-vite/bin/electron-vite.js build --config desktop/electron.vite.config.ts` |
| 重建结果 | 成功（`out/renderer/assets/index-iC8JSLci.js` 等） |
| 仪表落进产物（运行前核对） | `out/main/chunks/window-*.js` 命中 `noteWorkspaceGuard`/`holderRequestId` 9 处；`out/main/case-acceptance.js` 命中 `reviewSwitchOpenHolder`/`reviewSwitchGuardRecords` 3 处；`out/renderer/assets/index-iC8JSLci.js` 命中 `__wb02ImportTrace` 1 处 |
| 运行前基线归档 | `artifacts/WB-02/WB-03/run9/{case-window-review-step.before-run9.json, case-window-review-step-failure.before-run9.json}` |

## 二、启动参数（与既有运行器一字不差，无新增）

`WB02_REVIEW_STEP_ONLY=1 WB02_REVIEW_SWITCH=1 node tools/acceptance/run-case-window.mjs`

由 `run-case-window.mjs` 自己 spawn 子进程，参数固定为
`tools/acceptance/case-index.js --user-data-dir=<临时>/profile --disable-gpu`。
**未**加参数、**未**延长超时、**未**绕过按钮、**未**直调会话、**未**扩展场景。

## 三、启动记录（`case-index.js` 自己写的，原文）

`artifacts/WB-02/WB-03/run-start-b8cba0de-38ec-4760-886d-5c9998467c35.json`

> 注：该文件的 `"sourceSha": null` ＝**来源绑定缺失**（本次未记源码摘要），见卷首"证据缺口"。

```json
{
  "runId": "b8cba0de-38ec-4760-886d-5c9998467c35",
  "at": "2026-09-23T04:45:55.729Z",
  "sourceSha": null,
  "profile": "--user-data-dir=C:\\Users\\29628\\Desktop\\2026案件脱敏软件\\.wb02-case-window-QWX0KB\\profile",
  "argv": [
    "C:\\Users\\29628\\Desktop\\2026案件脱敏软件\\tools\\acceptance\\case-index.js",
    "--user-data-dir=C:\\Users\\29628\\Desktop\\2026案件脱敏软件\\.wb02-case-window-QWX0KB\\profile",
    "--disable-gpu"
  ],
  "switches": { "disableGpu": true, "hwAccelDisabled": false },
  "modes": { "reviewStepOnly": true, "failure": false, "busy": false, "busyStage": null,
             "ipcOnly": null, "switchCases": true }
}
```

⇒ 两个场景开关**确实生效**（`reviewStepOnly: true`＋`switchCases: true`），即本次确实会走 15e。

## 四、日志与退出状态（子进程原文）

> ⚠️ 以下片段**取自运行器判词的 tail**，**不是**独立保存的完整原始日志（见卷首"证据缺口"）。
> run9 **没有** `.runtime/wb03-run9-window.log` 这类独立文件；原始逐字节输出**已不可复原**。

```
[case] 0 makeCase
[15064:0923/124555.248:ERROR:content\browser\gpu\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1
[case] 12 review step
[15064:0923/124555.856:ERROR:...] GPU process exited unexpectedly: exit_code=1
[15064:0923/124556.064:ERROR:...] GPU process exited unexpectedly: exit_code=1
[15064:0923/124556.392:ERROR:...] GPU process exited unexpectedly: exit_code=1
[15064:0923/124556.557:ERROR:...] GPU process exited unexpectedly: exit_code=1
[15064:0923/124556.660:ERROR:...] GPU process exited unexpectedly: exit_code=1
[15064:0923/124556.660:FATAL:content\browser\gpu\gpu_data_manager_impl_private.cc:417] GPU process isn't usable. Goodbye.
```

运行器判词（原文）：

> Case acceptance recorded Chromium GPU FATAL (**exit code 2147483651**; last announced stage
> **"12 review step"**; **no verdict line was printed**): captured output reports the GPU child
> process died **6 time(s)** (exit_code 1). The cause is not established by this output; preserve
> launcher, profile and child-process evidence without changing Electron security settings.

- **到达的最远阶段**：`12 review step`（**未**到 15e/15d）。
- **退出码**：`2147483651`（＝`0x80000003`）。
- **有无结论行**：**无**。⇒ 按纪律，这不是"15e 失败"，也不是"15e 通过"，而是**这次运行没有产生裁决**。
- **耗时**：约 4 s（`12:45:55` → `12:45:58`）。

## 五、本次启动的沙箱状态（重要，且如实记录）

stderr 出现工具通道的沙箱拒绝回显：

```
[sandbox] 命令被沙箱拦截，以下操作被拒绝：
  - C:\Users\29628\.ssh (读 · 拒绝)
```

且**没有** `⚠️ Sandbox bypassed (escalation-approved)` 回显。

按已确立的归因纪律：**有该回显才是在沙箱外**；**无回显不指认权限，也不指认沙箱状态**
（2026-09-22 已撤回"无回显 ⇒ 未获宿主权限／必中止"）。因此本记录**只陈述这两条观察**，
**不**据此断言"因为没豁免所以崩"。同时也不断言"GPU 必崩"——run5/6/8 在同类条件下都启动成功，
本机最小探针六组合曾全 `READY`。

⇒ 这是一次**未取得裁决**的运行，**不**构成对 15e 的任何结论。

## 六、清理与残留（已核）

| 项 | 结果 |
|---|---|
| run9 临时目录 `.wb02-case-window-QWX0KB` | **不存在**（运行器 `finally` 已清理）⇒ 进程走完了清理路径 |
| Electron 残进程 | **0** |
| 新产物 | **未写**（`case-window-review-step.json` 仍是 09-22 22:46 的旧件；`case-window-review-step-failure.json` 仍是 11:12 的旧件）⇒ 与"未到写出产物那一步就终止"一致 |

## 七、按用户指令：**停止**

不再重跑。15e 的 `open: BUSY` 归因**仍停在**：拒绝已被具名定位（`8f61fdb` 之前），
**但持有者的实际读数为空**（本次未到达）。故：

- 不改产品；
- 不按 `ImportPanel` 的假设改行为（"ImportPanel 是持有者"**未被证实**，本轮不主张）；
- 等待下一次获准的宿主启动来取 `holderRequestId`/`holderAction` 的实际读数。
