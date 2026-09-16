# T02.4 Agent 数据策略实施计划

> 执行方式：当前会话内按 executing-plans 与测试先行流程逐项完成，独立只读审查后本地提交。

**Goal:** 形成可执行的 Agent 发布允许列表、严格候选清单校验和同源 `AGENTS.md` 模板。

**Architecture:** 沿用已批准的 ADR-005 及 T02.3 路径服务。策略为可信代码内固定的默认拒绝规则，校验 Main 提供的候选描述，不接收可扩权的用户策略。导出 JSON/Schema 和人类可读模板；Agent 读取入口先执行路径允许列表，版本路径只接受当前指针版本。

**Tech Stack:** 既有 Node 24.19.0、TypeScript 5.9.3、Zod 4.5.4、Windows 原生路径 broker，不新增依赖。

**Spec:** `docs/research/T00.5-架构决策记录.md` ADR-005、`docs/产品设计与分阶段任务书.md` F08、7.2、T02.4。仅 Main 管理权限，Agent 只读独立发布区；模板不是 OS 权限替代。候选审核/扫描字段是 Main 的前置条件声明，不证明字节已脱敏；实际扫描/重建由 T07.1-T07.3 实现。

## 1. 可执行策略与导出

Files: `desktop/shared/agent-policy.ts`、`desktop/shared/agent-instructions.ts`、`tools/agent/export-policy.mjs`、`tools/agent/check-publication-plan.mjs`；生成 `contracts/agent/agent-data-policy-v1.json`、`contracts/agent/publication-plan-v1.schema.json`、`templates/agent/AGENTS.md`。

Interfaces: `classifyAgentPath(path)` 返回固定规则或 null；`evaluateAgentArtifact(raw)` 返回固定允许/拒绝结果；`validateAgentPublicationPlan(raw)` 校验严格版本、必需文件、唯一目标、当前 releaseId、审核声明与资源上限；`renderAgentInstructions()` 输出固定无案件信息的模板。

- [x] 先写测试：安全 Markdown/表格/批准图片可通过；未知 JSON、原始 PDF/DOCX、OCR、映射、密钥、日志、目录碰撞、编码穿越、私密元数据字段、未审核/未扫描记录不能通过。例如 `assert.equal(evaluateAgentArtifact({...approved, classification:'raw'}).allowed, false)`。
- [x] 运行 `node --test tests/product/agent-policy.test.mjs` 确认缺少策略实现失败，再实现静态规则与严格校验。固定 UUID 文件名避免泄漏原始文件名；所有未知属性、类型、路径和版本失败关闭。
- [x] 先补导出/CLI 测试，再实现同源 JSON/Schema/模板。`node tools/agent/export-policy.mjs --check` 验证无漂移；CLI 只读取候选描述，不读取或发布案件文件，输出固定代码与数量。

## 2. 接入 T02.3 读取路径

Files: `desktop/electron/paths/path-grant-service.ts`、`tests/product/path-grants.test.mjs`。

- [x] 在真实临时目录写入未知发布文件并通过 Agent grant 尝试读取，先验证当前会读到该文件的失败反例。
- [x] Agent 读取先调用允许列表，版本路径解析 `current.json`，只允许已发布的当前 releaseId；原生 broker 继续执行链接/句柄身份校验。未知或历史版本在读取目标文件前拒绝，不增加 Renderer API，不改变模块权限。
- [x] 回归穿越、链接、当前未发布状态、撤权及原有 AppContainer 权限验收。目录 ACL 的内容约束须由 T07.3 允许列表重建配合；本任务不启动外部 Agent。

## 3. 交付与验证

- [x] 独立只读审查；策略、模板与 CLI 实际正反例执行，保存源码绑定的验收记录。
- [x] 全量产品/Demo、Python 自检、类型、lint、Schema、生产构建，相关真实 Windows ACL 与桌面回归；截图沿用本次真实流程，明确无新增产品页面。
- [x] 更新 README、任务书和 `docs/T02.4-Agent数据策略.md`；清理本次合成目录，创建含 T02.4 的独立本地 commit。不得同步 GitHub。

完成记录：197 项产品/Demo、2 项 Python 自检、类型/lint/构建、11 个 IPC Schema 与3个策略导出物检查通过。CLI/Main 11 项验收、真实导入窗口和 AppContainer 权限回归通过。重复键原字节透出与读取中指针变化已补失败反例并修复，独立复审通过。本任务保留在本地分支并独立提交。
