WB08 候选修复应用工具

请保留桌面“测试v5”原目录，不要改名、移动或手工删除其中的临时资源。
请先正常退出全部法律文书脱敏助手 / Workbench 窗口，再双击 repair-and-check.cmd。
请仍使用 Windows 用户 T，以普通用户身份运行；不要改用其他管理员账户。
固定目标：C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版。

入口会先核对并清理上次 879b 诊断遗留的专属临时资源，再依 repair-contract.json 更新两个原生宿主、两个 worker、一个新模块及便携清单，共六个文件。会核对账户、原件、候选文件和相关进程，随后在原软件目录的 .wb08-repair-backup-本轮编号 保存五个旧文件。备份请保留。

应用失败时工具会按本轮原件与候选哈希尝试恢复已写文件。报告 rollbackComplete=false 时，请保留全部目录和报告并停止打开软件，发回 WB08-repair-开头的 JSON；不要反复执行或手工删除备份。

成功后请回到原便携版目录，双击原来的 start-portable.cmd，打开之前那个 UUID 案件，对文字型中文 PDF 再做一次自动识别（只做一次）。请发回结果提示截图，以及修复工具目录中的 WB08-repair-开头 JSON 和 WB08-bootstrap-cleanup-879b3adfee0a4c91803d0611dadc869a.json。失败时也请保留两份 JSON，不要反复重试。

成功应用只表示文件更新及哈希核对完成，不代表功能验收、干净环境验证或分发许可通过。工具不会启动软件、读取案件、替换运行时或结束进程。原 full ZIP 保持不变。

开发验证：node --test apply-repair.test.mjs。
测试仅使用本工具目录内的 owned-target-独立目录、模拟小文件与模拟进程清单；账户门禁使用当前真实 Windows SID。-TestInstallRoot 和 -TestFailureAfterWrite 仅用于此独立测试，禁止用于案件目录或真实安装目录。
