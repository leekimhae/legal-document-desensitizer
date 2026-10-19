# WB-07：依赖退出与隔离 DOCX 转换设计

日期：2026-10-19。状态：用户已批准设计并授权细化实施计划；生产实施仍须按第 7 节审阅计划与选择执行方式，不构成正式验收或分发批准。
用户已批准的方向：PDFium 先做证据复核，Mammoth.js 先验证转换可行性；必要时再评估受控自建。
本设计保持现有功能范围。具体结果登记于 [本轮验收](../../verification/WB07-重新收口与依赖替换验证-20261019.md)，不在此预写测试结果或工期。

## 1. 目标、范围与已有约束

- 目标是从两个交付运行时退出 Python Mammoth/cobble，同时保留普通 DOCX、HTML、TXT、文字 PDF 与现有 PDF OCR 的既有边界。
- PDFium 首选补齐现有二进制的可追溯材料；替换或自建是证据路线不足后的备选，不是本设计批准即启动的大规模构建。
- 工作起点为当前源码及其实际依赖身份；保留已有 25 项 tracked dirty、未跟踪证据和暂停工作，不将其归入本任务提交。
- WB-08、T 电脑现有包、修复包及回执继续作为原有代际记录保存；不覆盖、不据本次探针提升原包状态。
- `functionalAcceptance=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`；WB-09 仍未就绪。
- 只在各自验证范围内登记结果；转换可行性、隔离验证、许可材料完整性、包验收和整体验收分别记录。

当前 `markitdown_adapter.py` 会先加载包含 DOCX 在内的四个 converter，再按格式转换；直接移除 Mammoth 会影响其他格式的导入。
现有适配器测试把网络、插件发现、`subprocess.Popen` 与 `os.system` 作为禁止能力；JS 接入必须保留禁止通用派生进程的含义。
现有宿主只校验/授权固定 Python 与依赖树；AppContainer 无网络 capability，Job 禁止 breakaway，并承担超时、取消与清理。
MinerU 初始化另有 Python audit hook 禁止进程派生；它实际选用 `mineru_vl_utils` 的 Transformers 路径，而完整 MinerU 包仍声明 Mammoth 依赖。

## 2. 推荐方案与替代成本

| 方案 | 结论与成本 |
| --- | --- |
| 受控 JS worker 完成 DOCX→HTML，现有 Python 完成 HTML→Markdown | 推荐。复用现有转换语义和预检；增加固定 JS 运行时、原生双 worker 生命周期、协议和供应链维护。 |
| Python 直接启动 Node，或由 Main/Renderer 解析 DOCX | 不采用。前者改变现有禁止通用 subprocess 合同，后者使原文解析越过现有隔离边界。 |
| 自建 DOCX 解析器或维护完整 MinerU Office 转换分支 | 暂不采用。标题、编号、表格、脚注等语义及安全面需长期维护，超出本轮最小依赖退出目标。 |

推荐方案中的 JS worker 是受限组件，不新增用户可选脚本、URL、解析插件、网络服务或通用运行命令。
PDF-only MinerU 运行时不接收 DOCX，也不为清除其 Mammoth 引入第二套 JS 桥接；它采用第 5 节的独立依赖表达。

## 3. DOCX 数据流、身份与错误合同

1. Main 沿用材料授权、原件身份、作业目录和超时合同，只发送现有受控请求与元数据。
2. 原生宿主为 DOCX 作业创建同一 AppContainer/Job 内的 Python controller 与固定 JS worker；宿主创建私有继承管道。
3. Python 继续从获授权句柄读取有界原件，复核身份和原始 SHA-256，执行现有 `_preflight_docx`；不提供任意进程启动入口。
4. 预检后的原始 DOCX 字节通过私有管道送给 JS；JS 只接受固定协议帧，不接收路径、URL、命令、模块名或运行参数。
5. JS 返回有界 UTF-8 HTML 和固定警告码/计数；Python 用既有 `HtmlConverter` 转 Markdown，并执行输出大小及空结果检查。
6. Python 沿用内部原子写入；对 Main 仅返回允许的元数据。来源哈希始终是原始 DOCX 哈希，不替换为 HTML 或 Markdown 哈希。

