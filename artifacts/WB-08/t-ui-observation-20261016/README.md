# T 新包有限 UI 观察记录（2026-10-16）

结论：本轮有限只读布局、键盘及既有发布内容 UI 回读观察结束，T 完整复测仍为部分完成。这不是完整功能验收、干净机验收或 WB-08 通过；UI-R07、WB08-UI-01/02 不关闭，WB-09 不冻结。

[结构化回执](receipt.json)逐项列出预期、实际、直接截图或对话连续性来源、未执行项目与门禁。[42 张原始 PNG 清单](screenshots.json)记录原附件名、字节数、SHA-256 和 PNG 尺寸，共 26,141,836 B；图像未编辑。PNG 尺寸不能替代屏幕分辨率或应用 CSS 视口。[保留基线](preservation-baseline.json)绑定原 25 个未提交路径及旧 64 失败记录的 4 个文件。本次只新增证据、记录和相应校验，不改产品或运行包。

## 包与原案边界

- 候选产品提交 `8a0187a3`、工具提交 `a6979c1e`；新 full ZIP 2,386,298,089 B，SHA-256 `a10182ad97e099b6aff6b904870df2b8dbfa5f7eb3f6a5ea73b5e63720437721`。此前 T 核对一致及从新目录启动沿用对话连续性；这些阶段原图不在本目录。候选制作时的 `package-identity.json/tRetest=NOT_RUN` 是历史快照，保持不改；本轮新回执为 `PARTIAL_UI_OBSERVATION`。
- T 新目录为 `C:\Users\T\Desktop\WB08新版复测\法律文书脱敏助手-便携版`。未重新收取 T 运行时二进制、原件、发布文件或审计原始字节/哈希，不把当前有旧改动的开发目录冒充候选构建源。
- 原案 `WB08-正文修复正例 / 6c0b6283-3d31-4ec1-addc-cdc81b1176fc`，原发布版 `17bfe905-f281-42bd-8c3a-c7badd2115ec`。身份来自此前 UI 回读及连续会话，并非每张图都包含两个 UUID。
- 本轮未指导或观察到重新创建/恢复原案映射、发布新版本、签署或回退。授权创建/读取/撤销仅做受控读取生命周期观察；没有独立 raw 变更审计。保留旧程序、原案和旧证据，不推 GitHub。

## 尺寸实测

屏幕设置保持 1920×1080；系统缩放最终恢复原来的 100%。`outer` 是浏览器报告的窗口外框读数，`inner` 是 CSS 内容视口；最大化外框可能含边框，不用截图边缘推算。150% 最大化外框没有测量，不补填。

| 系统缩放 / 窗口 | outer | inner（CSS） | DPR | 原图 |
| --- | --- | --- | --- | --- |
| 150% 最大化 | 未测 | 1280×658 | 1.5 | [宽](screens/14-console-max-150-width.png)、[高](screens/15-console-max-150-height.png)、[DPR](screens/16-console-max-150-dpr.png) |
| 150% 用户手动最小普通窗 | 960×642 | 946×604 | 1.5（沿用同阶段读数） | [外框](screens/21-console-min-150-outer.png)、[内容](screens/22-console-min-150-inner.png) |
| 125% 缩放后普通窗 | 1153×769 | 1138×732 | 1.25 | [设置](screens/33-settings-125.png)、[读数](screens/35-console-ordinary-125-and-inp-error.png) |
| 125% 最大化 | 1538×826 | 1536×802 | 1.25 | [界面](screens/37-release-max-125.png)、[读数](screens/38-console-max-125.png) |
| 100% 最大化 | 1920×1040 | 1920×1017 | 1 | [恢复设置](screens/39-settings-restored-100.png)、[界面](screens/41-import-after-escape-100.png)、[读数](screens/42-console-max-100.png) |

UI-A14 原表没有声明三个目标尺寸指外框还是内容。本轮按真实读数记录，不把 960×642 记成 960×640，不把屏幕 1920×1080 写成应用内容 1920×1080。精确目标内容窗口 960×640、1366×768、1920×1080 的完整系统 DPI 矩阵仍未执行；当前屏幕在 125%/150% 下无法完整显示 1920×1080 逻辑内容。未使用离屏窗口或全屏替代，也未运行未验证的 Win32 调窗脚本。本机此前 36 个替身 IPC/zoomFactor 场景不能回填 T 系统 DPI 矩阵。

