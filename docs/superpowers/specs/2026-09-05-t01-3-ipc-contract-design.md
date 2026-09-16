# T01.3 IPC 契约

## 范围和边界

本任务落实任务书的“全部请求响应有 Schema、错误码、取消和超时机制”，并按 T00.5 冻结 sidecar 长度帧格式。Renderer/Main 实际接入；Main/Python 交付契约和帧编解码，受限进程启动、路径授权和 Job Object 回收由 T03.2 接入。

选择共享 Zod Schema 并导出 JSON Schema，避免 TypeScript 接口只有编译期约束，也避免每个通道独立维护错误和生命周期。固定 Zod 4.5.4；保留已锁定 Electron/React/TypeScript 版本。

## Renderer/Main v1

- 固定 `case-redactor:request:v1`、`case-redactor:cancel:v1` 两个内部通道。每窗口独立注册、独立请求表；Main 校验 WebContents 身份、顶层 senderFrame 和精确受信任页面 URL（允许 hash 路由，拒绝不同路径/query）。
- 窄桥 `window.caseRedactor.getStatus({requestId, timeoutMs})`、`cancel({requestId, targetRequestId})`，不暴露 Electron 原始对象、通道选择、文件路径或事件对象。Renderer 客户端生成 UUID 并把 AbortSignal 转为取消消息。
- 当前唯一业务方法 `app.status`：参数严格为空对象；响应仅含 `application: 'case-redactor'`、`ipcVersion: 1`、`core: 'not-connected'`。不声称 Python 已连接。
- 请求有 `protocolVersion: 1`、v4 UUID `requestId`、方法、参数和整数 `timeoutMs`（1–30000ms，桥默认 5000ms）。取消是独立请求，带自己的 ID 和目标 ID；取消确认 `{cancelled: boolean}` 与原请求终态区分。
- 所有对象拒绝额外字段和类型强制转换。Main 和 Preload 双向校验；Renderer 客户端再检查响应关联 ID。错误只含固定码和固定中文说明，不回传异常、路径、原始参数或 stack。
- 错误码：INVALID_REQUEST、UNSUPPORTED_VERSION、UNKNOWN_METHOD、FORBIDDEN、INVALID_RESPONSE、INTERNAL_ERROR、CANCELLED、TIMEOUT、DUPLICATE_REQUEST、RESOURCE_LIMIT、TRANSPORT_ERROR、PROTOCOL_ERROR。
- 每窗口最多 32 个执行中处理器（跨页面生命周期共享）；每页面最多 4096 个业务请求 ID，另保留最多 4096 个有效取消 ID，不驱逐旧 ID 后允许重放。无效目标取消返回 cancelled=false，幂等且不占预算；有效取消不消耗业务请求配额，因此配额耗尽后仍能取消已接纳的工作。页面提交新导航后重建 ID 生命周期，被阻止的导航不重置任何状态。取消/超时即停止向用户交付结果并 AbortSignal 通知处理器；未响应 abort 的处理器跨重载继续占执行槽。最终只结算一次，迟到结果丢弃。
- Main 负责权威截止时间，Preload/Renderer 有本地等待上限。页面重载、窗口销毁、Renderer 崩溃会取消该页面任务。异步处理器必须配合 AbortSignal；同步阻塞和进程树终止需后续受限 sidecar 监督器。

## Main/Python v1

- 每帧 4 字节无符号大端正文长度，后接严格 UTF-8 JSON；正文 1–1048576 字节。半包、粘包均支持；非法 UTF-8、零/超长长度、截断、非法 JSON/Schema 后关闭解码器，禁止继续复用。
- 版本与 Renderer 协议独立。消息有 `protocolVersion`、`requestId`、`jobId`、`caseId`；进度/终态有从 1 开始的连续 `sequence`。v1 当前仅批准无文件能力的 `core.status` 请求；业务 payload 在对应任务添加精确 Schema，禁止任意 record 作为逃生口。
- 消息类型：request、progress、result、error、cancel。取消带 CANCELLED/TIMEOUT 原因，目标使用原 request/job/case 三元组。取消宽限期内，合法在途进度仍校验顺序并丢弃展示结果，合法错误终态可结束，但对上层保持本地 CANCELLED/TIMEOUT 结果；成功终态仍拒绝。终态后任何消息、跨任务引用、重复或跳号都失败关闭。
- Schema 冻结取消宽限期为 1000ms；未来 T03.2 在宽限期后仍无终态时回收 Job Object。T01.3 不启动无沙箱生产 Python，不声称已实现 OS 级强制终止。

## 验收

先以行为测试证明缺失，再实现：畸形请求/响应、额外字段、版本/方法、关联 ID、私密错误不外泄、重复/跨窗口取消、超时/取消竞争、迟到结果、资源上限及生命周期清理。帧测试覆盖拆包、粘包、大小、UTF-8、JSON、顺序和终态。

真实 Electron 验收使用生产 preload 和窗口，验证正常状态、非法请求、真实取消/超时、越权页面拒绝、窄桥和安全参数，记录截图、源码哈希和运行时版本。测试用延迟/异常处理器只在验收入口注入，不开放生产调试方法。重跑 T01.2、安全和既有全量测试后本地提交。

参考：
- https://www.electronjs.org/docs/latest/tutorial/ipc
- https://www.electronjs.org/docs/latest/api/context-bridge
- https://www.electronjs.org/docs/latest/tutorial/security
- https://zod.dev/api
- https://zod.dev/json-schema
