# WB-07 隔离 DOCX 与候选集成 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用受隔离的 Mammoth.js 替代 Python DOCX 依赖，并在两个运行时完成退出后生成可核验的候选包。

**Architecture:** 原生宿主在同一 AppContainer/Job 内直接创建 Python controller 和固定 JS worker；原文与 HTML 走两者私有管道。Python 保留原件预检、HTML→Markdown、输出及来源身份合同；Main 不代理原文。

**Tech Stack:** Windows x64、C# Win32、CPython 3.12.10、Node 24.19.0 候选、Mammoth.js 1.13.0 候选、MarkItDown 0.1.7、Node test/unittest。

**Spec:** [已批准设计](../specs/2026-10-19-wb07-dependency-exit-design.md)。状态：计划待审阅，生产实施未开始。下文命令和预期均为未来执行要求。

## Global Constraints

- `functionalAcceptance=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`；WB-09 仍未就绪。
- 保持原始输入 32 MiB、DOCX 成员 2048、总展开 64 MiB、单成员 16 MiB、压缩比 200 与 Markdown 32 MiB 限制。
- 新 HTML 中间态上限 32 MiB；协议头含严格长度，超限、截断、额外帧、非法 UTF-8、重复终止帧均固定失败。
- DOCX 两个进程共用现有普通通道 2 GiB Job 内存、单进程 1 GiB 与 CPU 限额；不得按 worker 分别翻倍资源额度。
- CPU 保持现有 50%；仅 DOCX Job 收紧为两个固定 worker。非 DOCX 与 MinerU 的既有资源合同不扩大。
- 使用原作业总期限；取消、超时、任一 worker 崩溃均终止整个 Job，进程树归零后才撤 ACL/profile 和清理。
- 不放宽 Python 通用 subprocess/网络/插件禁令，不新增公开 IPC 载荷，不扩大 Main 现有 1 MiB 帧上限。
- Node ZIP、bundle 和所有内含依赖须锁定字节、来源及许可；工具 Node 可用不等于交付合格。
- 每个任务只暂存明确文件并创建本地 commit；不推 GitHub，保留旧包、失败回执和既有脏文件。
- 每个任务提交前更新 `docs/操作日志.md` 最新条目和 `docs/verification/WB07-重新收口与依赖替换验证-20261019.md` 的实际结果；除任务列出的路径外，明确暂存这两份记录，不收取其他工作。

## Review Focus

1. 零 warning 的页眉/批注仍可能丢失：JS-03 用结构预检明确拒绝，不能靠 warningCount 判完整。
2. 子进程已创建一半就失败：JS-02 终止并回收已创建者，不留下 ACL/profile。
3. 并发作业串线或重放旧帧：JS-01/02 校验 nonce/jobId/SHA/阶段与各自管道。
4. Python 成功但 JS 已崩溃，或取消与成功竞态：JS-02 只有双进程排空后才允许成功。
5. 依赖 ZIP 合格但 full ZIP 漏法律材料或藏有旧 wheel：REL-01 对三个实际归档逐成员及嵌套归档核验。

---

## 执行入口、文件责任和依赖

实施前读本计划和设计，查看 Git/附属 worktree。优先复用合适的干净工作树；否则从本计划提交后的 HEAD 建受管理 worktree。原目录 25 项 tracked dirty、未跟踪证据与 WB-08 包不迁入本任务提交。记录源码树摘要、工具版本、输入字节和候选根；缺失旧 MarkItDown 不触发旧运行时重建。

