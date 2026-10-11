# WB-08 真实窗口验收准备清单

日期：2026-10-11。范围：现有 full ZIP 的内部合成测试准备。用户已确认暂无没有开发依赖的干净机器或虚拟机；本轮未启动产品、模型或 GUI，未自建或重打包，未访问网络。宿主上的现有包身份核对已完成，证据为本目录 `package-identity.json`。下列全部 UI 执行项均为 **NOT_RUN**；开始前包身份门禁的 NOT_RUN 指包拷入未来干净机后再次核对，不否定已完成的宿主核对。样例静态字节检查和历史 passed 均不代表本轮功能验收通过。

许可未核定不阻止用户授权的内部合成测试；继续保留 `distributionAllowed=false`、`productionReady=false`。WB-08 尚未完成，WB-09 尚不能交接为候选版。任务标准见 `docs/WorkBuddy交付收口任务书.md:137-158`。

## 开始前需要的证据

| 状态 | 门禁 | 要保存的证据 |
| --- | --- | --- |
| NOT_RUN | 在干净机再次核对本次现有 full ZIP | 宿主身份已由 `package-identity.json` 核对；未来拷入干净机后重核字节数/SHA-256并与该回执及包内清单/版本对应，不能用文档新提交代替包绑定源码。 |
| NOT_RUN | 准备干净机器或 VM | 系统版本/架构、CPU、内存、可用磁盘、普通用户与非提升令牌；没有主机 Node/Python/开发 node_modules 的环境证明。当前用户已确认该环境不存在。 |
| NOT_RUN | 仓库外全新中文目录与断网 | 实际解压目录、案件目录、断网状态及操作时间；移除 PATH 中开发环境不等同于干净机器，也不等同于实际断网。 |
| NOT_RUN | 固定合成样例与预期 | 本目录已原样抽取六份 TXT、逐字节复制六份混合材料；`fixture-manifest.json` 保存输出/原始源文件的字节数、SHA-256与原始 oracle。静态字节与预期来源已准备，功能仍 NOT_RUN；没有新编语料或运行引擎。 |
| NOT_RUN | 确认可从包内直接启动 | 正常启动走包内启动入口；包内 Electron 执行 `tools/portable-start.mjs`，其自检参数为 `--self-check`。自检会直接执行包内引擎工作，必须与真实 UI 操作证据分开记录。 |

## 已准备样例、支持格式与预期

仓库样例根：`C:\Users\29628\Desktop\2026案件脱敏软件`。当前导入契约只允许 `.pdf/.docx/.txt/.html/.htm`（`desktop/shared/import-contract.ts:17`）；XLSX/CSV/独立 PNG 不属于本轮应补的新能力。下表的 `fixtures/` 路径相对本准备目录，现有复制与抽取原件保持不变；静态文件/metadata/oracle 不代表本轮解析、OCR、实体处理或 UI 功能通过。

