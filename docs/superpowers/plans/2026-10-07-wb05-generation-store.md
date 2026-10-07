# WB-05 v2 契约与案件代次存储实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 实现可在真实 Native 上独立验证的 v2 案件资源头解析/代次提交，随后供完整产品接线调用。

**Architecture:** 确定的锚点和前驱摘要决定唯一后继路径；解析时保持记录及当前容器的原生租约。写入新容器并首建后继，不覆盖旧容器。保留既有容器自校验；本阶段暂不启用真实工作区新建/迁移或替换 v1 控制器。

**Tech Stack:** TypeScript/Zod、原生会话租约、Node 原生进程测试。

**Spec:** [详细设计](../specs/2026-10-07-wb05-content-activation-design.md)。前置提交 `1132c09`。

## Global Constraints

- schemaVersion=2、protocol=wb05-activation-v2；未知字段/重复键/非规范字节拒绝。
- 记录最多 4096 字节、链最多 4096 条；不从目录枚举、缓存、mtime 选头。
- 前驱槽位出现损坏必须拒绝，不能回退；当前对象缺失/摘要/元数据不符拒绝。
- 新对象唯一首建、所有前驱记录/当前内容租约直到提交后判定仍持有。
- 显式新空合成根初始化；不在现有 v1 根自动创建格式或迁移。
- 不提供幂等台账/业务控制器接线的假完成；该存储返回激活事实供下一阶段使用。

## Review Focus

- 标记不存在与 IO/权限/重解析错误严格区分，仅真实叶子不存在可结束链。
- 外部移换目录和伪造 epoch/工作区/资源不能被当作正确头。
- 两个存储实例读同一头后，失败者只能冲突，不得自动重试到另一代。
- 容器 operationId/requestDigest/preStateDigest 与资源动作必须匹配，不因文件摘要自洽便接受。
- 失败解析/提交释放租约，不阻塞后续访问；已激活成果与冲突方成果不删除。

## Task 1: 规范字节和严格契约

**Files:** Create `desktop/shared/activation-contract.ts`, `tests/product/wb05-activation-contract.test.mjs`。

**Interfaces:** `formatBytes(document): Uint8Array`、`parseFormat(bytes): FormatDocument`、`recordBytes(document): Uint8Array`、`parseActivation(bytes): ActivationRecord`、`genesisDigest(anchorBytes,resourceKey): Hex64`、`actionResource(action): CaseResourceKey`；错误用 `ActivationError` 的固定 code。摘要使用 `node:crypto` 的消费放在 Main，shared 契约只做格式/规范字节，不导入 Node-only crypto；genesisDigest 由 Main generation-store 导出。

- [x] 写失败测试：固定 JSON 字节、中文/U+2028/转义、未知字段、重复键、大小写 UUID/摘要规则、动作资源映射及 4096 边界。
- [x] 运行确认失败，然后实现 schema 和规范 JSON；TS/Python 黄金向量逐字节一致，C# 在 Native 存储测试证明原样持有/激活不重编码。
- [x] 运行契约测试、typecheck/schema、lint，提交与日志登记。

## Task 2: 原生受检读取及代次存储

**Files:** Modify `PathBroker.cs`, `GenerationLeases.cs`, `native-broker.ts`；Create `desktop/electron/case/generation-store.ts`, `tests/product/wb05-generation-store.test.mjs`。

**Interfaces:** `tryReadHeldFile(path,rootCheck): Promise<{present:false}|{present:true,file:HeldFile,data:Buffer}>`；`CaseGenerationStore.createEmpty(broker,root,workspaceId): Promise<CaseGenerationStore>`；`open(broker,root,workspaceId,rootIdentity,expectedFormatSha256): Promise<CaseGenerationStore>`；`resolveHead(resource): Promise<GenerationHead>`；`commitContainerGeneration(leaseId,bytes,{tokenDigest}): Promise<CommittedGeneration>`；`releaseHead(leaseId): Promise<void>`。格式摘要必须由下一阶段工作区注册持久绑定，不能从不受信任的新锚点自学 epoch；提交同步独占消费头租约，读/激活回执在确认后统一释放。

- [x] 写失败测试：受控不存在/存在/损坏分支、首次和连续提交、前驱固定窗口、真实两个写者冲突、损坏后继/对象不回退、错误绑定/容器拒绝、关闭/释放后恢复写入。
- [x] 运行并确认能力缺失后实现 Native 只对最后一级 ERROR_FILE_NOT_FOUND 返回 absent（父目录仍受检固定）；其他错误一律拒绝。
- [x] 实现空根初始化、固定格式锚点、确定槽位链、当前对象校验和 opaque 本会话头租约；成功与错误路径释放各自拥有的句柄，不删除成果。
- [x] 串行运行新增 Native/存储测试及受影响兼容测试，冻结本阶段来源与实际退出/清理读数。
- [x] 独立只读整体复审；重要问题用 RED→GREEN 修复；本地提交，继续保持产品总验收未完成。

后续：v2 工作区/案件业务及全读者→Main 发布/授权→显式迁移→正式复验；这些不由本阶段单独通过替代。

## 实施结果（2026-10-07）

任务 1/2 已完成本阶段实现与独立复审。能力缺失 RED、规范字节 GREEN、并发失败候选清理及回执数据摘要绑定 RED→GREEN 均保留。独立复审两项重要问题（头租约重复消费、失败二次读取遗留隐藏租约）已由确定性 RED→GREEN 修复。正式产品未启用此存储，未迁移现有数据。

[本阶段回执](../../../artifacts/WB-05/generation-store-verification.json)：测试前后源码/二进制绑定一致；38/38、exit 0，无取消/跳过，新增临时根与 Native 进程均 0；lint/typecheck/schema exit 0。该结果为限定范围开发验证，不等同 WB-05 全部产品验收。实施看板在前一计划 Step 6 单独补齐，不改旧冻结看板与回执。
