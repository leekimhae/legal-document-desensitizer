# 步骤03指南 + 步骤05可编辑 Word 输出

基线 `97906a7d`；独立本地提交：指南 **`36f662ca`**、Word功能与相关测试 **`3b08c4fd49ac5a6b11887766ed5d780b20c1fc3b`**。未分派子代理，未推GitHub，接手 `recognition.png` 不提交。

## 03指南

基础步骤由四条改为五个独立编号：

1. 如有提示，先点「生成替换建议」。
2. 逐份对照原文与脱敏稿，检查高亮处。
3. 可逐项选择替换或保留原文；有例外时，先单独处理例外。
4. 其余待处理且有替换建议的项目若均合适，可点「全部采用建议替换」，无需先逐条处理。
5. 核对完成后，点「确认脱敏结果」。

真实按钮使用 `suggestedRows`，仅选 **尚未决定且有建议** 的项目；已保留、已指定和已确认决定不覆盖，无建议项不在批量适用范围。没有修改03按钮或批量业务。正常/紧凑真实React渲染及选择器回归通过，四种宽度×三种字号布局/指南计数/标签顺序通过。

- [新版03实窗局部](window/03-guide.png) / [全窗](window/03-guide-window.png)

## 05 Word功能

- 新界面默认 **Word 文档（.docx）**，同时保留 **文本 / Markdown（原方式）**。协议字段 `outputFormat` 可选，未带字段的旧 `file`、`save-text`、批次请求保持既有文本/Markdown结果；输入Word旧路径仍转Markdown。
- 多选文件、选文件夹、粘贴正文后另存均能生成合法、可编辑DOCX，逐文件报告给出真实`.docx`输出名、还原/歧义/未匹配计数、状态及排版说明。
- Markdown生成真正的Word标题层级、段落、常见加粗/斜体、编号/项目符号列表和表格；不把Markdown原文塞进一个大文本块。TXT保留普通段落，不将`#`、`*`当排版。
- 输入DOCX复用现有受控ZIP/XML安全校验，白名单重建正文/标题/段落、对齐/行距/缩进、列表、基本字符样式、表格及基础宽度/合并格属性；跨多个run的代称正确还原，替换文字继承代称起始run样式，其他run样式保留。标题与页设置规范化，不承诺像素级复刻。
- 新建正文默认宋体12pt、1.5倍行距、A4、约2.54cm页边距；标题黑体，Latin字体Calibri。保留受支持的输入直接格式/样式时可能覆盖默认值。
- **不复制**外来关系/外部链接目标、宏、域指令、嵌入对象、绘图等。图片、页眉页脚、文本框、批注、修订历史及复杂版式不保留；域结果等受支持的可见普通正文可保留，已删除/隐藏正文不纳入。界面/指南/逐文件报告要求人工核对。
- 对准备输出的受支持可见文字调用原有Main精确单遍预检，歧义和未匹配代称保留；Python写入器再次强制比对最终可见文字与Main预检结果，防止跨run或格式转换悄悄改变替换内容。映射值不再作为Markdown解释。
- 复用原PathBroker原子新建、目录身份/全链检查、私有输出、所有已注册案件发布根/内部根拒写、原件不改、同名不覆盖、跨案低匹配提醒、取消/切案检查、32MiB输入及1MiB正文限制。没有安装新依赖或向外部发送材料。

### 可打开的虚构样稿与独立排版核验

- [虚构法律意见（Word）](samples/虚构法律意见-复敏.docx) / [含代称的Markdown输入](samples/虚构法律意见-含代称.md)
- [跨run输入还原后的Word](samples/虚构拆分Word-复敏.docx)
- [实窗粘贴功能生成的Word](window/粘贴复敏.docx)
- [WPS独立渲染PDF](samples/虚构法律意见-复敏.pdf) / [实际页面图](samples/虚构法律意见-复敏-page-1.png)
- [WPS编辑后另存的Word](samples/实窗粘贴复敏-可编辑核验.docx) / [编辑回读证明](wps-edit-proof.json)

本机WPS Writer12独立以正常Office解析器打开两份还原DOCX并导出PDF，均为1页/1表/21段，目视标题/列表/段落/表格正常；[原始测量](wps-render.json)。另将实窗实际生成的DOCX以可写方式打开，修改表格单元格并追加正文，另存并重开回读成功，不是只能看的图片或PDF。

## 测试结果与失败记录

