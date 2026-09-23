# run14：最新源码上的 15e 定点窗口复验

**范围**：只复验 `review-step-only` 的 15e 跨案切换场景。此模式的判词仍为 `status: partial`，本报告不构成 WB-02 或 WB-03 的完整验收。

## 版本和运行

- 源码起点：`3c0d88e`；`run-start-87d86971-86ef-48df-bfaa-8d17122c8b30.json` 记录同一 `sourceSha`、两个开关 `reviewStepOnly=true`、`switchCases=true`，以及独立 profile。
- 默认沙箱内构建在读取 Vite 配置时因 `Access is denied` 失败；同一条 `node node_modules/electron-vite/bin/electron-vite.js build --config desktop/electron.vite.config.ts` 在宿主环境 exit 0。主板 `out/main/case-acceptance.js` 的 SHA-256 见 `verification.json`，构建时间晚于本次源码修改。
- 运行入口：清除 `ELECTRON_RUN_AS_NODE`，设置 `WB02_SOURCE_SHA=3c0d88e`、`WB02_REVIEW_STEP_ONLY=1`、`WB02_REVIEW_SWITCH=1`，执行 `node tools/acceptance/run-case-window.mjs`。无实验开关、未延长 600 秒上限。
- 本次 runId：`87d86971-86ef-48df-bfaa-8d17122c8b30`；原始输出在 `window.log`，运行器退出码在 `exit-code.txt`，本板产物副本在 `case-window-review-step.json`。

## 结果

- 运行器 **exit 0**。判词与产物的 `task=WB-02`、`mode=review-step-only`、`runId` 一致；四项该模式应有检查均为布尔 `true`。源码摘要 **16/16** 与当前磁盘逐项一致（按 LF 归一化），无 GPU FATAL 行、无残留 Electron/Python/原生宿主进程，临时 profile 已移除。逐项读数及 SHA-256 见 `verification.json`。
- 15e：甲的读取在锁内保持在途；离开复核页；经工作区按钮打开乙，Main 的 `received → beginDraining → reclaimAll → open → settle → answered` 全部走到；迟到的甲读取以 `FORBIDDEN` 结束，outstanding 归零；之后页面仍在乙且未混入甲的行。乙案迟到后的截图 `review-switch-after-late-87d86971.png` 已人工查看，画面仍显示“切换案件乙”及乙案的一处待复核行。
- 相关运行器单测本轮重新执行：`node --test tests/product/case-window-runner.test.mjs tests/product/acceptance-timeout.test.mjs`，**35/35 pass，exit 0**。

## 范围限制

本次只证明最新运行器和构建下的 15e 定点场景。数据变化场景、原配置完整窗口验收、未接通的人工选词与图片区域操作、其余面板、决定重新绑定及相关发布阻断仍按 `docs/verification/WB-03-验收.md` 与 `docs/WB-03-交接清单.md` 保持未完成；不据此刷新其他板块的旧摘要。
