# 本案签署与恢复审计：独立只读复核

结论：**PASS_SCOPED_SIGNATURE_AND_RECOVERY_AUDIT_METADATA_NOT_ACCEPTANCE**。当前回交 ZIP 的本案副本确有一条签署记录和一条恢复成功审计；字段、类型、记录摘要、身份/发布摘要及已收 UI 记载相符。签署引用还能绑定到 `c1c30fb2` 保存的正确发布原包。此结论限回交副本与历史发布原件的静态一致性，不提升整体验收门禁。

## 输入、实现来源与只读边界

- 当前原包：`../original-return.zip`，89469 B，SHA256 `21992ce83d3010652cf33fb136c8554dbc6cf3ef56bb06200572fea39dc10a6a`。复核前后字节完全相同。
- ZIP 名称按未标 UTF-8 的 GBK 解码；原 ZIP 和原文件名字节不变。只在内存读取所需成员，没有解压、运行归档中的代码或重打包。
- 独立控制脚本：[signature-audit.py](../controls/signature-audit.py)；机器可读结果：[signature-audit-result.json](../controls/signature-audit-result.json)。脚本仅用 Python 标准库，没有导入产品模块，没有启动应用、worker、Native、模型或 OCR，没有重签、解密、恢复或运行 G/full/UI。
- 算法以已安装 R2 来源 `6e9975e6` 为准：`publish/signature_v2.py`、`publish/publication_v2.py`、`sensitive/signature.py`、`sensitive/audit.py`、`sensitive/categories.py`、`desktop/electron/release/publication-generation-store.ts` 与 `desktop/shared/activation-contract.ts`。脚本逐一复核现有文件 raw SHA 与主审从该 Git 对象取得的 pin 完全相等；完整值见结果 JSON 和本目录上层的 `algorithm-source-bindings*.json`。未把主目录整体当作已安装 R2。
- 已收 UI 上下文来自 `../../receipt.json`、`../../mapping-receipt.json` 及 `docs/verification/WB08-原机接续验收-20261112.md`；本复核未重新操作 UI。主审仍须按其职责保全原图及收据。

## 签署台账

成员：`04_审计与恢复/release-signatures.jsonl`，954 B，SHA256 `5e765385a7977d2c9d210720058f879d47c09cb420b631e6ac9126c11ec7a763`。UTF-8、末尾 LF、恰好一行有效 JSON、无空白记录或重复 JSON 键。

闭集 schema 为 `release-signature-v2`，恰好 18 字段：

```text
recordVersion, releaseId, manifestDigest, reviewer, ruleSetVersion,
policyVersion, reportDigest, reportDocumentCount, reportRefusedCount,
materialCount, materialRoot, signedAt, correlationId, recordDigest,
workspaceId, epochId, headDigest, sourcePlanDigest
```

| 核对项 | 原记录与复算结果 |
| --- | --- |
| 工作区 | `36f12f6c-caab-43a4-afe8-70a4ab965483` |
| 发布版 | `e4464c6c-8601-4a68-a554-bbda9b676e8c` |
| 复核人 | `WB08-test-001`，与 UI 收据相同 |
| 签署时间（记录的 UTC） | `2026-11-12T01:27:33.200Z` |
| 规则/策略 | `sensitive-rules-v4` / `sensitive-policy-v2` |
| 清单 raw SHA256 | `3958b81dea0190b4e76ca516d9951fd9d33755537bf482fcb3764ae4c98d10f2` |
| 报告语义摘要 | `ae18ca063e2be565d82c6915f770b7e19416e116286ae8c9b9822db4652b7824` |
| 报告文档/拒绝数 | 整数 `1` / `0` |
| 材料数/根摘要 | 整数 `3` / `9061b223eb68deda2b7b073cd411428f5ea62cc0592f05d769232ec605898edd` |
| publication epoch | `c003fd1f-f89b-4959-9df2-589f45a87959` |
| publication head | `c8b7cb0fa62b92d9410d9ad5b227fff58b05ee57cc0ad0ae89e786b8b09e9c2f` |
| sourcePlanDigest | `f85a8aacf17ba20ae528c0a4f84809b6bb63956f544a88101b06869e3f34b72c` |
| correlationId | `a8660f6c-f128-42ff-a88e-e4ec8d77e23d` |

记录摘要的确切算法：去掉 `recordDigest`，使用 `json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')`，对所得 868 B 求 SHA256，再取前 32 个十六进制字符。完整复算 SHA256 为 `23204378f74b7e482611ee87ccb8da6fc2943539dc5b5a206cda70bc491c34f1`；截取后是 `23204378f74b7e482611ee87ccb8da6f`，等于台账与 UI 记载。UI 显示的 32 位是此格式的完整 `recordDigest`，不是另一个完整 64 位记录字段。

v2 记录的去重键是 `(recordVersion, workspaceId, epochId, headDigest)`。当前只有一条，未发现该键重复。**签署台账本身没有前一条摘要字段，不是签署哈希链。** 它的 `headDigest` 指向 publication activation；不能称作前一条签署摘要。

## 与正确历史发布原包的绑定

本次 workspace ZIP 没有再次携带完整发布输出。以下复核使用主审从 Git `c1c30fb2` 原样取回的 `../controls/baseline-c1c30fb2/previous-publication.zip`：7655 B，SHA256 `ca702289c404f2dca84343e10cad70a4d5b81e4395e50e3f4ea68aaccc90bd64`。这是**历史已保全原包**的本次重新计算，不是对原机当前发布目录的新读取。

