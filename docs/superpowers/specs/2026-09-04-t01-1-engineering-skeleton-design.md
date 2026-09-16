# T01.1 工程骨架设计规格

> 状态：已实现并通过验收
>
> 日期：2026-09-04
>
> 唯一范围：P01 / T01.1“工程骨架”
>
> 视觉方案：A“卷宗工作台”

## 1. 目标与完成定义

T01.1 建立可启动、可构建、可测试的 Windows 桌面产品骨架：Electron Main、空能力 Preload、React + TypeScript Renderer 和固定的 CPython core。开发与生产配置必须分离，生产 Renderer 只读取本地构建产物，不启动本地网页服务，也不访问互联网。

完成时必须同时满足以下条件：

1. `pnpm dev`、`pnpm build`、`pnpm start`、`pnpm test`、`pnpm verify:python` 具有单一、明确的职责，并从仓库根目录运行。
2. 真实 Electron 窗口呈现接近最终产品的 A“卷宗工作台”，但所有尚未实现的业务操作均保持禁用或明确标为后续能力。
3. 固定的 Windows x64 嵌入式 Python 可以在一次性 AppContainer 验证环境中执行最小自检；失败时不得退回系统 Python 或普通子进程。
4. 版本、Python 制品身份、构建输出和验证结果可机器检查；全量测试通过，并保留真实 Electron 截图。

T01.1 仍是骨架任务，不以视觉完成度冒充业务完成度。

## 2. 方案选择

采用方案 A：以 `electron-vite` 作为薄构建层，保留 Electron 的标准开发热更新和生产构建路径，不自建开发服务器编排器。Renderer 使用 React 与手写 CSS，不引入组件框架。

未采用的方案：

- 不采用普通 Vite 加自制 Electron 监督器；它会重新引入多进程启动、端口探测和重试状态机。
- 不在 T01.1 交付完整原生 sidecar 启动器；正式帧协议、取消、超时和 Job Object 进程树属于 T01.3/T03.2。
- 不自动安装编译器、SDK、Python、npm 包或其他系统工具；环境不足时如实停止。

## 3. 目录与组件边界

```text
package.json / pnpm-lock.yaml     根级产品命令与精确依赖锁
desktop/
├─ electron/main.ts               窗口与应用生命周期
├─ electron/preload.ts            空能力桥；不暴露 Node、文件、进程或网络
├─ renderer/                      A“卷宗工作台”React 界面
└─ electron.vite.config.ts        开发/生产入口与输出配置
python-core/
├─ desensitizer_core/             仅标准库的最小 core
└─ tests/                         自检输出与失败行为测试
tools/windows/                    仅开发验收使用的 AppContainer smoke
references/runtime/               Python 制品与本机验收基线
artifacts/T01.1/                  截图和验收记录，不含案件数据
demo/                             既有概念 Demo；不进入产品构建
```

组件责任如下：

- **Electron Main**：只负责单实例应用、窗口创建和生命周期。初始窗口约 `1200 × 780`，最小 `960 × 640`。它不得读取案件文件、访问网络或以普通 `child_process` 启动 Python。
- **Preload**：在 T01.1 保持空能力；Renderer 不获得 Node 全局对象。正式 IPC 契约属于 T01.3。
- **Renderer**：只绘制产品外壳和诚实状态，不保存案件数据，不伪造识别结果、进度或成功状态。
- **Python core**：只接受 `--self-check`，使用标准库输出固定、无敏感信息的单行 JSON。它不接受文件路径、URL 或自由命令。
- **AppContainer smoke**：开发验收工具，不是产品运行链。它创建一次性 profile，并使用 `GetAppContainerFolderPath` 返回的隔离目录作为子进程当前目录以及 `LOCALAPPDATA`、`TEMP`、`TMP` 的唯一可写位置；以固定嵌入式 Python 运行自检，另用固定的测试探针验证越界读取被拒绝、网络 capability 为空，并清理 profile、临时目录与临时 ACE。Windows 调用层使用随仓库审查的 C# interop 源码和 PowerShell `Add-Type` 构建；不可用时验收失败，不安装或切换原生工具链。

