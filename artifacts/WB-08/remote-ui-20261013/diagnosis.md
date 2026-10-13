# WB-08 文字 PDF 通信失败：已知事实与待取证

日期：2026-10-13，Asia/Shanghai。证据来自用户在另一台 Windows 电脑手工操作并提供的截图。9 张原图已原样复制，源/副本 SHA-256 一致，见 screenshot-manifest.json。原图中失败卡片未包含文件名，用户在本聊天明确确认是 text-chinese.pdf。

## 事实与边界

- 目标 ZIP 哈希与 2026-10-11 核定现包一致；用户提供解压目录为 `C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版`。解压后逐文件完整性尚未核验。
- 主窗口、桌面 IPC 检查、创建工作区、四份正常材料的导入已有 UI 观察。用户报告目标机没有项目开发依赖；机器版本、硬件、普通令牌和依赖清单仍待取证。
- 用户通过远程控制保持联网。离线能力未验证，不将“离线工作模式”文案当作断网证明。
- 损坏 DOCX 在导入时以 IMPORT_TYPE 拒绝；broken.pdf 进入材料表。二者不得混同于正常 text-chinese.pdf 的通信失败。doc-08.txt 是否已补导入没有当前列表证据。
- text-chinese.pdf 的自动重试在 `2026-10-13T03:35:03.391Z` 完成失败，总耗时 33,371 ms，TRANSPORT_ERROR，无抽样结果、无最终引擎。失败后尚无再次重试的报告，未指导切强制引擎、重装或删除案件掩盖结果。

## 只读源码定位

源码检查基点为 4a84dd94；前次身份核对已将应用源码与 bf3eba37 打包候选绑定。本次未重新构建或启动本机引擎。

- `desktop/electron/sidecar/document-routing-service.ts`：auto PDF 先抽样再决定解析引擎。无 sample 的失败最吻合抽样及前置初始化边界；具体 failureStage 尚待原始 route.json。
- `desktop/electron/sidecar/service.ts`：首次 samplePdf 之前执行 recover，恢复异常统一映射为 TRANSPORT_ERROR。故不能仅凭界面错误认定 PDF 损坏、MarkItDown 转换故障或超时。
- `desktop/electron/sidecar/host-transport.ts` 与 `supervisor.ts`：宿主事件及 stderr 中的部分底层差异折叠为通用通信错误，现包不保证有足够的明细日志。
- `desktop/renderer/src/App.tsx` 的“核心运行时：尚未连接”为固定文案，不是实际状态探针。桌面 IPC 正常也不证明 SidecarHost/Python 启动成功。
- `tools/portable/portable-start.mjs` 普通启动使用 detached/stdio ignore；不能承诺原启动控制台里存在解析错误日志。
- 33,371 ms 不等于已证实的超时：窗口请求为 840,000 ms，首次恢复/prepare 各 60,000 ms；须由目标记录区分。

## 目标机最小取证

先保留当前工作区和失败记录。内部工作区在 `%LOCALAPPDATA%\CaseRedactor\workspaces\<workspaceId>`，与用户选择的发布父目录不同。

优先取得该测试案件 `02_解析中间产物\<routeJobId>\route.json`；它包含真实 failureStage、源哈希、materialId、attempts 等。再核对 Windows 版本与构建号、解压后的 SidecarHost/包内 Python 文件身份及故障附近相关系统事件。不要将 33 秒解释为固定超时，也不要用关闭防护、管理员运行、host.recover 或重复全流程代替取证。

原生 host.recover 会处理 journal/撤销 ACL，不能当只读探针。本轮尚未在目标机运行额外诊断、修复或复验；cleanup 未验证。功能、正式验收、生产就绪和分发许可均未通过，WB-09 不可交接。
