# WB08 ISOLATION_REQUIRED Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Root commits and owns evidence integration. No actual G/UI/full execution is authorized.

**Goal:** 修复已证实的准备超时→15秒强杀→journal残留→ISOLATION_REQUIRED链条，保留原失败与原G全部条件。

**Architecture:** 准备仍在原60秒到期后失败；仅将尚未返回的准备排空、撤权及native cleanup纳入一个锚定原准备绝对截止起算的既有cleanupTimeout窗口，绝不重启窗口或运行迟到作业。

**Tech Stack:** TypeScript supervisor、pinned Node24.19/node:test fake clock与controlled Host、既有桌面构建工具。

**Spec:** docs/superpowers/specs/2026-10-31-wb08-isolation-required.md

## Global Constraints

- G/UI执行0；full0；WB08/WB09全部false；不push。
- S的7b/source/generation/残留不变；C01、G03原件和marker保全；原25dirty不动。
- W2 branch baseline cf1a1d93，复用managed隔离；不重装依赖，仅按已审固定清单从本地缓存恢复缺失的锁定构建文件/链接。
- G时长/时序/双权限、coordinator/profile/fixtures/proof及60秒prepared约束完全不改。
- ordinary cleanup仍120000；准备失败共用该现有预算，prepared/cleanup不能续期。其他运行期终止15秒不变。
- 无证据的冷读原因不宣称解决，不进行猜测性的buffer或ACL放宽。

## Review Focus

- 迟到prepared后永远没有host.run/request/结果成功。
- 等prepared与case revoke/native cleanup累计共用一个deadline，不双算120秒。
- ready永不返回、边界、重复/错job/错schema、非0close、revoke失败仍fail closed。
- 正常60秒内prepared、运行/取消/worker超时原行为不回归。
- 组件探针与unit结果不改旧失败，不冒充新G/full；新产物不回写旧binding。

### Task 1: Root cause evidence and guard baseline

- [x] 只读定位原G事件、Native同步Prepare与TS deadline→强杀→缺清理链。
- [x] 无Main/Prepare/ACL/Profile/Job原VerifyRuntime114644ms与后续1695ms对照，保留缓存不确定性和受限HOST_PATH_OPEN。
- [x] W2/S工作区和原25/C01/G03保全核验；记录新的scope与设计。

### Task 2: Regression tests then minimal supervisor fix

**Files:** Modify W2 desktop/electron/sidecar/supervisor.ts; create W2 tests/product/sidecar-prepare-drain.test.mjs; minimally update existing supervisor tests only if old expectation contradicts shared deadline.

- [x] 写纯controlled Host/fake clock行为测试：复现原114644ms准备，60秒发terminate，75秒不强杀，迟到prepared只清理，完成后仍TIMEOUT。共用deadline临界/不重置、永无prepared、撤权失败、非0close等反例。
- [x] 先跑记录真正红测，确认因15秒硬杀/窗口重置失败。
- [x] 实现一个bounded preparation-drain deadline，保持原准备/运行/G门槛。
- [x] 跑新测与原supervisor/host framing、affected service纯测，记录退出码；禁止真实批次入口。
- [x] 新鲜独审代码及测试；Root本地提交W2。

### Task 3: Integration, artifact binding and closeout

- [x] 相关静态检查/类型检查与新候选构建核源码、工具、配置、产物；不重写旧receipt。build03按原配置编译Native，仅新目录输出。
- [x] 独审失败保护与全部G条件未变；当前25/C01/G03原SHA/标记再核。
- [x] 主目录文档、task状态、操作日志、验证/修复patch与W2提交关联；相关导航/封存守卫通过，本地提交。
- [x] 记录候选修复及仍需未来授权的真实G/目标/干净机边界；不宣称G/完整回归或冻结通过。

源码阶段提交：W2 dfe9f486feb7b93861dbcb953db14a9431309856，主最小同步dd53bda1，均相关纯测通过。工具03经32/32和独审PASS；实际静态build03 exit0、33输出，53成员封存ZIP逐字节回读。build01缺依赖与build02配置规范化守卫失败均独立保留；恢复工具27/27及独审后按固定清单离线恢复765文件，不安装、不联网。后续真实G、同版本完整回归、目标机/干净机与冻结不在本轮授权范围。