| 覆盖 | 现有入口 | 本轮准备结论 |
| --- | --- | --- |
| Office 文档 | `fixtures/mixed/docx-structure.docx` ← `tests/fixtures/T03.3/docx-structure.docx` | 已逐字节复制；需在 UI 中导入、解析并对照结构。 |
| 表格 | `fixtures/mixed/docx-merged-table.docx` ← `tests/fixtures/T03.3/docx-merged-table.docx` | 已逐字节复制 DOCX 合并表格；不引入 XLSX/CSV 能力。 |
| 文字 PDF | `fixtures/mixed/text-chinese.pdf` ← `tests/fixtures/T03.4/text-chinese.pdf`；源预期入口 `tests/fixtures/T03.4/cases.json` | 已逐字节复制；需 UI 自动路由，不能以强制 OCR 代替文字 PDF 路由。 |
| 扫描 PDF | `fixtures/mixed/synthetic-small-scan.pdf` ← `tests/fixtures/WB-04/synthetic-small-scan.pdf`；源 metadata 为同目录 `.json` | 已逐字节复制；metadata 声明两页、仅光栅、480×640、200 dpi的合成小单据；适用于现有小图预算。 |
| 可选大图/旋转裁剪预算场景 | `tests/fixtures/T04.3/synthetic-scan.pdf`、`rotated-cropped.pdf`、`expected.json` | 源文件存在，本轮未复制进主样例集；是可选资源预算场景，不阻碍最小小扫描件旅程。若补测并触发资源拒绝，须如实记录。 |
| 图片处理 | `fixtures/mixed/synthetic-small-scan.pdf` 的两页 | 本轮图片处理对象为 PDF 页面；`tests/fixtures/T04.3/expected-page-1.png`、`expected-page-2.png` 是源参考图片，不作为不支持的独立 PNG 导入。 |
| 损坏输入 | `fixtures/mixed/broken.pdf`、`fixtures/mixed/docx-truncated.docx` ← 对应 `tests/fixtures/T03.4/`、`tests/fixtures/T03.3/` 源文件 | 已逐字节复制；需在 UI 中记录具名错误、案件可继续操作及重试/恢复结果。 |
| 同名异人/实体冲突 | `fixtures/case-b/b1.txt`、`b2.txt`；`fixtures/case-c/c1.txt`、`c2.txt`、`c3.txt` ← `python-core/tests/fixtures/sensitive-case-corpus-v1.json` 各 document 原 `.text` | 已原样导出 UTF-8，无 BOM、无额外末尾换行；manifest 保留源文件哈希、sourceId与 case-b/c 的原始 expect/decisions/expectAfterDecisions。独立材料及静态 oracle 已补，UI 功能未运行。 |
| 诱饵字段 | `fixtures/decoys/doc-08.txt` ← `python-core/tests/fixtures/sensitive-corpus-v3.json` 中 `doc-08` 原 `.text` | 已原样导出 UTF-8，无 BOM、无额外末尾换行；manifest 保留原 `labels`（空数组）和 `neverMatch`（13条）。字节来源已补，不能由 oracle 存在宣称零误报。 |

`case-b` 与 `case-c` 必须分别使用全新独立子案件，只导入对应子目录文件，不混入混合格式主案件。原 oracle：case-b resolved=true、entityCount=4、conflictCount=0；case-c 决定前 resolved=false、entityCount=4、conflictCount=1、unresolvedMentionCount=1，按原 decisions 处理后 resolved=true、entityCount=4、unifiedEntityCount=1、conflictCount=0、unresolvedMentionCount=0。完整 oracle 以 manifest 原始对象为准。混合主案件可以添加诱饵 TXT，但其实体计数、固定 token 编号与跨材料编号不得继承孤立语料值。

## 最小真实 UI 操作清单

每步在同一包、同一干净环境完成；混合格式主案件贯穿主旅程，同名异人/冲突 oracle 用上述独立子案件另行记录。步骤截图命名建议 `step-01.png` 至 `step-15.png`，子案件加 `case-b-`/`case-c-` 前缀；分别记录开始/结束时间、预期/实际、涉及 materialId/workspaceId/releaseId、UI 错误与证据路径。原生目录/确认/口令对话框由实际用户操作；若用无人值守替代，必须标记替代范围并补关键人工验证。

