# T04.5 OCR 质量指标设计

用户已确认「置信度」采用**真实模型对数概率**口径（补齐上游 `ScoredOutput` 语义），而不是合成启发式分数。本文件固定口径与数据流，只实现 T04.5；不开放正式案件 OCR 门禁，不生成敏感信息 Finding，不做 T06 复核界面。

## 目标与边界

把 T04.3 已产出的逐页 OCR 结果与 T04.4 已固定的五点抽样接成一份**质量报告**：空白率、乱码率、置信度、抽样对照。报告只描述质量，不做替换、不做判断代替律师复核（任务书第 46 行）。

沿用全部既有边界：MinerU 只接受 `references/mineru/ocr-policy.json` 列明哈希的合成 PDF；AppContainer/Job、只读运行时、路径授权、产物预算、完成收据不变；`productionReady:false`；不新增 Renderer/Agent 读取原始 OCR 正文的接口。

## 口径定义（策略版本 `ocr-quality-v1`）

文本基准与 `markitdown_adapter._text_quality` 完全一致：把页面各块的 `text`（段落正文、表格净化文本、图像块的说明文字）拼接后去掉所有空白字符，得到 `compact`。两套通道共用同一定义，避免「文本层说乱码、OCR 说正常」这类口径漂移。

- **空白率 `blankRatePermille`**：`chars = len(compact)`；`page.blank = chars == 0`；文档级 `blankRatePermille = round(1000 * blankPages / pageCount)`，并列出 `blankPages`。空白页本身是有效事实（扫描件常见纯图页），所以报告同时给出逐页 `chars`，不把空白当失败。
- **乱码率 `garbledRatePermille`**：`badChars` 沿用 `_text_quality` 的规则——`U+FFFD`、Unicode 类别 `Cc/Cf/Cs/Co/Cn`、以及 `(cid:\d+)` 整段长度；上限为 `len(compact)`。文档级 `garbledRatePermille = round(1000 * totalBad / totalChars)`；`totalChars == 0` 时为 `0`，此时由空白率承载信号。
- **置信度 `confidence`**：来自模型自身，不是合成分数。上游 `mineru_vl_utils` 已定义 `ScoredOutput`（`logprobs / perplexity / min_logprob / logprob_std`）与生成式入口 `two_step_extract(image, scored=True)`，但固定的 `transformers` 后端没有实现 `predict_scored`，调用会抛 `UnsupportedError`。本项在本仓库内补齐这条路径（见下），语义与上游一致：
  - 逐块：对生成 token 序列取对数概率，`tokens` 为 token 数，`meanLogprob` 为均值，`minLogprob` 为最小 token 对数概率，`perplexity = exp(-meanLogprob)`。
  - 逐页：按 token 数加权聚合各块，`minLogprobMilli` 取全页最小。
  - 文档级：按 token 数加权聚合各页。
  - JSON 只存整数，统一用 `Milli` 后缀（`meanLogprobMilli = round(mean * 1000)`，`perplexityMilli = round(perplexity * 1000)`），避免浮点序列化漂移。
  - **低置信度判定（验收前固定，不在看到结果后放宽）**：某页 `chars > 0` 且 `meanLogprobMilli <= -1500`（平均 token 概率 < `e^-1.5 ≈ 0.223`）记入 `lowConfidencePages`。`minLogprobMilli` 只作为「最不确定 token」的观测值上报，不参与判定——单个 token 的极低概率在 OCR 中很常见，若参与判定会让标记长期常亮而失去意义。
- **抽样对照 `sampleComparison`**：把 `pdf-route-v1` 的抽样页（≤5 页）与同一页的 OCR 结果逐页并列：文本层一侧给 `chars/badChars/imageCoveragePermille/reasons`，OCR 一侧给 `chars/badChars/meanLogprobMilli`，并给出确定性判定（无主观分）：
  - `recovered`：文本层 `chars == 0` 或原因含 `NO_TEXT_LAYER`/`SPARSE_TEXT`/`GARBLED_TEXT`，而 OCR `chars > 0`——OCR 取回了文本层没有或不可用的正文；
  - `ocr-thin`：OCR `chars > 0` 但不足文本层的一半（`ocr.chars * 100 < sample.chars * 50`）——需要律师重点核对是否漏字；
  - `ocr-empty`：OCR `chars == 0` 而文本层 `chars > 0`——两侧不一致，必须复核；
  - `both-empty`：两侧都没有文字；
  - `consistent`：其余。

## 数据流与落盘

