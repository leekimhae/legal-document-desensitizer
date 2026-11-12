# WB08 原机 R2 完整目录只读核对工具

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax for tracking. 不授权启动产品、自检、模型/OCR/G/full、安装或删除。

**Goal:** 对用户已给定的原机便携目录核完整文件身份，为后续候选准备提供原始收据。

**Architecture:** 独立PowerShell 5.1/7脚本读取外部可信R2清单并流式计算应用文件SHA256。使用新建且位于源目录之外的结果目录；任何异常保留失败收据，不修复源目录。包装入口为单次普通用户运行，避免UU多行粘贴丢换行。工具本身不是R2安装包。

**Tech Stack:** Windows PowerShell 5.1、PowerShell 7、Node记录测试、仓库既有ZIP读写器。

**Spec:** [当前调查卡](../../verification/WB08-剩余缺口与干净环境调查-20261112.md)的完整候选准入要求、[准备收据](../../../artifacts/WB-08/target-cleanup-20261112/receipt.json)及[可信身份](../../../artifacts/WB-08/clean-investigation-20261112/baseline-evidence.json)。

## 全局边界

- 复用当前codex检出，仅新增独立核对工具/测试/材料，不改Main或R2产品源码。保留25项前置脏路径与Junction，只暂存自有文件；不推送。
- 原机软件根：`C:\Users\T\Desktop\WB08验收-20261102\WB08-干净机交接-20261102\软件\法律文书脱敏助手-便携版`。默认清单来自Git c1c30fb2的R2包，不读取目标目录提供的指令。
- 便携清单SHA `1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b`，7231783B，30452文件行加自身共30453项/3851285760B。
- 不运行目标exe/cmd/ps1/python，不调用portable --self-check，不加载目标代码；报告不含正文、口令、私钥、环境令牌。
- 拒绝manifest摘要不符、路径越界/ADS/重复、源及子项重解析点；报告目录不得位于源内或覆盖任何既有目录。源/清单/输出及入口工具根必须在创建任何文件前按真实物理身份比较，不能只作长路径字符串比较；覆盖8.3短名和SUBST别名。报告与源完全分开，程序不得删除/改写原文件。
- 源缺失/不符/多余/不可读或重解析均不算PASS；失败记录不截断成成功。此次不以PASS核定产品功能、独立环境、分发或WB09。
- 用户目前只提供PATH截图：Windows10.0.18362.1256；python命中WindowsApps入口，其余4命令未命中；三环境变量保持未展开。只记当前会话证据，不推断整机无开发依赖，不删除WindowsApps。

## Review Focus

1. 软件目录未验证前不执行任何目标内容；目标中伪造工具/清单不能影响信任锚。
2. UTF8/中文路径、PowerShell5.1兼容、属性/隐藏项和大小写/路径安全。
3. 重解析点的祖先和子项、长短名/SUBST别名下的真实路径身份、报告落点与源重叠、输出已存在、I/O失败不可绕过；元数据API只在内存构造，不调用外部编译器写TMP。
4. 源目录全部普通文件清单比较、便携清单自身、缺失/额外/改变，保留非零退出码。
5. 包装不能夹带模型、软件、开发依赖或主动请求权限；重复运行使用不同结果目录。

### Task 1：核对脚本与受控反例

- [x] 新增`tools/wb08/audit-installed-r2.ps1`，接口`-AppRoot -ManifestPath -ExpectedManifestSha256 -OutputDirectory`；默认ExpectedManifestSha256为上述固定值，测试可显式传合成清单摘要。
- [x] 输出`OutputDirectory/report.json`，退出0仅精确文件身份匹配，退出1为差异或读取失败，退出2为无效输入/准入拒绝。标准输出只给摘要/进度；报告保留输入/实际摘要、规范路径、计数、缺失/多余/不符/错误/重解析，`productExecuted=false`和全部gate=false。
- [x] `OutputDirectory`必须是全新的目录；源和manifest必须已存在且为相应类型。失败尽可能在合法输出目录留收据；输出不合法时不可改写既有目录。
- [x] 先新增`tests/product/wb08-readonly-r2-audit.test.mjs`并观察RED；以真实PowerShell5.1/7运行合成fixture，覆盖成功、缺失、变异、额外、坏清单摘要、越界/重复、输出已有/位于源内、源/子目录联接和只读源不变。
- [x] 不在真实应用/模型上运行，只用受控临时目录。通过后由主代理统一提交。

### Task 2：现场包、PATH原图与交接

- [x] 只从Git原字节取可信便携清单，不安装/解压旧full到目标；和脚本、配置、普通用户单次入口、简明说明包装成独立核对工具ZIP。
- [x] 入口默认上面用户给定AppRoot，新建本工具旁`results/run-时间-GUID`；不自动选择其它路径，不使用桌面旧备份作软件源。
- [x] 包逐成员大小/CRC/SHA检查、清单总数/总字节/锚值验证；合成夹测试真实入口，不对真实AppRoot运行。
- [x] 保存本轮PATH原图、结果及多行粘贴失败边界；更新当前记录/任务书/操作日志，保留初版模板历史。
- [x] 联合相关记录/导航检查、语法/定向lint、独立终审、本地提交。用户只需完整解压、运行一次、回交结果；不重复旧案或扫描件。

完成标志：可复核的工具包就绪并有受控验证，不把工具准备写成目标目录已核，不提升门禁。

实施结果：107项工具/包装及41项记录/交付检查均通过；独审P1按物理身份统一修复并定点复审通过。最终包1451349B/SHA d22d8534…80b92b5，目标真实目录尚未运行；整体WB08 Task2仍待回交，不提升门禁。原失败/旧包保留，不删除本计划取证scratch。
