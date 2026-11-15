# Paddle 断网探针修复与客机接续计划

> **For agentic workers:** 使用 superpowers:subagent-driven-development 分工实现与独立审查；父代理负责客机与部署。

**Goal:** 修复拔虚拟网线时网络探针误判，记录实际 socket 错误；新版单件通过后才允许六件，禁止第11次R4。

**Architecture:** 保留真实 AppContainer、Job 和零能力前置；权限拒绝与明确网络离线分开分类，固定结构诊断进入既有 stderr 原始日志。成功连接、未知错误及超时不作隔离通过依据。沿用已审核的 R10 冻结源投影，新建候选、包、英文安装根和按 SHA 分离的测试根。

**Tech Stack:** Python ctypes/socket/unittest、现有 Node 构建工具、PowerShell 5.1、VMware Tools 既有连接会话。

**Spec:** 用户本轮明确指令；任务 WB08-PADDLE-REPLACE-20261115；原始故障见 `docs/verification/WB08-PaddleOCR离线部署与单件失败-20261115.md`。

## 约束与步骤

1. 核对旧报告、native日志、封存ZIP摘要；只在路径、PID、父子和创建时间一致时结束3984/7792，后检退出和断网，不清理案件或目录。保留校验失败记录。
2. 第一阶段修改 `python-core/desensitizer_core/paddle_adapter.py` 及直接Python测试。先红后绿：10013、明确离线码、未知码/超时/成功连接、错误码优先级和资源退出异常、AppContainer/Job/TokenCapabilities、结构化errno/winerror诊断。
3. 独立审查安全前置、失败闭锁和诊断。相关Python及包/原生pin回归通过后本地提交，不推送。
4. 新ID `paddle-20261115-04`（旧探针修复首错保留）及 `paddle-20261115-05`（已定位PATH根因后） 重新compose/build/verify，重建原生完整性表和包清单；不手改旧pin，不把其他dirty产品文件投影入包。运行时和模型不更换。`-03` 构建在沙箱创建依赖联接时EPERM，原失败保留，未部署或运行OCR。
5. 重传新ZIP并客机核全SHA；新英文根部署，普通小李自检与载荷全核对。旧40目录、第10次证据及上轮新失败目录保持原状。
6. 实测客机断网及真实令牌，使用随包生产服务只运行单件一次；保存socket原始码、route、OCR全文/页图/坐标、清理及自然退出。通过后同SHA运行六件；首错保留并停止依赖项，不启动R4。
7. 核旧目录ID/权限、旧证据SHA及新案进程退出；更新任务书/导航/README/操作日志和测试记录，本地Git提交。

## 独立审查重点

- 物理断网本身不是AppContainer隔离证明；不接受带网络能力的token。
- 普通超时、拒绝连接、成功连接后close异常不能伪装成权限拒绝。
- 使用系统实际winerror/errno，不推测或记录自由异常文本。
- 单件PASS绑定新版包SHA，旧版结果不可作新版六件准入。
- 不把服务验证写成完整UI/R4验收，报告completed不能替代进程退出证据。

## 已执行的证实扩展

客机真实MODEL_LOAD_FAILED已由独立initialize诊断定位为隔离worker无PATH；ca396864仅给OCR固定System32，原生22项通过，新05包在全新英文根单件及六件业务PASS。未改模型或放宽隔离。单件Electron空退出码的原始观测错误保留，exit0/7有重定向探针先红后绿后只修取证脚本，已过单件OCR未重跑；六件自然exit0。旧40目录身份/权限、四指定客机文件和第10次53宿主证据核对保持，第11次未启动。最终范围与限制见对应验证记录。
