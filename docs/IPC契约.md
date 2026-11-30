# T01.3 IPC 契约与接入说明

## 交付范围

Renderer → Preload → Electron Main 已实际接入并经过生产构建验收。T01.3 的 `caseRedactor` 桥允许 `app.status` 和取消，返回桌面 IPC 已连接而 Python 核心尚未连接的事实。T02.1 新增独立 `caseWorkspace.request` 桥，允许 create/open/status；T02.2 增加 import-files/import-folder/list-imports。路径由 Main 原生对话框选择，Renderer 不提交路径。解析和发布在对应编号任务增加精确方法及 Schema。

T02.2 导入动作仅处理当前活动工作区，返回材料 UUID、名称、大小、类型、SHA-256、时间及逐项拒绝原因。完整来源路径和文件身份仅写入内部批次清单，不进入 Renderer 摘要。`import-receipt-v1.json` 是磁盘来源记录 Schema；全部导出共 11 个 Schema。导入复制按窗口生命周期检查取消，原生选择器取消不改变已提交材料；已提交结果以磁盘清单为准。写入失败不自动重试，详见 `T02.2-安全导入与哈希.md`。

工作区桥使用 `case-redactor:workspace:v1`，请求/响应源为 `desktop/shared/workspace-contract.ts`，额外导出 workspace-request/response、workspace-manifest/pointer 和 unpublished-pointer 的 v1 JSON Schema。它复用发送者校验，拒绝额外字段、重放和并发操作；窗口重载或销毁后，旧目录选择结果不能开始写入。原生目录选择由用户取消，不套用状态检查的 5 秒超时。固定失败响应不包含原始异常或绝对路径。持久化及范围说明见 `T02.1-固定工作区结构.md`。

共享源为 `desktop/shared/ipc-contract.ts`；`contracts/ipc/` 中的 JSON Schema 由 `pnpm schema:export` 生成，`pnpm schema:check` 检查漂移。采用精确锁定的 Zod 4.5.4。所有对象拒绝多余字段，禁止类型强制转换；仅 TypeScript 类型检查不足以授权调用。

## 前端调用

左侧「本机项目」使用 `window.caseProjects.request`。清单仅返回案件 ID、案件代号、发布目录短名及项目状态。复制和移除只接受项目 ID。复制由主进程写剪贴板，成功结果仅含 `{ copied: true }`。移除由主进程显示系统确认框，取消仅返回 `{ cancelled: true }`。确认移除后返回当前工作区摘要，移除当前案则返回 `{ workspace: null }`。点击项目沿用工作区桥的 `open-registered`。

步骤 05 使用 `window.caseRestore.request`。只读动作 `list-cases` 返回本机合法工作区的 ID、案件代号、创建及更新时间、复敏状态和已确认代称种数。选案只影响步骤 05。每次复敏均由主进程按所选 ID 重新核验案件存储与映射。需要解锁映射或迁移旧案时，用户可显式打开该项目。工作区桥的 `open-registered` 动作只接受项目 ID，复用打开工作区的会话切换和任务回收流程。

文件输入动作 `batch-files` 与 `batch-folder` 通过原生选择器取文件和私有输出目录。每份报告只返回源文件名、输出文件名、成功还原处数、歧义和未匹配种数、处理状态与安全错误码。粘贴模式的 `text` 返回用户主动要求在本机查看的还原正文，`save-text` 返回新文件名。字段与长度约束见[复敏契约](../desktop/shared/artifact-restore-contract.ts)。

推荐使用 `desktop/renderer/src/ipc.ts` 的客户端；AbortSignal 留在 Renderer 内，转换为普通取消消息，不跨 contextBridge 传递。

```ts
import { applicationIpc } from './ipc';

const controller = new AbortController();
const pending = applicationIpc.getStatus({
  timeoutMs: 5_000,
  signal: controller.signal,
});
// 用户取消时：controller.abort();
const response = await pending;
if (response.ok) {
  // { application: 'case-redactor', ipcVersion: 1, core: 'not-connected' }
  console.log(response.result.core);
} else {
  // UI 按固定 error.code 分支，展示经过校验的固定中文说明。
  console.log(response.error.code);
}
```

