# WB08 OCR最小诊断 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Follow the approved diagnostic scope, not a new acceptance run.

**Goal:** 保留扫描件隔离失败首因和阶段，再交付一次单扫描件诊断复验。
**Architecture:** Main私有有界JSONL + 严格校验的Native/worker私有诊断帧；原业务帧/预算/错误不变。固定候选源码快照叠加本轮显式改动构建小增量。
**Tech Stack:** TypeScript/Node、Python、Windows C#、既有ZIP工具与本地依赖。
**Spec:** `docs/superpowers/specs/2026-11-09-wb08-ocr-min-diagnostics.md`。

## Global Constraints

600000/180000/840000ms、WSA10013、安全边界不变；无原G/full/模型安装；25项原改动保全；无GitHub；只复验既定扫描material一次，前五和额外网络场景不跑。用户已明确选择该方案，当前不再申请流程确认。

## Review Focus

- 父目录链接/既有日志必须拒写，不泄露到发布区。
- 任意message/stack/filename/extra不能进入诊断，未知字符串不能借code字段落盘。
- 业务与诊断序列独立，非法帧仍拒绝，观察器失败不变业务结论。
- 原错误在cleanup覆盖后仍可定位，缺失阶段不能补造。
- 安装前任一hash不符或进程不明，不能产生部分覆盖；回滚不覆盖后续改动。

## Task 1：纯诊断模块与测试

- [ ] 新建`desktop/electron/sidecar/mineru-diagnostics.ts`及`tests/product/mineru-diagnostics.test.mjs`。
- [ ] 先失败测试：闭合集合、写前可见、两job隔离、writer抛错、原文件不覆盖、链接拒写、序号/截断/未知码、原始秘密标记不出现。
- [ ] 实现`parseMineruDiagnosticPayload(value)`、`createMineruDiagnosticTrace(options)`、安全`note`和`finish/stats`，不依赖Electron或新包。
- [ ] 运行纯测及语法/类型检查，提交模块和测试。

## Task 2：Native/Python私有诊断边界

- [ ] 以实际10fbc Native源码为底，保留其已有DACL修复；仅添加MinerU专属诊断，不改原处理逻辑。
- [ ] 新增失败测试验证独立diagnosticSequence和业务sequence互不干扰，非法字段/阶段/数量拒绝。
- [ ] Python adapter/worker添加可选安全observer，捕获隔离/运行时/网络检查阶段及数字错误；worker通过私有帧传递，原progress顺序不变。
- [ ] 扩展既有假socket矩阵；纯Native协议检查/编译，不启动模型或真实网络。
- [ ] 相关测试通过后提交。

## Task 3：Main接线与错误归因

- [ ] 在host-transport.ts验证host diagnostic载荷；supervisor.ts添加可选observer，记录原failed.code、worker错误/progress、exited/cleaned/close、覆盖原因。
- [ ] 在mineru-ocr-service.ts按Main store根创建每job日志，记录grant/bind/prepare及finally撤权，原错误/预算不变。
- [ ] 使用ControlledHost红绿测试，不运行真实引擎；保证观察器异常不改结果、额外文件不写入OCR输出目录。
- [ ] 相关协议、监督器、Python、类型/schema检查通过并提交。

## Task 4：构建、增量、恢复和本轮收集

- [ ] 固定10fbc源及原full SHA，来源逐件钉定；叠加显式诊断源码，不带主目录其他改动。
- [ ] 只构建必要Main闭包和MineruHost，更新完整便携清单与说明固定点；原full不变。
- [ ] 先写安装器受控fixture失败测试，再实现exact-before、CreateNew备份/标记、拒绝活动进程/链接/冲突、after校验、条件回滚。
- [ ] 生成小ZIP，独立逐成员/原包before/after核验；单案收集器覆盖原route、新诊断、补丁清单及规则实际状态。
- [ ] 独立审阅，相关检查通过，本地提交。保留任何构建/安装失败原件。

## Task 5：目标单扫描件复验

- [ ] 软件关闭后按精确根安装增量，保留备份；应用禁网规则仅覆盖本应用并保留UU。
- [ ] 只打开原案并对既定扫描材料发起一次单件请求；不重新导入/解析前五份，不点批量。
- [ ] 收原job+新job日志、阶段、首因、最终结果及本轮进程状态；失败保留不自动重试。
- [ ] 依据实际结果更新现场记录及操作日志，提交。整体门禁不因诊断存在而提升。
