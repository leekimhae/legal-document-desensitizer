# WB-06 最终文档维护草稿（只读定位，未登记通过）

本文件仅供 root 在实际包、六项最终门禁和独立复核结束后填写。不得把占位文字直接复制成验收结论。当前任务没有修改任何现有文档、产品源码、HEAD 或冻结输入，没有运行 Git、原生、包、长测试。原始失败不回填，`productionReady=false`、`powerLossTested=false`，WB-07 未启动。

## 1. 冻结边界核对

实读当前 package candidate：`artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/candidate.json`。其 `head=4ebd898702cb21def389b9c3f3965326d36e03f6`，`sourceCount=1319`，`inventorySha256=0159a9adb37797f157b76e37960203fe20ee378b90f1e26cce2c6d910df46b55`。本次只检查 JSON 的成员键，没有重新采集清单或将该数字冒充最终来源验证结果。

| 文档 | 在 candidate.sources 中 | 允许维护范围 |
| --- | --- | --- |
| `docs/verification/WB-06-验收.md` | 否 | 当前状态、接续结果、最终证据表与剩余限制；历史失败保留 |
| `docs/WorkBuddy交付收口任务书.md` | 否 | WB-06 状态行；WB-07 未启动及依赖边界保留 |
| `README.md` | 否 | 第 5 行 WB-06 简短状态/入口；第 3 行产品当前阶段保持原文 |
| `docs/操作日志.md` | 否 | 最新记录置顶；旧暂停/失败记录不修改 |
| `docs/项目导航.md` | 否 | 必要时仅维护第 38 行现有 WB-06 入口，不堆放完整历史 |
| `docs/产品设计与分阶段任务书.md` | **是** | **禁止修改**。继续由现有 WB-06 验收入口承载最终记录 |

“不在 1319 清单”不等于现在可以修改。实际包 driver 的 `automaticProtectedMap` 在本次运行期间仍保护两份暂停文档：

- `docs/verification/WB-06-验收.md`：`c749a2f2b4039f5affbbee1dae69e9f0a0eb36627549a1a1130c0d7b5202f0c3`。
- `docs/操作日志.md`：`72c4869f320d80f291720cc654d45d05f49eb6e60cab13760503c43c5a92245e`。

因此实际包结束前不能改这两份文档，六项门禁与最终复核结束前也不维护状态。resumed checker `closeout-resume-b067205c-b281-463e-bd18-3532ac71a223/verify-closeout.mjs:58–78` 已有专门的 `historicalReadPlan`：仅这两个路径、固定摘要，按 `54d6d2100edd8e2e8ba6bdefd2045b8157d46742` 的原始 Git blob 核验历史保护身份。该规则使最终文档可记录新结果而不把旧 pack 证据改成失效状态。可另存原字节副本作阅读便利，但不能把即将维护的 canonical 两文档加入 final freeze 的逐文件 raw 保护清单；保全对象应为原始 Git blob 或另存的精确快照。禁止扩展此例外到产品来源或其他 raw。

## 2. 精确维护位置与动作