1. `publication-format.v2.json` 为 209 B，raw SHA256 `8ad484ae256980eda1e669089b13100733f4c4afcaf8ad4b717b53d5668c4bed`；工作区与 publication epoch 都命中签署记录。
2. 按 R2 `sha256('WB05-GENESIS\n' + formatRawSha256 + '\npublication')` 算出 genesis：`d35fb79113f634767aa4ec1c5073baf6812b605598a186f600c110438a47f0fc`。
3. `activation-v2/successors` 恰好只有 `next-<genesis>.json`。其闭集 schema、规范 JSON 原字节、工作区/epoch、publication resource、`sequence=1` 和 predecessor 均通过；866 B 原字节 SHA256 为签署的 `headDigest=c8b7cb0f…b09e9c2f`。没有孤立 successor。
4. 该 activation object 的 release、manifest raw SHA、contentDigest、entryCount、byteCount 和 sourcePlanDigest 与 manifest/签署互相吻合。manifest 1012 B 的 raw SHA 与当前签署完整值一致。
5. manifest 恰好 3 个材料条目，逐个读取原字节核对尺寸与 SHA；总数 7150 B，内容根 `sha256(canonical(entries))` 等于 activation、manifest 和签署的根。材料为 217 B 的单份 Markdown、3368 B 的报告、3565 B 的案件材料索引；完整条目摘要见结果 JSON。
6. 安全报告去掉自身 `reportDigest` 后规范序列化复算，得到上述 `ae18ca06…52b7824`。报告、manifest provenance 和签署三者相同，releaseId 相同，`converged=true`、文档 1、拒绝引用 0。报告文件的 **raw SHA** 是 `0dfee73dac2cbba9127a6ec5c3e795f3976eb325e6b20edfd91c34c7ad212bae`，与报告语义摘要是不同量，两者分别核对。

这里确认的是保全原包内**一条 publication 内容哈希链**以及签署对该链的引用。没有重跑 Native held-file/NTFS identity 检查、操作 journal 的原机身份选举或发布操作。sourcePlanDigest 仅核了交叉引用；没有重建 source plan 的摘要原像。manifest 的 provenance.indexDigest 是结构化索引语义摘要，未重建其原像；Markdown 索引本体则已按材料 entry 完整核 raw 字节。

workspace 内部 `storage-format.v2.json` 的 case epoch 为 `1adb1cf1-4471-4599-a169-5d017ea49d87`。它与 publication 根有各自的 epoch，不能把两者不同直接判成漂移。

## 恢复审计

成员：`04_审计与恢复/audit-log.jsonl`，418 B，raw SHA256 `8d350154db0e392dcd538b2efa946ecd848b628a06c2a73ba17e4e4e3bf41fed`。UTF-8、末尾 LF、恰好一条，闭集 `audit-entry-v1`，13 字段：

```text
entryVersion, caseId, actor, action, outcome, occurredAt, correlationId,
objectId, categoryId, recordCount, redactedCount, redactionLabels, entryDigest
```

caseId 命中当前工作区；actor `WB08-test-001`；action/outcome `mapping-recovered` / `succeeded`；occurredAt `2026-11-12T01:59:39.905586Z`；recordCount 为整数 4；objectId/categoryId 都为 null；redactedCount 为整数 0；redactionLabels 为 `[]`；correlationId 为 `aaedea63-983a-4067-bcae-9ade6c2bfa95`。这些 UI 已收字段与收据的总数 1 / 展示数 1 完全相符。

去掉 `entryDigest` 后同样规范序列化（343 B），完整 SHA256 为 `75cda81ea2322c53196184cd6e27693b8f2e3f9b8c430e83310f0c11ce5227e8`，前 32 hex 等于存储的 `entryDigest=75cda81ea2322c53196184cd6e27693b`。

**这条 audit-entry-v1 没有前驱摘要，不是哈希链，也没有 HMAC。** 它能证明当前回交副本内有一条与 UI 一致且摘要自洽的成功审计，不能单凭 `recordCount=4` 证明恢复明文内容；映射/恢复 JSON 的结构、4 条 4 值及逐记录一致性由另项独立审查负责。本复核没有输出恢复值、口令或密钥材料。

## 控制、历史误根与结论限制

控制脚本最终 exit 0，7/7 内存反例通过：改签署一个时间字段、改审计一个时间字段、额外字段、缺少绑定字段、布尔数伪装计数、重复 JSON 键、去掉末尾 LF，均被独立检查器检出。它们验证审查器，不能冒称产品真实请求拒绝测试。

保留两处审查假设的纠正记录（结果 JSON 可查）：首次运行因把 `previous-return.zip` 里历史误复制的其它案件发布 format 当作本案而断言停止；未写结果、未改输入。其 workspace 是 `679743d2-82ea-442b-bdd2-e07ab9d1a392`，raw SHA `2609dcc6540091c7d2a2db3fd3ccb7a8ea3bc18c0f72400dc8f69eb34f791bd0`，最终控制明确将其排除，使用后来正确补交的 `previous-publication.zip`。这是已知历史误根，不是新增产品缺陷。第二次控制停止于把 provenance.indexDigest 误当 Markdown raw SHA 的假设；修正了摘要域的区分，没有更改产品或原证据。

本复核范围未发现签署记录或这一条恢复审计的字段/摘要矛盾。两个未加密、无密钥的摘要只是内容指纹；它们不证明复核人真实身份、不保证不可伪造，也不提供加密数字签名真实性。手工 ZIP 副本不证明原机原 NTFS 身份、ACL 或连续观察到的进程退出清零。撤销后真实拒读、到期/换版、独立干净环境、断电、G/full、总体功能、正式、分发、生产和 WB08/WB09 门禁均不由此提升。
