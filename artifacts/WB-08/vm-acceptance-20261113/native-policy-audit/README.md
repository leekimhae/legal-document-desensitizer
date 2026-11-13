# 只读候选完整性审计

先看 `new-host-and-component-independent-review.json`：Root授权新构建的小Host及四payload组件通过来源/13pin/清单差异独审，仍没有运行证据。旧A4/R3问题以 `candidate-integrity-followup.json` 为准，它明确更正首份 `host-policy-pin-audit.json` 中“A4旧策略匹配即可作为Native基线”的不完整推导；原文件原字节保留。

- `host-policy-pin-audit.json`：五元数据方案遗漏Host重建；完整旧/新策略SHA、源commit/行号及13个构建输入摘要。
- `mineru-compiled-pins.json`：ReflectionOnly元数据解码，不运行cctor或Main，直接得到旧MineruHost的13个path→SHA；唯一A4差异是共享worker。
- `candidate-integrity-followup.json`：合并后续结论、独立核57个SidecarHost实际文件、ACL WRITE_DAC源链与部署前置。
- `new-mineru-compiled-pins-independent.json`：独立ReflectionOnly核Root授权新Host，13/13与来源输入匹配。
- `new-host-and-component-independent-review.json`：22项来源/编译器/保护文件实核、Git来源及四payload、新manifest字节/总数/差异核验；只允许进入小组件部署准备。

A4旧MineruHost期望共享worker `b83d9ddd4c513065f99c875384c446b8f50ee89caa7471e80ea1279a151db7ed`，A4实际及5c源码为 `1312bd4d789af88b2a36d61bd842255e4544885692847fca6eb67eb1ad26b876`。五元数据R3另新增policy pin冲突。有效的A4 SidecarHost无需重建。

QA源码仅对已核摘要的 `r4-component` 开启组件前置准入，旧A4/R3仍禁用。此审计未执行Native、模型、OCR、业务或guest操作，未更改owner/DACL，也未重编产物；编译由Root单独授权的作者完成。不能据此反推原T失败阶段、根因或OCR次数。R4组件检查不等于完整候选或功能验收。
