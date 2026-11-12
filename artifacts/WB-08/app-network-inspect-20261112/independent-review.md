# Inspect 与 CIM/ETS 修复独立终审

日期：2026-11-12。
审核源码 SHA256：`59a5da5e76d15f1adb2601fd53e314e5f5fdb189b7a0c21b328eef8d5d597529`，已独立核对。

结论：**本轮范围未发现阻塞问题。仅可交付 Inspect 只读采集，不能据此执行 Continue 或旧 Restore。**

## 已审范围

阅读本轮计划、CIM/ETS 转换与 Inspect 分支、对应真实内存 CimInstance 和系统 ETS 类型数据测试、Inspect mock 反例、静态记录及最终 116/116（0 skip、0 fail）日志。没有重审未变 Apply/Restore 状态机或包装。

- `ConvertTo-WB08SemanticValue` 同时保留非动态原生 CIM 字段和可见 ETS 字段；`nativeCimProperties` 保留原生值，不因 ETS 同名枚举覆盖而丢失。显式 `get_Value()` 让异常 getter 失败而非静默变 null。
- 内存 CimInstance 测试覆盖规则及七类 filter，加载系统静态 ETS 映射，不查询真实 provider；检查 Name/Group/Profile/Program 等映射、原生字段保留、JSON 往返、七 filter 变更影响摘要、动态 Status 排除及跨 PS 语义一致。该证据不能替代原T机器实际快照，当前改为 Inspect 正好补齐这一缺口。
- 默认 CLI Action 为 Inspect。该分支校验固定机器、管理员和固定旧目录五份原字节证据，不执行旧脚本，不读写旧状态作为恢复状态，不打开 journal 写流，不哈希七 exe，不调用 New/Remove。
- 新工具/results 与原软件、固定旧工具根的双向物理身份比较和原始路径 reparse 检查发生在输出目录创建前；最终 report 再检查旧根分离，文件以 CreateNew 写入。旧证据只读句柄采用 FileShare.Read。
- PersistentStore 和 ActiveStore 专属/程序相关规则分别采集；七类 filter 缺失、查询异常、getter 异常均不能标成功。Inspect 记录异常或非预期规则，不采用、不补建、不清理；所有改动/产品/联网测试及门禁标志保持 false。

## 独立定点运行

命令：`node --test --test-name-pattern='inspect-default-action|inspect-without-executables|inspect-getter-failure' tests/product/wb08-app-network-setup.test.mjs`。

结果：PS5.1/PS7 共 6/6，0 fail、0 skip，命令退出 0。确认默认 Inspect、exe 缺失也可采集且无 exe 哈希依赖，以及 getter 异常返回 ERROR 而不假成功；各例验证零创建/删除规则、源及旧证据不变、无新 state/journal。

## 限制

本次没有执行生产入口、真实防火墙/CIM provider、产品、模型、OCR 或 G/full；未修改实现或既有测试，未提交。成功状态只表示只读查询完成；原T七类 filter 的实际默认语义仍待回交，不能提前认可采用01或补齐02–07。允许交付的应是新包唯一 Inspect 入口，保持旧目录不动。