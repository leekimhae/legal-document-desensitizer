# WB-05 原生激活基础实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 先实现并实测保持文件保护句柄时首建激活记录的原生基础，作为 v2 案件/发布接线的强制前置门槛。

**Architecture:** 在现有 PathBroker 私有管道增加会话内持有、首建和不覆盖激活原语。共享现有路径/身份/链接检查，旧提交入口暂不替换；不在关键步骤关闭旧对象或新材料句柄。该原语由 Main 私有类型接口调用，尚不向 Renderer 开放。

**Tech Stack:** Windows NTFS、.NET Framework C#、Electron Main TypeScript、Node 原生测试。

**Spec:** [已确认详细设计](../specs/2026-10-07-wb05-content-activation-design.md)。用户 2026-10-07 指令“开始实施”授权执行，本计划直接执行，不再重复索取实施许可。

## Global Constraints

- 当前分支继续执行，保留历史脏文件/未跟踪证据；只提交明确文件，不推送 GitHub。
- 不迁移/修改真实用户数据；全部实测使用本次拥有的合成临时根。
- activation 记录最多 4096 字节；材料单文件最多 1,048,576 字节；超限拒绝。
- 保护句柄禁止写/删除共享；原子首建记录用同父目录临时文件 rename、ReplaceIfExists=false。
- 租约绑定原生进程会话；借用句柄不交给会关闭其底层 handle 的 FileStream；撤销/EOF 必须释放。
- 第一阶段仅实现通用原生原语；不是完整 v2 协议、不是 WB05-11/12 产品接线验收通过。
- 修改产品来源后旧看板结果只能保留为历史，不把来源失效误报成新的产品失败或成功。

## Review Focus

- 零字节文件也必须能固定并验证摘要，不能用“正数长度”掩盖合法空材料。
- 同前驱并发在两个真实 Native 进程中争同一目标；不能靠一个会话锁伪造唯一成功。
- 写入/改名在租约持有期间真实尝试并失败；正常读/释放后写入对照可行。
- 已提交后释放租约不得删除成果；激活冲突不删除他人槽位或旧材料。
- 错根、错身份、跨会话租约、重复释放、管道关闭都要安全失败/释放，不留下自有临时文件。

## Files and interfaces

- Create `desktop/native/GenerationLeases.cs`：现有 Broker 的 partial 实现；集中管理会话文件租约和激活记录。
- Modify `desktop/native/PathBroker.cs`：partial 声明、路由、EOF/finally 释放；旧操作语义保持。
- Modify `tools/windows/build-path-broker.mjs`：同时编译两个来源，PE pin 纳入两个来源。
- Modify `desktop/electron/paths/native-broker.ts`：`holdFile`、`createHeldFile`、`activateHeld`、`releaseHeld` 类型接口及严格回复校验。
- Create `tests/product/wb05-native-activation.test.mjs`：真实两个原生进程及独立文件系统动作。
- Modify `tests/product/wb05-mapping-race.test.mjs`：临时编译变体带上 partial 来源，保持旧反例的实际身份。
- Maintain `artifacts/WB-05/native-activation-*` 独立日志和 `docs/verification/WB-05-验收.md`，不覆写旧回执。

`HeldFile = {leaseId: UUID, identity: NativeIdentity, bytes: number, sha256: Hex64}`。

`holdFile(path, check: PathCheck & {identity: NativeIdentity, expectedBytes: number, expectedSha256: Hex64}): Promise<HeldFile>` 从受检只读句柄核对并保持保护；不返回文件内容，不放大管道。

`createHeldFile(path, data: Buffer, check: Required<Pick<PathCheck,'anchor'|'anchorIdentity'>>): Promise<HeldFile>` 原地首建独立对象、flush、同句柄复算并持有；文件在 activation 前仅是候选对象，通用原语不替它决定业务可读性。

