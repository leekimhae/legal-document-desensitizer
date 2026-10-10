# WB-06 候选源码全量验证

状态：进行中（2026-10-09）。本机 Windows 合成材料；productionReady=false、powerLossTested=false。WB-07 未开展。

用户于 2026-10-09 要求暂停，等待明天明确接续。暂停时原生宿主和本轮所属 Node/Electron 进程均为 0；未启动新源码的完整 fresh 或 pnpm test。新候选包构建 exit 0，但实际首次启动验收因 `ISOLATION_REQUIRED` exit 1，原始失败回执、临时根、缓存及恢复记录保留，未回填清理通过。目录长度尚不能确认为原因；最后一个原始宿主探针误用了小端帧，属于无效诊断，不作为产品证据，暂停后未重试。接续路径、来源和剩余门禁见 [暂停检查点](../../artifacts/WB-06/pause-20261009.md)。closed=false。

范围与判据以 [WB-06 任务段落](../WorkBuddy交付收口任务书.md#wb-06完成候选源码的全量验证) 及产品任务书 T09.1/T09.2 为准。用户已确认串行产品测试入口、迁移截图夹具有限重试，以及案件引擎有界准备期限与一次性授权有效期配套设计。旧候选 `b10e6ef` 的全量读数保留为历史；新的产品修复正在验证，不能继承旧源码通过结论。

## 前置与预检

预检基线 `eeefd170f39c7cb26f89dddf2b7426552df954a8`。WB-05 原始正式运行 `6df70263-514d-49f8-a68a-bf1e6c21698f`、来源基线 `39217c0`，在接续前严格实查 current=true、closed=true，1,357 项来源匹配。总回执、原始 T09.1 报告及当时核验已逐字节归档于 [WB-05 前置快照](../../artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/wb05-prerequisite/)。新候选源码及 fresh T09.1 报告将自然替代其“当前”身份，不修改旧回执吸收新读数。

| 本轮门禁 | 实际结果 | 证据 |
| --- | --- | --- |
| lint / typecheck / schema:check / build | 均 exit 0；lint 保留既有警告 | [预检状态](../../artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/status.json) |
| T03.2 原生进程树 | terminate、parent-eof、host-kill、bad-header、bad-type 五模式通过，exit 0 | [原生回执](../../artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-result.json) |
| T03.2 契约 | 1/1，exit 0，无失败/取消/跳过 | [契约日志](../../artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-contract.log) |
| T03.2 本轮清理 | 五个自有 work 目录删除；原生进程和恢复记录均 0；既有夹具保留 | [清理回执](../../artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-cleanup.json) |
| T09.2 环境 | 20 探针、18 检查通过，exit 0；临时根删除 | [环境回执](../../artifacts/T09.2/offline-permission-acceptance.json) |
| T09.2 契约 | 10/10，exit 0，无失败/取消/跳过 | [契约日志](../../artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t092-contract.log) |

清单预查为 408 文件（产品 324、Python 73、Demo 11），全部有成员登记，无漏登、失效成员或 known-red；新增约束测试后为 409 文件（产品 325、Python 73、Demo 11），只读计划检查 9/9、正式报告字节未变。`pnpm test` 与六类回归覆盖不同，分别登记结果。串行约束测试已完成 RED（exit 1，准确发现缺少参数）→ GREEN（2/2，exit 0）；另补 Git 原始字节保护检查，先红后绿，最终 3/3、exit 0，`.gitattributes` 为 WB-06 回执和日志禁用换行转换。

## 环境边界

执行环境为本机 Windows、Node 24.19.0、实际 pnpm 11.25.0（项目声明 11.19.0），复用现有依赖，不自动安装。断网使用子进程 socket 拒绝；普通权限使用当前非提升 UAC 令牌；中文长路径为真实文件系统路径；磁盘不足为 ENOSPC 注入；杀毒拦截使用真实独占文件锁/只读属性，未关闭系统防护、未声称实际杀毒产品联调或真实满盘。

## 尚待完成

- 候选 `b10e6ef` 的完整 fresh 六类回归已通过；独立 `pnpm test` 接续运行失败，WB-06 仍未收口。
- 有界期限修复已实施并提交 25c8ba0，41 项纯行为、33 项真实授权及原 v1 原生定点 1/1 通过。
- lint、typecheck、schema:check、build 已在修复来源下补验通过。旧包的 303 项来源/358 项载荷核对是历史前置；新包已构建，但实际首次启动失败，尚无新包通过结论。
- 接续时先诊断实际包首次启动隔离失败并处理自有恢复记录，再刷新实际前置证据；随后执行新源码完整 fresh、独立 pnpm test 和全部最终静态门禁，不能继承旧候选全量通过结论。
- 完整回归绑定产品任务书全文，因此冻结前将其状态入口固定为本验收文档链接；运行中及收口后不改该被绑定文件。满足全部门禁后只更新未被该报告绑定的本验收文档、执行附件、README 和操作日志，再本地提交；不推送 GitHub。

## 首轮完整运行与来源前置刷新

候选提交 `9b7c6aa` 的首轮 fresh 运行 `81b5a959-f114-40f3-9ac5-188314433a02` 于北京时间 09:32:45–09:43:09 执行约 10 分 23 秒，在 227/414 项文件检查、1,950 通过/10 失败时受控停止，187 项未完成；明确为 incomplete，不是通过。10 个失败全部指向旧窗口或包回执的 `package.json` 来源摘要，不能用测试命令声明变化为理由修改旧哈希。

原始报告、失败日志、停止前进程树、退出码、1,212 项来源前后相同及清理回执保存于 [首轮证据](../../artifacts/WB-06/candidate-81b5a959-f114-40f3-9ac5-188314433a02/)。首次冻结清单漏列部分 Demo 配置、基线与夹具；另行带时间标记补采 104 项，全部与候选 Git 原始字节相等，未改写初始快照；后续必需的 `pnpm test` 会重新覆盖全部相关消费者。最终运行须从开始即纳入该补充集合。

停止时只处理中止测试自有进程树。对唯一自有控制器恢复根的两条 journal 先备份，再调用既有 `host.recover`，两条均恢复、剩余记录 0；随后 WorkspaceStore.recover exit 0。合成案件现场归档后，确认无 reparse point/原生进程/恢复记录，删除准确归属的外层 Temp（866 项、约 8.5 MB）；历史根未处理，原始失败 receipt 保持未通过。

受影响证据已真实重采：安全、IPC、外壳三项窗口均 exit 0；包运行 `b4ff6652-70aa-4b45-ab04-67ab8bf97c98` 于北京时间 09:48:58–10:14:58 完成 extract/first/publish/restart 四阶段，均 exit 0，无超时、信号或放弃；真实发布/签署及重启后的持久化版本、隔离读取、撤销授权通过，临时根删除，恢复记录与案件租约均 0。303 项来源前后一致、358 项真实交付载荷匹配、ZIP 前后摘要相同；测试脚本未进入运行时清单，因此复用既有包执行真实流程，不重建无变化载荷，也不登记 WB-07。

原 10 文件的串行定向复验为 29/29，exit 0，无失败、取消或跳过；独立临时根与缓存删除。刷新记录与旧回执/截图保存在 [前置刷新](../../artifacts/WB-06/refresh-8a730e9c-b371-4022-9606-4eb276662e57/)。最终冻结另纳入 `.npmrc` 及两项 Python 依赖锁文件，共 1,319 项；只读清单预查通过，源码目录无未登记新增文件，执行编排已独立复核。之后执行新的完整 fresh，再执行独立 `pnpm test` 及 lint/typecheck/schema/build；仍未登记 WB-06 完成。

## 第二轮截图失败与最小复验

检查点 `736e6fe` 的 fresh 运行 `6afd2a08-20a0-4c17-97e5-774eb99929d9` 于北京时间 10:19:46–10:47:47 执行约 28 分钟，250/414 项文件有读数、2,067 通过/1 失败、164 项待测。唯一失败为迁移 UI 测试的 `UnknownVizError`，原始日志未记录更细阶段，最符合隐藏窗口单次 `capturePage()` 的截图错误，具体宿主原因尚未证实；该轮仍为 incomplete、exit 1，不是全量通过。较长的案件业务集成已正常 3/3（约 699.7 秒），其余既得读数保留。

保全原始报告和自有进程树后受控停止；1,319 项来源前后一致，原生进程 0、工作区新增目录 0。中断的合成容量夹具无 Native journal；完整文件摘要及小文件元数据归档后，WorkspaceStore.recover exit 0（recovered=0），核对无 reparse point/原生进程/恢复记录，仅删除本轮准确归属的 Temp（6,530 项、1,623,455,799 字节），历史根未处理。原始失败 receipt 保持未删除状态，另存受控清理回执。

迁移 UI 现场 55 文件已压缩保全；旧截图为北京时间 03:19:10，未作为本轮证据。清理后未修改源码、未改图形开关或超时，仅原配置最小复验一次，1/1、exit 0（约 2.5 秒），临时根与缓存删除，新截图另存。该定向通过只证明错误没有稳定重现，不替代本轮失败。证据见 [第二轮及复验](../../artifacts/WB-06/final-6afd2a08-20a0-4c17-97e5-774eb99929d9/)。用户已确认仅让该测试夹具复用现有有限截图重试，并补瞬时/持续失败反例；接续仅修改测试夹具与相关测试，之后重新冻结完整验收，WB-06 仍未收口。

## 有限截图重试修复

经用户确认，仅修改迁移 Electron 测试夹具及原 UI 测试文件，复用现有 `capturePagePng`（最多 3 次、间隔 300/600ms）。三模式分别使用自有临时根，保留真实迁移业务断言、窗口配置及 45/60 秒期限。瞬时模式前两次注入 UnknownVizError、第三次调用真实截图；持续模式三次后必须 exit 1、无新 PNG 或通过标记；正常模式允许 1–3 次内真实成功。成功图像验证 PNG 签名、正内容尺寸及摘要，不把窗口外框/DPI 当内容尺寸。

有效 RED 为 1 通过/2 失败，瞬时模式准确因 UnknownVizError 失败，持续模式的原单次实现未满足三次上限。接入 helper 后 GREEN 5/5；独立复查发现正常模式固定一次会误拒绝真实瞬时恢复，修正后再次定向 5/5、exit 0，无失败/取消/跳过，自有根和缓存均删除，独立复核通过。最初尺寸断言错误的红灯及全部新旧原始回执均保留；当前两项源码与对应新证据摘要匹配。见 [截图修复证据](../../artifacts/WB-06/capture-fix-20261009/summary-reviewed.json)。

测试文件成员不变，用例新增 2；包的 303 项来源不包含这两个测试文件，已有共享截图 helper 未修改，不触发无变化包的重复验收。后续基线以新的本地候选提交及 1,319 项冻结清单为准，启动全新的完整 fresh，然后独立 pnpm test、lint/typecheck/schema/build；本节仍不代表 WB-06 全量通过。

## 旧候选全量读数与测试失败检查点

候选 `b10e6efd7154d3b735a2c6d04d0869a93efa7c1e` 的 fresh 运行 `a7ea56d5` 于北京时间 11:06:24–15:37:42 完成约 4 小时 31 分钟：六类 3,490/3,490 用例、414/414 项文件检查、20/20 报告自检通过；另行收口契约 13/13。单元 1,298、契约 647、集成 728、端到端 69、隐私 590、恶意文件 158，均全部通过；失败、取消、跳过、超时、崩溃和待测均 0，未承接旧读数。登记文件 409 个，类别重叠与另行收口契约按报告实际口径记录。child/launcher exit 0、signal=null，独立 Temp 和缓存删除。原始报告、日志和冻结来源保存在 [完整运行](../../artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d/)；T09.1 当前报告与此报告字节一致。

随后原 `pnpm test` 被中断，原始 status 仍为 running、closed=false，未填补其结束时间或退出码。先归档现场并恢复两条自有原生记录，再精确清理该轮 Temp。新的独立运行 `a97a0b7d` 于北京时间 17:42:27–19:20:45 运行约 98 分钟，已记录 798 条通过和 1 条失败后受控停止，child/launcher exit 1；这只是部分读数，不能作为完整套件统计。失败为 `region-case-chain.test.mjs:173` 的带 expectedPreviewDigest 的第二次 readiness TIMEOUT。只停止已验证归属的产品测试进程树；后续 v2 新建的两条恢复记录已归档并通过既有 host.recover 恢复，WorkspaceStore.recover exit 0，恢复记录归零后精确清理 Temp 与缓存。旧失败 receipt 保持 removed=false，单独的恢复/清理凭据见 [接续失败证据](../../artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022/)。

未修改源码或期限，两次原 v1 测试诊断均失败，formalAcceptance=false。首次在 prepareSid 的 60 秒同步准备期限内超时；同环境最小原生准备探针随后 37.25 秒、exit 0，仅证明该次能完成。第二次完整走到 unconfirmed readiness（第 169 行），被动生命周期观测确认该动作 prepare 后 60.01493 秒发送 terminate，61.46410 秒才收到 prepared；没有 host.run、started 或 worker request，之后 cleaned、close 0，运行时 ACL 和 profile 清理成功。这证明本次触发的是准备期限，不把它回填为原第 173 行失败的完整归因；底层准备耗时原因仍未证实。两次诊断原始失败回执不改写，缓存逐文件归档后精确删除。见 [首次诊断与准备探针](../../artifacts/WB-06/readiness-diagnostic-11c6ecb4-4587-47ea-9a0a-104813918056/) 及 [逐事件时序核验](../../artifacts/WB-06/readiness-diagnostic-4a9787b3-6cd9-4fd5-9e1f-81ba9ff8bf1a/timeout-diagnosis.json)。

独立补验 `31030954` 的 lint、typecheck、schema:check、build 全部 exit 0，既有 lint 警告保留，各自 Temp/缓存删除；status=checks-passed、closed=false。1,319 项来源与完整运行及补验前后相等，受保护历史原始证据未变、原生进程 0、工作区新增目录 0；构建后只读当前包校验仍通过 303 项来源、358 项载荷与实际 ZIP 摘要，未新跑包流程。见 [静态补验](../../artifacts/WB-06/static-31030954-972c-4e0d-8cf8-52a9aa1209bc/status.json) 和 [当前包绑定核验](../../artifacts/WB-06/static-31030954-972c-4e0d-8cf8-52a9aa1209bc/current-package-verification.json)。这些步骤来自分别执行的运行，不登记为单次连续总验收。WB-06 继续进行中，productionReady=false、powerLossTested=false，WB-07 未开展。

## 已确认的有界准备期限修复

用户已确认案件引擎准备预算 60–120 秒及配套一次性模块授权有效期，不续租。有效整数工作预算为 1–840,000ms，准备预算为 min(120,000,900,000−工作预算)，授权 TTL 为两者之和；保留 900,000ms 硬上限与既有 840,000ms 工作配置上限，拒绝非法配置而非钳制接受。通常工作 60 秒时授权 180 秒，夹具工作 180 秒时授权 300 秒；长工作配置按剩余预算保留至少原 60 秒准备窗口。授权计时仍早于暂存/监督器，暂存可能消耗剩余有效期，到期拒绝、自动撤权和清理继续生效，不承诺全部工作余量。仅修改 engine-session.ts、原 case-engine-chain 夹具和两个既有测试文件；共享 supervisor、worker 请求预算、Mutex、退出/终止宽限/清理及外层验收期限均未改。

政策 RED 18 项、生命周期 RED 7 项均准确发现缺少预算入口，不能写成七种旧生命周期分别重现；GREEN 在虚拟时钟下真实驱动现有 supervisor/conversation，41/41、exit 0，无取消/跳过，覆盖 61.464 秒迟到准备、超限不启动 worker、started 后完整工作期限、取消、到期拒绝和清理失败优先级。独立规格与代码质量审查通过；模拟到期不代替真实授权计时/ACL验收。见 [实施与审查证据](../../artifacts/WB-06/prepare-fix-20261009/)。

root 执行 lint/typecheck/schema/build 四步均 exit 0，真实 PathGrantService 测试 33/33、exit 0，五步各自 Temp/缓存删除。原编排最终读取旧生成 chunk 名称而 ENOENT，status=incomplete 原样保留；另行动态枚举新输出，独立来源/清理闭环为 1,319 项、17 项变化全限 main/preload/renderer，其他产品/原生来源稳定，旧 raw 未变、原生进程 0、目录未新增。见 [预检独立闭环](../../artifacts/WB-06/preparation-preflight-54a2cb2d-60b1-4a68-80b1-c582d0107daa/preflight-source-closure.json)。

原 v1 区域链定点复验 [native-prepare-8d278542](../../artifacts/WB-06/native-prepare-8d278542-dbb3-49fd-b9e0-2b3744c91fc8/status.json) 于北京时间 21:21:24–22:03:13 完成约 41 分 49 秒，selected/pass 1/1，失败/取消/跳过/todo 均 0，child/launcher exit 0、signal=null。就绪、确认、篡改拒绝及决定撤销断言通过；自有 1 条原生记录通过既有恢复流程处理，Temp/缓存实际删除，来源 1,319 项前后一致、旧原始证据未变、原生进程 0、工作区目录相等。原始记录采用 c42e169 HEAD 与本次四文件修复的工作区字节，候选提交须维持同一来源摘要；不能称为 c42e169 干净源码验收。本次记录的准备耗时未超过旧 60 秒，不冒称实际重现了 61.464 秒恢复；迟到准备由受控边界测试验证。本轮仅为定点通过，formalAcceptance=false、closed=false；新的实际包、完整 fresh、独立 pnpm test 与全部最终静态门禁仍待执行。

新验收驱动已独立审阅。最初错误地令契约类 members 等于 targets（实际历史 99/98，收尾契约另行运行），先记录 RED 再修正为精确登记集合、排除收尾后的目标和磁盘唯一文件核对；只读正反例自检 9/9、语法 exit 0，复审无剩余确定阻断。20 项报告自检、13 项历史收尾断言、409 唯一文件与 414 类别目标分别记录，最终计数仍以新报告为准。见 [驱动审阅](../../artifacts/WB-06/prepare-fix-20261009/independent-driver-review.md)。

修复候选已本地提交 `25c8ba0`，53 项暂存均与工作区字节一致，导航 3/3、diff check 0；提交后来源仍为原生定点验证的 1,319 项同一摘要，266 项已提交 WB-06 文件全部与 Git blob 字节一致，见 [提交后来源证明](../../artifacts/WB-06/prepare-fix-20261009/candidate-source-proof-after.json)。包驱动 `a7d684bb` 在任何归档/构建/原生步骤前拒绝了一项已保全的合法零字节 append 日志，steps=0、旧 ZIP 未移动；源码及全部保护文件未变。旧 status/driver/launch 原样保留，诊断见 [启动前失败](../../artifacts/WB-06/package-prepare-a7d684bb-f6ce-4bfb-8a42-556905b58924/preoperation-diagnosis.json)。只调整新运行 `7fea9ea2` 的证据文件边界：普通历史文件允许零字节并严格核对摘要，实际 ZIP/JSON/PNG 仍须非空；最终 artifact 正反例 9/9、语法 exit 0、独立复审通过，OS 检查模拟仅限纯测试且无 CLI 入口。真实输入预检已通过；随后 7fea9ea2 构建 exit 0，但实际首次启动因 ISOLATION_REQUIRED exit 1，现场保留并按用户要求暂停。见顶部暂停检查点，不将编排检查或构建通过视为实际包通过。
