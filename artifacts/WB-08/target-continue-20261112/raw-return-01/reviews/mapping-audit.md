# CM17 映射与恢复原件独立复核

结论：本案回交副本中，恢复文件、当前映射容器、加密信封、原始 TXT、解析文本、已解析实体、4 条复核决定与相关台账的可核摘要及数据关联一致。未发现本范围内可由原件确认的产品缺陷。定向离线检查 **44/44 通过，exit 0**，见 [最终结果](../controls/mapping-audit-final.json) 与 [核验脚本](../controls/mapping-audit.py)。这是原件一致性检查，不能替代口令解密及 GCM 标签独立复算，也不改变任何整体验收门禁。

## 范围与方法

- 仅在内存读取 `original-return.zip`；非 UTF-8 文件名按 GBK 解码。未解压、修改或重新压缩用户原件，未调用产品、Native、模型、OCR、恢复、G 或 full。
- 案件 UUID 为 `36f12f6c-caab-43a4-afe8-70a4ab965483`。恢复原件的 `payload.caseId`、`resultPayload.caseId`、当前映射信封及 v2 激活记录均为此案。
- 按已安装 R2 的 Git `6e9975e6` 算法独立转写 JSON canonical、SHA-256、决定绑定、激活继承及警示摘要检查。源码钉定见上级目录 `algorithm-source-bindings*.json`。`case-controller.ts` 使用已保存的 R2 原始快照；当前 Main 的该文件与 R2 有内容差异，不能代替。`decisions.py` 原始换行不同，使用 R2 原始快照核对公式，不宣称两文件原字节相同。
- 不输出代称、原始值、正文、口令、KDF 盐值或密钥；报告仅保留字段名、数量、摘要和一致性结论。脚本没有导入产品模块。

## 已确认

| 原件或字段 | 本轮结果 |
| --- | --- |
| `recovered-mapping.json` | 1,204 B，SHA-256 `81937c812c867866823fc76afdc518f514b3aa859758190c2a7fabaeae2375a8` |
| 恢复容器 `containerSha256` | 删除同名字段后 canonical 重算，命中 `08041ec2314c7dbe5a745fc4942ab459fc2706cd946ee015612e09f2c23c727a` |
| 恢复 `stableDigest` | `resultPayload` canonical 重算，命中 `543592e8e81f210ad1f9acccb5a22d4576f14a3ab085da8d0d6d9ae05d1e9580` |
| 当前 v2 映射 `container.json` | 2,192 B，原始 SHA-256 `f9516ea29bade17aa72d1cd2133bb81d56c1331197d2815dc8d2771b00d2510d`；容器自校验及结果稳定摘要均命中 |
| 中间 `mapping.envelope.json` | 1,170 B，SHA-256 `66b8e77d5a9dd9473fc502d6ff236c3eafac5efa9a662496184f73da8de48705`；与当前映射容器 `payload` 的 canonical 字节完全相同，并命中 receipt 的 `envelopeSha256` |
| 映射 receipt | 计数、明文字节数、密文字节数、盐/nonce/tag 长度，以及盐文本、nonce 文本、信封摘要全部按原件重算一致 |
| 当前 mapping head | 从 `storage-format.v2.json` 原始字节计算 genesis，命中唯一 successor 文件名；workspace/epoch/sequence/前驱一致，head 摘要 `f2032d9c6a78cdacc3f36c6228610138b415f90f6cc678246a313bdb85a1537a` |
| successor → mapping object | generation 对象原始字节数及 SHA、action、operationId、requestDigest、首写空 preStateDigest 全部一致；相关 committed 台账命中该 head |
| `decision-v2-header.json` | 原始 SHA-256 `a2c6b67b4e03344e153b1082c6d26ce0ef2456877761f8731c5be04c4af7b472`；canonical、resolutionVersion 与 review-salt 指纹一致 |

恢复原件为 **4 条记录、4 个值**，类别数量为 `email=1`、`name=2`、`organization=1`，4 个代称互不重复。恢复记录逐项等于当前解析实体的 `{token, categoryId, surfaceForms→values}`，并与唯一 212 B 原始 TXT 的4处正文区间逐字对应。导入 receipt 的原始大小、原始 SHA、sourceSha256、解析 `document.md` 原字节、resolved 文本长度及文本 SHA 全部一致。没有仅凭文件名或 UI 数字判断正文一致。

