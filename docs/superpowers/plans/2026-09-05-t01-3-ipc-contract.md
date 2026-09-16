# T01.3 IPC 契约实施计划

**Goal:** 实现可校验、可取消、有截止时间的 IPC 边界，冻结 sidecar 帧协议。

**Architecture:** 共享 Schema；纯生命周期核心；Electron 窗口适配和窄 Preload；Renderer AbortSignal 客户端；独立长度帧编解码。

**Tech Stack:** Electron 44.1.1、TypeScript 5.9.3、Zod 4.5.4、Node 内置测试器。

**Spec:** `docs/superpowers/specs/2026-09-05-t01-3-ipc-contract-design.md`

## 约束

只实现 T01.3。使用既有干净工作区就地完成；不接入文件操作、网络或普通权限 Python 子进程。所有业务输入输出和取消确认严格校验，错误不带原始异常。用户已要求直接完成，由当前会话按以下顺序执行并最终本地提交。

## 1. 契约与生命周期

- [x] 在 `tests/product/ipc-contract.test.mjs` 编写畸形输入/输出、取消、超时、重放和上限测试，运行确认失败。
- [x] 在 `desktop/shared/ipc-contract.ts` 定义 request/cancel/response Schema 和静态错误字典；在 `desktop/electron/ipc/dispatcher.ts` 实现 `createDispatcher(handler)`，返回 `request(raw)`、`cancel(raw)`、`dispose()`。
- [x] 验证 `request({protocolVersion:1, requestId, method:'app.status', params:{}, timeoutMs:20})` 超时返回 TIMEOUT 并触发处理器 signal；随后完成处理器不得覆盖终态。

## 2. Electron 和客户端

- [x] 在 `tests/product/ipc-client.test.mjs` 验证窄桥、本地 timeout、AbortSignal、响应 ID 关联和错误清洗，先失败再实现。
- [x] `desktop/shared/ipc-client.ts` 实现 Preload 用 `createBridge(invoke)` 和 Renderer 用 `createClient(bridge)`；窗口适配 `desktop/electron/ipc/register.ts` 注册固定通道和来源检查。
- [x] `preload.ts` 只暴露 getStatus/cancel；`window.ts` 在加载前安装 IPC；添加 Renderer 全局类型声明。

## 3. sidecar 帧与可交换 Schema

- [x] `tests/product/sidecar-protocol.test.mjs` 覆盖 4 字节大端长度、1MiB 上限、流式分包、非法数据和任务状态约束。
- [x] `desktop/shared/sidecar-contract.ts` 定义独立 v1 Schema；`desktop/electron/ipc/sidecar-codec.ts` 实现 `encodeFrame`、`FrameDecoder` 和 `SidecarConversation`。
- [x] 用 `tools/ipc/export-schemas.mjs` 从运行时 Schema 导出 JSON Schema，测试导出文件与运行时来源相符。

## 4. 真实窗口验收和交付

- [x] 独立验收入口和运行器在生产 preload 上完成真实调用、拒绝、取消、超时、来源检查和截图；失败不可留成功证据。
- [x] 更新因阶段推进而过期的已有断言和文档，保持 T01.1/T01.2 结果仍受验证。
- [x] 完成 `pnpm test`、`pnpm lint`、`pnpm typecheck`、生产构建和真实 Electron 验收，检查 diff 和临时文件清理。

最终交付由本地 T01.3 commit 携带本计划、实现、测试和验收证据，不推送。

## 验证记录（2026-09-05）

- 新增 IPC 行为测试 30/30；全量产品测试 57/57，既有 Demo/设计契约测试 75/75。
- 生产构建（含类型检查）通过；真实 Electron IPC 15 项通过；T01.2 安全窗口回归通过。
- 5 份 JSON Schema 与执行时契约一致；截图为 1366×768，已人工查看。
- 独立代码审查及修复复核通过。新增回归捕获并修复了取消配额、在途进度、错误码/说明配对、被阻止导航重置，以及 AbortSignal 计时器清理问题。
- lint 退出码 0；保留原有 `verify-upstream-lock.mjs` 的 no-control-regex 警告。构建另有 Zod 上游注释的两条 Rollup 注解警告，不影响构建与行为验收。
