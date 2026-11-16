# WB08 第3步按钮定位修复计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 类别读取及运行识别入口先滚入/聚焦并重取真实控件，校验同案、可见和启用后才点击；定位未就绪返回具体几何诊断。

**Architecture:** 将五个已在21件闭包中的leaf提升到canonical scripts，沿用R12接口供现有source-map生成和后续新轮次语义绑定。通用UI定位放controls，单次意图/Invoke门禁放review-ui；两个入口消费明确的READY/BLOCKED/UNKNOWN状态，纯断言区分被动控件和动作目标。

**Tech Stack:** Windows PowerShell5.1、UIAutomation、Node test、现有SHA依赖门禁。

**Spec:** 本聊天2026-11-16用户三项按钮可见性修复要求；第14次原始错误和控件证据见docs/verification/WB08-R4-第14次完整复测-20261116.md。

## Global Constraints

- 不启动第15次完整R4，不修改产品代码/包/客机执行策略，不使用客机Bypass。
- 第14次案件、发布目录、失败证据和已有工具副本原状保留，新的专项目录/账号上下文独立绑定。
- 定位后重取元素，click前再核本案/主PID/唯一/可见/启用；blocked不写识别intent、不click、不声称读取成功。
- 已写intent且Invoke尝试不确定时保留SUBMISSION_UNKNOWN，只读观察，禁止自动重试。
- 真实专项用新单TXT案，只解析一次、识别提交一次，无OCR、不进03、不作整轮R4验收。
- 本机/客机前后证据与新脚本SHA保全，测试及验证完成后本地Git提交，不推送。

## Review Focus

- ScrollItem不支持、Focus后仍offscreen：诊断保留真实支持情况和目标/窗口/滚动视口rect，无假坐标。
- Scroll/Focus引起UIA stale：每步重取，不能点旧对象。
- 保存类别按钮因滚动离屏：只核唯一/disabled；点击目标仍要求visible+enabled。
- 定位到click之间案/进程/目标状态变化：必须拒绝，无intent或不确定提交后不重试。
- 专项1件与R4六件分别绑定，不能放宽原R4六件守卫或复用旧UUID。

## Tasks

- [x] 1. 先编写并运行红测：滚动/焦点成功、仍不可见诊断、missing/duplicate/disabled/stale/错案及Invoke不确定；覆盖被动保存按钮离屏。
- [x] 2. 提升controls/review-ui/step03-assertions/load-policy/run-recognition五leaf，最小实现及绿测；实际生成仍21件/15入口，并核来源及helper字节一致。
- [ ] 3. 独审后冻结新专项工具、旧14 SHA及目录身份；恢复新连接并核断网/普通账号原参数/无旧产品进程，创建全新单TXT专项案。
- [ ] 4. 在真实客机复现运行按钮offscreen，再执行修复后定位及唯一点击；保存前后rect/viewport/焦点/intent/实际scan回执；不进03。
- [ ] 5. 正常关闭，核旧案/旧证据未变，核新案提交一次及无OCR/无15；更新报告/任务书/日志/测试并本地提交，等待用户批准后续R4。