| 状态 | 步骤 | 操作与通过条件 | 截图/持久化证据 |
| --- | --- | --- | --- |
| NOT_RUN | 01 启动 | 从现有 full ZIP 解压后的包内入口启动；确认实际窗口、版本及离线状态。 | 包身份、环境信息、启动窗口截图。 |
| NOT_RUN | 02 建案 | 在窗口填写案件名，点“创建工作区”，通过真实目录选择器指定新中文目录。 | 新工作区标识、案件配置/布局、step-02.png。 |
| NOT_RUN | 03 混合导入 | 用实际材料选择器导入主案件的 Office/表格 DOCX、文字 PDF、扫描 PDF与诱饵 TXT，另行提交损坏文件检查错误；只测试契约允许的 PDF/DOCX/TXT/HTML/HTM。 | 各材料导入结果、materialId、原件与案件副本哈希、step-03.png；损坏输入的失败证据单列，不冒充有效材料。 |
| NOT_RUN | 04 自动路由 | 通过识别面板操作文字 PDF/Office/扫描 PDF 的自动路由；观察实际引擎、任务状态、错误及 OCR 页码/坐标。 | 路由持久化记录与解析产物、两类 PDF 截图、原件哈希仍相同。 |
| NOT_RUN | 05 实体冲突 | 从窗口启动敏感扫描与实体处理；分别创建 case-b/c 子案件，只导入各自文件，检查按身份拆分及歧义先阻断后由律师按原 decisions 决定；在主案件检查诱饵不误处理。 | manifest 原始 oracle 与实际结果对照、冲突前后截图、实体/决定记录；主案件不套用子案件 entity 计数或固定 token 编号。 |
| NOT_RUN | 06 逐项与批量复核 | 使用实际复核控件逐项确认/保留，再执行批量复核；明确批量范围，验证旧摘要/冲突阻断行为与决定留痕。 | 逐项、批量结果截图及决定链/预览摘要；不得脚本预填全部决定。 |
| NOT_RUN | 07 人工处理 | 在实际窗口选词并处理；在扫描页上进行图片区域处理、生成安全图片并查看每页。 | 人工决定、区域/安全图产物、每页截图与摘要；页面处理不等于独立图片导入。 |
| NOT_RUN | 08 发布前重启 | 保存后通过应用窗口正常退出，再用同一包重启并从 UI 打开同一案件。 | 退出/启动 PID 与时间，材料/路由/复核/人工记录读取一致，step-08.png。 |
| NOT_RUN | 09 复核就绪与发布 | 在 UI 确认当前文本预览、做复核就绪检查、检查发布计划、填写复核人并确认发布。 | 就绪/计划/发布截图，发布指针、版本 manifest、发布产物摘要。 |
| NOT_RUN | 10 签署 | 使用“签署”页读取当前版本并“签署当前版本”；必要口令由真实原生对话框输入。 | 签署结果截图、签名记录与发布摘要一致；截图/日志不得含口令。 |
| NOT_RUN | 11 发布后退出重启 | 通过窗口正常退出，再重启打开同一案件，读取发布与签署状态。 | 相同 releaseId/manifestSha256、签名持久化、step-11.png。 |
| NOT_RUN | 12 授权读取 | 在“授权读取”页授权当前版本、列材料、选择允许材料、读取并撤销授权；撤销后再读取应拒绝。 | grant/revoke 及读取截图、读取摘要与 manifest 一致、不可读私有路径证据。UI 读取不单独证明真实 Agent AppContainer ACL 隔离。 |
| NOT_RUN | 13 受控恢复 | 在“恢复”页读取警示、逐项确认五项警示、通过口令入口恢复映射，再读审计/校验完整性。 | 警示/恢复摘要截图、受控恢复容器与审计记录；明文不可进入发布或授权读取表面。 |
| NOT_RUN | 14 取消/失败恢复 | 从 UI 取消本案任务，触发声明支持的引擎超时及异常退出场景；保存失败现场，在同一案件内重启或重试恢复。先核对当前包公开入口，缺入口记未覆盖。 | 取消/失败/重试截图，任务记录、错误码、PID 归属、恢复与 cleanup 回执；不得重装或删除案件掩盖失败。 |
| NOT_RUN | 15 原件/残留/清理核验 | 对比全部原件前后 SHA-256；检查最终材料残留、临时进程、锁、原生 journal、敏感缓存与 staging。保留失败日志，仅清理本轮已核实归属的临时现场。 | 哈希表、发布内容与诱饵/敏感残留对照、进程/锁/文件清理证据；没有 cleanup 证据不能封闭验收。 |

异常恢复与受控恢复是不同验证：步骤 13 测受控映射恢复；步骤 14 测取消、超时、进程异常退出后同案可恢复。两者都必须有本轮真实证据。

## 现有 runner 的可复用范围与限制

