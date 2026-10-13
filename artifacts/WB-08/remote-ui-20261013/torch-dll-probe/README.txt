WB-08 Torch DLL 单次转发观察诊断（固定 full 包 e51b9c7b 补丁）

仅供 T 用户验收电脑。正常退出所有卷宗工作台窗口，将本文件夹解压到桌面新目录，双击一次 run-probe.cmd。保持工作台关闭，不重复运行。本工具不打开工作台窗口。

使用原已钉定运行时及原 AppContainer/Job/env/cwd/4 句柄条件，先执行原隔离检查、完整性和网络守卫，再直接进行诊断性 Torch 导入；成功后立即退出，不调用完整 initialize/_load_client，不进入 Transformers、处理器/模型权重或 OCR，也不读取案件。Torch 导入成功不等于原 MinerU 初始化或功能验收通过。

观察器仅代理本次 Python 进程的 kernel32.LoadLibraryExW/LoadLibraryW，将原函数原参数转发一次，保留返回值、restype 和缓存 LastError。只登记固定九个 DLL 的叶名/API/数值错误码，不记录路径、异常原文、locals、堆栈或函数指针。succeeded=false 仅表示该次固定 DLL 加载调用未成功，可能涉及 DLL 或其依赖；需结合后续回退及原异常判断，不据此认定根因。

succeeded=true 时缓存 LastError 可能是旧值，不能将该值当作该次错误。LoadLibraryExW 失败码 126 后的 LoadLibraryW 回退可能成功；需结合完整调用顺序和原加载器结果判断。观察器保留原缓存码，不重置为零。

不安装或替换依赖，不复制运行时，不更改原产品文件。临时只读权限只属于本次专用 SID；清理只移除该 SID，不恢复整份 ACL，不清理其他任务。

出现 Diagnostic metadata collected 或 Stopped 后，发回本目录 WB08-torch-dll-*.json 和 WB08-torch-dll-intent-*.json。保留 owned-run-*（若有），不要改权限、删除目录或重复运行。

普通进程对照尚未运行。功能验收仍未通过；分发许可未核定，productionReady=false。
