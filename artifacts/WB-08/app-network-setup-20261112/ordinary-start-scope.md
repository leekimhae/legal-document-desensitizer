# R2 普通启动观察范围（2026-11-12）

本记录为已完成的源码只读审查，不是目标机启动结果，不新增验证通过项。源码依据 Git 对象 `6e9975e6`；候选归档对象为 `c1c30fb2`。此前已比较的普通启动 JS/TS 文件在这两个对象间无差异；以下原生宿主行为引用 `6e9975e6` 的源码，不以 Main 当前工作区源码或截图替代 R2 证据。

## 入口及启动行为

- `6e9975e6:tools/portable/build-portable.mjs:84–90`：`start-portable.cmd` 把用户参数传给包内 `tools/portable-start.mjs`；自检入口另加 `--self-check`。
- `6e9975e6:tools/portable/portable-start.mjs:311–338`：无参数走普通应用启动分支，检查应用清单与包内 Electron 后启动窗口；只有 `--self-check` 分支调用自检。启动器返回 0 仅说明已发起子进程，不证明首页加载或应用功能通过。
- `6e9975e6:desktop/electron/main.ts:21–28`：工作区根固定为 `%LOCALAPPDATA%\CaseRedactor\workspaces`。不是在 Local 父目录按名称搜索案件，不会沿此入口枚举用户保留的 `CaseRedactor-旧测试保留-20261112`。改名成功仍是用户报告，未独立复核目标机目录或旧数据字节。
- `6e9975e6:desktop/electron/workspace/register.ts:20–43`、`desktop/electron/workspace/workspace-controller.ts:168–175`：普通窗口创建时立即调用 `router.recover()`，不是只展示静态页面。
- `6e9975e6:desktop/electron/sidecar/service.ts:53–82`、`desktop/electron/sidecar/mineru-ocr-service.ts:78–83`、`desktop/electron/sidecar/mineru-service.ts:33–48`：会创建新的工作区/runtime目录，启动恢复宿主并发送 `host.recover`。`desktop/electron/sidecar/host-transport.ts:48–51` 分别选择包内 `SidecarHost.exe`、`MineruHost.exe`。
- `6e9975e6:desktop/native/SidecarHost.cs:1036–1050`：`host.recover` 只枚举传入恢复目录中的 `*.sidecar.json`，核对记录、清理遗留资源后返回；与 `host.prepare`、`host.run` 分支分开。此恢复入口不会自行启动 Python、加载模型或执行 OCR。若新工作区根为空，不会读取改名备份中的旧恢复记录。
- `6e9975e6:desktop/electron/workspace/workspace-controller.ts:23,115–119`、`desktop/renderer/src/WorkspacePanel.tsx:56–77`：初始活动案件为 `null`，首页仅发出 `status`；不会自动选择或打开旧案。`desktop/electron/case/case-controller.ts:524–566` 的口令采集属于显式 `vault.seal` 操作，不是普通首页启动动作。

因此，本次普通启动包含新目录写入及内建恢复宿主活动，不能表述成“零副作用”或“完全不运行辅助进程”；也不能把这些宿主的出现直接当作模型/OCR任务已启动。

## 本次给用户的唯一操作范围

1. 先运行本轮 `01-设置禁网.cmd`（管理员）。只有网络设置回执明确为 `APPLIED_RULES_READBACK` 且 `exit=0`，才继续普通启动；失败、非零或缺少成功回执均停止，不启动应用、不重试旧入口。
2. 退出管理员操作，回到普通用户 T 的正常桌面，在同一 R2 软件根目录双击原有 `start-portable.cmd`，不带参数，不使用管理员身份启动产品。
3. 只等待并观察“未打开案件”首页，保留首页截图；不创建或打开案件、不打开改名备份、不导入、不解析、不自检、不运行模型/OCR/G/full。
4. 若出现旧案、口令窗口、恢复/隔离错误、异常任务或停滞，停止进一步点击，保留当时窗口及原始回执；不改用管理员启动、不手动重试、不换旧副本。
5. 统一回交网络设置收据与首页截图。首页系统网络信号不能单独证明程序能否联网；`6e9975e6:desktop/renderer/src/App.tsx:30–31` 使用的是 `navigator.onLine` 系统信号。

这组操作只收取“应用专属禁网设置结果 + 原 T 普通启动首页观察”。不重做 CM17、OCR 或既有自检，不增加单件/G/full预算，不据此提升功能、独立干净环境、WB08整体或WB09门禁。