## 有限观察

- 150% 实测小窗的四步上下区、固定导航可见；步骤栏由左栏变为顶部横向栏。[长 SHA 与材料 UUID](screens/27-import-sha-detail-min-150.png)可读；[长复核编号](screens/30-review-min-150-table-wrap.png)换两行且其余列可读；[底部六按钮](screens/29-review-min-150-bottom-wrap.png)换为 5+1 两行。结论仅限图示区域，不是所有辅助入口、长文件名/大量清单及全部状态通过。
- 150% 大窗先 Tab 到案件详情，Space 展开/收起，再 Tab 到选择文件，跳过关闭详情内部按钮；按此前操作指令和截图连续性记录，不扩大为全键盘复核通过。
- 此前同轮四份原发布正文授权 UI 回读中，所示正文各一次；切材料清旧正文、切签署页再回授权只清正文并保留 grant，主动撤销和本地到期清界面已观察。这些原图不在本目录，且原始发布字节、后台旧 grant 拒用、切案/迟到/失败/版本变化及独立合成标题/自然重复矩阵未验，UI-R07 不关闭。
- 此前映射 UI 回读为已创建、三项通过；原恢复审计仍为 `2026-10-16T06:58:19.547374Z / WB08-reviewer / mapping-recovered / succeeded / 1条`。仅沿用对话 UI 观察，raw head/审计未收；本轮未重新创建或恢复映射。
- 恢复 100% 后意外出现[选择/校验忙态及未读取 0 份](screens/40-import-busy-100.png)，按一次 Esc 后[原 4 文件和按钮恢复](screens/41-import-after-escape-100.png)。选择动作的来源未证；不据瞬态 0 判断材料丢失，也不据恢复列表证明底层字节没有变化。未提交新的导入文件。

## 异常分别登记

1. **T-CSP-01，未解决**：[Console CSP 警告](screens/11-console-csp.png)。定点读取正式 renderer HTML、Electron 安全接线及同 full ZIP HTML，未见 CSP；没有证明显式 `unsafe-eval`，也不推断案件失败或泄漏。不能靠隐藏警告解决。
2. **T-CMD-01，未解决**：此前 T 自检窗口有乱码和 Node 不是内部/外部命令，后续 JSON 为 `PORTABLE-SELF-CHECK-OK / problems=[] / verified=30447 / missing=0 / mismatch=0`。该阶段原图不在本目录；JSON 成功与 CMD 异常分别保留，启动器不能记为无异常。
3. **T-DEVTOOLS-INP-01，工具侧归因**：[VM125 报错](screens/35-console-ordinary-125-and-inp-error.png)和[源码](screens/36-devtools-inp-source.png)指向 DevTools 注入 Live Metrics 的 INP 上报，空 `t.entries[0]` 继续读取 `.startTime`，带 `window.devToolsReportSoftNavs`；与[上游问题](https://github.com/GoogleChrome/web-vitals/issues/792)及[Electron 官方 patch](https://raw.githubusercontent.com/electron/electron/v44.4.4/patches/devtools_frontend/live_metrics_handle_empty_inp_entries.patch)吻合。具体触发条件未证；本轮未升级、刷新或改源码。此归因不关闭 CSP。

## 未完成与下一检查点

UI-A14/15 完整矩阵/状态、全部辅助入口与纯键盘决定、独立合成案标题与授权生命周期、UI-F01–F11/UI-A01–A13 的策略/复核/人工/图片/发布/成功签署/版本/恢复/维护写入关键链，以及 T 原始文件绑定、离线环境和清理闭环仍待。后续写入只用独立合成案；原案不重建或重恢复映射补图。

本轮后先对 CSP 与 CMD 异常做定点修复、测试及重建，再按影响范围复测。历史 `1947 / 1883 pass / 64 fail / exit1` 原始四文件保持；本轮不重跑全套或覆盖历史绑定。功能、正式、分发、生产、断电、干净环境均为 false。

本记录校验命令：`node --test tests/product/wb08-t-ui-observation.test.mjs tests/product/project-navigation.test.mjs`。它仅校验证据字节/路径、候选绑定、精确读数、保留基线、当前交接及未完成门禁，不执行 T 产品功能或授予验收资格。
