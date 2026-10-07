# WB-05 容器提交与幂等对账实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [x]`).

**Goal:** 在可信 v2 工作区注册上提供业务容器保存/读取/重试和真实中断对账，不再凭旧固定路径或相似对象认领成果。

**Architecture:** 延续代次存储，pending 前确定 generationId；保护完整资源链与候选，原生首建后继为唯一提交事实。独立严格 version 3 台账绑定资源、epoch、前驱和计划代次；保留旧 version 2 台账及追加协议。Main 新接口保持私有，全部业务消费者切换前不启用 renderer v2。

**Tech Stack:** TypeScript/Zod、NativePathBroker、真实文件与进程中断测试。

**Spec:** [批准设计](../specs/2026-10-07-wb05-content-activation-design.md) §4/§6/§10；基线 fefb931。

## Global Constraints

- v2 只能从 WorkspaceStore.storageContext 取得可信根身份及格式 SHA；不从当前磁盘重新授信。
- 资源链的格式、前驱、工作区、epoch、操作、token/request、对象长度/摘要及容器元数据必须一致。
- pending 在对象创建前落盘；激活成功后台账追加失败只能返回需对账及 operationId，不得宣称未保存。
- 历史本操作激活须沿当前合法链查到，且对象字节可验证；不能以当前对象内容相似代替激活事实。
- 仅删除持久归属记录及实际身份一致的未激活对象。身份记录落盘前的间隙留下既有候选时拒绝自动接管/清理。
- 每次改动配套测试、本地提交；不推送、不改历史脏文件。不把开发检查当 WB05-11/12 产品验收。

## Review Focus

- 台账被删除、截断或重绑定，已有激活不能被当作首次请求再执行。
- 本操作激活后另一个操作继续推进，原 token 仍以其历史激活证明返回原结果。
- pending 的前驱被另一写者占用，不能接管胜者或删除其对象。
- 候选目录创建/文件创建至归属记录落盘的间隙，不凭名称删除外来对象。
- 激活后提交台账失败及重复对账，必须一次生效；Native 保护会话不泄漏。

## Task 1: 可追踪代次与受保护历史读取

**Files:** Modify `desktop/electron/case/generation-store.ts`; create `generation-recovery.ts`; create `tests/product/wb05-generation-recovery.test.mjs`.

**Interfaces:** commit metadata 可指定合法 generationId；`activationHistory(leaseId)` 返回被持有链的副本；`readActivatedSuccessor(leaseId,predecessorDigest)` 从该链读取对应容器并保持对象保护。归属记录与恢复帮助函数绑定候选/目录真实身份和计划意图，只在确定未激活时清理。

- [x] 写失败测试并执行 RED：计划 ID、历史继任读取/保护、错误前驱/损坏对象拒绝；归属记录缺失和身份变化拒绝清理。
- [x] 实现接口及严格归属记录，Native 仍最终激活；验证旧默认随机 ID 和一次消费租约兼容。
- [x] 执行相关 GREEN，保存真实文件保护/清理证据。

## Task 2: 严格 v2 台账与业务提交对账

**Files:** Create `generation-ledger.ts`, `generation-commit-store.ts`, `tests/product/wb05-generation-commit.test.mjs`; legacy `commit-store.ts` 最小格式门禁；维护 WB-05 状态/日志。

**Interfaces:** 独立 version 3 台账；`V2CaseCommitStore.open(context)` 自有 Native 会话/案件协作锁，`read(action)`、`commit(request)`、`close()`。body 接收固定 head 与容器快照。返回 committed/refused 或含 operationId 的 uncertain。新入口不接 renderer。

- [x] RED：首次提交与原 token 重放不重复 body；同 token 不同请求拒绝；真实阶段停止后新进程对账；激活后追加失败返回 uncertain；缺损/伪造台账及链关系拒绝。
- [x] 实现 pending→激活→独立解析→committed；全资源链与台账互证，恢复 abandoned 后仅清理证明归属的候选；历史本操作已激活不因后继推进而丢失原结果。
- [x] 旧固定路径入口对 v2 拒绝；默认 v1 行为保留。
- [x] 一次独立只读整体复审，重要问题 TDD 修复；串行限定整组与旧兼容测试，来源前后绑定、退出/跳过/清理检查及 lint/typecheck/schema/导航。
- [x] 更新范围、看板历史降级和日志；精确暂存本地提交，不推送。

全部控制器/worker 消费者、发布签署/受控授权、显式副本迁移和正式 WB05-11/12 仍是后续门槛；本计划完成不等于整项读者阶段完成。
