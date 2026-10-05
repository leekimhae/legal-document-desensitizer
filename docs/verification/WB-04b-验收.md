# WB-04b 签署、受控恢复与审计读验收

状态：**实施中，十四动作已接通；重复锁修复后的当前完整包门禁已通过。独立窗口及矩阵正在按新源码刷新，完整回归尚未通过**。上一候选的窗口/收养与取消失败证据保留；WB-04a 既有关闭版本保留，WB-04 整体仍部分完成。不能把包门禁或定点通过称为 WB-04b 完成。

## 重复锁修复后的当前包门禁（2026-10-05）

候选 10489eb，完整 ZIP `75752f10b369dcf3ea6355ab089cf347672d421a627c7b309ea78cb89b251789`，实际包 runId `81f13237-8e78-4a28-9f9a-44ec41b575e7`。协调器 exit 0；first/publish/restart 三个独立应用 PID 16940/24168/12472 均 exit 0、signal null、无超时。三项校验 tokens/envelope/binding 全 true、issues 为空。Agent 对 recoveryContainer/recoveryStage/mappingContainer 三项私密打开均拒绝，每项公开材料正对照成功，三个 probe exit 0；harness exit 0、profile 删除、grant 撤销。原始阶段报告、日志、截图及 bootstrap 清单保留。

临时根 STBor5 已删除，Native journal 0、case lease 0，源码前后绑定及当前包产品文件绑定一致。本轮使用干净的新测量报告，不对产品改动采用历史 metadata waiver。截图只显示实际签署视图；恢复/审计结论由原始测量及重启报告验证。

本段仅确认当前包门禁通过。当前独立窗口、丢弃/收养/取消矩阵、旧旅程及最终 fresh/变异仍须完成；WB-04b 整体未收口，productionReady=false。

## 2026-10-05：取消矩阵重复锁修复（正式门禁未收口）

取消矩阵 `3c1a871d-9630-4fde-85f2-9b51a2f88c40`：两组独立首次发布取消/观察/丢弃后重启、第三案准备与发布基线，以及 `staging-created` 取消均 exit 0、无超时；`observe-0` 的 `release.recover` 连续四次 BUSY，父 exit 1，后续七个检查点、完整回归与变异没有启动。原报告、十二阶段日志和自有案件根保留；Native journal、案件 lease 均 0。收养矩阵 `ef82cb12-a6dd-425a-b463-e592d028860e` 上一候选通过，七项漂移拒绝、正向收养与最终状态核验完整，两个进程 exit 0，自有目录删除；它不能替代修复后源码的当前矩阵。

根因：丢弃控制器持有案件写锁，内部状态查询又经签署读取器申请同一案件锁。无当前版本时签署读取提前返回，所以前两组成功；已有发布基线时稳定 BUSY。现拆分原 Native 发布事实读取与对外签署状态视图，内部 adoption/discard 不重复申请签署读锁，对外 release.status 仍验证当前指针、清单摘要和安全报告绑定，清单漂移仍拒绝。新增三条组合测试保留真实 Native 案件锁，只替换昂贵 Sidecar inspector，红阶段准确复现 BUSY，修复后状态/丢弃/收养合计 30/30 通过；Node 类型与 lint exit 0（既有告警）。新测试加入完整回归分类，未认领红预检保留。

真实定点复验 `a2cd99c2-1ee3-42d3-b4c4-b04f59bafca3` 在原失败案件上运行当前 Main/Renderer/Native，不重做 OCR：PID 24676、exit 0、无超时，恢复 OK，指针及既有版本字节不变，源码测量前后一致，journal/lease 0。报告显式 `formalPass=false`，案件根继续保留，不改写失败矩阵或拼接成正式通过。只读审查未发现本次查询拆分新增的 P0/P1/P2。

产品源码已改变，前述窗口/包/收养证据保留为上一候选历史，禁止通过 QA metadata alignment 豁免产品变化。下一步按实际绑定变化刷新正式窗口/包/矩阵，冻结新候选，再运行真正 --fresh 完整回归、15 项变异及最终清理核验。17 项现役台报告不含本控制器绑定，构建后仍须核对它们的实际源/产物绑定再决定刷新范围。productionReady=false，不推送 GitHub。

