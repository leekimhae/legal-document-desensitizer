# WB-08 文字 PDF 通信失败：已知事实与待取证

最新状态：2026-10-14实收扫描三JSON：OCR4200B/SHA7b3dd4…c3d30，route dccf7b40与OCR job25f4152b及工作区/材料/源SHA闭合；两页12段49+45=94逐字符合固定合成oracle，当前schema及坐标仿射算术核对通过。document.md与两页PNG、页面实际对齐、材料登记及本任务清理仍待，不提升OCR完整项。结构DOCX与doc-08窗口MarkItDown完成；合并表格截图INTERNAL_ERROR，该固定fixture原为UNSUPPORTED_DOCX_STRUCTURE预期负例，本地重现既有worker泛化码，目标失败raw待核，提示可理解性改进待办。本轮含系统VC14.51前置，token概率不替代准确率；旧3a/9fe和扫描失败留痕，环境/离线/完整功能/正式/分发/生产及WB-09均未通过。最新证据为 diagnostics/scan-output-and-format-20261014/receipt.json。

日期：2026-10-13，Asia/Shanghai。证据来自用户在另一台 Windows 电脑手工操作并提供的截图。11 张原图已原样复制，源/副本 SHA-256 一致，见 screenshot-manifest.json。原图中失败卡片未包含文件名，用户在本聊天明确确认是 text-chinese.pdf。

同日后续收到原始 route.json：509 bytes，SHA-256 `ba007135860c090bcf94593a9ce3f7a602c42a566b483d78d7952ebf788118ea`。其完成时间、耗时和错误码与截图一致，sourceSha256 与准备材料 text-chinese.pdf 一致。原件与回执见 diagnostics/route.json、diagnostics/route-receipt.json。

再收到目标机静态诊断报告：9,453 bytes，SHA-256 `e09fa1cc1b59d3036532784a29b834584fbb59f606bc338585905df464a00b0c`，采集时间 2026-10-13T04:13:04.9474188Z。Windows 10 专业版 10.0.18362/x64、i5-10400、8,419,979,264 bytes RAM、非管理员令牌、PowerShell 5.1、.NET 4.8。报告内九项文件的大小/SHA 与现 full ZIP 实际成员一致，选中成员 CRC 也匹配，仅读取 7,546,465 bytes 负载；没有重算整体 ZIP 哈希或核验全部解压文件。见 diagnostics/target-diagnosis-receipt.json。

指定时段/提供程序的事件查询为 NoMatchingEventsFound，不能证明没有底层故障。运行时 journal 在采集时为空，不是完整清理证明；一个空输出目录的 LastWriteTimeUtc 为 03:34:37.4046414Z，并非测得的创建时间。若它属于此次唯一操作，grantModule 的建目录顺序表明前置恢复已完成，但 route 未绑定 sampling 子作业 ID，归属仍为推断。源码容许 worker 无终结帧/非零退出后正常清理并报告 TRANSPORT_ERROR。未证实 OS 兼容性、内存不足或某个运行库是根因。

## 事实与边界

- 目标 ZIP 哈希与 2026-10-11 核定现包一致；用户提供解压目录为 `C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版`。解压后逐文件完整性尚未核验。
- 主窗口、桌面 IPC 检查、创建工作区、四份正常材料的导入已有 UI 观察。用户报告目标机没有项目开发依赖；机器版本、硬件、普通令牌已有静态诊断，开发依赖清单仍待取证。
- 用户通过远程控制保持联网。离线能力未验证，不将“离线工作模式”文案当作断网证明。
- 损坏 DOCX 在导入时以 IMPORT_TYPE 拒绝；broken.pdf 进入材料表。二者不得混同于正常 text-chinese.pdf 的通信失败。新截图已显示 doc-08.txt 已导入，但没有解析结果。
- text-chinese.pdf 的自动重试在 `2026-10-13T03:35:03.391Z` 完成失败，总耗时 33,371 ms，TRANSPORT_ERROR，无抽样结果、无最终引擎。随后收到第二次自动重试失败截图：05:34:09.974Z、32,710 ms，同为 TRANSPORT_ERROR；对应新 trace/route 尚缺，不能进一步核定新失败阶段。