- `tools/portable/run-packaged-release-ui.mjs`：固定读取 `legal-redactor-portable-full-0.1.0.zip`，无包路径参数；在仓库外 Temp 解压并执行包内 Electron，复用发布/重启/授权读取 UI。first 阶段建案、导入、强制 MinerU 路由通过 IPC bridge；publish 阶段策略、扫描、实体处理和逐项决定由直接 IPC ask 准备。不能替代上表步骤 02-07 的完整 UI 证据，也不能证明混合格式自动路由。
- 设置 `WB04B_UI=1` 可接签署/五项警示/受控恢复等真实控件，但 `release-sensitive-controls.mjs` 使用 QA 仓库的 `.runtime/python/python.exe` 与 `answer-secret-prompt.py` 回答原生口令窗口；bootstrap 明确依赖 QA 仓库，不能直接作为无开发依赖干净机证据。
- `tools/wb05/run-packaged-acceptance.mjs`：固定读取 `full-wb05-candidate.zip`，复用 first/publish/restart 及签署 UI，仍只带两页小扫描件，不能直接接受本轮任意选定 full ZIP，亦非完整 WB-08。
- `tools/portable/run-journey-acceptance.mjs --package=<ZIP>`：可接指定现有 ZIP，但直接执行 Python `engine_journey.py` 完成复核、发布与 Agent 读取，只可作为旧引擎旅程，不得计作最终律师 UI 通过。
- `tools/environment/run-environment-acceptance.mjs` 是当前开发机的环境探针/故障注入；断网 socket 拒绝、普通令牌、ENOSPC/锁等现有范围不能替代干净机器、实际断网和完整生产包旅程。
- `tools/acceptance/run-recovery-window.mjs`、`run-release-sign-recovery-window.mjs` 等依赖开发 Electron、仓库源码/运行时或 out；可作为恢复场景设计参考，不能直接当作现有包在干净机上的通过结果。`tools/portable/run-portable-acceptance.mjs` 包含重新构建/对照等工作，本轮“现有 ZIP、不自建”范围不执行。
- `tools/testing/`、`tools/wb06/` 在当前工作区不存在；实际相关入口是上述 `tools/acceptance/`、`tools/environment/`、`tools/wb05/`、`tools/portable/`。本轮没有执行这些 runner。

## WB-09 交接门禁

WB-08 环境、完整 UI、混合样例、异常恢复和清理全部具备本轮证据后，才能准备 WB-09 候选交接。需列清实际包绑定源码、验证/文档提交、机器与完整操作记录、失败与缺陷、全部本地提交、离线复验说明、使用/升级回退/备份恢复与已知限制。当前已补齐可导入合成材料、静态哈希与 oracle，但全部 UI 步骤 NOT_RUN，干净环境仍缺；不得写候选版已通过独立终验，不推送 GitHub，不对外分发。

## 与主任务 24 项动作逐项对照

主任务状态以本目录 `acceptance-plan.json` 的 step id 为准；该文件目前 24 项全部 NOT_RUN。上表 15 组用于操作与截图组织，不合并、跳过或改变根清单的统计单位。子案件证据挂在 `entity-conflicts` 下；损坏输入失败与同案继续操作挂在 `corrupt-input-recover` 下。

| 本清单动作组 | acceptance-plan.json 的 step id |
| --- | --- |
| 01 启动（含开始前环境门禁） | `environment`、`start-user-entry` |
| 02 建案 | `create-case` |
| 03 混合导入（含损坏输入与继续操作） | `import-mixed`、`corrupt-input-recover` |
| 04 自动路由 | `text-pdf-route`、`scan-pdf-ocr` |
| 05 实体冲突与诱饵 | `entity-conflicts` |
| 06 逐项与批量复核 | `review-item`、`review-batch` |
| 07 人工选词与图片处理 | `manual-text`、`manual-image` |
| 08 发布前重启 | `restart-before-publish` |
| 09 复核就绪与发布 | `publish` |
| 10 签署 | `sign` |
| 11 发布后重启 | `restart-after-publish` |
| 12 授权读取、撤销与越界拒绝 | `agent-authorize-read`、`agent-deny-read` |
| 13 受控映射恢复 | `controlled-restore` |
| 14 取消、超时与进程异常恢复 | `cancel-task`、`engine-timeout`、`engine-crash-recover` |
| 15 原件/最终残留与退出清理 | `original-final-integrity`、`exit-cleanup` |
