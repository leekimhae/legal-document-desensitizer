# 全量产品套件读数与 30 项失败逐条归因（2026-09-23，run10 之后）

**来源**：`node --test tests/product/*.test.mjs` 的一次运行，原始日志 `.runtime/wb03-run10/full-product-suite.log`
（`.runtime/` 不入版本控制）。**本文件全部由那一份日志誊出，没有重跑套件**。
汇总行：`# tests 946  # pass 916  # fail 30`，`duration_ms 1990191`（约 33 分钟）。

**归因方法（不猜）**：
1. 逐条从日志取 `not ok <编号>` 行，并按测试名回搜所属 `tests/product/*.test.mjs`（无一对多歧义的直接绑定；
   有歧义的标出两个候选）；
2. "哪块产物过期"只看 **`sourceSha256` 的键**：某测试断言的产物是否绑定本次改过的文件
   （`App.tsx`／`ImportPanel.tsx`／`WorkspacePanel.tsx`／新增 `workspace-inflight.ts`），
   扫**全部 `artifacts/`**，不按目录挑；
3. 没有做基线对照的，**一律留在"未归因"**，不写"与本次无关已证明"。

## 一、30 项（编号互不重叠；A ∪ B ∪ C ＝ 30）

### A. 证据摘要因本次改动而过期（1 项）

| # | 测试 | 文件 | 说明 |
|---|---|---|---|
| 865 | T01.4 real Electron journeys and screenshots match the current shell sources | `shell-acceptance-contract.test.mjs` | `artifacts/T01.4/shell-acceptance.json` 的 `sourceSha256` **绑定 `App.tsx`**，本次改了 `App.tsx` ⇒ 摘要过期。**这只说证据过期，不等于产品行为回归**——该板要证明的是"当前 shell 源上的真实 Electron 旅程与截图"，重跑它才能重新取得读数（入口 `tools/acceptance/run-refresh-remaining.mjs` 一类的板级入口）。 |

### B. 本轮之前就已过期的证据摘要（8 项）

| # | 测试 | 文件 | 过期依据（文档已记，非本次） |
|---|---|---|---|
| 288 | window evidence and screenshot bind the current renderer and main sources | `document-routing-acceptance.test.mjs` | T04.4 `routing-acceptance.json` 早在过期清单里（`workspace-controller.ts`、`workspace/register.ts`） |
| 333 | every member file of a category has exactly one reading, and no reading is a stranger | `full-regression-acceptance-contract.test.mjs` | T09.1 产物为 **09-21** 件：其成员与盘上现况不符 |
| 334 | the artefact is still true of the test files that exist now | 同上 | 实测 `expected: 200 / actual: 177`（产物记 177 个测试文件，盘上现 200） |
| 341 | the artefact is bound to the partition, the runner and the task book that produced it | 同上 | 实测 `categories.mjs` 摘要不等（`d74e85e3…` vs `69fc1293…`），**本次改动之前就已不等** |
| 342 | T02.2 real Electron import evidence binds the implementation and three screenshots | `import-acceptance-contract.test.mjs` | T02.2 早在过期清单里 |
| 351 | IPC acceptance is bound to current sources and real production bridge behavior | `ipc-acceptance-contract.test.mjs` | T01.3 的 `package.json` 证据失效（**本次之前**） |
| 542 | T02.5 real process crash and Electron recovery evidence matches the current sources | `recovery-acceptance-contract.test.mjs` | T02.5 早在过期清单里 |
| 913 | T02.1 real window evidence matches current sources and screenshot bytes | `workspace-acceptance-contract.test.mjs` | T02.1 早在过期清单里 |

> 333／334／341 三条里，本次新登记 `tests/product/workspace-channel-busy.test.mjs` 使盘上文件数由 199 变 **200**，
> 因此把 #334 的差值从 22 推到 23；**产物本身在本次改动前就已过期**。修法只有重跑
> `tools/regression/run-full-regression.mjs` 重新生成产物，**不得手改摘要**。

### C. 未归因（21 项，未做基线对照）

