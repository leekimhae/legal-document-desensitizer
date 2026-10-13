# WB-08 诊断失败回执 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 原样收证目标v4的HARNESS_RUN_FAILED，为仅包外诊断增加失败分步回执，并先回收该run专用资源。

**Architecture:** v4全部冻结。v5复制其固定诊断资产，在C#原有控制路径上只记录内存阶段/已取得结果，并在原异常出口附加安全回执；PowerShell仅投影已批准字段。单入口先验证并清理a634专用副本/profile，成功才运行一次探针。

**Tech Stack:** PowerShell 5.1 / .NET C# / Node test runner / 现有便携Python35文件。

**Spec:** `artifacts/WB-08/remote-ui-20261013/diagnosis.md` 的目标v4收证；目标文件原件通过本轮独立receipt绑定。

## Global Constraints

- `distributionAllowed=false`、`productionReady=false`、功能验收失败；不运行案件材料或模型、不重建full、不请求/推送GitHub。
- 原始文件和v3/v4包不改；清理限a6347d8d3a314ad1b5bc1db59d79908f、T账户、桌面测试V4的owned-run目录。
- 原harness全部ACL/capability/句柄/参数/env/cwd/等待及抛出优先级保持；不能额外调用IsRestored，保留原短路。
- 不记录原始Message/ToString/堆栈/stdout/stderr/SDDL/SID/环境值；固定phase JSON通过既有白名单解析。
- 保存失败及原生清理证据，相关检查通过后根代理只提交本轮所属路径。

## Review Focus

- 清理布尔失败掩盖子进程结果：catch可拿到已取得phase及清理布尔。
- 执行异常被清理出口遮住：单独投影允许异常类型/数值，不改变最终抛出顺序。
- 未执行子进程的默认0：started/returned标记控制nullable退出码，不能记为成功。
- 账户/路径/进程未知：严格旧report+intent及固定范围校验，失败不继续新probe。
- 新回执内容注入：阶段枚举、类型/范围/键集合白名单，无法解析只写固定错误。

### Task 1: 固定资产失败回执及目标恢复

**Files:** 新增 `artifacts/WB-08/remote-ui-20261013/bootstrap-probe-v5/`（harness/runner/cleanup/tests/契约/说明）；新增 `diagnostics/bootstrap-target-v4/`；更新WB-08验收、操作日志。

**Interfaces:** C#异常Data的`WB08BootstrapResult`携带SmokeResult及明确started/returned、operation/cleanup阶段；`WB08BootstrapOperationFailure`保留已有异常供安全投影。PowerShell catch只读取这两个专用值，经固定投影后写`partialHarness`和可空phase，不把它视为成功或cleanupVerified。

- [ ] 先测试：清理门禁抛错仍保留已取得phase，未执行退出码null，运行异常可安全独立投影；保存缺实现红测。
- [ ] 仅在原逻辑路径记录固定阶段并附Data；不额外授权/改变判定，不读新材料。
- [ ] 克隆既有账户/文件/进程守卫恢复工具，换成a634固定tuple；测试拒绝75ed或其他路径。
- [ ] 用本机独立无材料原生一次验证失败回执及自身清理，输出localSynthetic=true；其他定点测试与ZIP CRC通过，不运行完整产品。
- [ ] 同步文档/证据、检查暂存范围与原件哈希，创建本地git commit；目标复验仍待用户执行。
