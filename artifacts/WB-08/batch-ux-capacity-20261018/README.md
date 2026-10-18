# WB08-BATCH-UX-01 本机候选验证

源码提交：6f4936772307aa34b29f9f4d1d4b40925300b0a6。功能改动、限制和T复测顺序见 [接续说明](../../../docs/verification/WB08-批量解析与整案容量-20261018.md)。

- [验证摘要](verification-summary.json)：按命令组列结果，重叠的测试组不相加。
- [原生组合日志](logs/final-batch-native.log)：冻结版本8/8；真实双Python PID重叠、坏PDF后继续、取消/恢复/来源绑定。
- [导入日志](logs/safe-import-final.log)：18/18，含1,056MiB真实复制/哈希/复开；不是整案全部脱敏证明。
- [独立审查](logs/final-review.md)：6项P2修复后复读，没有剩余代码发现。
- [历史失配](logs/historical-failures.json)：T03.4一项基线已失配摘要；T09.3四项旧包/报告失配。原始失败日志保留，不改写历史证据，不声称全仓全绿。
- UI截图保留在ui-evidence和batch-ui；窗口使用合成数据和mock IPC，不能代替T电脑功能验收。

logs中initial/red/legacy标注的失败保留用于追溯；final与green的适用源码、阶段和证明范围见摘要。构建依赖曾缺失，按锁定本地CAS恢复到隔离物理依赖树；原项目依赖没有回写，package.json与锁文件未改，无网络下载。

T电脑：尚未复测。功能/正式/分发/生产/断电验收门禁不提升，WB-09不冻结。只做本地提交，不推送GitHub。