生产 Preload 只暴露 `window.caseRedactor.getStatus({requestId, timeoutMs?})` 和 `cancel({requestId, targetRequestId})`；两个 ID 必须是小写 UUID v4。前端客户端负责生成 ID，直接使用桥时由调用者生成。

内部通道固定为 `case-redactor:request:v1`、`case-redactor:cancel:v1`；不暴露任意通道调用、Electron 事件或文件系统对象。生产桥拒绝多余参数；Main 独立验证来源、请求和响应；Preload 与 Renderer 客户端校验响应及其 requestId。

请求：

```json
{
  "protocolVersion": 1,
  "requestId": "00000000-0000-4000-8000-000000000001",
  "method": "app.status",
  "params": {},
  "timeoutMs": 5000
}
```

成功响应：`{protocolVersion:1, requestId, ok:true, result:{...}}`。失败响应：`{protocolVersion:1, requestId, ok:false, error:{code,message}}`。畸形请求没有合法关联 ID 时只回 `requestId:null`，不回显无效输入。

取消信封：`{protocolVersion:1, requestId:<取消ID>, targetRequestId:<原请求ID>}`。取消的成功响应为 `{result:{cancelled:true|false}}`；只有同窗口当前页面的活动目标可以被取消。`cancelled:true` 表示已向处理器发送 abort 并使原请求成为 CANCELLED，**不表示任意后台进程已退出**。目标不存在或已终结返回 `cancelled:false`，可幂等重复。

## 错误码

| 错误码 | 含义 |
|---|---|
| INVALID_REQUEST | 字段、类型、UUID、参数或时间范围不符合约定 |
| UNSUPPORTED_VERSION | 协议版本不支持 |
| UNKNOWN_METHOD | 方法未列入允许清单 |
| FORBIDDEN | 不可信窗口、子框架、页面或已关闭的生命周期 |
| INVALID_RESPONSE | 处理器输出、响应结构或关联 ID 不正确 |
| INTERNAL_ERROR | 主进程处理器异常 |
| CANCELLED | 用户取消或页面生命周期结束 |
| TIMEOUT | 请求到达截止时间 |
| DUPLICATE_REQUEST | 业务请求或有效取消 ID 已使用 |
| RESOURCE_LIMIT | 业务 ID 配额或执行槽达到上限 |
| TRANSPORT_ERROR | 桥接调用被拒绝、连接不存在或传输异常 |
| PROTOCOL_ERROR | sidecar 帧或协议状态校验失败 |

错误码与固定中文说明在运行时 Schema 和导出 JSON Schema 中一一绑定。原始异常 message、stack、路径、案件文本和参数不进入错误响应；未知异常统一 INTERNAL_ERROR 或 TRANSPORT_ERROR，不做隐式重试。

## 截止时间、取消和资源清理

- Renderer/Main 请求默认 5000ms，允许整数 1–30000ms。Main 使用单调时钟检查处理器返回时间并设置定时器；Preload 在请求预算外留 100ms 传输余量，Renderer 客户端留 250ms。桥接取消确认等待上限为 1000ms。
- 本地等待超时后发出一次尽力取消。取消与完成竞争时只结算第一个终态，迟到结果不覆盖；响应 ID 不匹配也不能交付。
- 每窗口最多 32 个仍在执行的处理器。取消/超时后处理器若未实际结束，执行槽继续占用，包括页面重载后；处理器应通过 `context.signal` 配合取消。
- 每页面最多 4096 个业务请求 ID，以及最多 4096 个有效取消 ID；不驱逐旧 ID。无效目标取消不消耗预算，幂等返回 false；业务请求配额耗尽也不妨碍取消活动任务。
- 新主文档提交、Renderer 崩溃和窗口销毁会 abort 旧任务。被拦截的导航和 hash 路由不重置历史。只有当前受信任 WebContents 的顶层 senderFrame、精确页面 URL（忽略 hash）能调用。
- 同步阻塞 JavaScript 无法由同线程定时器抢占；返回后会检查超时。需要强制停止的业务工作必须放进 T03.2 的受限 sidecar，连接 Job Object 监督器。

## Main/Python 帧协议 v1

`desktop/shared/sidecar-contract.ts` 和 `contracts/ipc/sidecar-message-v1.json` 定义独立版本的线协议。每帧为 **4 字节大端无符号正文长度 + 严格 UTF-8 JSON**，正文必须在 1–1048576 字节内。长度不含 4 字节帧头。无 BOM，无日志前缀；stdout 只承载帧。