| 文件与当前行 | 需要处理的内容 | 建议动作 |
| --- | --- | --- |
| `docs/verification/WB-06-验收.md:3` | “进行中（2026-10-09）”总状态 | 六门及独立复核全部有实据后再填本机 Windows 合成结果；否则保持进行中并列剩余门禁 |
| 同文件 `:5` | 当前顶部为“明天明确接续”的暂停入口 | 改为最新接续摘要与证据入口；将原暂停事实保留为明确的 2026-10-09 历史检查点，不能删去失败或改写旧 receipt |
| 同文件 `:28–34` | “尚待完成”仍写新包首启失败、fresh/pnpm/static 未执行 | 按实际本轮结果改为已验证/未完成门禁表；可改标题为“本轮门禁与剩余范围” |
| 同文件 `:66` 末句 | “T09.1 当前报告与此报告字节一致”引用旧 a7ea | 新 fresh 替代 canonical 后改成“该历史运行结束时，T09.1 报告与其原始报告字节一致”；旧读数与原始目录保留，不声称仍为当前 |
| 同文件 `:86` 后 | 旧 7fea 构建通过但首次启动失败 | 保留该历史段，另加 2026-10-10 接续结果段；包含短路径诊断/有属恢复、source-locked ZIP reuse、7368 包及六门/复核证据，不把 7fea 改成 passed |
| `docs/WorkBuddy交付收口任务书.md:112` | WB-06 当前状态与旧候选/新门禁待完成 | 用下面模板替换状态行；其余任务要求、WB-07 第 124 行之后依赖与范围不推进 |
| `README.md:5` | 末尾“WB-06 进行中。” | 仅更新 WB-06 简短状态并尽可能以现有验收链接承载详情；第 3 行 `> 当前阶段：` 必须与被冻结产品任务书一致，不能随 WB-06 登记另改 |
| `docs/操作日志.md:1` | 最新为 2026-10-09 暂停记录 | 追加新日期记录在最上方，写实际范围、来源、运行/退出/清理、验证与限制；原所有日志逐条保持历史原文 |
| `docs/项目导航.md:38` | 已有 `WB-06：[验收](verification/WB-06-验收.md)` | 当前链接有效，通常无需改。若需增加收口入口，优先替换现有入口目标/标签；不重复放完整 run 链或大段结果 |

当前原始文件字节数：README 6,122，导航 8,162。相关导航测试用 LF 归一文本测量，预算分别 6,144 / 8,192；实际剩余容量应按该测试口径再核对。README 与导航余量很小，不宜直接追加长状态/链接。维护时可精简同一状态行的重复词，但保留 WB-03 明确状态标记、产品当前阶段原文及入口。仅在目标证据文件已经存在且实查有效后建立新正式链接；草稿中的占位链接不能进入导航。

## 3. Root 必须填写的实际字段

下面字段全部从新运行的原始报告/日志/receipt/结束时检查读取，禁止继承旧 b10e6ef、a7ea、a97a 或 7fea 的通过数字：

| 字段 | 待填写内容 |
| --- | --- |
| `[[CANDIDATE_HEAD]]` | 本轮被冻结的完整源码/执行候选 HEAD，确认与 freeze、pack、full 引用一致 |
| `[[SOURCE_COUNT]]` / `[[INVENTORY_SHA256]]` | 本轮前后实采来源数、摘要及相等核验；不要仅引用本草稿已读 candidate |
| `[[PRODUCT_FIX_COMMIT]]` / `[[EXECUTION_COMMIT]]` / `[[DOCUMENT_COMMIT]]` | 产品修复、编排候选、最终文档提交分别列明，文档新 HEAD 不冒充包源码身份 |
| `[[PACKAGE_RUN_ID]]` / `[[PACKAGE_TIME]]` | 新 actual-package 四阶段独立 runId、起止时间/耗时；7368 是编排 scope，不是实际包 report runId |
| `[[PACKAGE_PHASES]]` / `[[PACKAGE_COUNTS]]` | extract/first/publish/restart 各实际 exit/signal/timedOut/abandoned/launchError，实际 sourceBindings 与 packageBindings 计数 |
| `[[PACKAGE_RAW]]` | 7368 的 status、current-package manifest、实际新 report/phase logs/JSON/PNG，原 13 raw 与当前 11 raw 的校验结果 |
| `[[FRESH_RUN_ID]]` / `[[FRESH_TIME]]` | 新 full-regression 报告 runId、时间、环境和来源基线 |
| `[[FRESH_FILE_COUNTS]]` / `[[FRESH_TEST_COUNTS]]` / `[[CATEGORY_COUNTS]]` | 实际 selected/completed/pass/fail/cancelled/skipped/todo/timeout/crash，六类计数；409 唯一登记/414 目标只是已知计划口径，不替代新实际测量 |
| `[[REPORT_SELFCHECK_COUNTS]]` / `[[CLOSING_ASSERTIONS]]` | 20 项报告自检与另行 closing 断言分别取实数、分别标注；不能相加冒充同一测试集合 |
| `[[PNPM_RUN_ID]]` / `[[PNPM_COUNTS]]` / `[[PNPM_EXIT]]` | 新独立完整 pnpm test 的实际结果，产品/Demo 统计按实际 reporter 区分；部分 TAP 行不是完整套件摘要 |
| `[[STATIC_RESULTS]]` | 本轮 lint/typecheck/schema:check/build 四项，各自时间、exit/signal、警告；此前已通过静态不能代替本轮最终门禁 |
| `[[CLEANUP_PROOF]]` | 每个 isolated receipt 的根/cache 真实 absent、journal/lease、native0、工作区目录前后一致；失败原 receipt 的 removed=false 原样保留，后续恢复另引新凭据 |
| `[[INDEPENDENT_REVIEW]]` / `[[CHECKER_RESULT]]` | 六门结束后 finalReview 的 reviewedAt、所有输入 SHA 与 checker 身份，独立 checker 原始结果；pure checker selftest 不作最终验收结果 |
| `[[REMAINING_LIMITS]]` | 环境/合成边界、旧失败/无效探针保留、真实断电未测、WB-07 未启动、GitHub 未推送 |

