# WB08 失败后规则只读快照与 CIM 兼容修复

状态：原机Inspect已回交并限范围核收，两Store各仅01 Electron规则。用户要求加快，网络专项暂停，不进行Continue/旧Restore；普通界面及新合成TXT改按NETWORK_UNVERIFIED立即安排，见[当前测试](../../verification/WB08-普通界面与单TXT调查-20261112.md)。下文保留本工具准备历史，不作为普通测试开始前置。

目标：保全用户16459B原ZIP，核实一次失败只报告创建01且未存完整基线；修复实际CIM/ETS序列化缺口，并交付仅Inspect入口，一次收齐Win10现场规则及七类filter，供下一轮明确采用/补齐/恢复边界。

## 已核证据及边界

- 原ZIP SHA256 `f1ed826b14ef017f264f48f69ad08840377706b9f12b476a318ef0126bd77ba0`，9文件/3目录，所有成员CRC和大小吻合。原字节保存`artifacts/WB-08/app-network-continue-20261112/returned-01/original-return.zip`，不执行上传脚本。
- 实际回交core为`344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3`，plan原1625B/`2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6`。固定机器、软件根及七程序同原计划。
- 唯一report4506B/`964fef6a9d37b7eebde29af7d43883db7d54f1e4e26562cb4e0113ba9f4165b8`：管理员T，ERROR/exit1对应persistent-created-readback缺Name，attempted/created仅01，owned/afterRules/removed空，firewallChanged=true，产品/全局改动/连接测试false。
- state3269B/`0a7e01640c8b14f7b40b0644c5d031b2b22457a6a218d409b2e88146a8bbd394`，journal104B/`a2d0bd6329ac63bc56cfbe14762fe7bd99b3033a6a1cdcc5a8f08799e6e63552`仅APPLY_INTENT01，无created-01。报告记录不等于独立查询当前规则，01的真实全量语义仍未知。
- 旧工具根固定`C:\Users\T\Desktop\wb-08-禁网\WB08-App-Network-Setup`；report相对路径`results/run-Apply-20261112-085805-691-00dc854f9dc7475ca6047bc7eae4936b/report.json`。Inspect先核该根下五种证据的原字节锚；现场旧目录必须保留原位置。
- Name/Group/Profile及Program/Service/身份等NetSecurity字段有ETS映射。仅原生CIM属性枚举会丢键；本轮必须用真实内存CimInstance、系统NetSecurity类型数据及七filter复现，不以普通对象mock替代所有实际形状。

## 实施分工

- [x] Core作者：仅修CIM语义转换，保留全部非动态原生字段并合并全部可见ETS，nativeCimProperties记录原生语义；PS5.1/7及JSON往返一致，七filter原生变异影响摘要，动态Status除外。
- [x] Core作者：Action新增Inspect，保留Apply/Restore已测试边界；Inspect独立分支须在写state/journal或调用New/Remove前结束。不哈希七exe、不执行目标程序、模型或自检；只读固定旧证据及两Store的专属/七程序相关规则、七filter完整快照和类型信息。
- [x] Inspect拒绝未知输入/旧证据漂移，查询不全或字段转换失败不得标成功；缺失/重复/外部相关规则照实记录，不自动采用或清理。成功仅`INSPECTED_RULES_ONLY`/exit0，actualConnectivityTested/productExecuted/firewallChanged/globalProfilesChanged均false。
- [x] source/tool/output与原软件根、旧工具根双向物理重叠/reparse/8.3/SUBST均在任何写入前拒绝；仅新工具results可写，旧state/journal/报告/脚本和原软件全不改。
- [x] 包作者：新builder/tests，ZIP`WB08-现有禁网规则只读快照-20261112.zip`，5成员：01-只读快照.cmd、set-target-app-network.ps1、seven-programs.json、使用说明.txt、kit-manifest.json；只提供Inspect入口，不附Apply/Restore/Continue CMD。
- [x] ASCII CMD绝对系统PS5.1/NoProfile/进程Bypass/DisableDelayedExpansion/真实exit及pause；core UTF8BOM，pin原字节，ZIP逐成员CRC/大小/SHA及原源码一致。包运行测试用无害stub。
- [x] 根代理：回交原ZIP/提取原字节/初始交付身份/失败子集记录；修旧交付测试只绑定历史包内core，不再要求历史hash永久等于已修当前源码。
- [x] 独立审查：真实CIM＋ETS修复、Inspect零真实/模拟mutation调用、固定证据与路径边界、全查询/异常状态。原81项及新增有意义反例、包装/记录/导航检查、静态通过后更新日志并本地提交，不推送。

## 现场一次一组

保持软件关闭及UU在线，旧工具目录留原处；新包完整解压到另外新目录，管理员只运行01一次。结束后整个新Inspect工具文件夹压ZIP回交；错误时回完整窗口。即使INSPECTED_RULES_ONLY/exit0也不启动产品，不重跑旧01/02。无需再做全树/PATH/网络简表或旧业务验收。

## 后续准入

Continue不在本轮交付。原01可在下一轮采用，但必须先用现场PersistentStore/ActiveStore完整快照证明两边作用域及七filter没有限制或意外语义，逐字段验证等价表示；新状态先持久化“接续时观察基线”，明确不是补造原创建基线，再创建02–07。未来Restore必须对采用及新建全部候选语义预检后才精确Name删除。缺基线/外改/异常仍拒绝，不自动清理或重试。

全产品、独立环境、流量拒绝、G/full/WB09门禁不提升；原第六份及G/full预算0。25项既有脏路径/Junction保留。文档/工具维护不触发全产品模型回归或安装。