## 只读源码定位

本节历史源码检查基点为 4a84dd94；前次身份核对已将应用源码与 bf3eba37 打包候选绑定。该阶段未重新构建或启动本机引擎；后续修复候选见文末。

- `desktop/electron/sidecar/document-routing-service.ts`：auto PDF 先抽样再决定解析引擎。收到的原始记录已明确 `failureStage=sampling`、`attempts=[]`，证明尚无转换引擎尝试记录；仍不能区分首次恢复与抽样作业内部，也不能据此断言 Python 从未启动。
- `desktop/electron/sidecar/service.ts`：首次 samplePdf 之前执行 recover，恢复异常统一映射为 TRANSPORT_ERROR。故不能仅凭界面错误认定 PDF 损坏、MarkItDown 转换故障或超时。
- `desktop/electron/sidecar/host-transport.ts` 与 `supervisor.ts`：宿主事件及 stderr 中的部分底层差异折叠为通用通信错误，现包不保证有足够的明细日志。
- `desktop/renderer/src/App.tsx` 的“核心运行时：尚未连接”为固定文案，不是实际状态探针。桌面 IPC 正常也不证明 SidecarHost/Python 启动成功。
- `tools/portable/portable-start.mjs` 普通启动使用 detached/stdio ignore；不能承诺原启动控制台里存在解析错误日志。
- 33,371 ms 不等于已证实的超时：窗口请求为 840,000 ms，首次恢复/prepare 各 60,000 ms；须由目标记录区分。

## 目标机最小取证

先保留当前工作区和失败记录。内部工作区在 `%LOCALAPPDATA%\CaseRedactor\workspaces\<workspaceId>`，与用户选择的发布父目录不同。

原始 route.json 和第一轮静态诊断均已取得。该收集器只新建诊断 JSON，不读取文书正文、不执行产品程序或恢复；读取失败明确写入 collectionIssues，不能把无日志当没有故障。无需重复这轮静态收集。

下一步为包外 trace-launcher：身份字段从原包 package.json 复制，验证目标 package.json/入口哈希后导入原包 out/main/index.js，保留原窗口、工作区、路径推导及隔离逻辑。仅在 child_process.spawn 返回后附加固定 PathBroker/SidecarHost 观察器，安全白名单记录阶段/退出码/字节数/子作业 ID；不更改参数、stdin 或进程控制，不写正文、stderr 原文、秘密或异常消息。保留 Windows 有符号/无符号退出码，按 instanceId 区分进程。用户正常退出旧窗口、用此入口打开原案件，只重试 text-chinese.pdf 一次，再退出并回传 JSONL。

这改变了启动入口并增加少量日志时序，必须标为诊断复现，不继承为普通启动入口功能通过。已收到四份启动跟踪，但尚未捕获 PDF 抽样 worker 运行；用户确认只有空白 CMD，没有新工作台窗口。后续确定根因并修复后，仍须普通入口及受影响链路复验。

原生 host.recover 会处理 journal/撤销 ACL，不能当只读探针。本轮已收到目标机静态诊断及四份启动跟踪；产品修复和复验尚未运行，目标 cleanup 未验证。功能、正式验收、生产就绪和分发许可均未通过，WB-09 不可交接。

## 诊断助手首窗不可见的修正

四份 trace 共 592 条、87,652 bytes，原始字节及统计见 diagnostics/trace-startup/receipt.json。四份均完成入口加载，各两次自动恢复返回 jobs=0/exit0；没有抽样 worker prepared/started/failed/exited/cleaned。四份都无 observer-stopped，第三份三条 spawn 尚无结束配对，不能声称完整退出清理。

启动脚本错误使用 WindowStyle Hidden。Windows 11 build 26200 / Windows PowerShell 5.1 / Electron 44.1.1 的隔离小窗口对照证明，同一 show:true 窗口在 Hidden 下渲染加载但不可见，Normal 下可见；不是目标 Windows 10 功能复验。本机两次原生实验 exit0、无超时，自有目录/进程已清理；首次受限失败也单独保留。详见 diagnostics/window-probe/comparison.json。