## 4. 可复制的状态模板（必须先替换占位）

### WB-06 验收文档顶部

> 状态：[[WB06_DOCUMENT_STATUS]]（[[ACTUAL_DATE]]，本机 Windows 合成验收）。新候选 [[CANDIDATE_HEAD]] 的实际包 [[PACKAGE_RUN_ID]]、完整 fresh [[FRESH_RUN_ID]]、独立完整 pnpm test 及本轮 lint/typecheck/schema:check/build 结果见下表。来源 [[SOURCE_COUNT]] 项前后一致，原始历史证据保全与清理见 [[CLEANUP_PROOF]]，独立复核见 [[INDEPENDENT_REVIEW]]。productionReady=false、powerLossTested=false；WB-07 未启动。

若任一门禁未通过，`[[WB06_DOCUMENT_STATUS]]` 必须为“进行中/未收口”，并在同段写准确未完成项。全部通过后，也要按 root 最终登记权限写明仅本机 Windows 合成范围；package 与 checker 的原始 `closed=false/formalAcceptance=false` 不得修改，也不得声称这些原始收据自行签发了产品终验。

### WorkBuddy 附件 WB-06 状态行

> 状态：[[WB06_DOCUMENT_STATUS]]（[[ACTUAL_DATE]]，本机 Windows 合成范围）。新候选 [[CANDIDATE_HEAD]] 的实际包四阶段、fresh [[FRESH_FILE_COUNTS]]/[[FRESH_TEST_COUNTS]]、独立完整 pnpm test [[PNPM_COUNTS]] 及最终四项静态结果均按本轮原始证据登记；来源、历史证据、退出和清理闭环见 [WB-06 验收](verification/WB-06-验收.md)。旧候选读数与失败不继承、不回填。productionReady=false、powerLossTested=false，WB-07 未启动。

### README 第 5 行末尾的短句

> WB-06 [[WB06_SHORT_STATUS]]（本机合成；[验收](docs/verification/WB-06-验收.md)）。

建议 root 在整行内精简重复标签以满足预算；不要把六项详细统计放入 README，也不要改变产品阶段引用行。若最终仍未收口，用“进行中”并在验收文档列阻断。

### 最新操作日志条目