`activateHeld(path, record: Buffer, check: Required<Pick<PathCheck,'anchor'|'anchorIdentity'>> & {leases: string[]}): Promise<HeldFile>` 至少一个已持有租约，全部在同会话有效；从同一保护句柄复算各对象，与取得时事实匹配；临时记录首建/flush/复算后不覆盖改名，所有租约一直保持。后续存储阶段扩展为返回记录租约并保持至 Main 确认，避免原 RW 生产句柄与新 deny-write 读取句柄相互冲突。这里只把记录当作 Main 已校验的有界字节，完整 v2 schema/链解析由下一计划实现，不暗示该原语自己提供前驱选举。

`releaseHeld(leaseId: string): Promise<void>` 幂等释放；不删除对象。未激活对象由上层所有权 journal 清理，不由通用租约猜测其是否业务已提交。

## Task 1: 原生关键原语与真实攻击对照

- [x] Step 1: 写真实失败测试：能力缺失应断言失败；正常 hold/create/activate；持有期间 old/new 写入和 rename 拒绝；释放后写入正常；冲突槽位原字节不变；两个 Native 同槽位仅一个成功；空文件、超限、错误身份/摘要、跨会话租约拒绝。
- [x] Step 2: 运行 `node --test tests/product/wb05-native-activation.test.mjs`，确认因原语缺失失败，保存 RED 日志/退出码。
- [x] Step 3: 实现上述四个接口及 partial C#，所有临时记录在异常路径按自身句柄删除；已成功改名的记录永不由 finally 删除。
- [x] Step 4: 编译 Native 并串行运行新测试及旧 native-path-broker/wb05-mapping-race，证明新增原语未破坏旧读取、追加、ACL 和竞态测试。
- [x] Step 5: 运行 lint/typecheck/schema、导航与构建可复现检查，修复实际问题；真实来源冻结的本阶段收据明确不等同完整产品接线验收。
- [x] Step 6: 写阶段日志、更新任务与看板为“实施中/旧来源历史”，仅本阶段文件本地提交。

## 后续依赖计划

本计划通过后连续推进；每个子系统先写对应细化计划与失败测试，避免在原语尚不可行时同时改全部消费者。

1. v2 契约/黄金字节/资源头解析：`desktop/shared/activation-contract.ts`、`desktop/electron/case/generation-store.ts` 与 Python 解析适配，锚点/前驱/序号/链上限按设计，正式接口 `resolveHead`/`commitContainerGeneration`。
2. 案件容器与 v2 工作区：`commit-store.ts`、workspace-store/注册、全部 readCommitted/审计/恢复固定路径消费者，v1 可达写入口拒绝；幂等依据激活事实对账。
3. 发布 Main 最终提交与读者：worker prepare、Native 固定源复制、`commitPublicationGeneration`、发布控制器/签署/允许列表/Agent grant 与受控 current 视图；取消/恢复逐阶段验证。
4. 显式副本迁移：新身份重新认证加密、历史只读留档、不继承复核签署；旧应用隔离和原件摘要不变实测。
5. 当前来源统一复验：真实 WB05-11/12 攻击窗口、AppContainer/Main/打包调用链、资源峰值与清理，正式冻结后不再修改来源。

原生门槛失败时不得关保护句柄或退回旧覆盖方案；按设计记录失败原因并重新评估。成功后仍保持 WB-05 未收口，直到所有受影响产品入口和正式门禁完成。

## 阶段登记

原生基础提交 `1132c09`；严格契约与代次存储提交 `bb7dc5a`，累计限定验证 38/38。独立[实施看板](../../../tools/wb05/implementation-dashboard.mjs)在原本机地址展示 2 个阶段限定验证、4 个后续阶段。来源变化将阶段通过降为历史；证据损坏拒绝展示。旧冻结看板模块与回执不修改，历史 12/1 不作为当前结果。

看板复审发现混入矛盾测试汇总仍可能显示通过的问题，已确定性 RED→GREEN 修复；看板/导航合计 9/9，无取消/跳过。仅看板核查，不重跑未变化的 38 项底层测试；完整产品仍未启用此存储，未迁移数据。