| Task | Requires | Owner |
| --- | --- | --- |
| PDF-01 | none | [PDF-01](2026-10-19-wb07-pdfium-evidence.md#pdf-01) |
| PDF-02 | PDF-01 | [PDF-02](2026-10-19-wb07-pdfium-evidence.md#pdf-02) |
| JS-01 | none | [JS-01](2026-10-19-wb07-docx-worker.md#js-01) |
| JS-02 | JS-01 | [JS-02](2026-10-19-wb07-docx-worker.md#js-02) |
| JS-03 | JS-02 | [JS-03](2026-10-19-wb07-docx-worker.md#js-03) |
| OCR-01 | none | [OCR-01](2026-10-19-wb07-mineru-profile.md#ocr-01) |
| OCR-02 | OCR-01 | [OCR-02](2026-10-19-wb07-mineru-profile.md#ocr-02) |
| REL-01 | PDF-02, JS-03, OCR-02 | [REL-01](2026-10-19-wb07-docx-worker.md#rel-01) |

PDF、JS、OCR 可做只读盘点/合成单测并行；修改共享锁、SidecarHost 或同一候选树时串行。所有真实原生测试串行取得 `Global\CaseRedactor.SidecarAcl`；OCR 重负载不与原生验收并跑。

| Create/Modify | Responsibility |
| --- | --- |
| 新建 `desktop/docx-worker/{worker,protocol}.cjs`、`tools/docx/{lock,prepare}.mjs`、`references/docx/{runtime-lock.json,sbom.cdx.json,NOTICE.md,licenses/}` | 固定 worker、协议、Node/bundle 来源与许可、只读运行树 |
| 新建 `python-core/desensitizer_core/docx_channel.py`、`desktop/native/DocxChannel.cs` | 同一版本的私有帧和 bootstrap；不提供可调用 spawn 接口 |
| 修改 `desktop/native/SidecarHost.cs`、`tools/windows/build-{sidecar,mineru}-host.mjs` | 固定双进程创建、校验根/pin、共同生命周期 |
| 修改 `python-core/desensitizer_core/{markitdown_adapter,markitdown_runtime,sidecar_worker}.py`、`tools/markitdown/{lock,prepare,bundle}.py` | 私有接线、按格式加载、无 Python DOCX 的运行时闭包 |
| 修改 `references/markitdown/{runtime-lock.json,sbom.cdx.json,NOTICE.md,supplemental-licenses.json,offline-bundle.json}`、`python-core/requirements-markitdown.lock` | 真实闭包、法律材料与离线包，不保留已退出依赖副本 |
| 修改 `tools/portable/{profile,build-portable}.mjs`；新建 `tools/wb07/release_audit.py` | 双候选包白名单、来源绑定与实际归档核查 |

花括号仅为同目录文件清单，每个任务下列出测试；不要求新建无用文件。新增原生文件必须进入两个 build 脚本的编译输入与 pin，不能依赖目录自动拾取。

<a id="js-01"></a>
### JS-01：固定 worker、来源锁和私有协议

**Files:** 创建上表 docx-worker、docx 工具/参考文件和 `docx_channel.py`；测试新建 `tests/product/docx-worker.test.mjs`、`python-core/tests/test_docx_channel.py`。

**Interfaces:** `FrameContext(version:int, job_id:str, nonce:str, source_sha256:str)`；Python `exchange_docx(read_fd:int, write_fd:int, context:FrameContext, data:bytes, deadline:float) -> tuple[str, tuple[str,...]]`。JS `decodeFrame(buffer:Buffer, context:object, phase:string):object`、`convertDocx(data:Buffer):Promise<{html:string,warningCodes:string[]}>`。`deadline` 是宿主总期限映射到 Python monotonic 的剩余预算，不逐阶段重置。

- [ ] 编写帧负例：`assertRaises(ChannelError, exchange_case, case)`，cases 含 nonce/jobId/SHA/阶段不符、截断、尾随帧、重复结束、非法 UTF-8、HTML `32*1024*1024+1`；合法中文分块结果 `assertEqual(html, expected)`。JS 写 `assert.rejects(() => convertDocx(externalImage), {code:'EXTERNAL_RESOURCE_DENIED'})`，并验证原文/路径不出 stderr。
- [ ] 运行红测：`node --test tests/product/docx-worker.test.mjs` 和 `.runtime/python/python.exe -I -B python-core/tests/test_docx_channel.py -v`；预期缺少模块/实现的 FAIL，保存 exit，不以环境缺输入充当行为红测。
- [ ] 实现协议：u32BE JSON 头长度（1..4096）后跟严格 UTF-8 JSON 和 `payloadBytes` 个原始字节；固定字段 `version=1,jobId,nonce,phase,sourceSha256,payloadBytes,warningCodes`。nonce 为宿主生成 32 随机字节的 64 字符 hex；单请求 `docx`、单响应 `html`，未知/多余字段与阶段拒绝，读写支持部分管道 I/O，内容不得进入外部错误。
- [ ] 实现 `lockDocxInputs(inputs:object):object` / `prepareDocxRuntime(lock:object,destination:string):void` 于 `tools/docx/{lock,prepare}.mjs`：维护期核实官方 Node win-x64 ZIP/SHA、npm integrity、bundle 与内含依赖来源/许可证；生成完整文件 SHA 清单。只读候选根 `.task-work/wb07-candidate/docx`，拒绝越界/重解析点/覆盖；Node 固定 `--permission`、所需只读模块根、`--no-addons`，不授予子进程/worker/网络权限。若钉定 Node 不支持或限制无效，停止选型，不忽略开关。
- [ ] 跑同一组绿测及 `node --check desktop/docx-worker/worker.cjs`，预期 exit 0；新增锁测试断言 `assert.equal(loadedNodeSha, lock.node.sha256)`、`assert.equal(unknownBundledLicenses.length, 0)`，缺来源/许可必须失败。
- [ ] 本地提交：仅 `git add -- desktop/docx-worker tools/docx references/docx python-core/desensitizer_core/docx_channel.py tests/product/docx-worker.test.mjs python-core/tests/test_docx_channel.py` 后 `git commit -m "wb07: pin isolated DOCX worker and private channel"`；不纳入候选下载树。

<a id="js-02"></a>
### JS-02：真实双 worker 隔离及共同回收

**Files:** 新建 `desktop/native/DocxChannel.cs`、`tools/acceptance/run-docx-native.mjs`、`tests/product/docx-native.test.mjs`；修改 `desktop/native/SidecarHost.cs` 与两个 host build 脚本；更新 `tests/product/{sidecar-native,sidecar-integrity,sidecar-supervisor}.test.mjs`。

**Interfaces:** C# `DocxChannel.Create(string jobId,string sourceSha256) -> DocxSession`；内部 sealed class `DocxSession` 保存 context、两组句柄和 JS PID。`SidecarHost.Run/ValidateRequest/WatchProcess/Reap/Cleanup` 负责双进程。沿用公共 `started {jobId,pid}` 主 PID 事件；双 PID/SID/Job 只进合成原生验收报告，不扩公共 schema。Python bootstrap 只接固定句柄标识和 JS-01 context，不接路径/命令。

- [ ] 写 `assert.equal(report.workerCount,2)`、`assert.equal(report.sameSidAndJob,true)`、`assert.equal(report.networkDenied,true)`、`assert.equal(report.unauthorizedReadDenied,true)`、`assert.equal(report.spawnDenied,true)`。故障矩阵断言 `processTreeZero && aclRestored && profileRemoved && tempRemoved`；逐项覆盖第二次 CreateProcess/Job assign 失败、JS/Python 任意方崩溃、deadline、取消/成功竞态与兄弟作业仍可运行。
- [ ] 红测运行 `node --test --test-concurrency=1 tests/product/docx-native.test.mjs`，预期当前单 worker/无 DOCX 私有桥导致断言 FAIL；缺运行时/编译器先补前置，不计为安全负例通过。
- [ ] 实现两个固定程序各自“挂起创建→加入同一无 breakaway Job→恢复”，同一零 capability AppContainer、分别最小继承句柄。现有 Run 先起 Python、继承只读 bootstrap 端点；`ValidateRequest` 通过既有 `document.convert`/`format=docx`/`sourceSha256` 校验后，宿主才建 context/启 JS，再转发请求，不能猜格式或由 Python spawn。校验 Node/JS/Python/pin 与 resolved roots 在原文授权前完成；Node 启动耗时计入既有总期限。任意创建/协议/退出故障触发整个 Job 失败，双进程归零后才撤权；保留非 DOCX/MinerU 原逻辑和 1 MiB 公共协议。
- [ ] 运行 `node tools/windows/build-sidecar-host.mjs`、`node tools/windows/build-mineru-host.mjs` 后，串行运行新测试及 `sidecar-protocol/sidecar-supervisor/sidecar-native/sidecar-integrity.test.mjs`，预期全 exit 0；`node tools/acceptance/run-docx-native.mjs` 生成新源码/二进制/运行树绑定的 SID/Job 与清理证据，禁止拿旧 acceptance JSON 代替。
- [ ] 本地提交：明确暂存本任务上述新增/修改文件及新合成验收回执，`git commit -m "wb07: confine and reap both DOCX workers"`。

<a id="js-03"></a>
### JS-03：生产适配器接线、内容边界与 MarkItDown 退出

**Files:** 修改文件责任表中 Python adapter/runtime/worker、MarkItDown 三工具/参考文件/requirements；更新 `tools/office/build-fixtures.py`、`tests/fixtures/T03.3/cases.json`、`python-core/tests/{test_office_text,test_markitdown_adapter,test_markitdown_lock,test_markitdown_bundle,test_markitdown_runtime}.py`、`tests/product/{office-text,markitdown-adapter}.test.mjs`；新建 `python-core/tests/test_docx_semantics.py`。

**Interfaces:** `_load_converters(format:str) -> tuple[type,dict]` 只载所需 converter；`convert_document(data:bytes,format:str,*,docx_channel:BoundDocxChannel|None=None) -> ConversionResult` 保留原调用，DOCX 仅限宿主绑定通道。在 `docx_channel.py` 定义内部 `_bind_docx_channel(bootstrap_fd:int,deadline:float) -> BoundDocxChannel` 和 `BoundDocxChannel.convert(data:bytes) -> tuple[str,tuple[str,...]]`，使用 JS-01 `exchange_docx`。`sidecar_worker.py` 现有授权/原件摘要验证后才读取宿主私有 bootstrap 绑定对象；请求不能指定 fd/context。

- [ ] 写语义与身份测试：`assertEqual(result.source_sha256, sha256(original).hexdigest())`、`assertEqual(result.format,'docx')`；无绑定通道固定失败、非 DOCX 不启动 JS、`assertNotIn('mammoth',sys.modules)` 且无 `_docx_converter` 导入。保留网络/插件/Popen/os.system 禁令，不能删掉原测试求绿。
- [ ] 建新增合成页眉/页脚/批注/尾注/嵌套列表/图片/文本框/内外链接语料；在隔离 scratch 用原锁对应旧 wheel 记录旧行为，不恢复缺失的旧产品树。默认拒绝页眉/页脚/批注/尾注/图片/文本框/内部锚点等未证明完整的结构，沿用 `UNSUPPORTED_DOCX_STRUCTURE`；脚注、嵌套列表、纯文本外链只在内容/顺序/目标逐项 oracle 通过后保留。零 warning 不豁免结构检查。
- [ ] 跑红测 `.runtime/python/python.exe -I -B python-core/tests/test_docx_semantics.py -v`；预期当前静默丢失/缺绑定检查 FAIL。负例加入 ZIP 穿越/重名/符号链接/宏/比例 201、DTD/实体/外部资源、修订/合并/altChunk；预检在发送 JS 前拒绝，错误不含正文或路径。
- [ ] 实现懒加载与预检政策，DOCX→HTML→现有 HtmlConverter，保留 `ConversionResult`、原 SHA、固定错误与内部原子写入；新版本固定为 `markitdown-0.1.7/wb07-docxjs-v1`。未知 warning 失败，允许列表只含已由语料证明不丢内容的固定码，初始为空。
- [ ] 重算实际 MarkItDown 格式闭包，移除 `docx` extra 与 Python Mammoth/cobble；离线 wheel 选择严格匹配闭包，不把 wheelhouse 所有文件打包。以 `prepare(wheelhouse,destination,lock)` 准备新候选树，移除 references 里已退出包副本；保留未修改上游 METADATA，并更新 SBOM/NOTICE/requirements/锁与实际树摘要。为 bundle 新增受控 `--out`，收齐固定 Node/JS 运行树、docx 法律材料及离线 prepare 入口；安装不得借目标机 PATH 的 Node 或在线 npm。
- [ ] 对候选隔离树运行语义测试和 `node --test --test-concurrency=1 tests/product/office-text.test.mjs tests/product/markitdown-adapter.test.mjs tests/product/pdf-routing.test.mjs tests/product/docx-native.test.mjs`，预期原 31 项仍覆盖，新增用例单独计数、全 exit 0；wrapper 不再硬编码“总数只等于31”。现有锁单测读取旧 Mammoth wheel 的固定件改为最小合成 metadata/准确候选输入，缺资产为前置失败，不跳过。
- [ ] 本地提交：只暂存本任务列明源码、测试/fixtures、MarkItDown references/requirements 与新证据，`git commit -m "wb07: route DOCX through JS and remove Python DOCX closure"`。

<a id="rel-01"></a>
### REL-01：实际归档、来源冻结与交付门禁

**Files:** 修改 `tools/portable/{profile,build-portable}.mjs`、`tests/product/portable-package-contract.test.mjs`；新建 `tools/wb07/release_audit.py`、`python-core/tests/test_wb07_release_audit.py`；更新本轮 WB-07 验收、任务书与操作日志。

**Interfaces:** `audit_release(root:Path, archives:list[Path], expected:dict) -> dict` 读取实际文件/归档；输出源码、host/worker/runtime/model/各归档 SHA、依赖闭包、法律材料路径和各项 pass/unknown。消费 PDF-02 `pdfium-evidence-closure.json`、JS-03 固定运行树及 OCR-02 新鲜证据；任一来源代际不符为失败。三个归档为 full、MarkItDown+JS 依赖包、MinerU PDF-only 依赖包，不虚构现有工具有合并依赖包模式。

- [ ] 写实际归档负例：伪装文件名的旧 wheel、嵌套 ZIP 内 Mammoth/cobble METADATA、缺 Node/内含依赖 NOTICE、包间 runtime 摘要不一致、unknown 被提升、归档路径逃逸/炸弹均拒绝；`assertEqual(report.distributionAllowed,False)`。区分许可明确的 **JS mammoth** 与禁止的 **Python mammoth/cobble**，不能只按单词命中。
- [ ] 红测运行 `.runtime/python/python.exe -I -B python-core/tests/test_wb07_release_audit.py -v`，预期缺审计实现 FAIL。
- [ ] 实现受限归档遍历与实际依赖身份核验，full profile 显式纳入 Node/worker/完整 docx 法律材料及两套运行树；离线依赖包也核对同一代际，不以文件名/历史 manifest 代替字节。历史证据保持只读，受影响契约测试改查新代际；不能关闭证据断言或修改旧回执求绿。
- [ ] 完成一次源码静态预检；新实现与输入冻结后执行 `pnpm typecheck`、`pnpm lint`、`pnpm schema:check`、`pnpm test`、`pnpm build`，均须 exit 0；`pnpm test` 已含 native 构建和双遍可复现测试时不额外重复。失败只修相关根因并定点复验，不能把未运行/超时/跳过记通过。
- [ ] 在正式产包前检查所有许可项：PDF-02 或 JS-01 留有 unknown/未收许可则停止正式分发，最多生成明确禁止分发的内部测试包。执行 `node tools/portable/build-portable.mjs --profile full --out releases/wb07-candidate/full.zip`、`.runtime/python/python.exe -I -B tools/markitdown/bundle.py --out releases/wb07-candidate/markitdown-docx-offline.zip` 和 `.runtime/python/python.exe -I -B tools/mineru/bundle.py --out releases/wb07-candidate/mineru-pdf-only-offline.zip`（后两项 `--out` 在 JS-03/OCR-01 实现）；用审计器读取三个实际归档，并在解包后的真实隔离入口复验 DOCX/文字 PDF/OCR/取消/清理。昂贵统一旅程仅在此最终检查点运行一次，不中途反复跑。
- [ ] 登记源码/树/包摘要、所有命令退出码和清理。T 干净机、功能/正式/分发验收及 WB-08/WB-09 各自待验项另登记；本计划和本地包通过不替代它们。最终独立审查通过后明确暂存本任务文件及新证据，`git commit -m "wb07: bind replacement candidate and release evidence"`。

## 停止、回退与审阅

任一隔离/语义/真实 OCR 失败，回到所属任务；不切到 Python 任意 spawn、自研 Word 或自动 PDFium 自建。依赖来源、许可或精确构建仍未知时单列缺口，不宣传 WB-07 通过。重跑已有通过项须有新变更、失败或实际代际变化的理由。

回退以任务 commit 与配套运行树/锁/host pin 为一组，在独立候选目录操作；不得混用新旧宿主或覆盖 T 包。无外部材料意味着可能保留发布缺口，不意味着可伪造材料或免除验证。

自审对应：设计 1–4 节→JS-01/02/03，5 节→JS-03 与 OCR-01/02，6 节→PDF-01/02，7–8 节→REL-01；五项 Review Focus 均有归属测试。执行方式待用户审阅选择；本轮仅交付计划。