2026-10-05 按暂停记录接续。当前窗口测量 runId `661ae75d-f5cf-4f40-8e92-410e540cb47e`：准备、实际控件操作、独立重启、反例四个 Main 子进程均 exit 0，39 个 Native 任务有完整退出、进程树回收、运行时 ACL 移除与 profile 删除记录。恢复的 warning/confirmed/secret-required/staged 属同一 job；审计校验沿用 tokens/envelope/binding，三项均 true。重复签署、损坏 manifest/审计日志、离页取消后返回及旧授权、切案拒绝均有完成阶段。原初始化只执行一次，24 个原案件文件和发布字节另存于 `input-preservation-661ae75d-f5cf-4f40-8e92-410e540cb47e/`，36 文件逐字节摘要一致。

窗口父报告原 exit 1 保留，原因是校验器把重复签署的预期拒绝 exit 2 分类为异常。新增红→绿测试仅允许已完成 duplicate-sign 阶段内一个具备 error 帧与完整清理的 exit 2；异常码、阶段外错误、缺清理、重复错误仍拒绝。未改产品/构建、未重播四段测量。独立 closing 修正报告 `sensitive-window-661ae75d-f5cf-4f40-8e92-410e540cb47e-closing-repair.json` 将原失败报告、原校验器字节、修正校验器/closing 入口和原测量分别绑定；其余原清单文件逐字节匹配当前源码/构建。closing PID 26204、exit 0，自有目录已清理、Native journal/案件 lease 均 0。原失败报告未被覆盖。对应完整性测试 6/6、当前窗口契约 1/1、AUD-0918 探针 5/5 均 exit 0。

## 窗口与包验收入口（进行中）

完整包 `ec52866f781e92de…`（30,443 文件，解压 3,846,871,827 字节，ZIP 2,386,200,955 字节）对应包 runId `35a1eaae-678f-405b-b2ef-fca57b45434d`。三个独立应用进程均 exit 0、无超时；首段实际 OCR 初始化一次，后续复用同案进行真实签署、密封、五项警示确认、恢复和审计读验。tokens/envelope/binding 均 true。重启后旧授权拒绝，签署/恢复摘要不变；实际 Agent 对 recoveryContainer/recoveryStage/mappingContainer 三次私密读取均拒绝，每次公开材料正对照成功，probe exit 0，grant 撤销、profile 删除、harness exit 0。

原包父报告 exit 1 保留：旧 UI 校验器漏掉真实签署页「读取当前版本」按钮，现严格验证该按钮的启用、标签、选择器、观察序号、Main 原始响应与当前版本，不接受额外桥调用。新相关测试 32/32 通过。仅改变 checker，三个原测量不重播；当前派生报告单列 measurementSourceHashes 与新校验源，原失败报告/原 checker/全部原日志/截图保持字节绑定。独立清理前 PID 1712、closing PID 21116 均 exit 0，91 项 bootstrap 原字节复验后清理自有临时目录，journal/lease 均 0。首次 closing 因误读 QA saved 字段失败，原日志留档，改用原协调器实际工作区路径后仅补 closing。当前 Native/包正式契约 3/3、lint 均 exit 0。

新增独立窗口协调器、原字节 bootstrap、六动作实际控件驱动和单独 closing 进程；便携包控件旅程以显式 WB04B_UI 扩展模式操作同一已发布案件，复用发布准备后接签署、真实 vault/恢复提示、审计读验、独立进程重启与旧授权拒绝。两条旅程均在加载产品模块前验证独立清单摘要与实际原字节，不以导入模块后的自报绑定代替预检。

前期证据协调器及旧包入口检查 36/36、renderer 隐私表面 3/3、相关类型/lint/构建已通过；接续时定点检查 50/50，随后校验器修正的最新 6/6 另存日志。微秒时间比较保留精度，仅允许尾零表示等值；缺阶段、乱序、非预期退出、重复 PID、源码漂移、原日志改动或未清理均拒绝。当前真实窗口与独立 closing 的通过范围及两次 QA 失败原因在上述接续记录中列明。WB-04a 原 A4c 完整回归与便携包报告已另存 historical；新正式回归不会覆盖唯一历史副本。

## 审计实施单元（2026-10-04）

audit.read 只读取固定内部日志，验证整份原始字节、闭集、案件、条目短摘要和敏感文本后返回有界尾部。既有十二个正文字段加 entryDigest 共十三键，保持原 pin；标识允许有界 ASCII 与既定屏蔽标记，不传自由正文、绝对路径或未经校验的原行，拒绝时不修复原文件。Main 独立比较引擎返回的尾部与实际条目，不能以空投影隐藏已有记录。追加方仍是引擎。

