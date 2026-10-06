# WB-05 签署边界修复计划

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline, task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 修复 WB05-01 旧签署落盘竞态与 WB05-02 半行分类，并保持原始失败证据与正常签署行为。
**Architecture:** 按 WB-01 §6.3 的既定方案，signature 只生成经过校验的追加字节；Main/原生 broker 负责读取、案件锁、identity 与 CAS 绑定及刷盘。旧验收写调用迁到工具侧原生适配器，旧路径 API 失败关闭。半行错误码跨 Python/pin/TypeScript/UI 一致，拒绝写入并保留原文件。
**Tech Stack:** Python 3.12、Node 24/TypeScript、既有 Windows PathBroker。
**Spec:** `docs/WB-01-接线与权限设计.md` §4.7.5 / §6.3，`docs/verification/WB-05-验收.md` 两项已复现缺口。

## 约束与裁定

- 用户已明确授权开始修复；当前 checkout 承接证据与看板，保留既有 agent_index.py 状态项和历史产物，不创建新 worktree，不推送。
- 原生任务串行；不改旧报告摘要，不自动截断台账，不安装依赖或修改系统权限。
- 剩余符号链接权限、其他入口攻击与 WB-06 全量验收仍独立登记，不以两个缺口修复替代整体收口。
- Ruling: 旧调用者属于验收工具；将其迁到原生适配器，保留引擎目标分类/纵深检查，但不在隔离引擎内启动受信任 writer。
- 重点反例：最后检查后硬链接/目录替换、内容 CAS 漂移、首次创建竞态、截断与非法行区分、拒绝时原始字节/状态记录不被改写、秘密与路径不进入响应。

## 执行步骤

- [x] 看板读取独立修复进度，保留首轮失败门禁；增加测试，不伪装验收运行。
- [x] 补纯签署无 I/O、旧路径 API 失败关闭、真实 Native 正常/竞态/CAS 测试，记录红灯。
- [x] 将旧 seal 路径写入替换为纯准备接口；工具侧原生适配器沿用 broker 锁/身份/CAS，迁移旧测试和验收调用者。
- [x] 半行独立错误码及共享提示；Main 必须在解析 catch 外识别截断，原文件保留，拒绝事件只写安全元数据。
- [x] 定点验证 Python/Native/IPC/UI/契约与所影响生产者；更新 pin 和成员登记。新源码冻结后执行受影响验证，不重复无关历史整套门禁。
- [x] 复核差异、源码绑定、退出码、清理；登记修复回执及剩余门禁，同步看板/操作日志并本地提交。
