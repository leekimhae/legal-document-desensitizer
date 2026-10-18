# WB08 预览人工确认一致性 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 让公开就绪检查与发布检查共同依据真实保存的人工预览确认。

**Architecture:** Main 在同一案件锁内读取并核验 review.confirm-preview 双侧记录，将可信 witness 与当前 preview/context/render 三项绑定。首次确认仍使用内部事实预检；IPC 和发布门禁保持。

**Tech Stack:** TypeScript, Zod, Node test, Electron, Windows PathBroker.

**Spec:** 本文设计约束及 docs/verification/WB08-批量解析与整案容量-20261018.md 的 PREVIEW_NOT_CONFIRMED 接续。

## Global Constraints

- 任务 WB08-PREVIEW-CONFIRM-01；只修复预览人工确认状态，不调整 OCR 和遮挡精度。
- 当前用户授权继续修复；复用隔离工作树，不改原仓库25项既有脏文件，不推 GitHub。
- 两侧完全缺失返回 PREVIEW_NOT_CONFIRMED；单边缺失、损坏、摘要不符继续硬拒绝。
- 内部 reviewReadinessInLock 不要求已有确认，保证首次 confirm 不出现循环依赖。
- T 基线 c3a96dd0；增量包仅取新 Main，保留 C3 Python/native；不携带未发货性能候选。
- 所有整体功能/正式/分发/生产门禁保持 false；T 复测另行记录。

## Review Focus

- caller 回传新摘要时无持久确认仍未确认。
- 保存确认后 null 查询及重建 controller 恢复；陈旧 caller 仍拒绝。
- preview/context/render 任一变化均使旧确认陈旧。
- 损坏或不完整账本不降级为普通未完成，也不回退旧记录。
- 发布的图片/策略等阻断原因不丢失；查询不写入确认。

## Task 1: Main 可信确认与测试

**Files:** desktop/electron/case/case-controller.ts; desktop/electron/case/review-readiness.ts; tests/product/review-readiness*.test.mjs; tests/product/preview-{confirmation-contract,witness-readiness}.test.mjs; tests/product/region-case-chain.test.mjs.

**Interfaces:** committedPreviewWitnessInLock -> 已验证 PreviewConfirmation|null；bindCommittedPreview(ReviewReadiness, PreviewConfirmation|null) -> ReviewReadiness。内部原始预检与现有 publication verifier 保持。

- [x] 修改实际空案回归，echo 摘要仍预期 PREVIEW_NOT_CONFIRMED；执行一次 RED，1 fail/0 skip，确认失败原因正是缺少此 blocker。
- [x] 实现锁内可信读取及三摘要绑定；补纯函数、private handler 与真实案件确认/重建回归。
- [ ] 运行受影响定向测试、typecheck/lint/schema；独立审查，无跳过/超时后才记通过。
- [ ] 更新范围记录/操作日志并创建对应本地 commit。

## Task 2: C3 增量修复包

**Files:** 新 artifacts/WB-08/preview-confirm-fix-20261018/ 及 releases/portable/ 下独立交付目录；新验证记录与操作日志。

**Interfaces:** 新构建 Main 四文件组映射回 C3 既有 chunk 路径；README/manifest 固定点重算；其余清单条目完全保持 C3。

- [x] 校验 C3 补丁视图112件以及4个Main闭包；构建后仅选 Main 输出，禁止带入性能 Python/native。
- [x] 制作六文件现有路径增量，复用成熟原子替换/逆序回滚/精确重试 installer。
- [x] 定向 installer/回滚/幂等/路径测试及ZIP逐件CRC/SHA，实际包范围验证。
- [ ] 更新文档/证据，本地 commit；给T安装及未确认→确认→重开明确步骤。

## 2026-10-19 定稿接续

本轮Main负例profile按root-verification.json完成实际Electron空案/自检/安装器/ZIP验证；额外完整区域链V1已通过、V2仍运行，未提前记全套完成。T收到本次小补丁后回读原确认并复核发布，继续保留未验门禁。
