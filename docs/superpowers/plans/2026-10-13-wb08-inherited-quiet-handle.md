# WB-08 Windows 10 静默输出修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复隔离Python打开NUL被拒绝导致首进度前退出2，交付原full基础上的小型可回滚修复候选，等待目标真实窗口复验。

**Architecture:** 原生父host打开固定写入NUL并只作为第四句柄显式继承；内部固定env传递句柄值。两个worker共享固定stdio函数，优先接管该句柄，保留协议fd后重定向CRT/Win32标准输出。原stderr pipe/拒绝门禁、ACL/cap/Job/请求参数不改。

**Tech Stack:** 现有C# .NET host、嵌入Python、Node测试/既有ZIP工具、PowerShell恢复/补丁。

**Spec:** v5目标879b报告phase2/os/errno13/exit102，原full worker源码逐字一致；见本轮WB-08诊断/原件回执。

## Global Constraints

- 原full ZIP、WB-07回执、v3/v4/v5诊断包保持；distributionAllowed/productionReady/functionalAcceptance=false。
- 不查GitHub/许可、不更换或自建第三方依赖、不安装模型、不运行无关项目。
- 仅给子进程固定NUL写句柄，不给材料路径或新增cap/ACL；原bootstrap stderr pipe及stderrBytes>0门禁不改。
- 不向协议/stderr/文件记录正文/异常原文；句柄错误/重定向失败仍无正文退出2。
- 保护23项既存tracked改动；每个已完成变化对应本地提交；待修复代码验证后生成绑定该提交的候选。

## Review Focus

- NUL路径被拒时仍使用父提供句柄：真实子进程强制os.open拒绝而启动成功。
- 非法/非字符设备/不可用句柄：失败闭合，无正文、无协议/异常回显。
- print/logging/rawfd/Win32输出：全部进入固定静默句柄，stderr仍0。
- CreateProcess/AssignJob/取消/失败路径：第四父句柄只关闭一次，子句柄随原进程树回收。
- 源码/host钉定/补丁中途失败：两个host重绑定，共享模块包含在payload；旧文件字节核准，备份/回滚守卫不触碰案件。

### Task 1: 产品启动静默句柄

**Files:** `desktop/native/SidecarHost.cs`；`python-core/desensitizer_core/{stdio_runtime.py,sidecar_worker.py,mineru_worker.py}`；两个host构建器；portable必需源码列表；直接相关测试。

**Interfaces:** 内部环境变量`CASE_REDACTOR_QUIET_HANDLE`，只含由父host生成的十进制句柄；不继承外部env。`redirect_standard_output()`返回受保护协议fd，Windows接管并验证CHAR sink、重定向CRT与Win32，移除内部env；无变量仍用既有NUL（直接测试/非Windows兼容）。

- [x] 为强制NUL拒绝、句柄/噪声/失败闭合补红测，再实现两端。
- [x] 两host钉定新模块，保留全部原stderr/Job/cap/ACL行为；相关Python/Node/原生验证通过。
- [x] 代码及操作日志本地提交e51b9c7b，产品验收状态保持失败。

### Task 2: 原件、清理及修复候选

**Files:** 新建当前879b原件/回执；仅克隆清理守卫换879b/测试v5 tuple；小型补丁应用/回滚/身份报告；候选README/ZIP/测试与WB-08记录。

- [x] 三原件字节绑定，明确a634已清、879b仅profile删除报告/ACLfalse与副本状态未知。
- [x] 全部待替换原文件/钉定输入与full实际ZIP成员核准；原包不改，小补丁有独立版本/源码/基包身份。
- [x] 用合成目标测试补丁成功/原文件错误/进程未清/中途失败回滚；只在旧run清理成功后允许应用。
- [x] 原生无模型定点验证、候选CRC/身份/源码/清理核对通过，准备本地提交。
- [ ] 目标用户普通入口仅重试text-chinese.pdf一次并回传原件/清理/截图，后续功能链仍待验。
