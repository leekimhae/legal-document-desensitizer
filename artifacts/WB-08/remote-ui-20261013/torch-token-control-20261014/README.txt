WB-08 普通令牌 Torch 导入对照 v1（包外私有诊断）

只在验收电脑 C:\Users\T 上使用。先关闭所有卷宗工作台，以及旧诊断窗口和 CMD。
将本工具单独解压到 T 用户桌面的新文件夹；不能放进软件安装目录。
双击一次 run-probe.cmd，保持联网远程连接，等到出现 Receipt 行和结束提示。
不要同时再开本工具或旧诊断工具，不要重复运行。如果停止或未完成，保留窗口截图和整个工具目录。
将生成的 WB08-torch-token-control-<runId>.json 和 WB08-torch-token-control-intent-<runId>.json 发回。

固定软件目录：C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版。
固定产品源码：e51b9c7b851629e024192df327c85ce16019ff7a；对应六项修复后包文件、原 13 项原生钉定和整个原运行时树必须通过身份检查。
还核对原 Torch __init__.py 和 9 个 DLL 的字节数/SHA。不会复制运行时、安装依赖/模型、修改产品或读取案件。
本工具的新版本 ZIP、回执契约和文件均为 v1；交接冻结后不得原地修改。

本次仅启动一个专用普通令牌子进程，保留原 Job 限制、四个继承句柄/NUL、-I/-B/-u、环境和 cwd 结构。
父进程在 Resume 之前实际查询子进程 TokenUser、TokenIsAppContainer、TokenElevation 和它是否属于刚创建的 Job。
要求子进程与已限定为 T 用户的父进程同 SID、非 AppContainer、未提权、位于该 Job；任一项不符立即拒绝。
仅不设置 SECURITY_CAPABILITIES 属性；专用 profile 和本次 SID 的 ACL 授予/移除仍按原宿主执行。
父进程在启动前实际执行原 13 项钉定和整个运行时树校验；nativeParentIntegrityVerified 只由该结果登记。

普通令牌不能执行原 AppContainer 前置：appContainerGuardExecuted、runtimeVerifierExecuted、osNetworkPrecheckExecuted 均为 false，原因 NORMAL_TOKEN_CONTROL。
Python 使用固定 SHA 的原 adapter 函数 AST 私有副本，只移除唯一的首条 _require_network_denial()；其余 AST 保持一致，不改原模块/函数。
原 Python 审计、离线环境及 sys.path 设置保留；originalOfflineGuardFullyExecuted=false。
普通用户现有权限 + Job + Python 审计不具备 AppContainer 的 OS 网络/路径边界。
osNetworkIsolationVerified、osPathIsolationVerified 和 strictSingleVariableComparison 均为 false。
这是普通上下文观察对照；只与已收取的隔离失败记录比较，不重跑隔离分支，也不声称严格单变量因果。

沿用已审阅的 DLL 观察器：仅观察固定 9 个 DLL 的 LoadLibraryExW/LoadLibraryW；每次同参数单次转发，保留原返回、异常、restype 和缓存 LastError。
只记 DLL 叶名、API 名、成功布尔值及数值 WinError；不记路径、异常原文、堆栈、局部变量或函数指针，不重放 DLL 加载。
succeeded=true 时缓存 LastError 可能是旧值，不能据此认定失败；ExW 失败 126 后 W 回退可能成功，需结合完整调用序列和原加载器分支。
一次失败只表示该次固定 DLL 加载调用未成功，可能涉及 DLL 或依赖；不凭叶名推断根因。

只 import Torch，成功马上退出，不导入 Transformers，不加载 processor/模型，不执行 OCR、原 initialize/protocol 或 UI 业务。
Torch 导入成功与原初始化通过分开登记：originalInitializationPassed、functionalAcceptance、productionReady、distributionAllowed 均保持 false。
回执保留失败及有限元数据。torchImportPassed 须同时满足退出 0、完整元数据、父令牌/身份校验和本次专用清理。
本次仅清理自己的 SID ACE、profile、进程及 owned-run 目录；不全局杀进程，不恢复整份 ACL，不宣称原 ACL 基线一致或全局无残留。
清理未确认时保留 owned-run 目录，globalCleanupVerified=false；收到停止/未完成后发送回执，不自行删除或反复重跑。
