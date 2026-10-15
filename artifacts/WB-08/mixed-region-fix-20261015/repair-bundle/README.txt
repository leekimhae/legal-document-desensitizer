WB-08 混合来源区域复核候选修复（0787366b）

适用状态
本工具只适用于验收电脑 T 的原 full 便携安装，并且此前已经成功应用：
1. inherited-quiet e51b9c7b（继承固定静默 NUL 句柄）；
2. parsed-source 8928b9db（从现有可信解析正文读取）。
本次不要再应用旧两补丁，也不要重新解压原 full 覆盖现有安装。
原 full ZIP SHA256：70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9
本次源码提交：0787366bb4c89d2cff4c26b75900e63dfad5c2c2
本次旧清单 SHA256：ef949f8daeed87a84c908c864a923f3fa51d9f6c02e112e4bd77bc86cf97a795

修复范围
让同一案件中 1 份 OCR 与 3 份 DOCX/TXT/文字 PDF 的可信正文全部参与复核、
人工规则和安全文本生成；只有真实 OCR 页面进入图片区域 staging/render。
替换清单严格为 9 项：2 个 Python 文件、2 个重新钉定的宿主、固定原文件名的
4 个 Main 文件、1 个便携清单。没有修改能力、ACL、模型或材料路径权限。
65 个未改变的宿主可信源与锁必须逐字节匹配 T 原基线；不匹配即拒绝。

在验收电脑 T 上操作
1. 正常关闭卷宗工作台及关联窗口，保留原案件、材料及解析结果。
2. 将本工具解压在安装目录之外，例如 T 桌面的独立修复目录。
3. 使用 T 自己的账户双击 apply-repair.cmd，不要使用其他账户代运行。
   固定目标：C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版
4. 只在显示 APPLIED 或 ALREADY_APPLIED 后启动现有便携程序。
   其他结果均先保留报告及备份，交回核对；不要手工补写某几个文件。

原案复验
保留并打开案件 6c0b6283-3d31-4ec1-addc-cdc81b1176fc。
沿用现有可信 OCR/MarkItDown 解析产物，不重新导入、不重新解析整案。
复验 03 图片区域步骤：四份材料的正文/敏感项仍在；仅 OCR 文档出现真实页图和框。
随后检查全案决定、人工规则、预览就绪与安全文本链。若某份来源发生变化，
应拒绝继续；不要通过重新解析来掩盖本次结果。
程序不自动打开案件，也不会发送材料内容或改写案件数据。

备份与失败
全部 9 个旧文件先备份、全部候选文件先 staging，再依次替换，清单最后写入。
备份在安装目录 .wb08-mixed-region-backup-<runId> 下，old/ 保留完整旧文件。
运行报告为工具目录 WB08-mixed-region-repair-<runId>.json。
任何替换失败会尝试逆序恢复并核验；只有 rollbackComplete=true 才证明恢复完成。
若 rollbackComplete=false 或结果保存失败，保留安装/工具/备份，不要继续启动。
工具拒绝活动进程、账号不符、junction/reparse、旧指纹不符、来源不全及混合状态。
完整候选状态重跑为 ALREADY_APPLIED，不新增备份；部分候选状态拒绝写入。

状态边界
source finalized 只表示这些候选字节绑定上述源码提交。
这份候选包不代表 T 已复验通过，也不代表正式功能验收、分发授权或生产就绪。
functionalAcceptance=false / distributionAllowed=false / productionReady=false。