宿主按已验证请求的 jobId 建立唯一 task context，固定两个 PID、同一 SID/Job handle 与专用匿名管道；端点只继承给所属 worker，不能由请求传入或通过名称发现。
宿主生成每作业随机 channel nonce，经私有 bootstrap 绑定协议版本/jobId/阶段/端点；帧严格检查这些绑定、长度与原件 SHA，响应错配即终止整个 Job。
原始 DOCX 与 HTML 直接在两个 worker 的专用管道传输；Main 和 Renderer 不接收、代理或记录其载荷，Python 仅使用宿主已创建的端点。
适配器按实际格式加载必要 converter；DOCX 使用新的 HTML 阶段，不再导入 Python `_docx_converter`，其他格式保留现有接口和行为。
`ConversionResult` 保留 `format=docx`、原始 `source_sha256` 与明确的新适配器版本；HTML 中间态不作为用户材料、发布文件或 Agent 数据。
JS stdout 仅用于私有协议；stderr 与异常正文不得转送 Main、日志或用户界面。外部只输出固定错误码，警告信息不包含原文或路径。
不认识的语义警告须命中显式允许列表，否则转换失败；不能以成功 Markdown 掩盖不支持结构或文档内容丢失。
对零警告但未保留内容的结构仍须独立预检并明确保留或拒绝；不得将零警告作为内容完整性判据。

## 4. 隔离、限额与生命周期

- Node 可执行文件、JS 入口、Mammoth.js 及所有生产依赖必须固定版本/字节/SHA-256；禁止运行时 npm、动态下载或从 PATH 寻找程序。
- 新运行时纳入宿主来源校验、禁止重解析点/越界检查、只读 ACL 与句柄固定；任何校验失败均在接触原件前终止。
- 两个 worker 由宿主直接创建，使用同一无网络 capability 的 AppContainer、非 breakaway Job 和最小继承句柄集合。
- DOCX Job 限定两个固定 worker 的进程预算；不放宽 MinerU audit hook，也不向 Python 或 JS 暴露通用子进程/命令执行能力。
- JS 不授予额外文件系统访问；包加载使用只读安装树，输入输出走私有管道，临时数据仅允许既有作业隔离区。
- 保持原始输入 32 MiB、DOCX 成员 2048、总展开 64 MiB、单成员 16 MiB、压缩比 200 与 Markdown 32 MiB 限制。
- 新 HTML 中间态上限 32 MiB；协议头含严格长度，超限、截断、额外帧、非法 UTF-8、重复终止帧均固定失败。
- DOCX 两个进程共用现有普通通道 2 GiB Job 内存、单进程 1 GiB 与 CPU 限额；不得按 worker 分别翻倍资源额度。
- 使用原作业总期限，不给每个阶段重新计满超时；取消/超时/任一 worker 崩溃均终止整个 Job 并等待两个 worker 退出。
- 仅在确认进程树归零后移除临时目录、运行时 ACL 和 AppContainer profile；清理不确定不得报告成功或继续放开写入口。
- 并发作业仍使用各自 SID、管道和目录，沿用现有 ACL 生命周期锁；不得跨作业恢复或清除兄弟作业授权。

## 5. 两个运行时的依赖退出

MarkItDown 运行时改为保留实际使用的上游格式依赖；移除 `docx` extra 对 Python Mammoth 的要求，DOCX 功能由产品适配器承担。
重新计算闭包后移除 Mammoth/cobble 的 wheel、展开文件、旧许可证副本及分发清单；其他依赖只在确认无有效引用后退出。
不能只删除文件而保留原 `markitdown[docx,pdf]` 声明；工具、requirements、锁、SBOM 与产品格式列表必须表达不同的依赖/功能概念。

MinerU 使用明确命名的产品 PDF-only 派生 profile，保留原模型、CPU Transformers、`mineru_vl_utils` 和实际 PDF 渲染/图片依赖。
推荐从运行时根集合移除完整 `mineru` wheel 及其 Office 入口，以 profile 显式列出所选依赖；不删除或篡改上游 `Requires-Dist` 来假装原包闭包完整。
保留未修改上游 wheel 的原始身份和许可证；派生 profile 独立记录基线 MinerU 版本、选中模块、删除项、显式根、差异与构建工具摘要。
现有 `version('mineru')` 校验改为 profile 身份与实际组件版本校验；不能保留一个仅用于满足版本查询的伪造上游 dist-info。
锁工具同时校验 profile 根闭包与禁止项；最终打包实际文件、wheel 缓存和嵌套归档中均不得残留 Python Mammoth/cobble。
若真实 OCR 仍引用完整 MinerU 模块，先登记具体引用并调整 profile；不可用 mock、静态未命中或初始化成功代替实际 OCR 证明。
派生 profile 不改变模型、正式案件 synthetic-only 门禁、置信度、坐标、表格、图片资产与来源绑定；任何变化须独立评审。

## 6. PDFium 证据路线与备选