v2 将诊断启动改为 Normal，新增仅显示固定目标 EXE 已有主窗口的工具，便于用户正常关闭隐藏旧窗口后只启动一次诊断。旧 v1 ZIP 与原 full 包保持原样。原始 PDF TRANSPORT_ERROR 根因仍未知，功能验收及分发许可均不提升。

## 第二次失败的内部进程记录

新 trace 原件为 diagnostics/pdf-retry-trace/target-trace.jsonl，103,273 bytes、696 条，身份哈希/逐实例配对及阶段回执见同目录 receipt.json。原入口加载正常，唯一 worker 在 native prepared/started 成功后约116ms退出2；宿主报告 treeReaped/runtimeAclRemoved/profileDeleted=true，自身exit0，观察器正常退出。没有 starting/其他worker元数据帧；退出码2不是 GetLastError=2，stderrBytes0不证明没有异常，因为 worker 会重定向/吞掉异常。

sidecar_worker.py 的 main 启动动作及 run_worker 的首帧读取/验证可在首进度前静默返回2。该进度位于文档读取/第三方引擎前，因此目前优先检查启动或首请求通路，尚未证明任何具体系统函数是根因。下一步用无案件材料的原Python副本在AppContainer内执行固定启动阶段探针；不修改原包，不把该探针通过当作真实PDF或WB-08验收通过。

## 目标 v3 检查失败与 v4 定点恢复

两份目标原件保存在 diagnostics/bootstrap-target-v3/，run75ed585c6b154765af207a4c275f8a97。35项副本身份匹配，但 HARNESS_FAILED、phase/harness null，专用进程及临时目录/profile清理未确认。旧catch没有保存异常，涵盖编译/请求/执行/投影，无法进一步定位，也不能用这个失败反推Python未启动。

保留“测试 v3”目录及原报告。v4仅处理它的固定独占目录/profile；必须先核准当前Windows SID对应的用户目录/本地应用目录属于T、intent/report、35文件SHA、固定探针/哨兵、无异常链接、无该副本Python，再调用精确profile删除API、验证映射和物理目录已不存在、删除验证过的独占副本。账户/进程状态未知、仍在或身份不符就停止，不强杀，不删除案件/原包，不虚构旧ACL快照恢复。新版单入口清理完成后才运行一次无材料探针，将异常细分成COMPILE/REQUEST/RUN/RESULT并投影安全类型和数值码。见 diagnostics/bootstrap-v4-handoff.json。

本机原生probe与账户绑定后的清理/已不存在重入通过，首个大小写规范化身份检查失败及修正证据保留；28项助手/证据/交付定点通过。它们均是本机合成诊断验证，目标cleanup和v4结果仍缺。原文字PDF根因及功能验收继续失败，distributionAllowed/productionReady=false，WB-09未就绪。

## 收到目标 v4：清理门禁可能遮住前序结果

三份原件见 diagnostics/bootstrap-target-v4/。75ed专用资源清理报告成功，profile/物理目录已不存在、副本已删、Python0，T账户校验通过；不冒称旧ACL快照恢复或完整目标清理。新a634处于桌面“测试V4”，35副本一致，HARNESS_RUN_FAILED，异常为MethodInvocationException→InvalidOperationException，两节点无nativeErrorCode，phase/harness为空，新run清理未知。

以交付v4源码为前提，最终异常出口与795清理布尔门禁相符：791清理异常集合会先抛Aggregate，799执行异常包装会带InnerException。795在执行异常检查前，故没有Win32节点不能排除曾发生执行异常；可能是AclRestored/ProfileDeleted或两者为false，仍不能选择。Python可能已返回，但原Run抛错前没有返回结果，PS因而未保存，不认定为Python未启动。此前116ms退出2的产品根因继续未知。

v5只为诊断副本加固定枚举、Attempted/Returned及异常Data附件，三出口优先级和所有原生动作/短路不改。PS仅白名单投影partialHarness、已返回phase及被遮住的operationFailure数值；未返回exit=null，解析失败固定代码，清理失败仍incomplete。账户与文件守卫原样只换a634/测试V4固定tuple，先定点恢复，成功才执行一次probe。本机31项定点与一次零capability原生检查通过、拥有资源已清理，不作为目标或功能通过。交接见 diagnostics/bootstrap-v5-handoff.json。

