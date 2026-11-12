# UI03 发布页四标签修复记录

- 基线：实际安装 R2 源 `6e9975e6c563c71a968fd728514551b0a66574ab`。Main 的已有修改保留；隔离工作区为 `E:\CodexData\Home\worktrees\wb08-final-candidate-20261112\2026案件脱敏软件`。
- 范围：发布、签署、授权读取、恢复四标签，选中白字、未选中蓝字。保持业务操作与切换行为。
- 当前根因：`release.css` 的 `.release-tabs button[aria-current="page"]` 与后置 `styles.css` 的 `.soft-cards-shell .workspace button` 均为 `0,2,1`。后者通用文字颜色覆盖选中态白字，选中深色背景仍来自发布样式，导致低对比度。
- 拟议最小修复：在 `release.css` 中为 `.release-panel .release-tabs` 的普通按钮明确蓝字白底、选中按钮明确白字蓝底；增加作用域提高特异性，避免改动全局按钮、四标签 TSX 或业务逻辑。
- 测试先行：扩展既有真实 `App` populated fixture，四场景（1366×768 / 960×640，各 100% / 150% 缩放）各执行七次标签选择（往返），normal / focus 两态合计 56 组。Electron Chromium 测量 computed style、前后景对比度 ≥4.5、对应面板唯一可见及切换未产生 IPC。不以 CSS 正则替代实际渲染。
- 依赖：沿用现有 `vite`、`react`、`react-dom`、`electron`；不新增依赖、不安装或重装 `node_modules`。依赖复用入口由 root 安排。
- 所需验证：新增 UI03 定向测试、`release-panel.test.mjs`、既有 `wb08-authorized-read-ui.test.mjs`；lint/typecheck/构建和全套交付验证由 root 按阶段统筹。
- 本任务不运行 G/full、模型/OCR，也不制作完整软件包。root 统一维护操作日志和本地提交；不推送。

## 执行结果

- 依赖：新 root 的 `node_modules` junction 指向 Main 既有依赖；未安装依赖。新 root 的本轮读写/测试通过 `exec_command sandbox_permissions=require_escalated`，未改 Git 配置。
- 首跑：`node --test tests/product/wb08-ui-populated.test.mjs`，exit 1，日志 `out/ui03-red.log`。失败在隐藏 BrowserWindow 的鼠标 hover 状态未生效，而非产品断言；不作为产品 RED。
- 测试盲区：既有 Vite lib fixture 产物把通用 soft 样式放在索引 25933、组件 release 样式放在 44089，意外保留选中白字。曾实验静态导入 App；受 CRLF 替换遗漏影响仍残留动态导入，其绿灯不当 UI03 证据。还保留了一次恢复实验产生重复 App 声明的构建失败日志 `out/ui03-red-theme-last.log`。browser fixture 最终已恢复 R2 原内容，不纳入变更。
- 隐藏窗口不作为真实 hover 验收：自动项使用真实 normal / focus 颜色和对比，悬浮状态留给目标机最终可见界面检查。未吞掉首跑失败记录。
- `out/ui03-red-css-order.log` 的 exit 0 仅为该 lib 样式顺序下旧代码通过，不是修复验证。最终 runner 在组件 lib 样式后加载原始 `styles.css`，实际 Chromium 计算主题后置时的颜色与对比，而非正则匹配 CSS。

## 最终结果（待 root 总体验证与提交）

- 正确 RED：`node --test tests/product/wb08-ui-populated.test.mjs`，exit 1；`out/ui03-red-theme-last-corrected.log`，真实 App 的发布标签 normal 文字对比度为 **1.0110733042732272**。原始观测在 `out/wb08-ui-populated-test/run-Z0my4x/populated-report.json`。
- 现场原字节 RED：root 提供实际 R2 CSS，来自 `WB08-CM13-原机复验补丁.zip` 的 `payload/out/renderer/assets/index-DBCRBZm5.css`，57122 字节，SHA-256 `a296310af249752539b21d5c40d2f147266e24e03935d439df5c75f097102b38`。其中 release 选中规则在 14550、soft 通用规则在 47648，确认实际是后者后置。用这份原 CSS 与真实 App/合成 IPC 直接重测，Electron **child exit 1**，同样对比度 1.011。预期失败探针命令自身 exit 0；来源绑定、原 CSS、过程、报告保存在 `out/ui03-original-css-red-ueRUC2/`，摘要 `original-css-red-summary.json`。
- 最小修复：`release.css` 仅增加非选中按钮的蓝字白底规则，并为选中白字规则增加 `.release-panel` 范围；两者特异性均高于通用 soft 按钮规则。选中原蓝底保留，不改 TSX 或业务。
- GREEN：同一 `node --test tests/product/wb08-ui-populated.test.mjs`，**exit 0，1/1 测试通过**；`out/ui03-green.log`，51.2 秒。四场景共 56 组标签状态／224 个按钮样本，选中全部 `rgb(255, 255, 255)`，未选中全部 `rgb(0, 80, 125)`，最低对比 **8.593884900851**；切换无 IPC，新旧预览、安全页、授权长正文原流程继续通过。报告与四标签截图在 `out/wb08-ui-populated-test/run-s7tWPq/`。
- 已用图像工具目视检查 `1366x768-zoom1-tab-publish.png`：选中“发布”为白字蓝底，另三标签为蓝字白底，四标签可见、可读。
- 相关测试：`node --test --test-concurrency=1 tests/product/release-panel.test.mjs tests/product/wb08-authorized-read-ui.test.mjs`，**exit 0，2/2 通过**，`out/ui03-related-tests.log`。
- Lint：共享依赖没有 `node_modules/.bin`，初次 `.cmd` 命令未执行，不能当通过。已用解析出的现有包入口 `node E:/CodexData/Projects/2026案件脱敏软件/node_modules/.pnpm/oxlint@1.76.0/node_modules/oxlint/bin/oxlint tests/product/wb08-ui-populated.test.mjs tests/product/fixtures/wb08-ui-populated-electron.cjs` 正式执行，**exit 0**；`out/ui03-lint.log`。未安装或修改依赖。
- `git diff --check -- desktop/renderer/src/release.css tests/product/wb08-ui-populated.test.mjs tests/product/fixtures/wb08-ui-populated-electron.cjs`，**exit 0**。最终 tracked 变更仅这三个文件；相关测试覆盖的旧 tracked 产物已保存到 `out/ui03-related-authorized-read/` 后恢复基线。
- 本任务未提交、未推送。root 统一负责全套交付测试、构建、正式环境及 T 机可见界面复验，再提交。自动验证限 normal / focus，hover 和真实 Windows DPI、离线、完整业务链及整包验收均不由此测试证明。清理测试产物时仅将未改内容的 browser fixture 恢复工作树 CRLF；最终总体测试会重新绑定工作树原字节。