证据分别登记：已核二进制身份、已核官方来源对应、已收授权/通知文件、与精确构建相匹配的通知集合完整性。
已有官方 wheel 来源、文件 SHA 和 full notices 可支持来源/已收材料项；不能单独推导通知完整或准予分发。
第一补证是核对上游同构建/同版本的完整通知超集及构建材料，记录覆盖映射、差异、缺口和来源摘要；有余项也须解释可归属性。
完整超集必须有可追溯的覆盖依据，不能仅因体积更大或文件名含 full 即判定完整；构建配置无法对应的项登记为 unknown。
只在精确构建的必需文本、版权归属、第三方覆盖和分发位置均可核对时，该证据项才记 pass；剩余未知项不提升为 pass。
可使用官方发布物、源码/构建清单、完整通知包与可复现差异证据，不把等待上游个人回复设为唯一前提。
若补证仍不能闭合，提出固定源码、工具链、构建选项及通知收集规则的受控自建方案，另经书面评审后启动；本轮不承诺大构建。
自建会引入二进制差异、性能、字体/图像渲染、OCR 坐标及通知再核成本；不能沿用旧 DLL 的验收结论。

## 7. 正式实施进入条件与完成定义

进入条件：用户审阅并批准本书面设计；再形成书面实施计划并由用户选择执行方式；不得将方向批准或可行性探针当成这些批准。
本轮候选为 npm Mammoth.js 1.13.0，使用现有工具 Node 24.19.0；正式接入须另钉定官方 win-x64 Node ZIP/SHA/许可证并独立验证，工具可用不等于交付运行时已合格。
探针仅取官方 npm tarball 的 `mammoth.browser.js`，在 scratch 以 `.cjs` 加载；HTML converter 重用 MarkItDown 0.1.7 精确 wheel 与锁中必要依赖，不修建当前缺失的旧产品运行时。
进入计划前核对候选生产依赖树、许可材料与字节锁定方式；浏览器 bundle 仍须审计所含依赖，不能按没有 npm install 推断零传递依赖。
探针收据为 `artifacts/WB-07/reentry-20261019/docx-probe-results.json` 与 `docx-probe-sources.json`；转换失败或关键语义差异须先作决定，不默认候选已经通过。
当前探针仅为 `conversion feasibility only`：不构成 AppContainer、生产桥接、离线、取消/清理或分发许可验收。

- 转换 DoD：现有八个 DOCX 正/负例、TXT/HTML/文字 PDF 回归保留；原件 SHA、格式、输出及错误合同逐项可核对。
- 语义 DoD：新增合成的页眉/页脚、脚注/尾注、批注、嵌套列表、图片/文本框、内部/外部链接案例；先登记旧行为，再断言保留或明确拒绝。
- 安全负例：ZIP 穿越/重名/符号链接/宏/高压缩比、DTD/实体、外部文件/图片、修订/合并/altChunk、超限 HTML、畸形/截断协议均固定拒绝且不泄露原文。
- 隔离 DoD：真实 Windows 验证两个固定 worker 的 SID/Job、网络拒绝、未授权文件拒绝、任意子进程拒绝、取消/超时/崩溃排空和无 ACL/profile/临时产物残留。
- OCR DoD：派生运行时真实初始化并执行现有合成扫描 PDF/图片与表格案例，核对文字、页码、坐标、置信度、资源限额、取消和内部产物来源。
- 供应链 DoD：两个最终运行时与候选包实际归档均无 Python Mammoth/cobble；JS Mammoth 独立列示，闭包、哈希、SBOM、NOTICE、许可证及 PDFium pass/unknown 分项一致。
- 交付 DoD：适用回归、typecheck/lint/schema、正式构建、包内实测及来源绑定证据完成后才生成候选；T 干净机与整体门禁按其实际结果单独登记。
- 上述每项必须记录命令、退出码、来源/包摘要、清理和限制；未运行、超时、取消、跳过及未知不得写为通过。

## 8. 更新范围、回退与交接

实施会涉及适配器/worker、原生宿主与固定私有协议、运行时校验、`tools/markitdown`/`tools/mineru` 的 profile/锁/离线工具及对应测试。
同时更新 requirements、运行时锁、SBOM/NOTICE/许可证、离线包清单、`tools/windows` 构建输入和原生 pin、产品打包清单及依赖证据；禁止只改正文代码。
源码绑定的既有验收材料仅按实际影响重新验证或明确过期，不重写历史失败、不复用错误代际；导航、任务状态和操作日志由主任务统一维护。
每个完成变更包含对应测试与本地 Git commit，按明确文件清单提交；不推 GitHub，不使用全量暂存收走原有脏文件。
回退以本任务提交与独立候选目录为单位：撤回新适配器/profile/宿主组合，恢复原配套运行时与 pin，不能混搭新宿主和旧锁。
原有候选及 T 包保持可取用；回退也不等于其分发获准。若探针/派生 OCR/证据路线失败，保留结果并回到相应决策点，不静默切换解析器或启动自建。
本文件由独立审阅检查隔离可行性、身份闭环、负例、两个运行时退出和 PDFium 证据口径；实际结果在相邻验收记录交接。
