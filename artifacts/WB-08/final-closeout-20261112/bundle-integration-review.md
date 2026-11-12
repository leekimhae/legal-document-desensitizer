# 完整候选包集成独立审查

审查日期：2026-11-12。对象为完整测试包集成、固定新路径网络工具、独立授权探针、合成结果收集器与ZIP核验器。初审以只读方式定位缺口；随后经主任务授权，本审查方只修改打包器及相关测试以关闭两个集成P2。经补强后定点复核，**本审查范围没有未关闭P0/P1/P2，可进入最终压缩和独立归档字节核验。** 未运行产品、真实防火墙、模型、OCR或正式G/full；不将此结论写成目标机业务、离线、干净环境或正式验收通过。

## 初审发现与闭环

**两项集成P2已修复并经小夹具及真实元数据验证关闭。** `validatePreparedSoftware` 绑定数量/合计、实际便携清单rawSHA、清单条目及自身的完整集合；`validateBundleMaterials` 核角色与实际bytes/SHA；`validateBundleNetwork` 核六成员闭合、受审kit-manifest固定rawSHA、每个成员bytes/SHA、固定新路径plan及其七exe与软件records。恢复写包入口在创建任何归档前调用三项校验。以下保留原发现与复现证据，便于回溯。

1. **P2：恢复写包入口没有把软件记录与准备回执绑定。** `tools/wb08/build-final-retest-bundle.mjs:169-173` 直接信任传入的 `software`，没有核对准备回执的文件数、总字节、软件清单摘要及清单条目集合。小夹具传入空软件列表、同时声称30,448文件/3,848,758,518B，也能走到完整ZIP中央目录写成；独立reader实读软件条目0，而版本身份仍写30,448。实际当前准备树没有发现这种差异，但恢复入口应在写包前拒绝该输入。

2. **P2：素材和网络工具的预期pin未在集成入口核对。** `build-final-retest-bundle.mjs:174-187` 对素材重新测量，却把旧 `materials.entries` 原样写进身份文件；网络目录内容也直接递归打包。小夹具的素材清单宣称 `EXPECTED` 而源为 `ACTUAL_DRIFT`，ZIP保留后者而身份保留前者的SHA；网络仅一个未钉定的 `99-unexpected.cmd` 仍被纳入。应比较素材清单的路径/role/bytes/SHA，并验证网络 `kit-manifest.json` 的闭合成员、摘要及固定新路径plan，然后才生成ZIP。

小夹具保留于 `.task-work/wb08-bundle-review-aaosrr/review-result.json`。其 `.partial` 有完整可读EOCD。受限token在最后 `renameSync` 返回EPERM，未写成功回执，因此不将该次结果描述为最终文件发布成功，也没有据此断言已有最终ZIP会被覆盖。前两次临时目录夹具的最终重命名同样受限，保留失败事实。

修复验证：四项新测试先失败4/4（`bundle-validation-red.log`），再通过4/4（`bundle-validation-green.log`）。连原三个不需junction的测试共7/7通过（`bundle-validation-regression-green.log`），两个修改文件oxlint通过。完整8项在本受限token下仍仅投影junction创建遭EPERM，日志 `bundle-validation-regression.log` 保留，普通token全项验证由主任务补充。`bundle-validation-real-metadata.json` 记录30,448条软件记录、3,848,758,518B、七素材、六网络成员及七exe绑定实际通过，仅读取清单和小文件。

3. **使用说明缺口已关闭：** 初审清单引用的“包内收集工具/入口”原先不存在。当前打包器已要求授权负例、收集结果两个helper kit同时提供，按闭合pins核成员、bytes/SHA后纳入外层包，身份与回执记录helperFiles，并在外层README给出各自实际CMD入口。收集器和探针均已实际生成，不再依赖虚指入口。