## 收到目标 v5：确定探针NUL打开拒绝，原PDF目标复验仍待完成

原始附件及大小/SHA绑定见 [目标v5回执](diagnostics/bootstrap-target-v5/receipt.json)。新run `879b3adfee0a4c91803d0611dadc869a` 在桌面“测试v5”，35项副本钉定值匹配，localSynthetic=false。报告已返回phase2/error=os/errno13/winerror=null、selfExit102；阶段2固定为 `os.open(os.devnull, os.O_WRONLY)`，确认独立隔离探针打开NUL收到EACCES。denyProbe已执行并返回exit13/denied=true、capabilities0，operationStage8/cleanupStage4。其 `AclRestored=false`、`ProfileDeleted=true`，operationFailureMetadata=null，两种元数据投影失败码均null，最终仍HARNESS_RUN_FAILED，不按phase已返回就登记整体成功。

同批收到a634清理回执：T账户门禁通过，profile/物理目录已不存在、副本Python0、独占副本删除，cleanupComplete=true；aclRestorationAsserted=false、caseAccessed=false、originalRuntimeTouched=false、otherProcessesKilled=false。这一证明只覆盖a634专用资源。879b的ownedProcessCount=null、ownedRootRemoved=false、cleanupVerified=false，仍须保留“测试v5”及原报告，通过相同账户/完整身份/哈希/路径/进程守卫定点回收。ProfileDeleted=true不代表完整清理，ACL快照布尔不匹配也未证明原包runtime的ACL被改变。

原sidecar_worker与mineru_worker在首条进度之前使用同一NUL打开操作。结合此前原worker约116ms静默exit2，启动通路故障是有证据支持的修复方向；独立探针的stdin/环境/cwd/预算与产品不同，原PDF根因必须由修复后目标产品复验进一步确认。

## 共有启动句柄修复候选与本机证据边界

父宿主先打开固定 `\\.\NUL`，以第四个显式继承句柄传给两个worker共有启动模块，避免子进程自行打开设备路径。严格检查句柄数值和字符设备类型，协议输出仍独立，stderr门禁、原ACL和零capability保留；新模块同时加入两个native宿主钉定和便携必需成员。该候选不替换Mammoth/PDFium或运行库，不重建原full ZIP，不提高分发许可状态。

[本机真实AppContainer零材料启动回执](../inherited-quiet-20261013/native-smoke-13d79630-e948-4bb2-aad8-0f523af9a89e.json) 仅调用 `core.status`：starting/checking/result(core=ready)，worker exit0/stderrBytes0/treeReaped，宿主报告ACL/profile清理完成，自有目录删除，验证入口exit0。它是localSynthetic=true的本机开发环境启动/自有资源回收证据，不能替代目标Windows10的普通入口、PDF/OCR或真实窗口功能复验。

当时下一步为879b定点清理、候选应用与普通入口文字PDF复试。该阶段的原包24项0完整通过/5部分观察/1失败/18未运行保留；新修复候选观察见下，旧失败不回填。

## 修复候选普通入口文字 PDF 完成（局部窗口观察）

新图12及[独立观察回执](diagnostics/pdf-candidate-retest/observation.json)已原样绑定：505,584 bytes/SHA3544516a…41b11602。text-chinese.pdf自动重试显示完成于2026-10-13T13:42:37.380Z、总73,348ms，抽样页1/文字质量通过，最终MarkItDown0.1.7、34,193ms、完成，历史3次。用户明确确认修复包后原start-portable.cmd普通入口；没有助手直接控制目标机器。

这一截图记录修复候选文字PDF完成，不独立证明六件补丁哈希、source/job绑定或正文正确。随后修复/879b清理JSON已补并核准如下；目标route和正文复验仍待证据，不再重复解析此文字PDF。整体功能、环境/离线与完整清理未通过，许可继续未核定。

## 扫描 MinerU 失败与已核准的修复回执

[原件及回执](diagnostics/scan-candidate-failure/receipt.json)核准修复run5d1d5ec7984541a1b037df691143a025：APPLIED、契约d430d971…67557、源码e51b9c7b、原ZIP及六件SHA一致，五件备份保留。879b专用资源cleanup-complete、账户通过、进程0/副本删/profile目录不存在；只是该诊断清理，不断言原ACL快照、失败OCR或完整验收清理。

