# T04.2 MinerU 适配器实施计划

> 使用 superpowers:subagent-driven-development：Python 加载适配器与原生宿主分别实现，主任务负责协议、Main 服务、真实验收和最终集成；独立审查后本地提交。

**Goal:** 把 T04.1 固定 CPU 环境接入真实受监督进程，交付隔离、阶段进度、错误归一化、取消/超时与恢复。

**Architecture:** 复用已确认 ADR-002/003 的 Main → 固定 Windows AppContainer/Job 宿主 → 单任务 Python。MinerU 宿主使用独立的编译期配置，固定运行时和加载 worker，不接受任意程序或参数；Main 与普通文档服务共用严格帧和监督机制。

**Tech Stack:** TypeScript/Zod、C#/.NET Framework64 Win32、Python 3.12.10、MinerU 3.4.5 CPU 固定闭包。

**Spec:** `docs/research/T00.5-架构决策记录.md` ADR-002/003；任务书 T04.2；T04.1 `references/mineru/advisory-policy.json`。

## 范围与裁定

- Ruling: 用户明确要求继续完成既有任务，ADR 已明确 MinerU 的进程架构；按已有批准实施接线与固定资源配置，不另建 HTTP 服务或更改信任边界。
- Ruling: T04.1 的维护限制继续有效。T04.2 真实加载固定模型并构造 MinerU 客户端，结果只表示适配器初始化完成；不接受案件路径、PDF 或任意模型，生产 OCR 仍关闭。扫描 PDF、页码坐标和正式案件输入审核属于 T04.3 前置门禁。
- Ruling: 延续本会话独立功能分支、相同安装目录，避免复制大型模型。保留用户现有未跟踪的文档锁文件。
- 固定 MinerU 单进程内存 12 GiB、Job 总计 14 GiB、最多 2 进程、CPU 50%；普通文档限额不变。运行超时上限 840000 ms，原生准备最多 600000 ms、清理最多 180000 ms；清理必须完成才返回。
- 不改 T04.1 锁或离线包，不升级依赖，不借用 MarkItDown 包；脚本在单独适配器目录，原生宿主校验全部脚本和模型。

## 冻结接口

请求为既有 v1 身份字段加 `method:'mineru.initialize', params:{}, timeoutMs`；只允许 Main 构造。结果为 `{engine:'mineru',state:'ready',device:'cpu',modelRevision:'bff20d4ae2bf202df9f45284b4d43681555a97ed',productionReady:false}`。

进度阶段 `starting`、`checking`、`loading-model`、`ready`，百分比为阶段完成度，不伪造 OCR 页进度。固定错误增加 `RUNTIME_INTEGRITY`、`MODEL_LOAD_FAILED`、`ISOLATION_REQUIRED`、`MEMORY_LIMIT`；继续使用 `CANCELLED`、`TIMEOUT`、`PROTOCOL_ERROR`、`TRANSPORT_ERROR`。异常正文、路径和第三方日志不得进入协议。

Main 新增 `MineruService(installRoot, recoveryRoot)`，`initialize({timeoutMs?}, {signal?,onProgress?})`、`recover()`、`close()`。每作业新 profile，当前目录为该 profile Temp；只授权固定运行时，不授予案件目录。共享监督接口仅新增可信的准备/清理期限配置。

## 可独立验收的任务

- [x] Python：`python-core/desensitizer_core/mineru_adapter.py` 与 `mineru_worker.py`。先测试严格请求、取消/超时、固定错误、日志隔离和生产门禁，再实现固定文件校验、AppContainer+Job 检查、受控模型加载与 MinerUClient 构造。单元测试采用合成替身；另有真实 Torch 导入回归，完整模型加载单独执行。
- [x] 原生：共享 `SidecarHost.cs` 通过编译期引擎配置支持独立 `MineruHost.exe`；固定脚本与依赖、限额、模型大文件、只读 ACL、恢复。先增加配置拒绝/结果协议测试，再构建；原普通文档配置和行为保留。
- [x] Main：扩展严格 v1 Schema 与方法匹配，新增 MineruService、错误映射和可信监督期限。先覆盖跨方法结果、未知字段、错误正文、进度倒退、并发/关闭和生命周期测试，再实现。
- [x] 真实验收：Windows 无网络 AppContainer 下加载固定模型和客户端；取消、超时、异常退出、主通道断开、重复恢复和撤权/profile 清理均验证。记录实际耗时、资源限额和源码哈希。
- [x] 交付：静态检查、构建、全产品/Demo 回归 292/292 通过；发生具体失败仅定向修复复测。更新任务书、验收记录和对应契约测试；完成独立审查，本地提交交付，不同步 GitHub。

## Windows 兼容性验证

- 真实 Torch 导入回归证明：另一线程阻塞读取 stdin 会导致导入不返回。改为单一读取线程使用 PeekNamedPipe 查询可读字节，再执行短读；原超时用例与取消、断管测试通过。模型构造在解释器主线程执行。
- 受限环境无用户身份变量，PyTorch 默认缓存路径会触发 getpass/pwd 导入失败。缓存固定在原生宿主指定的作业 Temp/torch-cache；不继承宿主用户名，不修改只读模型树。针对实际缓存路径函数的回归先失败后通过。

- 内存限额裁定：真实 F32 权重加载在 8 GiB 进程上限下，提交内存达到 8,568,729,600 字节后发生原生访问冲突；小型相同 dtype 转换正常。固定上限调整为单进程 12 GiB、Job 14 GiB，保持 2 进程和 CPU 50%。这属于 CPU 模型初始化的资源预算，不放宽网络、文件、程序选择或生产案件门禁。原生合成测试直接查询 Job 实际限额，避免仅凭配置文本验收。

- 离线审计裁定：仍在执行前拒绝全部外连、DNS、URL、bind 和进程启动。仅被拒绝的本地能力探测允许依赖自行回退；实际外连意图即使被依赖吞掉仍阻断就绪。独立导入诊断确认原误报来自 Windows 版本命令探测和 urllib3 IPv6 探测。

- 独立审查收尾：补齐 DNS 反查、主机名和 UDP 发送审计；并发恢复调用统一返回固定错误，防止原始路径异常泄漏。先失败后通过的回归与最终真实模型加载均验证。
- 普通通道并发裁定：与 MinerU 共用 ACL 互斥锁时，原 30 秒清理截止会早于实际撤权结束。只将普通通道清理等待调整为 120 秒；50 秒等待及最终硬截止回归通过，真实 TXT/DOCX/HTML/PDF、取消、超时与 PDF 质量交接验收通过。
