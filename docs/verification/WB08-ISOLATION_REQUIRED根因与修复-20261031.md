# WB08-ISOLATION-ROOT-01：根因与修复候选

状态：准备超时后的安全收束修复、定向测试、独审与静态集成核验已完成。真实G/UI批次0、完整回归0，原G03仍失败，WB08/WB09不提升。目标机等开机后复验。

## 已证实的原因与边界

本次G03原件显示ordinary prepare发出后约60秒超时，原Native Main同步执行Prepare，校验/授权阶段完成前读不到后续host.terminate。监督器再等15秒便强杀，ordinary close(null)，prepared/cleaned缺失，写前journal残留，所以报ISOLATION_REQUIRED。

对同一封存二进制的只读VerifyRuntime组件诊断，没有Main/Prepare/ACL/profile/job/model，原211791262B的4246运行文件及绑定源校验耗时114644.1212ms，CPU3484.375ms；这足以独立超过60秒。后续同原版1695.5775ms，插桩私有副本1459.0761ms，反映缓存/环境状态影响，不能当成代码性能提升，也不能指认Defender、磁盘、mutex或4KB读取为已证实唯一原因。默认权限探针的HOST_PATH_OPEN单独保留，不混成产品根因。

明确的修复目标是超时后安全收束：作业仍在原60秒准备期限失败，迟到作业不能启动；已存在的cleanupTimeout预算从原准备绝对截止起共用，用于等原生准备返回、撤权和native cleanup，不允许迟到prepared/cleanup续期。清理成功且close0后也只返回TIMEOUT；预算耗尽、撤权失败或缺少cleaned/close0仍保留ISOLATION_REQUIRED。运行期15秒强制终止逻辑保持原样。

详见[设计](../superpowers/specs/2026-10-31-wb08-isolation-required.md)与[执行计划](../superpowers/plans/2026-10-31-wb08-isolation-required.md)。

## 保全范围

业务修复仅在独立W2、baseline cf1a1d93上实施。旧S仍固定7b59e84c，C01和G03的所有原件/标记与G03 `.t04.2-contention-FbjKjS` 保留；原主目录25项dirty/删除不动。新候选与新记录独立存储，不覆盖旧33项产物或旧收据，不推送GitHub。

[原G03失败](WB08-原规格G03资格-20261031.md)继续FAIL_ORIGINAL_G_NOT_ACCEPTED，原G同任务>30且<120秒、时序重叠、双权限以及四格式、来源、父子终态与清理条件全部保持。组件和纯测试通过不等于G通过。新增真实G需后续授权；完整回归和冻结依赖仍不满足。
## 构建依赖接缝（独立记录）

静态build01在加载electron-vite时缺picocolors，未进入产物编译；原失败及preflight/source/tools快照完整保留。源码修复提交W2 dfe9f486，主最小同步dd53bda1；W2 81/81、主77/77纯测，双方Node/Web类型与15项schema检查exit0。全项目静态检查0错误，保留W2 73/主70项既有告警，修改的两文件0告警。

新候选重建时另行查到14个必要构建包payload空/缺、11个依赖链接缺；两个本地缓存的765文件8145858B逐件SHA512/大小匹配锁关联。固定v2恢复工具经27/27测试及独审后已完成离线恢复：仅新增765文件、73目录和11链接；原56链接、update-browserslist-db8的8个发布文件及3个本地安装生成shim逐件保留。锁文件未变，没有安装、联网、运行安装脚本或升级。v1 peer路径推导有误，独立保存，未用于写入；原单包通用原型未执行且已禁写。恢复收据SHA256：`f90d91d9d7eeddd80b5e44ae91ddca2a9ed9047629da2ffce86c20971f1c65a0`。

静态build02在编译SecretPrompt后被配置守卫拒绝：Vite将禁用配置重载的resolved.configFile规范化为undefined，原守卫误要求false。失败记录和局部产物独立保留。工具03仅更换新输出目录并修正该检查：同时要求原inline configFile=false、resolved configFile=undefined和配置依赖为空；32/32测试含真实Vite最小配置解析，独审通过。所有工具/原配置/Native构建与输出限制保留，没有覆盖build01/02。

## 最终静态集成与封存

build03实际exit0，33件构建产物逐件绑定W2提交`dfe9f486feb7b93861dbcb953db14a9431309856`。1363件源码、32件工具构建前后相同；314件模块成员已核，main解析和输出各169件，包含修复后的supervisor。原配置SHA256仍为`194ccb6daa239a473b205f1a20304dc73abcebcb75a29a9f7fd91ea3e704b49c`；四个原生助手及两份完整性清单只编译，未启动。构建收据SHA256：`30ff5247ff38b4c11360682d1302c80216ecbf992de8c1e74ccf8d1b5ac87802`。

主目录仅同步同字节supervisor和新增测试，提交`dd53bda1`；主分支与W2另外161件历史业务差异保留。因此此处构建绑定W2修复分支，不宣称主分支整个版本与W2相同。修复代码、守卫工具、实际构建绑定及原件保全均经独立复核通过。

[静态核验封存包](../../artifacts/WB-08/isolation-required-fix-20261031/WB08-ISOLATION-静态核验包-20261031.zip)共53成员，1523163B，SHA256：`412bec4342f824ff07a4b0b335c4d3ebc93e2ecf930b1ffb49975faf2b64ed67`。52件源码/工具/产物/绑定证据加manifest，ZIP逐成员回读与原字节一致。它不含完整运行时，不是独立可运行发布包。证据目录：`artifacts/WB-08/isolation-required-fix-20261031/`。

记录限度：build03保存10份JSON（9份记录加receipt），有config-binding及成功执行的配置解析断言；没有独立保存的三份resolved.json原件，不补造该类证据。未重新散列约6GB运行时；本轮未证明冷读速度改善，也没有解决唯一底层环境慢因的证据。

两次失败原件、失败标记、原G评估器、原源场景及残留均保持。严格G仍要求同一普通任务两段`>30秒且<120秒`、时序重叠、双权限及其余原规格条件。后续必须另获真实G执行授权并正式通过，才可启动同版本完整回归；DESKTOP-86A9ATK开机后复验、干净机证据与WB08/WB09冻结均待办。