| # | 测试（截断） | 文件 |
|---|---|---|
| 111 | a scan reaches the engine on the grants the product issues… | `case-controller-chain.test.mjs` |
| 112 | the three write actions reach the engine and commit a container | 同上 |
| 113 | resolve.decide reaches the engine with the lawyer's own partition | 同上 |
| 121 | a scan reaches the engine and answers with a receipt | `case-engine-integration.test.mjs` |
| 122 | a secret sent before the worker exists is refused by name, not queued | 同上 |
| 131 | 〔该文件的文件级结果行〕 | `case-engine-integration.test.mjs` |
| 269 | the evidence is bound to the current engine, mirror, pins and fixture | `batch-acceptance-contract.test.mjs` / `decision-acceptance-contract.test.mjs`（**名字两处命中，未定**） |
| 283 | a decision does not survive a regrouping: the runtime reading | `decision-regroup.test.mjs` |
| 284 | a regrouping does not bring a withdrawn decision back | 同上 |
| 286 | real routing evidence proves text, scan, forced modes, one fallback… | `document-routing-acceptance.test.mjs` |
| 325 | the panel drives the real bundle in a native window | `findings-list-window.test.mjs` / `preview-window.test.mjs`（**两处命中，未定**） |
| 413 | T03.1 real embedded Python conversion and offline integrity regression | `markitdown-adapter.test.mjs` |
| 429 | real synthetic interrupted prepare recovers corrupt runtime… | `mineru-native.test.mjs` |
| 430 | wrong build-authenticated lock reports integrity… | 同上 |
| 433 | OCR Python normalization and real PDFium rotation/crop regressions | `mineru-ocr.test.mjs` |
| 472 | T03.3 real DOCX/TXT/HTML structure, Unicode and explicit failure corpus | `office-text.test.mjs` |
| 495 | T03.4 real embedded PDF quality corpus | `pdf-routing.test.mjs` |
| 530 | the panel drives the real bundle in a native window | `findings-list-window.test.mjs` / `preview-window.test.mjs`（**两处命中，未定**） |
| 614 | recognition panel exposes explicit safe retries, busy gating, history, failure focus and ignores unmounted results | `renderer-shell.test.mjs` |
| 670 | empty before-engine timeout is durable and its router remains available | `route-record-store.test.mjs` |
| 720 | T01.2 records real default-deny Electron behavior without machine-local paths | `security-acceptance-contract.test.mjs` |

**未归因的明确含义**：本次**只跑了一遍**套件、**没有在同一版本上做基线对照**，因此对 C 组
**既不说"本次改坏了它"，也不说"它与本次无关"**。C 组里多数是引擎／Python 重度集成与原生窗口，
但"看起来像环境问题"不是判据。

## 二、更正：`renderer-shell` 的 614 **不是**纯逻辑测试，也**未**证实是环境假红

初稿曾写它是"纯逻辑测试、属并发／环境假红"。**错**。日志原文（`renderer-shell.test.mjs:14`，跑在
`14:14:48`）是：

```
[21228:0923/141448.374:ERROR:content\browser\gpu\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1
[21228:0923/141448.651:ERROR:content\browser\gpu\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1
Error: ERR_FAILED (-2) loading 'file:///C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\T04.4\task3-ui\index.html'
  at rejectAndCleanup (node:electron/js2c/browser_init:2:99203)
```

⇒ 该用例**会拉起真实的 Electron 窗口并加载生成的页面**（`tests/product/fixtures/recognition-electron.cjs`），
本次全量运行里它遇到的是**加载 `ERR_FAILED`**（并伴随两条 GPU 子进程退出行）。
**单跑 14/14 只说明"未稳定复现"，不构成"已证实的环境假红"**；FATAL 签名与一次成功都不能单独指认根因
（与 `docs/verification/WB-03-阻塞交接.md` §7 同一条纪律）。故 614 归 **C 未归因**。

## 三、全量运行改写了已跟踪的截图（已取证，已逐字节还原）

| 项 | 值 |
|---|---|
| 文件 | `artifacts/T04.4/task3-ui/recognition.png`（**已跟踪**） |
| HEAD 版本 | git blob `5f94cf84d200448bf19eba72ddea35a8af49d7a0`，59069 字节，sha256 `c61b09f2…` |
| 被写出后 | git hash-object `9161623cce6b639357d659f4abae97dfedc017ea`，59049 字节，sha256 `99b93ca5…`，mtime `2026-09-23T06:59Z` |
| 写出者 | `tests/product/renderer-shell.test.mjs`（`:17` 建 `artifacts/T04.4/task3-ui`），其夹具 `tests/product/fixtures/recognition-electron.cjs:18` 用 `window.webContents.capturePage().toPNG()` 写入 |
| 证据留存 | `.runtime/wb03-run10/screenshot-evidence/`：`recognition.png.as-written.png`（被写出的字节）、`recognition.png.at-HEAD.png`（HEAD 字节）、`hashes.json`、`renderer-shell-614.log`（614 的完整日志块） |
| 处置 | **按脚本逐字节还原**为 HEAD 字节（比对 sha256 通过，`git status` 该路径已干净）；**还原前已把两版字节与哈希留存**。**未**把它提交成产品改动，**未**用 `git checkout --`（对含未提交改动的文件是破坏性操作） |

**这不是产品缺陷，也不是新的验收读数**：该 PNG 是窗口夹具的抓屏副产物，历次运行本就会重写它。
但因为它是**已跟踪**文件，全量运行会污染工作区——**下次总结提交前要记得先核对它**。
