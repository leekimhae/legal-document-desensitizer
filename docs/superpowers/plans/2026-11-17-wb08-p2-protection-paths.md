# P2 Protection Path Metadata Measurement

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 普通小李会话对固定865路径项只读回显存在性、实际类型与安全错误，定位当前保护缺项，完成后停止。

**Spec:** 用户本轮批准；原04的保护前检FAIL不改写、不重用其claim，不直接申请新P2或进入P3。

## Fixed scope

- 配置来源：run04冻结config，SHA256 fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2。
- 顺序固定197目录＋651文件＋5安装pin＋12追加根，865项/860唯一路径，保留5重复项；每项保留分组、组内序号和全局序号。
- 元数据清单规范摘要d815af4ca39f975286b589731514f53932a6739fb149c00c8b2da32189d2e310；入口核对后才允许任何目标查询。
- 仅Get-Item -LiteralPath -Force -ErrorAction Stop及实际CLR类型/Attributes分类；不读取内容、大小、时间、哈希、ACL或子项，不启动产品、不UIA、不查询进程/网络来源。
- 自身身份/session/非提升/PS5.1STA/Restricted/五Undefined/nullprocessPolicy作普通会话准入；只读取当前进程session并正常释放自身Process/WindowsIdentity包装对象。
- 拒绝访问/驱动/属性失败/null返回为UNKNOWN，只有明确notfound来源为MISSING；逐项继续，不把未知伪装成缺失或全部通过。
- 客机与宿主生产工具都只写现有父目录内的新测量文件，不创建/删除/修复目录。测量id p2-protection-paths-20261117-01，不是新的产品P2 run。
- 现有broker仅传输/派发/回收任务元数据；目标865查询只由Limited/Interactive小李单次任务执行，短bootstrap，结果逐SHA回收，XML先保存核SHA再正常注销。
- 不调整预算/目录或04状态；结果只说明当前元数据，不能回溯断言04当时具体失败项，不提升保护完整性/产品/P1/P3门禁。

## Tasks

- [x] Git/导航/任务/配置摘要、条数、重复项及现有连接READY核对。
- [x] collector、普通会话入口与hostdriver先红后实现，缺失/权限/类型/隐私/单次约束本地验证。
- [x] 独立复核，固定实际3文件manifest/数据摘要，PS5.1与短调用文本核对，本地代码commit。
- [x] 只派发一次普通会话测量；回收全部865项原件与安全错误来源。
- [x] 核任务XML并正常注销；更新报告/任务/导航/操作日志、验证与本地commit，停止。

Ruling: 当前来源已知缺的是路径读取而非产品/P1；仅执行本次批准的元数据测量。不重复上一轮63项或适配158项，不读任何文书字节。

Ruling: 顶层成员allowlist的PowerShell连接优先级问题由实际AST表达式红例发现并修正；拒绝异常包裹notfound保持UNKNOWN。静态Parser不能代替这两项行为测试。

Terminal: 完成865/存在864/缺失1/未知0/类型不符0。追加根10（全局863）旧01桌面输出目录MISSING。没有修复、读取内容或申请新P2；临时任务XML校验后正常注销，停止等待用户。