audit.verify 沿用用户批准的 verify_mapping 三项 tokens/envelope/binding：Main 锁内绑定当前密文容器、盐记录与可选实体/文档的安全投影，先验事实再提示，取密后和计算后重验原始摘要。真实口令经 Native 提示与 fd-3，不经过 renderer，不申请恢复凭据；回执仅有三项结论和具名问题码，未提供实体时 tokens 保留 null。切案/取消等待已有有界 Native 作业实际退出及权限清理，不以额外三十秒计时误判实测三十余秒的清理。

原审计 42/42、原映射校验 45/45、新 reader/worker 11/11，以及 IPC/分派/界面/导航/秘密帧 48/48 均 exit 0。真实 Native 主链初验见 audit-main-native-current.log；随后独立空投影及自由正文反例检出两处不足，修正并定点复验。秘密发送器的 256 字节反例实际检出单字节长度截断，现按 pin 的 SEN1 与四字节长度编码，并在写入完成后清零发送副本；1/255/256/4096 字节单测通过，真实提示的长合成口令复验单独保存。双侧类型、lint（既有告警）及 15 schema 检查通过。此处仍为开发阶段组合证据，正式冻结版本的窗口/包/完整回归待任务 4。

长口令复验 [实际阶段日志](../../artifacts/WB-04b/audit-main-native-long-secret.log) 1/1 exit 0：实际 Native PID 25024、12720；两次准备约 35 秒、计算约 0.1 秒、清理约 34–35 秒，总计约 140 秒。267 字节合成口令经真实提示/fd-3 验证成功，原审计字节不变，自有 Native 恢复根清空，未生成恢复产物或凭据。

T5 无案件外见证的整案删除或旧备份回滚仍不可检出；条目摘要不宣称为日志哈希链或身份认证。

## 恢复实施单元（2026-10-04）

warning、confirm、run 复用一个限权引擎活会话。Main 检查当前密文映射与盐记录绑定，凭证在 Native 提示/派生秘密之前消费；暂存容器摘要经过 Main 原生读盘验证并记入 pending 后，引擎才原子替换固定内部产物，Main 只写提交台账。十键容器在 Python/TypeScript 两侧校验，旧裸文件、半容器、私密回执和重算摘要后的错输入绑定均拒绝。wired set 为 12/14；界面逐项确认五事实，恢复映射与发布候选处置分开，写动作不自动重试。

真实 Native 主链与稳定重放 [1/1](../../artifacts/WB-04b/recovery-live-native-retest.log) exit 0；实际 PID 18044，准备约 40 秒、业务阶段约 0.3 秒、清理约 39 秒。错误口令、消费后取消真实提示、映射漂移 [3/3](../../artifacts/WB-04b/recovery-live-native-negatives.log) exit 0，漂移支未请求口令，均无业务/暂存/租约残留。实际 SecretPrompt 与 fd-3 [8/8](../../artifacts/WB-04b/recovery-secret-prompt-current.log) exit 0，包括预取消及活提示终止。

独立 Main 进程 [2/2](../../artifacts/WB-04b/recovery-process-restart-native.log) exit 0：提交完成而调用者未获回执时原 Main 预期退出 23，新 Main 仅返回持久元数据，不新建引擎；真实工作 PID 在暂存写入后被测试终止，固定暂存/Native 租约被回收，旧凭证不能变为新授权。重启与容器对账复用既有 V1-V4，完整容器还须与已提交行的原始字节和输入绑定匹配；Main 不修复半文件。

现有 AppContainer 权限台加入三条真实拒绝（恢复容器、恢复暂存、映射容器），每条都有可读发布文档阳性对照；[T02.3 复验](../../artifacts/WB-04b/recovery-agent-native-denials-retest.log) exit 0，历史报告另存 WB-04b/historical。窄恢复租约仅允许固定暂存、审计与已有目标；两独立目录身份及文件身份用于改名后的撤权/重启回收，不授予原文与映射读权限。14 条 Python worker/container、6 条容器对账/Native 授权、22 条顶层分派/活会话、23 条 IPC、界面/导航、typecheck/lint/schema 已定点通过。此处测试是开发阶段组合证据，尚不是统一冻结版本的窗口或便携包验收。

## 签署实施单元（2026-10-04）