最低窗口基线直接沿用 T00.5：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`。CSP、导航/新窗口/权限拒绝、sender 校验、自定义本地协议和 Electron fuses 的完整实现与攻击面测试仍由 T01.2 负责。

## 4. 固定版本与供应链

产品骨架使用以下精确版本，`package.json` 不允许 `^`、`~`、标签或通配符：

| 组件 | 精确版本 |
|---|---:|
| Electron | `44.1.1` |
| electron-vite | `5.0.0` |
| Vite | `7.2.6` |
| React | `19.2.8` |
| React DOM | `19.2.8` |
| TypeScript | `5.9.3` |
| CPython embedded x64 | `3.12.10` |

Python 制品固定为官方 `python-3.12.10-embed-amd64.zip`。实现阶段必须把官方 URL、字节数、经官方签名材料核验后的 SHA-256 和本地解包清单写入 `references/runtime/`；缺少或不匹配任一项即失败。运行时放在被 Git 忽略的固定开发目录或生产资源目录，不提交二进制 ZIP。只有显式的开发者准备命令可获取该制品；应用启动、首次运行、构建和测试不得动态下载，也不得搜索 PATH 或调用系统 Python。

依据来源：

- Electron 发布与支持窗口：<https://releases.electronjs.org/>、<https://www.electronjs.org/docs/latest/tutorial/electron-timelines>
- electron-vite 开发/生产模式：<https://electron-vite.org/guide/dev>、<https://electron-vite.org/guide/env-and-mode>
- Python 3.12.10 官方制品：<https://www.python.org/downloads/release/python-31210/>
- Python 嵌入式发行版说明：<https://docs.python.org/3.12/using/windows.html#the-embeddable-package>
- AppContainer：<https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation>、<https://learn.microsoft.com/en-us/windows/win32/secauthz/implementing-an-appcontainer>

## 5. 启动路径与状态流

### 5.1 开发路径

`pnpm dev` 由 electron-vite 启动 Renderer 热更新和 Electron。仅允许合成占位内容；不选择真实目录，不连接 Python，不创建 AppContainer，不自动修复环境。界面左下角以低干扰文字显示“开发模式”。

### 5.2 生产路径

`pnpm build` 分别生成 Main、Preload 和 Renderer 构建产物。`pnpm start` 从本地构建产物启动真实 Electron，不使用开发端口、远程 URL 或运行时下载。生产窗口不显示“开发模式”。

### 5.3 Python 验证路径

`pnpm verify:python` 先核对固定制品基线，再调用 Windows AppContainer smoke。流程为：创建唯一 profile 与临时工作目录 → 只授予固定 Python 读/执行权限和临时目录必要权限 → 在无网络 capability 的 AppContainer 中运行 core 的 `--self-check` → 用仅属于测试工具的固定探针尝试读取外部哨兵文件并确认拒绝 → 验证 JSON 与退出码 → 删除临时 ACE、目录和 profile。探针不进入产品构建，不能执行用户提供的代码或路径。任一创建、启动、校验或清理失败都返回非零，且不以非隔离进程补跑。

T01.1 对网络边界的证明是“AppContainer 未授予网络 capability”；在 OS 断网条件下观察完整产品旅程和连接尝试仍由 T09.2 验收。

由于正式 Main/Python IPC 尚未实现，Renderer 只显示“核心运行时：尚未连接”，不根据文件存在与否猜测“已就绪”。单独的验收命令负责证明 Python 可启动。

## 6. A“卷宗工作台”界面

真实 Electron 窗口使用固定浅色主题：深海军蓝顶栏、暖灰工作区、暗红主色。左侧显示四步流程“导入材料 / 解析与识别 / 律师复核 / 发布给 Agent”，当前仅第一步具有选中视觉；不实现路由和任务状态机。

主区标题为“从案件材料开始”，包含本机离线说明、核心运行时未连接状态、导入卡片和接近成品的“选择文件”按钮。按钮必须处于真正的禁用状态，并说明文件选择将在后续任务开放。界面不展示虚构案件、虚假进度或假完成结果。

视觉验收使用生产构建的真实 Electron，而不是浏览器预览：

- 保存一张能识别 A“卷宗工作台”的生产窗口截图。
- 在 `1366 × 768` 和 `1920 × 1080` 下检查无横向溢出、重叠或文字截断。
- 检查键盘焦点、禁用状态、基本语义和文字对比度。
- 若真实界面与已确认方案 A 有明显结构或气质偏差，T01.1 不得标记完成。

四步导航的真实交互、统一任务状态与错误界面仍属于 T01.4。

## 7. 测试与验收

实现按五条短链验证，避免把错误混成一次大范围重试：

1. **配置契约**：精确版本、无范围依赖、开发/生产入口分离、产品构建排除 `demo/`。
2. **Renderer**：A 外壳关键文案与结构、禁用操作、仅开发环境出现的标识、基础可访问性。
3. **Electron**：开发和生产真实启动；生产无网页服务；退出后无本任务遗留 Electron 进程。
4. **Python**：标准库单元测试、制品 SHA-256、固定 `--self-check` JSON、拒绝额外参数。
5. **AppContainer**：一次性 profile、固定 Python 启动、越界拒绝、空网络 capability、无 profile/ACE/临时目录残留。

最终验收顺序固定为：

1. `pnpm test`
2. `pnpm lint`
3. `pnpm typecheck`
4. `pnpm build`
5. 开发与生产 Electron smoke
6. Python/AppContainer smoke
7. 既有仓库回归测试和五个 P00 只读验证器
8. 生产截图与两档分辨率检查

AppContainer 验证不可执行或清理不完整时，结论必须是“T01.1 未完成”，不得降级通过。

## 8. 失败预算

每个独立命令只执行一次初始尝试。失败后只允许一次基于已确认根因的定向修正和一次重跑；第二次失败立即停止该链并报告证据，不继续猜测式重试。

失败处理不得临时切换框架/版本、添加未经设计的依赖、安装系统工具链、放宽安全边界或扩大任务范围。环境能力不足与实现缺陷必须分开记录。

## 9. 实施与 Git 节奏

实现计划应拆成以下可回滚提交，每次提交前增加或更新相关测试并通过当时适用的验证：

1. 设计规格与设计契约测试。
2. 产品依赖锁、开发/生产配置与配置测试。
3. A“卷宗工作台”、Electron 启动和 smoke 测试。
4. Python core、固定制品基线、AppContainer smoke 与负向测试。
5. 验收记录、生产截图和任务书状态更新。

不配置远程仓库，不执行 push，不把任何内容同步到 GitHub，除非用户另行明确同意。

## 10. 明确不在 T01.1 内

T01.1 不实现真实文件选择或导入、解析器、OCR、实体识别、替换规则、映射表、案件目录、业务 IPC、取消/超时协议、Job Object 正式监督器、安装器、自动更新、完整窗口攻击面加固或真实案件数据处理。对应能力继续由 T01.2、T01.3、T01.4、T02、T03、T04、T05 和 T09 的既定任务承担。
