# WB08 第3步工具依赖修复计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 补齐第3步工具传递依赖，在加载任何业务工具前完成客机缺件、大小、SHA与语法核对；只静态核顺序，不启动13。

**Architecture:** 以第12次不可变工具快照为来源，新工具目录保存依赖生成器、只读检查器及受检入口封装。生成器追踪实际脚本加载边，平铺全部入口和依赖，封装先验完整清单再执行入口；本次只在独立tool-checks目录传送并执行检查器。

**Tech Stack:** Node内置fs/crypto、Windows PowerShell 5.1、现有VMware Tools内存凭据连接。

**Spec:** 用户本轮4项要求：全部传递依赖/补齐传送；业务前远端缺件就停；02识别→03分组→03快照；汇报后等批准才开13。实现细节由助手选定，不增加审批或产品功能。

## Global Constraints

- 不改产品代码、不加载业务脚本、不启动产品或第13次，不改第12次旧案/目录/证据。
- 所有修改本地提交，不推送；只写新工具/新证据与日志导航。
- 运行数据与宿主JS依赖分别列明，不伪造当前scan/resolve证明。
- 03产品自动snapshot诊断原样保留，resolve前不认为快照可用。

## Review Focus

- review-ui末尾无条件依赖必须纳入闭包，条件执行的capture也必须预传。
- 完整清单中任何缺件/错SHA/语法错/路径越界，入口都不得加载。
- 检查器只解析脚本，不dot-source、UI、IPC或执行脚本来探依赖。
- 工具传送及检查使用全新tool-checks目录，不使用13的run或输出目录。
- 等待分组控件超时必须报工具错误，不以状态标签假称就绪。

### Task 1: 工具闭包、前置检查和传送

**Files:** tools/wb08/r4-step03/{prepare-tools.mjs,source-map.json,verify-dependencies.ps1,invoke-checked-step03.ps1,stage-and-check.ps1}；tests/product/wb08-r4-{dependency-gate,transfer-manifest}.test.mjs。

- [x] 以真实PS临时文件测试先观察缺末尾依赖/错SHA失败。
- [x] 生成闭包及逐文件大小/SHA/依赖边，保存完整新清单。
- [x] 实现只读客机检查与先检查再加载的封装，验证缺件时入口零执行。
- [x] 通过现有broker传送新tool-checks目录，执行仅检查，保存原始回执。

### Task 2: 静态顺序与工具断言

**Files:** tools/wb08/r4-step03/scripts/{load-review.ps1,generate-groups-once.ps1}；tests/product/wb08-r4-step03-order.test.mjs。

- [x] 先测无有效scan不能导航03；读取数据必须先于生成分组。
- [x] 缺读取/分组控件硬报错，单次intent；不伪造resolve/snapshot成功。
- [x] 静态列出唯一03导航及产品自动snapshot边界，保留宿主auditor草稿状态。

### Task 3: 收口

- [x] 核远端全部文件/SHA和网卡状态，无产品进程，无13目录或业务请求。
- [x] 核旧12证据字节不变，相关测试/导航/项目规定检查通过，独立复审。
- [x] 更新调查报告、任务状态、操作日志并本地提交；汇报依赖清单与远端结果，等待运行批准。
