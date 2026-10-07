# WB-05 v2 工作区注册与恢复实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让 Main 可显式创建并重新打开独立 v2 合成工作区，持久绑定案件/发布格式与真实根身份；旧业务入口在接线前拒绝 v2。

**Architecture:** 保留 v1 配置 schema 的导出，新增严格的 v2 注册清单，旧程序会因 schema/data/layoutVersion=2 拒绝。新建用 Main 私有目录中 create-only 阶段记录绑定两根身份及预定 epoch；恢复只接管已记录身份，身份落盘前的中断间隙遇到既有根则拒绝。资源保存仍使用已实现的 CaseGenerationStore；UI 默认新建及旧业务写入口本阶段不切换。

**Tech Stack:** TypeScript/Zod、NativePathBroker 首建/身份围栏/持有读取、Node 原生及真实子进程中断测试。

**Spec:** [批准设计](../specs/2026-10-07-wb05-content-activation-design.md) §4/§8/§9/§10。前置 `bb7dc5a`；当前基线 `533bc34`。

## Global Constraints

- 格式 `schemaVersion=2`、`protocol=wb05-activation-v2`；案件与发布使用不同 epoch，并分别持久绑定规范格式字节 SHA-256 与根身份。
- 新建只使用新的 workspaceId 和独立两根；不改写、复制或自动迁移旧案件数据。
- 阶段记录首建且不覆盖；恢复不凭名字接管根，不删除身份不明或已有成果。
- v2 不生成实体 mapping.json 或发布 current.json；资源选头仅由锚点/后继链。
- Main 显式新建入口不接 renderer；旧 importContext/publicationBinding 拒绝 v2，后续新协议消费者通过显式 storageContext 取得绑定。
- 本阶段不是全部业务读者、发布、迁移或 WB05-11/12 正式验收；看板保持该完整阶段未完成。

## Review Focus

- 成功 mkdir 后身份未落盘的崩溃：既有根不接管、不删除，明确恢复拒绝。
- 格式文件被替换为另一份合法规范文档：注册 SHA 与 epoch 必须拒绝，不能接受新空链。
- 新建恢复中发布父目录被真实 junction 替换：实际原生围栏拒绝，外部字节不变。
- 修改配置 label/revision 不得改变首份注册的格式绑定，真实对象身份变化拒绝。
- 已完成工作区可有资源代次，恢复不得再按“空根初始化”抹掉或拒绝已提交成果。

## Task 1: v2 注册清单与 create-only 新建恢复

**Files:** Create `desktop/electron/workspace/v2-workspace.ts`, `tests/product/wb05-v2-workspace.test.mjs`。

**Interfaces:** `v2ManifestSchema`；`V2StorageContext={caseRoot,publishRoot,workspaceId,case:{rootIdentity,epochId,formatSha256},publication:{rootIdentity,parentIdentity,epochId,formatSha256}}`；`createV2Workspace(broker,internalRoot,publishParent,label,appVersion,checkpoint): Promise<V2Manifest>`；`recoverV2Workspaces(broker,internalRoot,checkpoint): Promise<number>`；`verifyV2Registration(broker,caseRoot,manifest): Promise<V2StorageContext>`。不生成 caller-supplied epoch，阶段 intent 在任何根创建前固定两份格式文档的身份。

- [x] 写失败测试：仅显式入口可新建；两根/规范锚点/无旧指针、首份清单绑定、重新打开后可使用 CaseGenerationStore；错 epoch/身份/未知字段/混合版本拒绝。
- [x] 跑 RED（`node --test --test-concurrency=1 tests/product/wb05-v2-workspace.test.mjs`）；确认缺能力，保留日志。
- [x] 实现严格 schema 与围栏首建：`.v2-creation-<workspaceId>/intent.json`、`root.json`、`publication.json`、`complete.json`，后继记录绑定前序字节摘要；完成记录只在注册清单与锚点核对后首建。
- [x] 写中断/真实 junction/碰撞测试并实现恢复：记录已绑定的根继续完成，未知身份不接管；完整工作区验证首份注册及格式而不重新初始化资源目录。
- [x] 跑相关 GREEN，验证外部哨兵、旧文件字节和自有夹具清理。

## Task 2: WorkspaceStore 显式集成与旧入口格式隔离

**Files:** Modify `desktop/electron/workspace/workspace-store.ts`；extend `tests/product/wb05-v2-workspace.test.mjs`；Maintain WB-05 文档/日志/看板证据。

**Interfaces:** `WorkspaceStore.createV2(parent,label): Promise<WorkspaceSummary>`、`storageContext(id): Promise<V2StorageContext>`；`open/recover/saveConfiguration` 支持严格 v2 清单；`importContext/publicationBinding` 保持旧返回类型，但对 v2 抛 `WORKSPACE_VERSION`。默认 `create()` 和 renderer 契约不变，后续整体接线时再启用 v2。

- [x] 补真实 Main store 测试：打开/保存 label/revision/启动恢复支持 v2；默认新建仍 v1，旧上下文拒绝 v2；旧 schema 拒绝新注册，旧原件摘要不变。
- [x] 实现显式 Main 接入、初始注册与后续 revision 的 storage 绑定一致性，配置中断恢复不得改变绑定；不以 renderer 隐藏按钮替代数据入口拒绝。
- [x] 在真实子进程分别停止 intent/root-bound/publication-bound/registration 阶段，再用新进程恢复；重复恢复 0，未知身份间隙保持拒绝。
- [x] 串行运行 v2 新测试、workspace-store/crash-recovery/workspace-publication-status 和已有代次存储兼容测试；lint/typecheck/schema 与导航验证；阶段来源测试前后绑定一致。
- [x] 独立只读复审，重要问题一次 TDD 修复；登记限定结果与仍待接线范围，精确暂存并本地提交，不推送 GitHub。

随后接入容器幂等与全部读者、Main 发布和受控授权、显式副本迁移及正式复验。当前实现不提前宣称整项工作区/读者阶段已完成。

结果：workspace-registration-verification.json 登记 96/96、exit 0；88 份来源前后一致；新增临时根/原生进程 0；lint/typecheck/schema 0。独立复审的重要问题已 RED→GREEN。完成 origin 由目标读取验证，跳过全局新建恢复；恢复不是健康扫描。全部读者阶段仍实施中，后续协议链未启用。
