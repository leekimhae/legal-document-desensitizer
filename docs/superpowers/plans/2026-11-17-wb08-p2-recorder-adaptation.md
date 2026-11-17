# P2 Recorder Local Adaptation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 本地完成真实 provider、后台单 owner runner、恢复 registry 和旧入口桥接，不发起实际 P2。

**Architecture:** 延续 provider 注入状态机与 query/snapshot 辅助类；真实来源在显式 factory 调用时才构造。后台 runspace 独占状态，私有队列交接 pin；旧入口桥接沿用原 CMD 命令，只有未来明确调用时才启动。

**Tech Stack:** PS5.1 STA、C#5/.NET Framework、Node test runner。

**Spec:** [既有规格](../specs/2026-11-17-wb08-p2-recorder-design.md)，本轮授权取自用户当前指令。

## Global Constraints

- 仅本地实现与 Fake/fixture 验证；不启动 VM/产品，不开 P2 run/manifest/claim/实际输出，不启审计、装服务、改权限。
- 保留 helper 恢复对象与句柄所有权；active checkedUtc 取 Wait 前 UTC 下界。
- lastHandoffAccepted 是交接确认；拒收 caller 正常释放，接收后 State.Stop 负责。
- 不改冻结旧工具/证据；新桥接不沿用旧 run 身份，不改变 P1 判断。
- 本地 commit 后停止，等待批准再申请全新身份；不推送。

## Review Focus

- Acquire/Close 双失败、快照 Close 失败不能丢资源或假报空。
- Wait 期间时钟推进/倒退/慢返回不能把 active 证明盖上未来时间。
- permit 后到 handoff 前持续捕获；CMD 重复 pin、晚交接、Stop 竞态保守拒绝。
- 单 owner 串行状态，清理失败保留 runspace 以正常重试，禁止强杀。
- 元数据严格标量/身份核对；原始命令行只在内存分类，不输出标题/异常/registry。

## Tasks

- [x] 核 Git、导航、任务、规格和辅助类契约；复用当前非 main checkout，保留已有脏状态。
- [x] provider/window 红例 → 观察缺实现失败 → 实现惰性真实适配及私有恢复 registry → Fake 验证。
- [x] runner/entry 红例 → 观察缺实现失败 → 实现后台串行控制及旧入口桥接 → 合成验证。
- [x] 联合本地合同、相关回归、PS Parser/C#编译、lint、旧输入保护和独立审查。
- [x] 更新任务/导航/README/操作日志及验证证据，本地提交，停止。

Ruling: 不运行 pnpm test，因为其 build:native 与产品测试包含本轮禁止的产品/权限动作；以全部 P2 recorder 本地 Fake 合同和必要静态检查作为本轮验证闭包。真实普通会话能力仍 UNKNOWN。

Pre-flight: provider 产出既有 Provider 哈希表接口，runner 只在独占 runspace 调用；entry 只通过队列 API 交接。真实 default factory/启动 callback 不在本轮执行。

Ruling: 局部loader中的GetNewClosure不能按名称找到原helper；provider和caller回调显式捕获helper ScriptBlock，实际runspace接缝红→绿。原始helper对象与pin仍私有。

Ruling: Stop admission与终止队列共锁，逐次回执确认拒收；真实runner为PSCustomObject，入口同时支持该类型与字典。两项集成缺陷先红后绿，不用宽泛测试替身掩盖接缝。

Verification: 本轮158独立本地用例分批通过；全组件2项首次直接GREEN，runner历史输出为明确标注的回执摘要。README大小和未用import仅复验失败项。完整结果/限制见本轮verification.json；没有真实能力/启动/采样证据。
