# UI03 独立审核（2026-11-12）

结论：**本次 UI03 三文件变更未发现阻断问题，可继续进入 root 的统一构建、验证与本地提交。** 本结论仅覆盖四标签的样式及现有 mock UI 测试，不提升 WB08 或完整候选包验收状态。

## 审核对象

- 工作树：`E:\CodexData\Home\worktrees\wb08-final-candidate-20261112\2026案件脱敏软件`
- 分支：`codex/wb08-final-candidate-20261112`；基线：`6e9975e6c563c71a968fd728514551b0a66574ab`。
- 差异：`desktop/renderer/src/release.css`、`tests/product/wb08-ui-populated.test.mjs`、`tests/product/fixtures/wb08-ui-populated-electron.cjs`。开始、结束状态均为以上三个 tracked 修改；审核未修改候选工作树、索引、HEAD 或分支，没有 commit/push。
- 依据：计划 `docs/superpowers/plans/2026-11-12-wb08-final-candidate-package.md:18,28,32-36`：四 tab 选中白字、未选中蓝字；正常/焦点对比度至少 4.5；切换保持唯一面板且不执行 IPC；实际样式级联顺序有验证。

## 核查结果

1. **CSS 作用域与优先级成立。** `release.css:6-7` 两条规则均为 `0,3,1`，高于 `styles.css:955` 的 `0,2,1`。实际容器和 tab 结构与选择器吻合（`ReleasePanel.tsx:345,351-355`）。原 R2 CSS 中，选中规则偏移 14550、通用 soft 按钮规则偏移 47648，后者确实后置。修复没有依赖把 release 样式搬到最后。
2. **hover/focus 不再覆盖文字。** `styles.css:956` 的 hover 规则只改边框；`styles.css:983` 的 focus-visible 规则只加 outline。选中蓝底/白字和非选中白底/蓝字在独立 Chromium 强制伪状态探针中保持；focus-visible 时 outline 为 solid。没有新增全局按钮规则。
3. **测试使用真实 App 与真实发布面板。** browser fixture 仍导入真实 `App`（`wb08-ui-populated-browser.tsx:184-185`），没有复制 tab DOM、伪造文字颜色或更改 tab handler。生产 `ReleasePanel.tsx` 未变。原 handler 仍只做清理读取状态、清理消息和更新 tab（`ReleasePanel.tsx:355`）。
4. **夹具修正没有把 bug 顺序隐藏。** runner `wb08-ui-populated.test.mjs:36-37` 在 lib CSS 后追加真实 `styles.css`，避免 lib 构建把组件 CSS 放在主题后面而漏检。它是显式主题后置覆盖测试，并非精确复制整个生产 bundler 输出。为核实这一测试假设，本审核另用实际 R2 原始 CSS 做了原位替换对照，保留真实顺序，结果一致。
5. **新增断言对应需求。** Electron fixture `:73-112` 从实际 computed style 读取颜色、计算对比度、检查四按钮和唯一可见面板；`:114-137` 四场景执行七次往返选择、normal/focus 两态，并比较切换前后 mock IPC calls；runner `:58-59` 检查 56 组快照数量。测试没有用 CSS 正则代替实际可读性测量。隐藏窗口测试没有把 hover 伪装成已验收的真实鼠标操作。

## 独立定点验证

审核探针：`ui03-cdp-style-review.cjs`；完整报告：`ui03-cdp-style-report.json`，均在本目录。通过 Node `spawn` 等待 Electron 子进程结束，**实际 child exit 0，外层命令 exit 0**；摘要为 `272` 个快照、`1088` 个按钮样本、`failures=[]`、`unexpected=[]`、`ipcUnchanged=true`。

- 使用原始 `index-DBCRBZm5.css.original.css`，57122 字节，SHA-256 `a296310af249752539b21d5c40d2f147266e24e03935d439df5c75f097102b38`。先移除 lib/追加主题样式，只加载此完整原 CSS，选中标签原样复现低对比：**1.0110733042732272**。
- 仅在原选中规则所在位置，用当前 `release.css:6-7` 两条规则替换它。后置 soft 通用规则仍保留在原位置，未把修复追加到 CSS 尾部。
- 四场景：1366×768、960×640，各 zoom 1 与 1.5；逐一选中四 tab。除普通状态外，对每个选中及未选中按钮分别强制 `hover`、`focus`、`focus+focus-visible`、`hover+focus+focus-visible`，确认目标伪状态实际生效。
- 所有选中态均为白字 `rgb(255, 255, 255)` / 蓝底 `rgb(0, 52, 82)`；非选中态均为蓝字 `rgb(0, 80, 125)` / 白底；最低对比度 **8.593884900851**；每次只显示所选面板，整个探针未新增 IPC。
- 复用既有 `out/wb08-ui-populated-test/run-s7tWPq` 的 App JS。其绑定的 App、ReleasePanel、styles.css、release.css SHA 与当前源码逐一一致。browser fixture 原字节差异仅为工作树 CRLF：归一为 LF 后 SHA 精确匹配绑定值 `70c1df793adfe8eee8dfa51d0bcc95650e2cc183ff27487afc412464cea18cf5`。
- 首次 PowerShell GUI 启动未等待子进程，不能单凭其 exit 0 证明探针完成；辅助 CIM 进程查询受限。随后改用 Node 等待 `close`，明确取得 `INDEPENDENT_UI03_ELECTRON_EXIT=0`。没有将此前启动器状态当作成功证明。

## 问题与后续

- Critical：无。
- Important：无。
- Minor：无须为本次修复追加修改。

最终 renderer 构建、type/lint/schema 及整体交付检查由 root 统一完成。建议保留本次实际原 CSS 的对照证据；生产构建仍应记录新的 renderer/CSS 产物身份。已有 normal/focus 回归未在独审阶段重复全跑，独审新增验证只覆盖原 CSS 与强制伪状态问题。

## 未据此裁定的行为

- 真实鼠标 hover、键盘操作和 Windows 125%/150% 系统 DPI：CDP 是样式伪状态，Electron zoom 不是系统 DPI，按原计划留目标机可见界面复验。
- 真实发布、签署、授权、恢复、持久化和后端拒读：本探针沿用合成 IPC，不具备业务验收证据。
- Native、模型、离线、G/full、干净机和完整便携包：不在独立 UI03 审核任务内，未执行，也未放行相应门禁。
