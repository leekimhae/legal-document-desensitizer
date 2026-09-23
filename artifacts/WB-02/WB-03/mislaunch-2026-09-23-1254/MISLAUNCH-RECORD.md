# 误启动档案：2026-09-23 12:52–12:54 的一次窗口运行（**非 run9**）

**性质**：本轮（"补全 run9 原始证据"）中，我以 `node tools/acceptance/run-case-window.mjs` 直接调用，
**误触发了一次真实的窗口验收运行**。用户本轮明确要求"不再启动窗口"。此文件是该次的**独立归属记录**，
**不并入 run9 归档**，也**不**被当作任何验收读数。

## 一、日志改名（已完成）

| 项 | 值 |
|---|---|
| 原名 | `.runtime/wb03-run9-window.log`（**名字里有 `run9`，是错的**：它不属于 run9） |
| 新名 | `.runtime/wb03-mislaunch-2026-09-23-1254-window.log`（已确认不含 `run9`） |
| 改名前存在性核对 | 目标名**不存在**（`[ -e ]` = no）；源存在、源≠目标 ⇒ 才执行 |
| 实际大小 | **213 B** |
| 哈希（改名前=改名后） | `sha256:63855be53e7c866982c4eaadda1ebeef2cf284e693b2d75433f082fd85643669` |
| 文件 mtime | 2026-09-23T12:54:03.773768300+08:00 |
| 行尾 | UTF-8 BOM + **CRLF**（`\357\273\277 \r \n` 开头） |

**内容（全文，共 8 条阶段行，无结论行）**：

```
[case] 0 makeCase
[case] 1 policy.catalog
[case] 2 the other three reads
[case] 3 policy.set
[case] 4 scan.run
[case] 5 reads agree with the commit
[case] 6 resolve.run
[case] 7a vault.seal cancelled
```

⇒ 到达阶段 `7a vault.seal cancelled`，**未写出产物**（`artifacts/WB-02/case-window*.json` 在 12:46 之后无写入）。
**没有退出码证据**：这次是前台直接调用、未捕获 `$LASTEXITCODE`，故退出码**未知**（不猜）。

## 二、实际运行模式（由 `case-index.js` 自写的启动记录判读，**不是 run9**）

本次误启动**产生了 2 份新的 `run-start-*.json`**（均由 `case-index.js` 写出）：

| runId | `at` (UTC) | profile | `reviewStepOnly` | `switchCases` |
|---|---|---|---|---|
| `fd8a96c4-6beb-492a-a3eb-c3d5e1d78d91` | 2026-09-23T04:52:03.160Z | `.wb02-case-window-C4PRuF` | **false** | **false** |
| `9afe2aa8-1513-43ac-a4ad-f576fe0205b1` | 2026-09-23T04:52:13.169Z | `.wb02-case-window-eoD79e` | **false** | **false** |

**关键归属判据**：两份都是 `reviewStepOnly: false` ＋ `switchCases: false`，而 run9 是 `true` ＋ `true`。
⇒ 这两份**绝不属于 run9**，是误启动（默认全量跑法）的产物。

> 为何是两份：本次误启动**至少启动了两个 Electron 子进程**（两次 spawn），
> 具体触发原因未查清，**不在此断言机制**；仅登记观测到的两份记录与三处残留目录。

## 三、进程核对（只读）

- 查 `electron` / `SidecarHost` / `SecretPrompt` / `PathBroker` / `MineruHost` / `python`：
  **全部为空**（`tasklist.exe /FO CSV` 无匹配）⇒ 无残留进程，**无需处理任何进程**。
- `.wb02-case-window-*` 目录**存在≠本次误启动残留**：仓内**历史遗留**一大批（含 `-direct1..16`），
  系既往清理未彻底，**属既有事实**，本轮**不清理**（用户指令）。
- 另注：**目录存在不能单独证明 `finally` 没执行**（`run-case-window.mjs:77-80` 的 `rm` 失败会只 `console.warn`；
  且目录可能是之前某轮留下的）。故下列登记**只写"实测存在 + mtime"**，**不据此断言清理路径是否执行**。

## 四、本次误启动的现场登记（保留，不清理）

| 目录 | mtime | 归属证据 |
|---|---|---|
| `.wb02-case-window-IXjMeV` | 2026-09-23 12:52:14 | 误启动窗口内；**输出被捕获成本文件§一 那 213 B 日志**（`publish/02_Agent脱敏材料` 等已生成） |
| `.wb02-case-window-eoD79e` | 2026-09-23 12:52:12 | `run-start-9afe2aa8….json` 的 profile |
| `.wb02-case-window-nOxP8D` | 2026-09-23 12:52:02 | 误启动窗口内；**无对应 `run-start` 命中**（未写记录）⇒ 归属仅凭时间与路径 |

**另有**与 `run9` **同日但属既有**的目录：`.wb02-case-window-BDiDfU`（12:45:55，含 `internal/publish`，
**不是** run9 的 profile——run9 的 profile 名是 `QWX0KB`，该名已不在盘上 ⇒ 与 run9 的 `finally` 清理一致）。

## 五、新产物核对（按实际时间与 runId 归属）

12:46 之后，`artifacts/WB-02/WB-03/` 下**只**新增上述两份 `run-start` 文件；
`artifacts/WB-02/`（结果文件）**无任何** 12:46 后写入 ⇒ 误启动**未产出结果文件**。
`artifacts/WB-02/WB-03/run9/`、`run-start-b8cba0de….json`（run9 自己的启动记录）**未被触碰**。

## 六、结论（写死，不得外推）

- 这是一次**违反本轮指令**的误启动；**其输出不构成任何 15e／验收读数**。
- 它**不改变** run9 "GPU FATAL、15e 未执行" 的结论，也**不改变** `holderAction`／`holderRequestId` **仍未知**。
- 未改产品、未清理历史临时目录、未再运行验收。
