# Lawyer Offline Showcase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 交付律师可在 Windows 解压后双击展示的离线 ZIP。

**Architecture:** 新建独立展示源目录，直接复用当前桌面的 soft-cards 样式及 App 外壳结构，业务模型与 DOM 交互分开。已有 Vite 将脚本内联为单 HTML，标准 ZIP 附中文说明、成果和截图。用户已否决旧 v3 视觉基准，改以当前 App/styles/shell-model 三份源码为准并绑定哈希。主代理负责打包/浏览器验收，独立实现者负责页面/状态/回归，最后独立审查。

**Tech Stack:** 原生 HTML/CSS/ES modules、Node test、已有 Vite、Python zipfile、浏览器离线验收。

**Spec:** `docs/superpowers/specs/2026-11-17-lawyer-offline-showcase-design.md`

## Global Constraints

- 虚构案例 / 交互演示；无真实 OCR、签署、加密或磁盘发布，不读本机文件、不使用云服务。
- 源码 `demo-standalone/lawyer-showcase/`；新交付根 `releases/lawyer-showcase-20261117/`；不改变旧发布/案件目录。
- 单 HTML `双击开始演示.html`；标准无密码 ZIP；中文路径 `file:` 打开；无新增依赖。
- 精确暂存本任务文件、本地 Git commit，不推送、不触碰既有脏改动或正式桌面/VM。

## Review Focus

1. 类别关闭后的待审项不阻断；重新开启恢复待审状态。
2. 人工规则含空白/特殊字符/与既有实体重叠时有清楚反馈，不产生 HTML 注入或连锁替换。
3. 发布后修改、返回修改与一键重置均清除过时的新草稿完成态。
4. 切换文书仍保持全案一致，下载与当前预览一致，关闭页面不留下后台服务。
5. 文件路径含中文/空格、1366×768、小屏和字号放大均能操作，没有外部请求。

### Task 1: 展示界面和业务模型

**Files:** Create `demo-standalone/lawyer-showcase/{index.html,styles.css,model.mjs,app.mjs}`; Test `demo-standalone/lawyer-showcase/tests/model.test.mjs`。

**Interfaces:** HTML 使用 `<!-- SHOWCASE_STYLE -->` 和 `<!-- SHOWCASE_SCRIPT -->` 两个构建替换点。app.mjs 从 `./model.mjs` 引入模型，无 CSS 导入或远程依赖。模型对外提供 `createState()` 和纯文本成果接口（具体命名由实现者记录给打包方）。页面采用稳定的 data-testid 或 id 供实际浏览器验收。

- [x] 先为 Review Focus 1–4 的真实状态行为写失败测试，观察有效 RED。
- [x] 实现三文书合成案例、四步页面和交互；直接复用当前 soft-cards 外壳，补人工框选/修改代称/撤销、发布阻断、重置/字号/全屏和模拟声明。
- [x] `node --test demo-standalone/lawyer-showcase/tests/*.test.mjs` 全绿；JS syntax / 定向 lint。
- [x] 向主代理交接接口与测试选择器；不单独提交，集成检验后本任务统一提交。

### Task 2: 可解压交付与验证

**Files:** Create `tools/demo/build-lawyer-showcase.mjs`, `demo-standalone/lawyer-showcase/tests/bundle.test.mjs`, `tools/acceptance/run-lawyer-showcase.mjs`, `tools/acceptance/verify-lawyer-showcase-archive.mjs`, `docs/verification/OFFLINE-LAWYER-DEMO-01-20261117.md`; update necessary navigation/task/log/README。

**Interfaces:** 构建器导出 `assembleShowcaseHtml(template, javascript, css)`，`buildShowcase({outputDir})` 产生单 HTML、使用说明、讲解提纲和虚构样例及 manifest，CLI 生成标准 ZIP。无导入即写盘副作用。

- [x] 写自包含/CSP/脚本边界/文件清单构建测试并观察 RED。
- [x] 实现打包，核清单/SHA，ZIP 解压到独立中文空格目录。
- [x] 用现有浏览器测试依赖在离线 context 验收完整流程、人工补充/撤销、各尺寸/字号、变更失效/重置/文本下载，截图作为备份。
- [x] 相关模型/构建/导航测试、定向 lint 和适用类型/schema检查通过；独立审查修正实质问题。
- [x] 更新任务编号、验证报告和置顶操作日志；只暂存本次文件，创建 `feat(OFFLINE-LAWYER-DEMO-01): deliver offline lawyer showcase` 本地提交，交付 ZIP。

## Execution Ruling

用户已批准 B 并要求直接给压缩包；按已批准设计自主执行，不再增加方案确认。复用当前 checkout，独立新增目录隔离展示变更，现存脏改动不纳入提交；不创建 worktree、不安装依赖。所有状态以实际验证为准。
