# Third-Party Notices — DRAFT / 草案

> 状态：T00.2 工程审计草案，不是最终发布 NOTICE，也不构成法律意见。
>
> 当前仓库尚未捆绑这些第三方组件；只有经后续版本、依赖、权重和发行物复核后，相关条目才能进入最终便携 ZIP。

最终发布时不得把本草案直接改名后交付。T09.5 必须依据实际打包清单删除未使用条目、补齐全部许可证原文和版权声明，并验证 NOTICE 与二进制、Python wheel、Node 包、模型权重逐项对应。

## 1. `reference-main-source`

- 名称：Legal Document Desensitizer
- 固定参考版本：`033b1e545bddf43d96d626d2b97783ef9316cb83`
- 来源：https://github.com/Lirunyi-123/legal-document-desensitizer
- 当前结论：仅作思路参考；不得复制或分发其主源码。
- 原因：固定提交的 README 写有“MIT License”，但仓库根目录没有标准许可证文件、完整许可文本和明确的主源码版权声明。嵌套目录的许可证不能自动覆盖根目录全部源码。
- 解锁条件：权利人补充标准根许可证，或提供可保存、可核验的书面授权澄清。

## 2. `reference-format-converter`

- 名称：Legal Document Desensitizer / format-converter
- 固定参考版本：`033b1e545bddf43d96d626d2b97783ef9316cb83`
- 当前结论：未采用、未打包。
- 已见证据：组件目录含 MIT 许可证文本，`package.json` 也声明 MIT；该结论只覆盖该组件自身，不覆盖参考仓库其他源码或其 npm 依赖。
- 若未来采用：随包附上该 MIT 许可证和版权声明，并在 T00.3 审计解析后的 npm 依赖闭包。

## 3. `markitdown`

- 名称：Microsoft MarkItDown
- 审计快照：`e57e33291f10e1bb9e3ae26885f735477994f48d`
- 项目许可证：MIT
- 当前结论：有条件允许，尚未纳入产品或发行包。
- 发布条件：
  1. T03.1 固定实际发行版本与文件哈希；
  2. 随包附上 Microsoft MIT 许可证；
  3. 原样保留上游 `packages/markitdown/ThirdPartyNotices.md`，不得翻译或本地化；
  4. T00.3 对实际安装的 Python 依赖闭包逐项复核；
  5. 若修改 Apache-2.0 覆盖的内嵌 `dwml` 文件，必须显著标记修改并保留适用声明。

## 4. `mineru-source`

- 名称：OpenDataLab MinerU 3.4.5
- 审计快照：`4fe4bde114a23ee5dd637eae99b767f4669bf58c`
- 项目许可证：自定义 MinerU Open Source License（以 Apache License 2.0 为基础并增加条件），不是未经修改的标准 Apache-2.0；GitHub 许可证元数据为 `NOASSERTION`。
- 当前结论：有条件允许，尚未纳入产品或发行包。
- 发布条件：
  1. 同时附上 MinerU 自定义许可证原文和 Apache License 2.0 全文；
  2. 保留版权、专利、商标和归属声明；修改 MinerU 文件时显著标注修改；
  3. 每次发布前确认用户及其关联方合并口径没有超过 1 亿 MAU 或 2,000 万美元月总收入门槛；达到任一门槛前取得单独商业许可；
  4. 如果未来向第三方提供基于 MinerU 的在线服务，在产品界面或公开文档显著标明使用 MinerU；
  5. T04.1 固定实际发行版本、来源和哈希，禁止浮动安装。

## 5. `mineru-vlm-weights`

- 名称：MinerU2.5-Pro-2605-1.2B
- 审计修订：`bff20d4ae2bf202df9f45284b4d43681555a97ed`
- 模型卡声明：Apache-2.0
- 当前结论：模型卡层面有条件允许，尚未下载或打包。
- 发布条件：T04.1 固定每个实际权重文件的 SHA-256，附 Apache-2.0 全文和模型卡归属，T00.3 另行审计推理框架及其依赖。若实际模型修订、基础模型声明或模型卡变化，必须重新审计。

## 6. `mineru-pipeline-weights`

- 名称：PDF-Extract-Kit-1.0 pipeline 权重
- 审计修订：`ed6b654c018d742e65a17671e379c5e6ecc87ec9`
- 当前结论：禁止放入计划中的闭源便携 ZIP。
- 原因：仓库 README 声明 AGPL-3.0，但 Hugging Face 结构化许可证元数据为空；仓库内个别子模型另有 Apache-2.0 模型卡，而 MinerU 3.4.5 实际按多个子路径下载权重，尚无覆盖所有拟交付子模型的统一、清晰、可核验许可矩阵。
- 解锁条件：T04.1 为每个实际使用的子模型建立许可证与哈希清单，并取得明确的兼容许可证明；或者形成完整 AGPL-3.0 源码提供、许可告知和交互场景合规设计，经正式法律复核后批准。

## 发布前必须替换的占位内容

- `[PRODUCT_VERSION]`：本产品实际发行版本。
- `[BUILD_SHA256]`：便携 ZIP 的 SHA-256。
- `[SHIP_DATE]`：发行日期。
- `[ACTUAL_COMPONENT_MANIFEST]`：发行包内第三方软件、模型和许可证文件逐项清单。
- `[LEGAL_REVIEW_OWNER]`：对阻断项作最终决定的责任人。

只有 T09.5 根据真实发行物完成上述替换并使所有阻断项关闭后，才可生成不带 `DRAFT / 草案` 标记的正式 NOTICE。