用户已批准当前窗口串行实施，audit.verify 沿用映射 tokens/envelope/binding。签署使用引擎纯快照判定、Main 原生具名读取和固定产物 CAS，在同案临界区借用既有幂等台账；追加后回执前中断可由完整段对账，半行不修复。release.status 的签署摘要来自实际当前清单；界面发送版本、两个摘要、复核人标识和 token，显示具名结果，不发送报告/正文/目录。

当前源码的 Main→真实 AppContainer→引擎→实际签署追加及重放定点测试 4/4 exit 0；阶段日志见 [实际链路记录](../../artifacts/WB-04b/sign-main-native-current.log)。宿主 preparing→prepared 32.991 秒，started→exited 0.121 秒，exited→cleaned 32.183 秒；自有恢复根清空。此测试的复核快照接口使用受控 fixture，真实案件准备、独立窗口/包控件、切案/取消全矩阵仍留给正式门槛，不混称已经通过。

另有真实 Native CAS 冲突/固定路径 2 项、追加中断/半行/后续段与篡改对账 3 项、Main 原生事实/报告和材料漂移 3 项、签署响应/取消/绑定 5 项、原状态控制器 16 项、发布 IPC 契约 23 项通过。32 位 recordDigest 与 64 位清单/报告 SHA-256 分开校验。新快照专门支持发布器既定“案件材料索引.md”，仍拒绝其他未允许的中文路径；旧 record/seal 的 AUD 校验保留。所有新增测试已登记正式回归。

独立进程故障注入 [日志](../../artifacts/WB-04b/sign-process-restart.log)：PID 2944 在实际追加后以预期码 23 退出，PID 16004 的重试 exit 0，只有一条实际签署行；测试父进程 exit 0。原始 AUD-0918 五探针 5/5；原签署 72/72、新快照 9/9、worker 4/4 均实际通过。此处不把预期故障子退出 23 写成 0，也不把定点结果当成正式窗口验收。

## 已提交的开工基线（历史时点）

- 确认实际起点 `35d4d820b615da97ac613696be77c6c86058d432`，已提交文件无改动；历史未跟踪证据/现场保留，不删除、不 push。
- 对照 [已批准设计](../WB-04-发布签署恢复与Agent读取设计与验收矩阵.md) §3.2、§3.4–3.6、§6–7，确认六个动作尚被契约拒绝，签署 UI 仍为占位。
- 现有 Python 引擎定点基线签署 72/72、恢复 65/65、审计 42/42，三个进程均实际 exit 0；见 [基线记录](../../artifacts/WB-04b/baseline-20261004.json)。未跑原生窗口、包、模型重建或完整回归。
- [分关实施计划](../superpowers/plans/2026-10-04-wb04b.md) 的执行顺序为：签署纵向链路 → 一次性容器恢复 → 审计读/校验 → 独立窗口/实际包/正式收口。基线提交时待审阅，现已获用户批准，不重复基础设计选型或新增日志哈希链。
- 现有发布 IPC 契约 23/23、开工记录契约 4/4、导航 3/3 均实际 exit 0；导航保持原字节上限，205 项产品输入原字节不变。这些验证不代替 WB-04b 正式验收。

## 保留的硬边界

复核人不是身份认证或密码学签名；签署判定与 Main CAS 追加须位于同一临界区，WB-05 的残余竞态不在此声明消除。恢复明文不经 renderer，不进发布区/日志；凭据在秘密产生前消费，失败不可复用；仅 Main 指定内部目录。恢复容器闭集与旧裸格式具名拒绝沿用批准设计，旧现场不迁移。

## 实施后的完成门槛

六动作 UI→IPC→真实引擎→文件系统链路、重复/漂移/错案/切案/取消/中断/重启反例、AUD-0918 探针、既有受影响生产器板、实际便携控件旅程、真正完整回归及变异、源码/包/原始退出/日志/清理绑定全部通过。实施中逐关记录 passed/failed/not-run；有当前源码冻结和正式父退出之前保持未完成。

## 完整回归前候选（2026-10-05）

首个真正 `--fresh` 候选发现 9 个失败、已测 2212 项通过，258 个分类文件测量完成、94 个未启动。协调器在 `release-adoption-controller` 7/7 正常退出的文件边界收束，实际父 exit 1；完整报告为 partial，原报告另存 `historical/full-regression-failed-candidate-1.json`。没有中断 Native 子进程；该轮不能算完整回归通过，也不携带成下一轮的完整结论。

