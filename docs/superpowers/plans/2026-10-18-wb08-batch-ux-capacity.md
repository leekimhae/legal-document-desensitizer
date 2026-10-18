# WB08-BATCH-UX-01 Implementation Plan

> For agentic workers: Use superpowers:subagent-driven-development. Track each task and its evidence in the task ledger.

**Goal:** 修复批量解析、复杂入口和 1 GiB 整案导入限制，完成本机验证后交 T 复测。
**Architecture:** Main 管理有界批次和 scoped 工作区事务，独立解析租约、两普通槽/一 OCR 槽。界面渐进展示，容量契约与解析输入一致。
**Tech Stack:** Electron、React、TypeScript、Python、Windows AppContainer。
**Spec:** ../specs/2026-10-18-wb08-batch-ux-capacity.md

## Global Constraints
用户已批准直接实施；仅本地提交。保留原根目录脏文件。批次 2 GiB、案件 8 GiB、单份 32 MiB，数量边界 64/256。正式 OCR 与全部验收门禁不提升。原生测试按同一宿主串行，不并行重建。

## Review Focus
1. 取消与进程清理重叠：必须等待所有已启动任务退出再解除忙态。
2. 活跃兄弟作业的租约：恢复不得撤销它们的 ACL。
3. 大文件夹含不支持格式/拒绝项：拒绝不能污染后续可导入材料的容量预算。
4. 页面折叠、切换和过期响应：不能丢失忙态或隐藏必须确认的最终预览。
5. 同案/跨案请求交错：后台与 UI 都必须保持工作区归属和写入互斥。

## Task 1: 容量与解析一致性
Files: shared/import-contract.ts, electron/import/collect-sources.ts, renderer/ImportPanel.tsx, Python markitdown_adapter.py/sidecar_worker.py 与相关测试。
Interfaces: importLimits 常量仍供原调用者使用；输出 schema 由根任务重新导出。
- [x] 新增 2 GiB/8 GiB、32 MiB、一字节越界和拒绝预算测试并确认 RED。
- [x] 最小修改，保留流式复制及既有校验。
- [x] 运行相关 Node/Python 测试；原生导入验证由根任务串行安排。
- [x] 本地提交，记录精确范围。

## Task 2: 真正并发的解析批次
Files: 新增 parsing-batch-contract 与调度/会话模块；sidecar、路径租约/恢复、workspace-controller/register、import-store 的定向输入读取。
Produces: route-batch、route-batch-status、route-batch-cancel；workspaceId/batchId 绑定的元数据快照与逐材料状态。
- [x] 先写重叠、并发上限、OCR 单槽、失败、取消排空、来源校验和租约隔离测试，确认 RED。
- [x] 实现 scoped store/批次会话、独立租约和两普通服务实例；保留不可变路由。
- [x] 后端事务覆盖跨通道与跨进程互斥；失败清理保留拒绝边界。
- [x] 单测与串行原生重叠/ACL/取消验证通过后本地提交。

## Task 3: 小白界面
Files: App/shell-model, CaseReviewActionsPanel, RegionPlanPanel, ReleasePanel, StatusPanel 与 CSS/测试。
- [x] 先写主操作/高级入口/最终预览保持可见和忙态测试，确认 RED。
- [x] 折叠诊断、分组/人工/技术选项，保持挂载与所有原处理函数。
- [x] 新增中文说明，错误和运行状态不得藏入折叠区。
- [x] 相关回归与窗口矩阵后本地提交。

## Task 4: 解析界面与整合（根任务）
Files: RecognitionPanel.tsx、解析 UI 测试/夹具、regression/categories、schema pins。
- [x] 先写全部待解析/失败重试/状态轮询/取消/陈旧响应测试。
- [x] 使用 Task 2 精确契约，实现批量主按钮和高级单份引擎选项；跨页保持忙态。
- [x] 合并测试登记/预算，导出并检查 schema，类型/lint/构建通过。
- [x] 本地提交；独立审查全部变更，修复后只复验受影响项。

## Task 5: 候选包与 T 交接
- [x] 串行完成本轮所需本机原生与真实窗口验证，原始失败与修复复验分别留存。
- [ ] 源码冻结后构建新 full 包，核对成员/构建绑定/CRC/SHA-256与启动自检。
- [ ] 更新任务状态、导航和操作日志，提供简单 T 操作顺序与限制。
- [ ] 本地提交；不推送、不把本机通过写为 T 已通过。
