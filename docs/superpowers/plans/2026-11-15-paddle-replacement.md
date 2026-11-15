# PaddleOCR Replacement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 离线PaddleOCR替换MinerU实际后端，保留对外契约，先客机单件后六件，不启动第11次R4。

**Architecture:** 保留历史wire标识与安全原生通道，换用独立Paddle运行时、显式英文模型目录和Paddle检测/识别适配器。几何、输出校验、route和quality原因沿用；模型分数不冒充旧logprob。

**Tech Stack:** Electron/TypeScript、C# AppContainer Host、Python3.10、PaddleOCR3.7.0、PaddlePaddle3.3.1、PP-OCRv6 small。

**Spec:** docs/superpowers/specs/2026-11-15-paddle-replacement-design.md

## Global Constraints

- 不触碰既有案件/发布目录，不改原失败与历史运行账；新包新目录。
- 英文模型绝对路径；运行时禁止联网下载；CPU only；固定版本及原字节SHA。
- route/job/result结构、IMAGE_DOMINANT/NO_TEXT_LAYER及取消/超时/回收保留。
- 不运行第11次完整R4，不发布到GitHub；每个完成的改动有测试和本地commit。

## Review Focus

- 非ASCII安装路径：在模型加载前清楚拒绝，不回退中文用户缓存。
- 缺件/模型或runtime篡改：完整性拒绝，不下载补齐。
- 旋转/裁剪/空白页和异常检测框：保持像素/PDF坐标一致，越界拒绝。
- CTC分数不是token logprob：不伪造质量数据，原路由原因不变。
- 新包不含旧MinerU/Torch载荷；真实客机离线结果绑定精确包/样本/作业摘要。

### Task 1: 固定运行时与离线包

- [ ] 官方下载/记录模型及wheel版本、SHA，构造独立可搬移Python树。
- [ ] 新增references/paddle与工具、包排除/完整性失败单测，确认失败。
- [ ] 修改native runtime路径/锁/可信源码及portable profile，英文包目录；不改变原生安全隔离。
- [ ] 单测与native构建通过并本地提交。

### Task 2: 适配器及生产接线

- [ ] 先增加Paddle输出归一、模型离线/英文路径和接口回归单测并记录失败。
- [ ] 新增paddle_adapter/paddle_ocr，仅worker调用新后端，复用安全几何/写入/quality。
- [ ] 保留外部wire结构，界面标示实际PaddleOCR，质量缺失明确；相关Python/TS回归通过并提交。

### Task 3: 整体构建核验

- [ ] 独立审查，修正实际问题，完成typecheck/lint/schema及受影响测试。
- [ ] 生成全新离线便携ZIP，逐项核manifest、模型、模型目录和不存在MinerU/Torch载荷。
- [ ] 客机仅新英文目录部署，自检/完整性/原生链就绪核验，不改旧目录。

### Task 4: 客机离线单件→六件

- [ ] 以新引擎真实进程禁网验证，单件两页PDF300dpi/文本/框/公司日期208元编号与耗时核验。
- [ ] 单件通过后新案仅六件导入解析，逐件route/job/result/quality/耗时与原件对照。
- [ ] 回收原始证据、日志、失败和实际限制；维护任务书/导航/操作日志并提交，停止，等待R4批准。