所有消息包含 protocolVersion、requestId、jobId、caseId；三个 ID 均为 UUID v4。当前允许：

| 类型 | 额外字段 |
|---|---|
| request | method=`core.status`、params={}；或 `document.convert` 及下述授权描述；timeoutMs=1–1800000 |
| progress | sequence、stage=`starting`/`checking`/`converting`、percent=0–100 |
| result | sequence、result={core:`ready`}；转换仅返回 `{output:"document.md",sha256,bytes,sourceSha256}` |
| error | sequence、error={code,message} |
| cancel | reason=`CANCELLED`/`TIMEOUT`，沿用目标请求的三个 ID |

转换描述包含 `inputPath`、`outputPath`、`inputIdentity`、`outputDirectoryIdentity`、`format`、`sourceSha256`，仅由 Main 从已提交材料与路径授权结果组装。身份格式为卷序号和文件编号；Python 独立校验已打开句柄。原文 Markdown 留在内部任务目录，不进入结果帧。

进度和终态的 sequence 必须从 1 连续递增（最多 1000000），percent 不得回退。非法 UTF-8/JSON/Schema、重复 JSON 字段、截断、零或超长帧会永久关闭当前解码器。跨任务引用、跳号、重复或终态后消息会将会话置为失败。

TypeScript 接入：

```ts
const conversation = new SidecarConversation(validatedRequest);
const decoder = new FrameDecoder();
const frame = encodeFrame(validatedRequest);
// Supervisor 经固定原生宿主将 frame 写入已受限进程的 stdin。
for (const message of decoder.push(stdoutChunk)) {
  const accepted = conversation.accept(message);
  // accepted === null：取消已发出，合法在途进度已校验但不再交付。
}
const action = conversation.poll();
// action.cancel：编码并发送取消帧。
// action.terminate：由原生宿主终止整棵 Job Object。
```

超时先发 TIMEOUT 取消，取消宽限期固定 1000ms。宽限期内接收并丢弃合法在途进度；合法错误终态结束等待，向上层保留本地取消原因；成功终态仍拒绝。超出宽限期或协议失败，poll() 要求 terminate。错误关闭状态不可恢复。

T01.3 实现 TypeScript 编解码与状态机及共享 JSON Schema。T02.3 提供 Main 专用路径授权服务，见 [路径授权说明](T02.3-路径授权服务.md)。T03.2 的 Python 协议循环、原生宿主、进程树终止及 Main 服务见 [受控通信验收](verification/T03.2-受控进程通信验收.md)。请求结果须等待整树回收、撤权和 profile 清理确认；任何清理失败都会封锁后续处理。

路径授权不增加 Renderer 方法：页面不能提交绝对路径、AppContainer SID 或授权角色。Main 使用自己创建的 owner/workspace/job 身份和已提交材料 ID 调用 `PathGrantService`；令牌、私有路径及 ACL 日志不穿过 Preload。路径 broker 的固定 JSON 行管道属于 Main 内部原生辅助协议，不是 Python sidecar 的业务帧协议。

## 验收与扩展

`pnpm acceptance:ipc` 先构建产品，再使用生产 Preload 和真实 Electron 隔离窗口验证成功、校验失败、私密错误清洗、重放、被阻止导航、取消、超时、跨窗口取消、重载/销毁清理及不可信页面拒绝。`artifacts/T01.3/` 保存对应证据、源码/锁文件哈希和截图，失败运行删除成功证据。

延迟/异常处理器通过验收入口的依赖注入提供，原始信封探针只在独立验收 Preload 中存在；生产桥没有这些调试能力。T01.4 已通过此契约接入应用状态检查、取消、超时和统一错误界面，未扩大桥的能力，详见 [T01.4 应用外壳](T01.4-应用外壳.md)。

新增方法必须同时补全 request/result Schema、明确授权、处理器 AbortSignal、错误语义、必要行为测试和真实调用验证，再重新导出 Schema。破坏兼容性的修改增加协议版本，不能只改应用版本号。

依据：[Electron IPC](https://www.electronjs.org/docs/latest/tutorial/ipc)、[安全边界](https://www.electronjs.org/docs/latest/tutorial/security)、[Zod JSON Schema](https://zod.dev/json-schema)。