4 条决定均为 `confirm`，覆盖4个不同 rowId。逐条重算连续序号、previousDigest、自校验 digest、文件名摘要前16位、原值加盐摘要、文档绑定摘要及实体组/代称上下文摘要均一致。最后决定摘要为 `52c3836f4bf1b32668eb26902395ac693e102eb18bd1b96e5bdf5247b3ce88b9`。当前映射的 `inputDigest` 可由解析 payload 摘要及这些实体记录按 R2 公式重算；不是只比较相同计数。

恢复 `inputDigest=c838bb3d9dda6715e19dc75285536c198fb031e1232f2ecbb6bc880a94290c7d` 可由 **当前映射容器原始 SHA + vault-passphrase 元数据文件原始 SHA** 独立重算，因而能将本次恢复容器连到当前映射及盐记录。盐记录 canonical、盐指纹及其与信封盐的域分离一致；没有派生任何密钥。恢复记录重组为 vault 明文结构后的字节数与信封声明一致，这仅是长度一致性证据。

恢复容器的5项警示摘要可由 R2 固定警示文案及4条/4值重算一致。原始台账中，该恢复 operation `32cf0ccc-4af5-446f-a5af-d609eac6c833` 的 pending/committed 两行，与恢复容器的 operationId、requestDigest、inputDigest、preStateDigest、预期写入 SHA/大小、实际 SHA/大小、resultPayload、stableDigest 及 accepted metadata 全部一致。映射 operation `d3fccc6f-0d59-42e5-b21f-e29f120d1af5` 对应两行亦一致。

审计原件仅1行，对应本案、`WB08-test-001 / mapping-recovered / succeeded / recordCount=4`，`occurredAt=2026-11-12T01:59:39.905586Z` 与已登记 UI 相同，且位于恢复台账开始 `01:59:39.890Z` 与提交结算 `01:59:41.206Z` 之间。审计摘要和签署验证由并行签署复核覆盖；此处不将该单条摘要称为 HMAC 或前向审计链。

当前 `release-signatures.jsonl` 的 `sourcePlanDigest=f85a8aacf17ba20ae528c0a4f84809b6bb63956f544a88101b06869e3f34b72c` 与独立签署审计提供的同版 provenance 一致。映射及恢复容器没有 `sourcePlanDigest` 字段，当前 case append ledger 也没有重复该字段；它们通过各自的解析/实体 inputDigest 及映射原字节绑定，不能把签署字段当成映射容器内的直接引用。本审计没有重建 source-plan 原像；归档 publication 与签署 provenance 的关联由并行签署审计报告说明。

## 保留的限制

1. 没有口令、没有重复口令 KDF、AES-GCM open 或标签复算。故 UI 三项完整性通过仍是原机观察；本次只能独立确认信封元数据/摘要、恢复文件内容与来源的一致性，不能将“密文确实解出该明文”写成独立复验完成。
2. 原始 recovery grant/request 不在副本内。requestDigest 可与容器、台账互相核对，但不能独立从缺失的 grantId/原始请求重建其语义摘要；不补记口令/确认窗口出现次数。
3. 复制后的 identity 字符串、时间戳和摘要不能证明原 NTFS 身份/ACL、完整进程退出、物理断电、独立干净环境或所有用户操作历史。此结果也不提供授权拒绝、到期、换版、G/full 或生产验收结论。

## 首次核验器失败留存

- [首次输出](../controls/mapping-audit-first-attempt.json) 为 `ERROR`：核验器误将 v2 successor 当作带 LF 的容器，并把审计时间字段误写成 `at`。R2 `activation-contract.ts` 的 `recordBytes` 输出 canonical **无 LF**；审计正式字段为 `occurredAt`。按已存在的源码规格修正核验器，用户原件未改。
- [第二次原输出](../controls/mapping-audit-attempt-02.json) 为 **41/42，FAIL**，原字节同时保留于 [历史默认输出](../controls/mapping-audit.json)。该项误要求 `sourcePlanDigest` 在当前 case append ledger 中重复；源码及实际字段并无此要求。失败是核验器的错误范围假设，不是从原件确认的产品失败。最终版将该缺失事实明确保留，改为读取实际存在的 `release-signatures.jsonl` 字段并限制结论；没有把缺失字段补写进用户证据。
- 最终版另外补核恢复结果闭合字段、决定原字节/文件名摘要绑定及实际签署 provenance 字段，单独写入 `mapping-audit-final.json`，44/44、exit 0；历史失败未覆盖。