> # [[ACTUAL_DATE]]（WB-06：[[ACTUAL_OUTCOME_TITLE]]）
>
> **范围与结果**：本轮候选 [[CANDIDATE_HEAD]]，编排提交 [[EXECUTION_COMMIT]]；实际包 [[PACKAGE_RUN_ID]] 四阶段 [[PACKAGE_PHASES]]，新 fresh [[FRESH_RUN_ID]] 的文件/用例/分类 [[FRESH_FILE_COUNTS]]、[[FRESH_TEST_COUNTS]]、[[CATEGORY_COUNTS]]，独立 pnpm test [[PNPM_COUNTS]]，本轮四项静态 [[STATIC_RESULTS]]。实际起止时间与退出码见 [[RAW_LINKS]]；旧读数不继承。
>
> **验证与清理**：[[SOURCE_COUNT]] 项来源前后一致、摘要 [[INVENTORY_SHA256]]；新旧原始证据逐文件保全，HEAD/driver/helpers/包身份和输入 SHA 核验 [[CHECKER_RESULT]]。每个 isolated 根/cache 及恢复记录/案件租约清理见 [[CLEANUP_PROOF]]，结束时原生进程 0、工作区目录相等。[[INDEPENDENT_REVIEW]] 在全部最终门禁结束后独立执行。原失败 raw、failed/incomplete status 与 removed=false 不回填，恢复/清理另存新凭据。
>
> **登记与限制**：仅维护未绑定状态文档，产品任务书与 1,319 项冻结来源不修改；文档提交 [[DOCUMENT_COMMIT]] 作为回滚依据。[[WB06_DOCUMENT_STATUS]] 限本机 Windows 合成范围，productionReady=false、powerLossTested=false，WB-07 未启动，不推送 GitHub。[[REMAINING_LIMITS]]。详细证据见 [WB-06 验收](verification/WB-06-验收.md)。

若日志需包含文档提交本身的完整 SHA，建议在提交描述与最终交付中记录该 SHA，不为回填“自身 commit SHA”不断新增提交。

## 5. 新证据链接候选（先确认实际存在及通过身份）

验收文档在 `docs/verification` 中使用 `../../artifacts/...`，操作日志在 `docs` 中使用 `../artifacts/...`，README 从仓库根使用 `artifacts/...`。导航在 `docs` 中使用 `verification/WB-06-验收.md` 即可，通常不必直连所有 raw。

- 实际包编排：`artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/status.json`；其 `current-package-manifest.json` 和实际 `newPackageRunId` report 分别引用。
- 完整最终运行：`artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1/` 的 freeze、status、各步骤 log/receipt 与 sources-after，文件名须按实际输出取，不杜撰缺失文件。
- 独立收口：`artifacts/WB-06/closeout-resume-b067205c-b281-463e-bd18-3532ac71a223/` 中 root 实际 finalReview 与 checker 结果文件，不能用 `checker-pure` 或 `green.log` 替代。
- 前置当前核验：`artifacts/WB-06/closeout-inputs-20261010/t032-current-native-tree.json`、`t092-current-environment.json`，只按这两份既有前置的实际验证范围记录，不加入新 full 测试通过统计。
- 旧暂停/失败：`artifacts/WB-06/pause-20261009.md`、7fea 的原 status/actual-package receipt/log、失败 07873 独立 report 与 logs；恢复与短路径诊断链接取 root 实际新证据路径，未提供前保留 `[[RECOVERY_AND_DIAGNOSTIC_LINKS]]`。

## 6. 文档维护后仅需的相关核验

本任务没有运行以下核验。Root 在实际六门和独立复核结束后：确认所有占位已替换、正式链接存在、状态数字/范围与原始 receipt 完全一致；核对 README 第 3 行保持产品任务书原文、README/WB-03 状态标记不丢、README/导航预算未超；执行相关 project-navigation 检查并保存结果，检查文档 diff 及原始证据字节保护，复核冻结来源仍为同一清单/摘要，再按明确文件列表本地提交。文档维护本身不触发模型安装、离线重建、原生/GUI或完整回归重跑；任何新漂移/失败按实际影响处理。未经用户同意不推送 GitHub。