后续新增的 `validateAuxiliaryKit` 已定点复核：拒绝空pins、路径逃逸、重复pin、缺少/额外成员、字节或SHA漂移；必须同时提供 `授权负例` 与 `收集结果`。独立运行其闭合pins回归1/1通过（`helper-pins-integration-review-tests.log`）。最终stream writer仍重核每个小工具源的实际字节与SHA，`bundle-entry-manifest.json` 提供独立.NET核验的完整预期账本，不能用事后重新测量替换冻结pin。

## 当前实际准备树核对

- `bundle-integration-metadata-review.json` 记录独立元数据核对：软件30,448文件/3,848,758,518B；`便携清单.json` 列出30,447条且明确不描述自身；全条目bytes/SHA与 `prepared-software-records.json` 一致，合计与回执一致。
- 软件清单SHA为 `893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4`；七件素材当时的实际字节数/SHA均符合素材清单，全部软件ZIP目标名通过固定T桌面的Windows路径检查。
- 包内Electron、普通Python、zod、launcher、主进程、preload及两个启动CMD均有记录。preload实际文件是 `out/preload/index.js`。一次临时检查误把它写成 `index.mjs` 而失败，已按实际文件名核对，未把该夹具错误视为产品缺陷。
- 源投影在软件目录外，以junction提供原builder所需 `out`、`references`、应用依赖，以及复制的源版本/launcher输入；不会把仅打包用的Electron版本文件或源码依赖整棵加入软件树（88-105行）。
- 基线先移动再改界面（126-155行），没有通用事务回滚；失败会留下已移动候选、原renderer/元数据备份和源投影，不能把同一路径当成全新输入盲重跑。本轮首次失败/人工有界恢复由主任务另有记录，本审查未重复恢复或触碰模型。
- 轻量测试的三个无junction项已实际运行3/3通过。投影项在本权限层不再重复已知junction限制；主任务已有普通token下四项通过记录。源候选worktree的Git读取在本受限token返回Permission denied，源commit差异依主任务证据，不伪装为本审查重新验证。
- 继承README有历史文案：原builder第184行写“每次启动前核对”，但launcher仅 `--self-check` 分支运行 `verifyPayload`（313-321行），普通启动只核两个入口存在后spawn（323-338行）；第185行仍引用T09.3旧验收。应以本候选独立自检回执和外层未验收声明为准，不能据旧模板推定每次普通启动会整包核验或本版已获目标机验收。

## 固定新路径网络变体

并行独审确认：没有P0/P1/P2。实际files目录六成员与当前builder在新临时目录生成的成员逐字节相同。派生PS为35,318B，SHA `3001dad741a5b13427ad7eff5c7f6b111e024a47f2b3857fed9dd8d1b18a800f`；源SHA `59a5da5e76d15f1adb2601fd53e314e5f5fdb189b7a0c21b328eef8d5d597529`。

`core-derivation.json` 仅列 `Get-WB08NetworkSetupPlan`、`Get-WB08NetworkSetupLegacyEvidence` 两函数。逆替换后与源Buffer全字节一致（含BOM），因此默认Inspect、Apply/Restore、journal、hardlink及其余状态机字节未变。七exe pin与原R2七项一致，新软件根为 `C:\Users\T\Desktop\WB08终测-20261112\软件\法律文书脱敏助手-便携版`，机器为 `DESKTOP-86A9ATK`，命名空间为 `WB08-FINAL-20261112-A1`；plan为1,582B、SHA `f03f0adeedb76100b611a79e1f2a968953ed960a74dd4f538c669c246339ebb1`。

先审fullmock隔离边界（dot-source不执行main、禁自动模块载入、New/Remove为内存mock、真实Get/Set防火墙禁用），再跑Windows PowerShell及pwsh全部14/14通过。日志：`network-kit-integration-review-tests.log`。README明确两次规则操作需管理员、产品用普通T运行、失败不得重复Apply、只恢复本组未外改规则、不动UU/全局/系统时间，且规则读回不等于真实流量拒绝。