旧 IPC 八动作断言改为当前闭集十四动作；旧包 IPC 消费当前实际包控件旅程的超集证据并检查独立 closing；任务书/README 恢复可识别的 T08.4 状态锚点。三处对应定点 21/21、exit 0。发行 ZIP 字节未变，T09.5 按实际 ZIP 更新发行资料与 pin 后 66/66、实际变异 5/5、正式契约 14/14 均 exit 0。原发行资料/报告保存在 historical。

发行 pin 是窗口宽清单中的 QA 元数据；565 个测量输入中其余产品/构建字节未变（此前 checker 修正另有原字节归档）。增加严格的元数据独立 closing：原四段窗口报告完全不变，旧 pin/旧 checker 原字节归档与实际当前 ZIP、T09.5 66 项报告、当前完整包报告及所有产品/构建字节交叉核验。新 closing PID 8200、exit 0、无超时；其原始输出摘要 `495efd1ecbf9c9a05f96d746713ca1e0e0852d5fea49f139aebf53b1874272b1`。元数据结构/篡改反例及当前窗口/包契约合计 11/11。仅 QA pin 变化由此独立对齐，不豁免产品源码漂移，不重播原 OCR/窗口测量。

三项旧原生门禁的 commit-store 来源已变化，须实测。缓存案件预检返回 INTERNAL_ERROR，退出 0 仅是观察完成，不能作为可复用输入；失败、72 个原始合成案件文件均保留。丢弃窗口首测另检出旧四字段空状态断言遗漏当前 `signing: null`；保留 WB-04a 入口，新 WB-04b 入口严格检查五字段。复测 runId `c17af0d3-1852-465a-8845-df90750547e9` 的 setup/pending/discard/restart 四进程均 exit 0、无超时；中断停点 exit 70 为预期 fixture，不写成正常退出。指针及版本保留，自有目录/临时 bundle 均已删除、journal 0。连同前述修正，当前定点契约 36/36、exit 0；新增 QA lint 与 Node 类型检查均 exit 0。

两处失败预检自有目录已保存 128 个原字节文件和目录结构至 `historical/owned-failed-preflights/`，逐字节复核、无进程、journal/lease 均 0 后清理；只作为失败与清理证据，不产生通过声明。三个历史案件根未修改。剩余收养/取消矩阵采用原入口为各独立案件准备一次，串行复测，再冻结新候选进行新的真正完整回归和变异。

新增 closing 只读审查检出一项 P2：引用包报告时未在 closing 自身调用完整敏感旅程判定。现直接复验包敏感控件、独立 PID、清理、真实源字节、原始三段 transcript，并强制存在原 checker 修正与独立 closing 原日志；其 QA 依赖也纳入加载前七项原字节预检。缺清理、重复 PID、缺 sensitive、closing 原输出摘要错、包源摘要错和删除整个 checkerRepair 六个反例均拒绝，最后一项实际红→绿。原 PID 8200 的报告/日志/三份源码原字节另存 `historical/metadata-closing-before-peer-guard/`，中间 PID 19924 的报告/日志/七份源码原字节另存 `historical/metadata-closing-pid-19924/`；仅重跑独立 closing，最新 PID 25968、exit 0、无超时，原产品/窗口/包测量不重播。当前组合契约 38/38、lint exit 0。

九项必须重跑核心板与 AUD-0918 五探针已通过；受影响现役队列 17/17，协调器实际 exit 0，末项时间 2026-10-05T02:17:54.196Z。每项都有原始日志、退出和当前产物重写记录。队列结束后 566 份冻结源码/构建原字节无漂移。T04.4 历史同输入阶段曾耗时约 18.4 分钟，本轮在 820 秒且同一子进程持续推进时仅延长一次协调器 watchdog；最终路由约 1062 秒正常 exit 0。阶段内 Native 预算未变，未重启 OCR，其他项预算未变；一次失败的诊断尝试及成功记录均保留于 routing-budget-amendment 文件。

独立旧 T09.4 实际包旅程 22/22、父 exit 0；三个应用进程均 exit 0，仍保留 ipcConnected=false 的旧链路范围，不替代 WB-04b 实际控件证据。旧报告及三个原始 session 已另存 historical。当前同步任务书/README 与已验证的 IPC/界面前置状态，收口通过声明须由当轮 --fresh 完整回归、变异及清理证据共同判定。
