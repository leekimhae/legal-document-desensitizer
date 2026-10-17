# WB-08 T 独立合成案：OCR 来源拒绝诊断（2026-10-17）

状态：`T_SYNTHETIC_RETEST_BLOCKED_AT_REGION_PLAN`。收到数据与绑定源码已证实一个确定拒绝条件，未证明本次 T 运行最先进入的内部拒绝分支；不记 OCR 页图丢失、不修改正在测试的产品或工作区。

## 输入与观察

- 独立案 `WB08-UI合成复测-20261016 / 9228e43e-f276-4161-aeba-64d01d699ab6`，沿用候选 full ZIP `a10182ad…20437721`，产品 `8a0187a3`、工具 `a6979c1e`。候选身份来自此前绑定，不是本次实时进程字节证明。
- 用户文字回报导入、四件解析、类别保存和识别成功，识别为4份材料/2处建议；初始分组图显示1实体/0冲突。随后图片显示2条决定记录但仍有1处未决；指导选第二行后用户文字回报两行均确认/0未决。未收到本轮最终 raw 决定日记，不把记录条数当已完成行数。
- 用户点“生成 OCR 坐标建议”回报 `SENSITIVE_REGION_SOURCE_UNAVAILABLE`。已停后续图片/预览/发布步骤，不重解析或删改输入绕过。
- 期间一次旧程序误启动的截图与进程路径证明根位于 `WB08验收`；随后改为新目录启动并打开本独立案。旧程序的 `WORKSPACE_INVALID` 不计为新候选重启失败。

收到的[原 ZIP](received.zip)：**62,812 B**，SHA-256 `56d81bb5fd3b421d85951a325a99fb42e0c836eaacf2ba3da00809607edff3a7`。20成员/16文件/4目录，只读规范化反斜杠后检查路径、类型、碰撞、大小、CRC、SHA，无直接解压。7张最近用户原图的字节、尺寸与附件对应关系见[诊断回执](diagnosis.json)。早期[新案创建快照](../case-created.json)与[昨日暂停快照](../../t-ui-synthetic-pause-20261016/checkpoint.json)保留为历史，不覆写其当时0导入/未执行字段。

## 已证数据与拒绝条件

1. 四条路由通过当前严格 schema，3条 MarkItDown、1条 MinerU；记录中的四个 source SHA 匹配首轮输入 pins，输出实际字节/摘要一致。OCR 完成回执、12 blocks、两张481×640 PNG的清单、字节摘要和PNG结构一致。见[来源完整性结果](integrity-result.json)。这仅证明收到快照内一致，不是 T 原件或 ACL 证明。
2. 按收到的 `storage-format.v2.json` 原字节计算 genesis，通过 successor 链选择唯一 sequence 1、`resolve.run`、generation `ee78008f-d7ca-4b60-a298-bff38d06349f`。activation/container 的摘要、自摘要与前置绑定相符。见[分组绑定结果](resolution-result.json)。未按文件时间或 legacy `receipt.commit.json` 猜当前代际。
3. `txt-utf8.txt` 的已解析正文116 B，SHA `0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff` 与有效 resolve 一致；回执长度65、Unicode码点65、JavaScript UTF-16长度66，唯一非BMP码点 `U+20BB7`。当前 `case-controller.ts:1175` 比较 `.length !== bound.textLength`，因此此数据必满足 `SENSITIVE_REGION_SOURCE_UNAVAILABLE` 的拒绝条件。登记 `WB08-T-NONBMP-REGION-01`。
4. 另两TXT长度分别21/21、31/31。OCR正式正文由页序及区块拼接派生，105/105、SHA `55a4cad57d856109cb38f28f624f6bada982e8bbfd03a90dafcdfbd12495f706`，与resolve一致。不能把OCR附带Markdown的451字错比为损坏。

当前 mixed 来源筛选已包含旧修复：全部正文进入 `caseDocuments`，只有OCR进入图片材料；不能沿用旧的“TXT 被逐件强制要求 OCR”解释。Python `regions.py` 仍有码点/UTF-16偏移一致性门禁，因此只改 Main 长度判断不足以完成修复。

## 后续修复与复验范围

先保留此候选和失败工作区，单独修复、提交及重建后再复验。应明确 Unicode 码点与 UTF-16 在正文长度、人工选区、发现偏移和OCR区块间的转换边界，保留正文SHA、路由/回执代际及页图绑定校验。以真实“含非BMP的普通TXT + BMP OCR PDF”混合案覆盖安全页、文本预览、发布/签署；OCR自身含非BMP的情况仍应正确支持或清楚拒绝，不允许位置错配或漏遮。保留篡改、过期来源与坐标偏移负向检查。不得以删“𠮷”、换正例、只改回执数字或放宽摘要检查消除失败。

## 验证与边界

可复现只读分析器：[来源与页图](snapshot-integrity.mjs)、[分组与正文](resolution-binding.mjs)。[首次失败日志](test-red.log)、[8项定向通过日志](test-green.log)及[首轮33项集成日志](verification.log)分开保存。交叉审查另发现诊断工具的EOCD注释分歧与错误消息可能回显输入；先加[两反例失败日志](diagnostic-hardening-red.log)，再增加[固定ZIP信封检查](zip-envelope.mjs)、固定CLI错误码并移除控制字符正则告警。最终[35项集成验证](verification-final.log)35/35通过、exit0、无跳过/取消；定向lint退出0、无告警/错误，见[最终退出回执](verification-final-exit.json)。范围仅诊断/负向控制、旧证据字节保留、材料、导航及回归登记，含压缩损坏、有效CRC但路径穿越/正文或容器替换、伪EOCD及错误回显拒绝；不运行解析器、模型、原生宿主或T程序。仅诊断工具限定本次无ZIP comment格式，不改共享reader或产品。

ZIP未含 imports、实际导入原件、T注册锚点或运行包字节，不能排除运行先在更早验证分支拒绝，也不能证明导出未遗漏后续代际。真实内部首分支未验证。两处最终决定仍仅用户回报。原案 `6c0b6283`、原映射/发布、25既有脏路径和4份旧失败记录保持。

`functionalAcceptance=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`、`cleanEnvironmentVerified=false`、`powerLossTested=false`；WB-08未通过，WB-09不冻结。此次只保存证据/诊断和测试文档，不改产品、不重包、不推GitHub。
