# T04.4 自动路由与回退设计

用户已确认独立 Main 编排器、固定抽样、单次回退，以及“自动重试、强制 MarkItDown、强制 MinerU”三种律师操作。本设计只实现 T04.4；T04.5 质量评分、T05 实体识别和 T06 复核界面不提前实施。

## 目标与边界

把 T03.4 的文字型 PDF 质量判断和 T04.3 的 MinerU OCR 接成一条可恢复、可追溯的本地解析路径。系统根据固定抽样页选择首个引擎；自动模式遇到允许回退的失败时只切换一次；律师可重新自动判断或强制指定一个引擎。每次重试创建新记录，不覆盖旧任务或旧产物。

本项仍处于受控范围：MinerU 只接受 `references/mineru/ocr-policy.json` 中列明 SHA-256 的合成 PDF，结果保持 `productionReady:false`。不得因自动路由绕过 T04.3 的输入策略、AppContainer/Job、只读运行时、路径授权、哈希校验、产物预算和完成收据。非 PDF 材料继续只使用 MarkItDown，不显示强制 MinerU。

## 方案选择

新增 Main-only `DocumentRoutingService`，组合现有 `SidecarService` 与 `MineruOcrService`。Renderer 只提交工作区、材料 ID 和模式，不持有内部路径，也不决定下一次引擎。相比把编排塞进单引擎服务，此方案保留两个服务的单一职责；相比 Renderer 串接，它把回退上限、恢复和记录提交放在可信进程中。

## 固定抽样与路由规则

新增普通 sidecar 方法 `document.pdf-sample`。它验证已导入 PDF 的路径身份与来源哈希，只返回质量元数据，不输出正文。页数限制沿用 200 页；抽样页由总页数唯一决定：`1`、`ceil(pageCount/4)`、`ceil(pageCount/2)`、`ceil(3*pageCount/4)`、`pageCount`，排序并去重，最多五页。短文档不得重复计算页面。

每个样本沿用 `pdf-text-v1` 的 `chars`、`badChars`、`imageCoveragePermille` 和原因码。任一抽样页包含 `NO_TEXT_LAYER`、`SPARSE_TEXT`、`GARBLED_TEXT`、`REPEATED_GLYPHS` 或 `IMAGE_DOMINANT` 时，自动模式首选 MinerU；其余 PDF 首选 MarkItDown。抽样结果使用新策略版本 `pdf-route-v1`，记录页数、样本页和原因，不加入主观分数。MarkItDown 完整转换若返回现有 `mineru-request.json`，视为文本结果不合格，并在自动模式切换 MinerU。

## 执行与回退

路由模式固定为 `auto`、`force-markitdown`、`force-mineru`。

- `auto`：先抽样，再按规则执行首选引擎。只有引擎执行失败或 MarkItDown 返回 MinerU handoff 时才尝试另一个引擎；最多两次、每个引擎最多一次。
- `force-markitdown`：只运行 MarkItDown。若返回 MinerU handoff，最终状态为失败并保留质量原因，不自动切换。
- `force-mineru`：只运行 MinerU；仍必须通过 T04.3 合成输入允许列表。

`CANCELLED`、`FORBIDDEN`、`INVALID_REQUEST`、`INVALID_RESPONSE`、`RUNTIME_INTEGRITY`、`ISOLATION_REQUIRED`、`PROTOCOL_ERROR`、来源变化和文件损坏均不得回退。引擎自身的 `INTERNAL_ERROR`、`TRANSPORT_ERROR`、`TIMEOUT`、`MODEL_LOAD_FAILED` 或 `MEMORY_LIMIT` 可在自动模式尝试另一引擎。回退发生后不再启动第三次任务；另一个引擎也失败时返回统一的路由失败状态，并保留两个已归一化错误码。

自动任务总时限为调用方给定时限；抽样和每次尝试共享同一单调递减截止时间，不得为回退重新获得完整时限。取消立即停止当前子任务，不触发回退。并发仍限制为每个编排器一个活动路由任务。

## 路由记录与恢复

每次请求生成独立 `routeJobId`，最终记录固定写入内部解析分区的 `route.json`。记录包含：schema/policy 版本、工作区/材料/路由任务 ID、来源 SHA-256、请求模式、抽样元数据、尝试顺序、每次引擎/状态/归一化错误码/子任务 ID、最终状态、最终引擎和经过哈希验证的产物引用。记录不得包含正文、模型原始输出、源绝对路径或内部绝对路径。

成功记录只能引用已经完成自身校验和清理的 MarkItDown 或 MinerU 产物。失败与取消记录可以保存尝试事实，但不得包含完成产物引用。记录使用 write-new 语义提交，旧记录与旧产物不可覆盖。读取记录时重新绑定当前导入材料与来源 SHA-256；跨案件、材料已变化、未知字段、重复引擎、超过两次尝试、非法状态组合或引用不存在的子任务均拒绝。

进程崩溃发生在记录提交前时，不枚举为已完成；现有 sidecar 与 MinerU recovery 先清理子任务，再允许新的路由请求。重复 recovery 必须幂等。

## Main IPC 与界面

扩展工作区契约，新增 `list-routes` 和 `route-material` 操作。`route-material` 只接受 `materialId`、三种模式之一和有界时限；响应返回公开路由摘要。Main 的工作区控制器调用 `DocumentRoutingService`，继续执行可信 sender、请求 ID、防重放和单操作 busy 检查。

新增 `RecognitionPanel`，在实际“解析与识别”步骤读取已导入材料和路由摘要。PDF 行提供“开始解析/自动重试”“强制 MarkItDown”“强制 MinerU”；非 PDF 行只提供 MarkItDown。运行时禁用同一面板的其他操作，显示本地处理状态。完成后显示抽样页、自动选择原因、尝试顺序、最终引擎和结果；失败后保留三个 PDF 重试入口。键盘焦点在完成或失败后回到该材料的状态提示，错误同时显示中文消息和固定错误码。

界面不展示内部路径、原始 OCR JSON 或模型返回的未净化内容。浏览步骤不自动启动解析；律师点击按钮才产生任务。

## 验收与测试

采用测试驱动实现，并保留每轮红测与绿测摘要。

1. 固定抽样测试覆盖 1–5 页去重、长文档五点抽样、原因聚合和确定性首选引擎。
2. 编排测试覆盖文本优先、扫描件优先、MarkItDown handoff、一次回退、第二次失败、不回退错误、取消、共享截止时间和强制模式。
3. 记录与契约测试拒绝跨案件/来源、未知字段、内部路径、重复引擎、伪完成、篡改引用及覆盖旧记录。
4. 真实合成验收证明文字型 PDF 自动完成于 MarkItDown、扫描 PDF 自动完成于 MinerU；强制两种引擎、自动重试新建记录、旧记录不变、关闭与重复恢复均符合契约。
5. Renderer 测试与真实 Electron 截图覆盖三个重试按钮、非 PDF 限制、busy、原因/历史、失败焦点及无内部路径。
6. 最终执行类型检查、lint、IPC schema、原生宿主构建、受影响的 Windows 进程/窗口验收，以及全部产品与 Demo 回归。更新任务书、README、项目导航、操作日志与 T04.4 验收说明后创建单独本地提交；未经同意不推送 GitHub。

## 明确保留的后续工作

T04.4 的抽样只负责选路和可解释原因，不生成 T04.5 的综合质量分、置信度或抽样对照报告。它不开放正式案件 MinerU 门禁，不生成敏感信息 Finding，不允许律师编辑 OCR 块，也不发布任何 Agent 可读成果。
