# 正式G03只读准入事实独立说明

独立执行代理：gate_audit。结论仅为 READONLY_ADMISSION_FACTS_PASS_NOT_EXECUTION；没有init、claim、Native、编译器执行、模型、G、Electron、安装或新production build。Root独占真实预算。

准入事实：admission-facts.json，857459B，SHA256 c61f60bd692a064c30a4a82b838474f99fceb39d39e84c8016a000c2b3e4ab83。实际核验完成时间 2026-10-31T06:09:26.569Z。

## 来源和实物

- 业务源 E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件，HEAD 7b59e84c4de3c500e41376752c944cc3a1739638；contracts/desktop/python-core/tests/tools/templates/agent/package.json/pnpm-lock.yaml 的Git树和干净状态都登记；无未登记业务源。
- 原generation config 4541B / SHA256 a75db16a28d75923583f7ce5e32f66989bf8f43e6d14dd027c2f9306d1c2e0f1；原logical generation-01保持不变。generation、原G scratch、新qualification once/execution/TEMP/owner/result均不存在。旧UI现场不删除。
- 当前33项out逐项重新核原始SHA、大小、plain/single-link及精确集合；记录是复用已恢复构建，未声称重新production build。
- 五runtime共30144文件/6120074386B，全部当前目标dev/ino/mtimeNs/ctimeNs/bytes/nlink逐项匹配原fully-raw验证manifest；五根精确文件/目录集合、单链接、目录statIdentity均核。exactRoots逐项保存当前目录身份、expectedDirectories及原manifest snapshot pin。没有重复hash6GB载荷。
- runtime manifest 21553020B / SHA256 88df8ace64ff10ba3b35aade281fc1ca85068bfdec94091cb745b5a5e9517056；原epoch和目录证据也由checker读回闭合。mineru-artifacts只允许已封99成员的models/wheels两非空目录，额外空目录拒绝。
- zod828份当前原始SHA及精确集合通过，source node_modules仅plain zod。
- Node v24.19.0 / 3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237；Git git version 2.53.0.windows.3 / c53279919fdea03474bb23b465b3a82287157491f1bd69a5eb82dd9831582333。CSC仅读取系统文件/版本元数据和SHA，不执行；其system-managed nlink=2例外仅限确切系统路径、2569832B和SHA 46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00。其它源/runtime/zod无hardlink例外。

## 原G三种绑定域

直接调用原Source7b createContentionGeneration({runId:00000000-0000-4000-8000-000000000003}).currentBindings()，仅constructor/currentBindings冷读；没有assertWritable、writeMember、private-temp bind或capture。完整原返回字典存contention.originalCurrentBindings：

- sources=126：原reader的LF归一化摘要；sourceClosure另存每份原始SHA。
- binaries=5：原reader的原始SHA；明确domain=binaries，normalizedSha256=null，不把二进制伪装UTF8文本。
- raw=77：原integrity/code/runtime-lock/corpus/fixture raw闭包。本次raw域文件总大小7304860B；调用前全部stat限定每件<20MiB、合计<64MiB，集合与原reader返回精确相符，不是全runtime载荷hash。

131是126 sources加5 binary-domain绑定项。当前文件均实际读回，未借用旧receipt代替。3原fixture、PDF生成器、v4原profile及235/259 UTF16路径投影通过；没有生成PDF或初始化模型。

## 保全和机器边界

- authorization formalG=1/UI=0；old UI marker 412B / ae8075fd14e4917443a50b0ade9830d4408fe684c217b0fcab0c8c51e11c54d4、config快照5314B / 82cfca8e6638714f3a3bdf0a7a3139b2a0ebb1dbcbccb1bbf954a0a6d4b441dc、失败ZIP90854B / a6cd0213f885d0e85022b652de1bff2312797378bba56a47fa13973e79c33ea4均读回原SHA。另独立核当前C01安装配置仍为82cf…41dc。
- 机器只登记LEE/win32/x64及4类必要Native名称/PID。默认受限CIM查询拒访问，提权只读查询于2026-10-31T06:00:28.0035319Z成功，列表为空；不展开环境。此为时点证据，薄外层须在claim前再次查询。
- export async verifyCurrentAdmissionFacts(facts) 只读，成功返回ok:true/status CURRENT_READONLY_ADMISSION_FACTS_VERIFIED。它复查source/config/tools/build/runtime stat+exact/zod/raw+LF闭包/old pins/freshness，不查CIM、不写文件。只能claim前用；init后freshness预期改变，不得用该函数判断运行后状态。模块自身必须由Root的spec rawpin。

## 验证与保留的准备失败

- 初始缺实现红测18项：13通过/5失败；对应admission-01-red.log。
- manifest身份键序反例先19项18通过/1失败，结构值比较修正后19/19；保留admission-03-manifest-order-red.log和admission-04-green.log。
- 首次实际collector终端（session26195）退出1/SOURCE_CLOSURE_COUNT，facts未写；是本代理误将131当文本源码数量，实际原reader为126+5。原终端保留在聊天工具记录，本说明是事实转录，不冒充原stderr字节日志。未init、未消耗正式G预算。
- admission-05-domain-red-attempt.log实际20/20，为一次未形成红测的尝试，不记作观察到的失败。随后真正原域比对红测21项20通过/1失败（admission-06-owning-domains-red.log），实现后21/21（admission-07-owning-domains-green.log），无skip/cancel；语法检查0。
- 实际collector修正后仅在8类checker全过才wx写admission-facts.json；没有覆盖早期失败或SourceRoot。

所有门禁保持false：GPassed/full/WB08/WB09。此记录不是正式G通过、不是完整回归，也不证明目标机或干净机。
