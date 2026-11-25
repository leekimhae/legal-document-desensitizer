# WB08 C04-P5 · 候选 09 PaddleOCR 正式 G 控制器与归属接线（2026-11-25）

本轮在 `leekimhae/wb08-c04-g-full-prep` 本地实现并模拟验证控制器。正式检查仍读到 `gAllowed=false`、`fullAllowed=false`、`starts={init:0,g:0,full:0}`。候选 09 产品源码固定为 `35d420c971d8abcc2ef9ee9efdf7cc2119b46d32`。客机、发布目录、历史档案、案件目录和 GitHub 没有操作。

## 归属与一次授权

- `describePaddleGGeneration` 生成待审核并提交的配置原始字节。控制器核对明确指定的 owning root、工具提交、独立回滚提交、runId、新 generation 和授权、原 ZIP、四格式、once 及输出路径。四格式在 `artifacts/WB-08/<generationId>/inputs`，归属描述及验收原件进入同范围的 `generation`。
- `runPaddleG` 需由审阅方独立交付授权 JSON 的长度和 SHA-256。JSON 须明确开放一次 G、关闭 full、绑定原 ZIP 和清单、指定有效时间和执行资源，并分别引用 C01/C02 的候选 09 PASS 复核收据及原证据摘要。授权、源码、展开物、Node 或四格式不匹配时拒绝启动。授权后依然要求 once 文件缺席、输出目录缺席或为空、新 generation 缺席。独占创建 once 只容许一轮，同一授权重放被拒绝。
- `stageOriginalPdf` 在显式指定的本机临时目录或新范围的 inputs 目录按原夹具规则生成 `source.pdf`，独占写入并回读。确认 593 字节，SHA-256 为 `0d5448d358d5f66d132cb357beea56d22387ac3e43a4886eba57c62dcebb81a2`。
- `permission-preflight.ps1` 的普通令牌探针绑定两个预定 job 的 SID，分别检查 owning root 的 `.runtime/markitdown-0.1.7` 和 `.runtime/paddleocr-cpu` 能读取 DACL、监听父目录且基线无各自 SID。运行观测的目标、脚本摘要、SID 和初始 DACL 必须与前检一致。
- 控制器限制每个普通转换 30,000 ms、Paddle 初始化 300,000 ms、每个 job 清理 120,000 ms、外层 1,020,000 ms。上限按 4 次转换、1 次初始化和 5 个 job 的清理预算合计。启动账本上限为 init 1、G 1、full 0。监控真实计时并拒绝重复命令。程序在收到不合格事件或可判定未复现时发出停止信号，执行目录留有已接收的 stdout、stderr、事件及失败原因，有外层终态时一并保留。准入前被拒绝时返回已收到的权限探针原字节。
- 运行接口接收受审生产者的实际进程、事件及 ACL 观测。生产者须在发命令前将原始事件送入控制器，收到停止信号后停止派发并处理本轮自有资源。控制器按固定阈值核对同一普通 job 的两段清理时间、自然交叠、双 ACE 和清理，并用 `formal-reader.mjs` 回读本轮归属材料。生产路径的定时器只做超时监督。

[控制器](../../tools/wb08/c04-formal/paddle-g-controller.mjs) · [模拟测试](../../tests/product/wb08-c04-formal-controller.test.mjs) · [P4 前置](WB08-C04-P4-PaddleOCR门禁落地与前置闭环-20261125.md)

## 本轮验证

- 模拟测试使用临时 Git 工作树、真实候选 09 原 ZIP、实际 Native 文件和模型字节，注入进程及 ACL 观测。完整通过 `formal-g.mjs` 结构校验和 `formal-reader.mjs` 归属回读。负例覆盖默认关闭、依赖缺失或旧版、once／输出冲突、PDF 损坏、任一权限缺失、跨代、超时、重复初始化、未复现以及原始证据保留。
- 八个 C04 定向测试文件使用 `WB08_PADDLE_ARCHIVE_ROOT=../orca-wb08-smoke`，146 项通过、0 失败、0 跳过。只读 `preflight.mjs` 退出 0，两道正式门禁关闭、三个计数为零。
- 四个改动的 MJS 通过 `node --check` 和 `oxlint --deny-warnings`。工作区及暂存区的 Git 空白检查退出 0，`desktop/` 与 `python-core/` 对比候选 09 源码零差异。

正式启动前仍需独审并绑定实际生产者、正式环境及资源，指定真实归属范围，暂存正式 PDF，完成实际令牌对两目录的只读回执，取得同版 C01/C02 通过证据和用户一次授权。正式 full 按独立门禁办理。