## 范围限制

独立ZIP核验器 `verify-final-retest-archive.ps1` 采用.NET逐成员解压流SHA-256、闭合预期集合和归档本体SHA；不提取文件、不运行内容。小夹具对正确归档、额外/缺少pin及错误SHA的四种变体实际通过预期判据，测试1/1通过（`archive-verifier-integration-review-tests.log`）。此处没有重读完整4GB候选，最终完整归档核验待主任务。

授权探针初审另发现两点，作者定点修复后已复审关闭：原“零正文”仅白名单error字段名却不校message内容，现在要求顶层恰四键、error恰code/message两键，且三种拒绝与 `desktop/shared/release-contract.ts:67-70` 固定文案逐字匹配，message携正文、blockers或operationId均不能PASS；A3准备正读失败会撤销取得的grant，导航/切案/TTL污染的BLOCKED会清pending并尝试回收，记录回收结果，不阻止开始新准备。测试反例保留原缺口，修复后作者全项9/9，本审查独立运行八个纯mock项8/8通过（`access-probe/probe-integration-review-tests.log`）。

末次结果落盘时序也已补：Main实际save成功后才以本轮tests数量调用markSaved，renderer仅在按钮不运行且数量等于当前tests数量时显示“本次结果已写入reports，可正常退出”，避免把显示PASS误认为磁盘已记录。报告仍只输出字段白名单、版本/材料摘要和grant摘要，不输出正文、口令或活grant；其生产Main/preload/sender保持原实现，安装根也依导入模块import.meta定位实际软件目录。

以新临时目录从当前源码独立重建的五成员，与实际 `access-probe/files` 的指定五件逐字节相同，`probe-integration-review.json` 记录成员bytes/SHA。主包装SHA `9119afcc0c8443d6691cb9237ee04cd1a534ae9b9445e1baf62489b709454287`，客户端SHA `2cc57358fcaa3fc71ae5364258e6a73540f12e2105415014a89a6f19bb68096d`。旧smoke生成的reports不属于这五成员，最终包只能选入冻结清单。已有无案smoke的附加判据为false，按原始false保留；本审查未运行新产品窗口或实际案件，不记其业务负例通过。

结果收集器最终定点审查未发现额外P0/P1/P2。普通T/非管理员限定、精确两个caseLabel及固定发布根、指针与清单SHA绑定、重解析祖先拒绝、物理源/输出不重叠、源只读且持有ShareRead句柄、锁/变化/输出碰撞拒绝、失败保留partial和报告的边界一致；不会删除、移动或修复源。真正全局缓存 `.sidecar-runtime`、`.mineru-runtime`、`.mineru-diagnostics` 被排除，creation残留拒绝。外层结果表和截图明确由用户手工回交，不递归采集整包软件。大小/数量上限、缺失项以及未测进程清理/全局清理均如实登记。主任务已有双PS的32/32合成fixture结果，本审查依要求未重复全套。

在新临时目录从当前源码独立重建四成员后，实际 `result-collector/files` 的闭合成员和字节逐一相同，并通过最终helper pin校验（`result-collector/collector-integration-review.json`）。PS为24,743B、SHA `d0dab57e1ff210ffb3b638611782ba860f7348564e4ae3a4de5c018ba04872e0`；kit清单SHA `1c791a88e1c219da1970abf98c92981b192ddb2e2a590f85c74ade7909ce8183`。未读取T实际workspace，未运行收集器或产品。

当前核对不替代最终冻结ZIP的中央目录/条目实读、软件真实自检、T本机新目录从头业务复测、真实网络流量负例、授权撤销/自然到期/换版三个后端旧grant负例、干净独立环境或正式G/full。现有T无开发依赖可作为独立候选环境核对，不要求重装OS；是否满足对应验收仍据现场证据登记。所有正式验收、分发、生产及WB09门禁保持原状态。