- 生产构建/TypeScript：[最终冻结构建](logs/build-frozen.log)通过。
- [IPC schema](logs/schema-final.log)19份通过；[最终lint](logs/lint-final.log)0错误/83既有warnings，无新增warning。
- [定向回归](logs/regression-final.log)：112项中的111项首过；唯一失败为旧指南条数上限/旧报告列快照，更新相应断言后仅重跑该项，[最终布局](logs/layout-complete.log)通过，合并为**112个不同用例通过**。
- [Word安全Python](logs/python-word-delivery.log)：**5/5通过**，涵盖白名单/隐藏删除正文/外来关系与对象不复制、DTD/路径穿越/正文上限、TXT不是Markdown、真实编号结构、XML非法控制符拒绝、单遍替换。
- [生产UI/真实复敏IPC窗口](logs/word-window-complete.log)：**1/1通过**，覆盖默认Word、粘贴另存、多选/文件夹、重名跳过、发布/内部拒写、原方式、无字段旧单文件/粘贴、跨案提醒、取消、原件不变。使用实际生产renderer/preload/复敏IPC/原生写入；项目映射、选径和会话由适配器提供，不能代替完整Main案件链。
- 以上合并为 **118个不同定向测试通过**；另[ZIP CRC回归](logs/zip-tests.log)3/3通过，[修改文件局部lint](logs/scoped-lint.log)0错误/0warning。相同包内重复运行不累加为不同用例。
- 最终ZIP解出的Electron/renderer/preload/Python/原生写入再跑同一窗口回归[1/1通过](logs/packaged-window.log)，[实际包内03指南](packaged-window/03-guide.png)、[05 Word与逐文件报告](packaged-window/05-batch.png)。实际完整Main也已通过：从同一已通过创建/识别/复核的合成案，用正常本机项目卡打开，等待03生产比较界面加载，直接进入05，使用该案真实已复核映射，通过默认Word和粘贴另存实际还原3处，并由包内独立解析器回读正文：[日志](logs/full-main-word-final.log)/[原始结果](full-main/word-result.json)/[完整Main截图](full-main/05-full-main.png)/[真实输出的虚构Word](full-main/完整Main合成Word复敏.docx)。没有Controller/映射适配器，仅另存选径为适配器。
- 扩大的旧01→05导出验收不是本次需求门禁：早期夹具只匹配「打开工作区」，而当前生产按钮为「打开案件」，导致夹具抛错转为WORKSPACE_IO，已兼容新旧标签；以本机项目卡续跑后，首个合成案实际已完成导出/发布字节核验、默认Word复敏、原文本复敏/剪贴板、歧义/未知保留及发布子目录拒写（[首案结果](full-main/reopen.json)）；随后第二个对照案停在04自动核对并返回UI_REFUSAL，按范围取消拥有的扩展运行，不声称整个旧导出/历史批次套件通过。改为直接复用已通过的复核案测试05，不重做创建/解析/识别；首次直接发preview与生产界面刷新竞争得到BUSY，改为等待正常03界面并从真实对照读取代称后通过。失败[首跑](logs/full-main.log)/[旧夹具续跑](logs/full-main-resume.log)/[过早请求](logs/full-main-word.log)及取消记录保留；打开入口源码相对接手[字节未改](unchanged-open-entry.json)，不把这些工具问题冒充产品功能通过。
- 保留中途失败：首次Python检查器GBK stdout遇非BMP字符；首次窗口夹具安装路径/原生宿主路径不匹配；首次Python unittest启动路径错误；初次schema过期；旧指南数量和报告列断言。均已定位并修正相应驱动/断言/schema。未运行/宣称全仓库全通过，旧T01.4、MarkItDown退役合成断言和旧文档CRLF快照限制不作本轮扩修。

## 最终Candidate11完整包

按原full流程打包，非增量包；本轮产品构建绑定 `3b08c4fd`。已完成逐成员实核、中文目录自检、实际包内窗口与完整Main的05功能验证后，仅覆盖原路径 [`releases/candidate-11/PaddleOCR-offline-candidate-11.zip`](../../releases/candidate-11/PaddleOCR-offline-candidate-11.zip)。最终交付路径重新读取身份如下：

| 项目 | 实测 |
|---|---|
| ZIP字节 | **481,549,946** |
| SHA-256 | **`2254922f2fdf30a25ef8c0f261253853e74f61ff505b494aec9aeedae65f0763`** |
| 成员/逐项载荷 | **16,541 /16,540** |
| 展开字节 | **1,203,052,872** |

[逐成员CRC/字节/SHA、源/构建绑定、模型原锁、新指南/Word代码及旧项目样式核验](zip-verification.json)通过：89项源/构建绑定，16,077个Paddle runtime文件及11个模型文件仍对原锁。完整解压到新「最终中文目录自检」，仅系统PATH并清除开发环境，包内Electron→Python自检为[PORTABLE-SELF-CHECK-OK](extracted-self-check.json)，16,540载荷缺失/不符0，v5 email smoke正常，不冒称OCR。

最终完整Main输出的Word也由WPS独立打开，确认真实恢复的虚构姓名/公司名、1页/1个可编辑表格和正常标题/列表：[WPS实测](wps-full-main.json)/[PDF](full-main/完整Main合成Word复敏.pdf)/[实际渲染页](full-main/完整Main合成Word复敏-page-1.png)。

[交付大小/SHA绑定与保护文件](delivery-binding.json) / [交付日志](logs/delivery.log)。替换前原ZIP的SHA为`58bdaecae4805641f7ca5812bf7658f30681371ff850cb6e58e00e1a8f411972`，已保留本轮`previous-full.zip`同SHA副本；没有移动/改名/归档任何发布或案件目录。接手脏图SHA-256保持`2e982922d3433a35db8d1e4cdd05ac29c053a028baf87f5471335d05a8a0dea4`，不纳入提交。

## 限制

复杂Word版式限制如上明确告知，WPS本机独立打开/编辑不等于Microsoft Word跨版本逐像素兼容验收。正式独立客机、跨DPI、OCR、拒网、G/full/R4、WB07外发许可（distributionAllowed=false）和WB09法律门禁均不升级；不改全局网络，不推GitHub。