[图14观察](diagnostics/scan-candidate-failure/observation.json)为synthetic-small-scan.pdf自动路由失败，13:58:43.796Z/236,852ms，抽样页1/2及IMAGE_DOMINANT、NO_TEXT_LAYER；MinerU3.4.5整次转换168,359ms报MODEL_LOAD_FAILED，MarkItDown回退31,978ms仍质量不合格/INVALID_RESPONSE。图13只是全局忙态。未收到匹配route/job、完整阶段trace或OCR产物，不把该码当成已定位的模型、Windows或内存根因。

只读源码发现MODEL_LOAD_FAILED可来自mineru_adapter初始化的导入/processor/model/client/联网守卫，也可来自mineru_ocr加载后CPU SDPA切换（rendering50/recognizing60之后）。既有trace-launcher漏记MineruHost，需包外修正后只定点复现扫描一次，保持白名单元数据/无正文异常/原权限门禁。功能链仍被OCR阻塞；不降低质量校验、不安装依赖或替换模型，不推送GitHub。

## 三日志定位到初始化（不重复OCR）

[原件和回执](diagnostics/scan-ocr-trace/receipt.json)明确：前两份无worker；第一份停止，第二份没有停止事件，完整窗口关闭不作断言。第三份捕获instance271/job fe77596b-e6e2-4e08-97eb-f9b4486f8cb4的唯一OCR作业，starting/checking→loading-model(14:31:52.670Z)→MODEL_LOAD_FAILED(14:31:53.328Z)，658ms；未到渲染/识别，排除这次处于后续SDPA配置阶段的说法。仍不能从658ms猜DLL、内存或Windows根因。

Workerexit2/stderr0/treeReapedtrue，该宿主14:32:21.272Z报告ACL/profile清理true、父进程exit/close0；仅本作业报告。三个入口验证字段与e51b9c7b一致，其中packageManifestSha256是package.json，六件便携清单另按契约绑定。用户误多开保留为操作事实，不用它解释失败或要求重做日志。新图228,784ms/MinerU162,377ms/MarkItDown32,113ms/14:32:54.489Z失败与时序相关，精确raw route/source仍缺。

下一步改为同隔离、无案件的分段初始化探针，记录原_adapter._load_client实际停点与白名单系统错误编号，不改原函数、guard或运行时；暂不重复OCR或进行依赖/许可追查。

已准备[初始化诊断包](WB08-mineru-stage-probe-e51b9c7b.zip)及[交接回执](mineru-stage-probe-handoff.json)：82,318 bytes/SHA256 ccf01d4c85ea54f8ba9fac48f545503d622b55aee3fea4a5d52fc694ddd6c005。私有宿主保留原4句柄/AppContainer/Job/环境/资源限制和13pin；只运行原初始化空参数，阶段元数据限定白名单及数字错误号，不读取案件或记录原异常内容。14宿主/控制器/PS及17Python检查通过、11ZIP条目字节/CRC匹配，独立审查无阻塞；未执行目标或本机模型初始化、OCR、诊断AppContainer。T机正常退出全部工作台后，解压桌面新目录并双击一次run-probe.cmd，回传结果与intent；不重复执行，未核实清理时保留owned-run-*。仅移除本次SID权限，不覆盖原ACL或清理其他运行。具体初始化原因和功能链仍待验证，许可未核定。

## 后续429a初始化结果：Torch导入失败