1. Python 在 AppContainer 内完成 OCR，并同时产出 `quality`：文档级（`blankRatePermille`、`garbledRatePermille`、`totalChars`、`totalBadChars`、`tokenCount`、`meanLogprobMilli`、`minLogprobMilli`、`perplexityMilli`、`blankPages`、`lowConfidencePages`、`policyVersion`）与逐页数组。
2. `quality` 随 OCR 结果消息返回（`ocrResultSchema` 新增字段），因此也写入 `ocr-complete.json` 收据；`ocr.json` 正文清单**不改**——1 MiB 清单上限、块/几何契约与 T04.3 的产物集合不变。
3. Main 在 `DocumentRoutingService` 中把已校验的 `quality` 与本次路由记录的 `sample` 合成**抽样对照**，写入路由记录 `route.json` 的 `quality` 字段（`ocr-quality-v1` 报告）。只有 MinerU 成功时存在；MarkItDown 与非 PDF 为 `null`。
4. `routeSummarySchema` 暴露一份**不含正文与内部路径**的公开质量摘要（比率、token 数、置信度、空白页、低置信度页、抽样对照），经 IPC 到 `RecognitionPanel`。

选择把报告放在路由记录而不是新增文件：路由任务目录已按 `write-new` 单文件提交，记录已重新绑定导入材料与来源哈希，`list()` 逐条复核；新增文件会同时放宽两处目录集合断言，收益不足。

## 置信度实现（补齐上游未实现的后端）

在仓库内新增 `python-core/desensitizer_core/mineru_scored.py`，为固定的 `TransformersVlmClient` 实例补 `predict_scored` / `batch_predict_scored`：

- **不改固定运行时**：运行时树仍由 `runtime-lock.json` 校验（25,764 项逐项 SHA-256），本模块只在已加载的模型/处理器上追加方法，沿用 `_cap_generation`、`_enable_cpu_sdpa` 同样的「在既有客户端实例上做受控改动」模式。
- **不改变识别结果**：仍然走 HuggingFace `generate()`，仅追加 `output_scores=True, return_dict_in_generate=True`，采样参数、`max_new_tokens`、跳过 token 过滤与 `predict` 完全一致；逐 token 对数概率用 `log_softmax` 在 float32 上计算。
- **内存**：`output_scores` 会保留每步词表级 logits。逐步消费并在收集后立即释放该步张量，峰值只保留单步 logits（词表约 1.5e5 × 4 字节），不随生成长度线性累积。
- **降级**：若模型没有 `generate`/`config`，或任何一步无法取回 logits，则质量报告的置信度整块标记为 `available:false` 并说明原因，**不合成替代分数**；空白率与乱码率不受影响。
- `torch` 只在运行时函数内延迟导入，`ocr_quality.py` 与 `mineru_scored.py` 本身必须能在没有 torch 的环境中被导入和单元测试。

## 验收与测试

采用测试驱动实现，保留每轮红测与绿测摘要。

1. Python 单元：空白页/空白率、乱码计数与上限、逐页与文档级聚合、整数化、阈值边界（恰好 -1500 是否标记）、空文档不除零、置信度不可用时不伪造分数。
2. Python 集成：合成夹具跑通后 `ocr.json` 与结果消息都带 `quality`；`productionReady:false`；产物集合与哈希校验不变。
3. 契约测试：`ocrResultSchema` 拒绝缺字段/多余字段/自相矛盾的 quality（页数不符、聚合与逐页不符、低置信度页与阈值矛盾、空白页与 `chars` 矛盾）。
4. 路由与报告：抽样对照五种判定各有用例；只有 MinerU 成功才有报告；MarkItDown、非 PDF、失败与取消均不产生报告；报告不含正文与绝对路径。
5. 界面：`RecognitionPanel` 展示比率、置信度、空白页、低置信度页与抽样对照判定；无报告时明确说明；错误同时显示中文消息与固定错误码。
6. 最终执行类型检查、lint、IPC schema、受影响的 Windows 进程/窗口验收，以及产品与 Demo 回归；更新任务书、README、项目导航、操作日志与 T04.5 验收说明后创建单独本地提交，未经同意不推送 GitHub。

## 明确保留的后续工作

T04.5 只交付质量指标与报告。低置信度页的**强制人工确认**在 T06.5/T06.2 复核界面中落实；本项不阻断、不自动修改 OCR 结果。T05 敏感信息发现、T07 发布与 T09 打包仍由后续阶段承担；正式案件 OCR 门禁保持关闭。
