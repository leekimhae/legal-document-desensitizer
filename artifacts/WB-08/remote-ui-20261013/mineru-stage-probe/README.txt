WB-08 MinerU 初始化阶段诊断（e51b9c7b 补丁后的固定 full 包）

只在 T 用户验收电脑上使用。将本文件夹解压到桌面新目录，正常退出所有卷宗工作台窗口，再双击 run-probe.cmd。运行中保持工作台关闭，不重复双击。

本工具使用原软件的已核对运行时和未修改的 MinerU 初始化代码，在独立 AppContainer 中只运行初始化，不读取案件材料，也不启动工作台窗口。不会安装模型或依赖，不复制运行时，不更改产品文件。读取初始化子阶段及白名单异常类型/数字错误码，不保存异常消息、材料内容或堆栈。

等待窗口出现 Diagnostic metadata collected 或 Stopped 后，将本文件夹中 WB08-mineru-stage-*.json 和 WB08-mineru-stage-intent-*.json 发回。不要删除 owned-run-*；若清理未核实，该目录保留专用恢复记录。不要自行改权限或删除运行时。

运行时会临时添加本次专用 AppContainer 的只读权限，随后仅移除本次 SID 的权限并清理本次 profile。不会回写整份 ACL 快照，也不会清理其他运行。回执中的 ownedCleanupVerified 只表示本次诊断；globalCleanupVerified=false，功能验收仍未通过，分发许可仍未核定，productionReady=false。