[两原件及身份回执](diagnostics/stage-probe-result/receipt.json)匹配run/job/contract/source，原件376/5584 bytes和SHA完整保留。import torch停点对应冻结adapter第171行，OSError/errno22/winerror1114；尚未进入Transformers/processor/model。1114仅代表DLL初始化例程失败（[Microsoft](https://learn.microsoft.com/en-us/windows/win32/debug/system-error-codes--1000-1299-)），具体DLL、依赖/权限/资源/系统原因仍未知，不猜根因。metadata-collected及hostExit0不代表初始化成功，initialized=false/workerExit2；90,140ms包括完整检查。

429a专用tree/ownSID/profile/root清理均确认，无超时或恢复；baselineAccessEqual=null/globalCleanupVerified=false，仅本诊断范围。原始工作台/OCR/历史全局清理不作扩展。本次无材料和产品修改，下一步只识别固定Torch DLL加载停点，全部功能及许可门禁保持false。

## 2026-10-14 固定DLL观察诊断准备

[原冻结ZIP](diagnostics/torch-dll-result/handoff-c16bde67/WB08-torch-dll-probe-e51b9c7b.zip)85,774 bytes/SHA aa726bdaa98cdc436f5be1063971a634fd66c02864026301fa2bcb7c059cfe3c及[原交接回执](diagnostics/torch-dll-result/handoff-c16bde67/torch-dll-probe-handoff.json)绑定429a原件、原13pin/修复六件/Torch源码和九DLL。原quiet/隔离/完整性/网络guard后直接诊断性importTorch；不执行原完整initialize、协议reader/watchdog或模型，保留原native条件。两DLL加载API同参一次转发，缓存LastError/返回/restype保持，只记录固定叶名/API/数值码；成功旧码与126回退按完整序列判断，不直接指认DLL本体或根因。TorchPass需terminal/正常退出/无错误超时/完整专用清理，running或未知result不升级。14宿主/controller/PS+21Python和11ZIP条目CRC/bytes通过，未本机Torch/profile/模型/OCR；此段保留c16当时准备范围，后置路径补修和目标结果见下，不将旧review改成当前新版本。

## 3a实收：c10或依赖初始化失败，版本漂移登记

[原件/版本回执](diagnostics/torch-dll-result/receipt.json)绑定contract69e…b376，结果5195/intent373 bytes原样保存。唯一c10.dll/LoadLibraryExW返回false/1114，原Torch OSError errno22/1114，未到后续DLL或模型；69,703ms含完整校验，不作DLL耗时，根因仍未知。本次专用tree/SID/profile/root清理真，全局false。

c16提交后同名工具又补helper==target拒绝，精确8文件变化、ZIP只有runner/contract两成员不同；观察器/native/controller/README/builder及产品/runtime全部未变。新85,811B/SHA2e1abceb4557eb5cf2f70abf72d30b34858a2d3489ae3879ace71e68d31e2194匹配实收，[增量只读审查](torch-dll-probe/tests/scope-fix-review.json)无源码阻塞。旧ZIP/contract/runner/回执按Git原字节另存，旧review未改，已停止旧工具写入。下一个普通token对照使用全新版本路径，父完整runtime校验/Job/句柄/原env/cwd结构保留，PythonAppContainer专用守卫不执行且明确记录；普通用户网络/路径权限不等于原隔离。仅Torch，无材料/模型/OCR/完整初始化，产品不变，功能与分发门禁仍false。

## 普通token对照v1已准备，目标结果仍待

[独立v1包](WB08-torch-token-control-e51b9c7b-v1.zip)95,003B/SHA d307e44d01c7ef6c228a8255821131bd71a1dfa1c076180aebfb3625e1c50ee9及[回执](torch-token-control-handoff-v1.json)绑定3a原件。父pre-resume真实检查sameT/非AppContainer/未提升/createdJob，原13pin/fulltree+16固定identity钉定（不增ACE），四句柄/Job/env/cwd结构保留。私有AST仅删原offline函数唯一OS网络前置，token/runtime verifier/OS网络三处App专用guard不执行并声明，原模块不改；普通权限+Python audit不等同OS网络/路径隔离，不严格单变量。只importTorch及一次转发DLL观察，不模型/案件/完整initialize，原产品不变。18Native/C#/PS+28Python及11ZIP CRC/bytes通过，独立复核无阻塞，37项交接/证据/导航检查通过；未实际本机Torch/profile/OCR，目标未运行。T机关闭全部工作台及旧诊断CMD后新目录run-probe.cmd一次回传WB08-torch-token-control结果/intent，失败保留owned-run，不重跑隔离分支。功能及许可门禁仍false。

## 2026-10-14 09:13 普通令牌结果实收

[原件与回执](diagnostics/token-control-result/receipt.json)保存9fe intent377/result7868 bytes及SHA，run/job/e51/v1/contract e8b848一致且匹配冻结ZIP。Native完整性/实际sameT/非AppContainer/未提升/createdJob核验为真，唯一c10.dll/LoadLibraryExW false/1114，原OSError22/1114，Torch/原initialize均false，worker2。Py1170ms不含原AppContainer-only verifier，不能与旧69703ms做性能A/B或单条DLL时间；host0只证明取证完成。

普通令牌仍复现，AppContainer令牌不是此次复现的必要条件；仍不能排除原隔离的参与，保留Job/env/cwd、系统依赖、加载过程及相同根因都未核定。不修改产品隔离或据此安装/替换依赖。专用tree/ownSID/profile/root清理真、无timeout/recovery/stderr，globalfalse/ACLbaseline null；不扩展到原OCR/工作台全局清理。无案件/模型/产品改动，门禁保持false。

下一步仅纯静态检查固定c10的PE导入及目标64位Windows/VC/UCRT和限定物理DLL元数据，避免重跑Torch/OCR。API-set名称不按物理文件缺失判故障，库存也不证明loader选中了哪个文件。分发许可继续未核定。

## 纯静态系统依赖库存v1交接

[四文件ZIP](WB08-system-dependency-inventory-v1.zip)7118B/SHA 5cd57b817adfb0c73c829da26b1d540566a9da4f4cea4edc16cc515697ea77f2，[回执](system-dependency-inventory-handoff-v1.json)绑定9fe。只读18固定DLL候选的presence/PE/数值版本/size/SHA及Registry64系统Build/UBR、VC x64登记；c10精确字节匹配才引用已核15项imports，API-set不作物理缺失，库存非loader解析。Writer强制拒绝产品/Windows树，拒绝reparse/父链/超额/覆盖，不读案件、不Torch/模型/实际profile。7/7 fixture含自有junction/hardlink通过且清理，无主入口/真实系统或注册表采集；两旧红日志为fixture准备错误，非产品失败。源审查无阻塞，根独立四ZIP成员CRC/bytes匹配。T机桌面独立新目录双击run-inventory.cmd一次，远程/工作台可保留，回传新WB08-system-dependency-inventory结果JSON。目标未运行，所有根因/功能/分发门禁不提升，许可未核定。
## 2026-10-14 09:56 库存实收：版本差异，不认定根因

[原件/回执](diagnostics/system-dependency-result/receipt.json)13335B/SHA d390d4fdeabb1deaff72de6c687385cc9275f2203921303a2d0d1e8890e1df16，v1契约/c10字节与18固定位置匹配，13present/5missing、已存在PE均AMD64。系统10.0.18362.239/1903；System32三项MSVC14.29.30135.0，Python邻接VCRUNTIME14.42.34438.0，普通名MSVCP只在System32固定位置存在，c10 linker14.42。raw没有runId/源码/账户/六件完整身份，不扩大绑定范围。v1 native Registry64键missing只是该位置；未查询文档所列另一位置，不能断言VC未安装，旧collector仍冻结。

[单次控制步骤](diagnostics/system-dependency-result/retest-plan.json)引用[微软运行库版本门槛](https://learn.microsoft.com/en-us/cpp/porting/binary-compat-2015-2017?view=msvc-170)和[官方x64入口](https://aka.ms/vc14/vc_redist.x64.exe)，只验证系统前置版本假设：T机正常退出工作台/旧诊断后安装或修复，保留实际版本/结果及重启要求；这是共享就地更新，卸载不保证完整回滚。安装成功/必要重启后静态库存再采一次，再运行冻结69e隔离Torch-only一次（新独立目录/新回执）。若失败保留即停止这一候选分支，不重复安装或进入模型/OCR。任何成功仅是新前置环境下隔离Torch导入，不是原initialize/功能通过；当前更新/复试均未执行、loader/根因未核定、门禁false，许可未核定。
## VC更新后的隔离Torch诊断通过

[三原件/回执](diagnostics/vc-prerequisite-retest/receipt.json)保存854a库存13640B/3231c5…e58b、c2f7结果8679B/a9950b…6fd0、intent373B/56795a…d252。run/job/e51/69e契约与冻结工具匹配，account/target校验真。18固定库存内仅System32三件MSVC由14.29更新为14.51.36247.0/新SHA，登记Installed1；其余15行、OS18362.239、c10完全同，不说全系统仅三件改变。

派生通过条件全部成立：completed/torch-imported/Torchtrue、errornull、worker/host0、stderr0、无错误超时、tree/ownSID/profile/owned根回收真。9项DLL成功，缓存5/203不当失败。74202ms含原完整校验及offline guard，是私有Python全阶段，不作独立Torch/DLL/model时间；atUtc02:34:35.122Z是报告初始化，不是准确完成时间。只有本诊断清理，globalfalse/ACLbaseline null；原initialize/模型/GUI/OCR/全功能都未通过。

用户确认安装完成并缺截图；新库存证实固定系统文件/登记更新，无安装器身份或重启细节，不补造。当前证据足以继续实际功能复验，使用新VC14.51前置准确登记。下一步原start-portable.cmd、原WB08工作区的synthetic-small-scan.pdf自动重试一次，收完整卡/最新路由与OCR质量截图及对应route.json、两页实际OCR结果。先回普通窗口，不再造/跑初始化探针；旧错误保留、不扩分发/正式/生产状态。
## 11:27 真实窗口扫描OCR显示完成

[两未编辑截图/观察](diagnostics/scan-ui-retest-20261014/observation.json)结果767640B/237eff…8869，历史362053B/485b90…9a05，同为1920×1080，独立直接看像素核转写。synthetic-small-scan.pdf auto最终MinerU3.4.5，03:27:11.608Z完成，总427682ms/整引擎394949ms；抽样1/2 IMAGE_DOMINANT、NO_TEXT_LAYER。两页OCR49/45字=94、文本层0、图像100%，空白/乱码/异常0，评分块12/12、平均token99.8/最不确定91.4/困惑度1.00/低置信页无。该概率不是人工准确率，也不是模型性能门槛。

历史保留03:27最新成功与前一天14:32:54.489/13:58:43.796两失败，MODEL_LOAD_FAILED与回退INVALID_RESPONSE仍可见。UI局部完成成立，截图没有source/material/workspace/job绑定及两页正文坐标/清理；普通入口为请求流程，未由图片单独证明。不升OCR完整单项或全功能，不更新原24项历史通过数。

先从T机已知Case cfea0e20-aa31-4b06-967f-53afd1ff32bf的02_解析中间产物取最新route.json与对应ocr.json/ocr-complete.json（按11:27完成与源SHA120ef7…82828核对），不取整案件或其他工作区。原文件保留；取出后可依次docx-structure、docx-merged-table、doc-08自动解析各一次并留具名卡/历史。此刻只继续解析测试，正文/敏感识别/律师复核、人工处理、发布签署/重启/授权及失败恢复尚待。旧原件/工具/产品/模型不变，许可仍未核定。

## 2026-10-14 扫描三JSON与格式观察实收

2026-10-14实收扫描三JSON：OCR4200B/SHA7b3dd4…c3d30，route dccf7b40与OCR job25f4152b及工作区/材料/源SHA闭合；两页12段49+45=94逐字符合固定合成oracle，当前schema及坐标仿射算术核对通过。document.md与两页PNG、页面实际对齐、材料登记及本任务清理仍待，不提升OCR完整项。结构DOCX与doc-08窗口MarkItDown完成；合并表格截图INTERNAL_ERROR，该固定fixture原为UNSUPPORTED_DOCX_STRUCTURE预期负例，本地重现既有worker泛化码，目标失败raw待核，提示可理解性改进待办。细节及精确原件见 diagnostics/scan-output-and-format-20261014/receipt.json。三个目标扫描引用资产/其他格式route及document.md待补；T机仅取已知合成case的02_解析中间产物目录，保留GUID子目录，不混放同名文件，再进入03律师复核。结构拒绝依据原T03.3能力边界和本地私有worker复现解释；目标原始负例记录待补，本地记录capturedSummaryOnly=true，不作目标验收。改善泛化提示登记为本轮后待办，无产品或冻结件修改。
