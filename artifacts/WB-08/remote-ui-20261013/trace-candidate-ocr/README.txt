WB-08 扫描 PDF 单次诊断：仅适用于 e51b9c7b 启动修复候选

在验收电脑（T 用户）操作：
1. 将这个 ZIP 解压到桌面的新文件夹。保留旧诊断目录、原软件、原 ZIP 和修复备份，不覆盖它们。
2. 正常退出所有卷宗工作台窗口。若已有窗口隐藏，双击本目录 show-existing.cmd 显示出来后，逐个点击右上角 X 正常退出。
3. 只双击一次 start-trace.cmd。它使用原软件自带 Electron，以可见窗口导入原 out/main/index.js，并先核对六个补丁文件及原入口身份。
4. 打开原测试案件的内部 UUID 文件夹：
   C:\Users\T\AppData\Local\CaseRedactor\workspaces\cfea0e20-aa31-4b06-967f-53afd1ff32bf
5. 进入“解析与识别”，只对 synthetic-small-scan.pdf 点击一次“自动重试”。不要同时点击其他文件。
6. 等待明确完成或失败，保存包含文件名、路由原因、引擎和错误码的完整结果截图。
7. 正常退出该工作台，然后把本目录新增的 WB08-trace-*.jsonl 发回。日志以 observer-stopped 结束说明观察器已关闭；实际宿主清理仍看 cleaned/exited 元数据。
8. 若没有窗口或启动停止，发回 WB08-launch-error-*.json 或提示截图，不要反复启动。

固定软件位置：
C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版
产品修复候选：e51b9c7b851629e024192df327c85ce16019ff7a
基础 full ZIP SHA-256：70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9
本工具核对的是该 ZIP 加已应用启动补丁后的六文件身份，原普通入口保持不变。

此工具仅附加固定 SidecarHost、MineruHost、PathBroker 进程的安全元数据观察。
MinerU 的 starting/checking/loading-model/rendering/recognizing/writing 等固定阶段和 MODEL_LOAD_FAILED 等固定错误码可帮助定位失败。
不改变进程参数、环境、stdin、权限、隔离或协议；不写正文、错误消息、stdout/stderr 原文、路径、SID、映射、密钥或模型内容。
不修改原包，不安装依赖，不自动重试，不结束产品进程。用户点击解析仍按原软件流程新增路由记录。
这属于带日志的诊断复现，不替代后续从 start-portable.cmd 进行的真实窗口功能复验。
扫描 PDF 本次仍未通过；整体功能验收未通过。分发许可未核定，distributionAllowed=false，productionReady=false。
