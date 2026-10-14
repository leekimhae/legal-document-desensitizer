WB-08 系统依赖静态库存 v1

在验收电脑上，把这四个文件放在同一个独立文件夹，双击 run-inventory.cmd 一次。
文件夹不能是软件安装目录或其子目录，也不能在 Windows 系统目录内；违规提示 OUTPUT_SCOPE 并拒绝写报告。
无需管理员权限，不需要关闭工作台或远程连接，也不需要断网。
入口立即显示进度，选择 64 位 PowerShell；32 位 PowerShell/系统会拒绝采集。
结束后发送本文件夹里新生成的 WB08-system-dependency-inventory-<runId>.json。

默认软件位置：C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版。
只读八项固定 System32 DLL、普通 Python/MinerU Python/Torch lib 的三项 VC 候选和固定 c10.dll。
只记位置代号、DLL 叶名、存在状态、PE 体系结构/链接器版本、文件版本、大小和 SHA256；单文件最多 64 MiB。
只读 64 位系统精确 build/UBR 和 Visual C++ x64 Runtimes 登记；不枚举软件、目录、环境或链接目标。
拒绝目录、重解析点和符号链接，检查已存在父目录；Windows 正常硬链接允许作为固定位置库存读取。

c10 静态导入清单来自已核对的固定字节契约，只有大小/SHA 严格匹配才显示该清单。
api-ms-win-crt-* 是逻辑 API-set 名，仅列在契约中；没有同名物理文件不等于缺库。
候选 DLL 缺失也不等于最终 loader 找不到；本库存不证明实际选中的模块、转发解析或 DLL 初始化结果。
报告 status=collected 只表示完成库存记录，包含 missing/read-unavailable/invalid-pe 等实际观察状态。

不加载任何被检查 DLL，不执行 Torch、Python、模型、OCR 或原生 profile，不修改产品/运行时/系统设置。
只在本收集器目录新建一个随机编号 JSON，不覆盖旧报告；文件版本读取仅获取资源元数据。
功能验收、分发许可和生产状态都没有提升。已冻结的旧诊断工具和软件包不参与改动。
