# 材料脱敏助手

署名：金桥百信深圳办公室 LEEKIMHAE

**材料脱敏助手是供律师和法务在本机处理案件材料的工具。** 把文书交给他人或 AI 助手之前，可以识别姓名、手机号、证件号码等敏感信息，逐项复核后换成代称，再导出脱敏稿。原件和代称对照表保存在本机。

## 安装与试用

两个下载页都提供安装包和 SHA-256 校验文件。若 GitHub 要求登录，请用已有仓库访问权限的账号。

| 你的电脑 | 从哪里开始 |
| --- | --- |
| Windows 64 位（x64） | [下载安装包](https://github.com/leekimhae/mac-legal-document-desensitizer/releases/tag/v0.1.0-windows) · [这份安装包的测试记录](https://github.com/leekimhae/mac-legal-document-desensitizer/blob/b9fc919164c7fe78afc16cfc55f2e7e2ccb81b85/reports/run-47016940935/summary.md)。在 **Assets** 中选择以 `Windows-x64-Setup.exe` 结尾的文件。双击安装，再从开始菜单打开「材料脱敏助手」。 |
| Mac（Apple 芯片，arm64） | [下载内测包](https://github.com/leekimhae/mac-legal-document-desensitizer/releases/tag/v0.1.0-macos) · [这份内测包的测试记录](https://github.com/leekimhae/mac-legal-document-desensitizer/blob/57b87d6dedbfdc135263bfa666cfde756e265e6a/reports/run-47016941237/summary.md)。在 **Assets** 中选择以 `macOS-arm64.dmg` 结尾的文件。正式 Apple Developer ID 签名和 Apple 公证待完成。 |

想先了解操作？[律师离线演示](demo-standalone/lawyer-showcase/README.md)用一宗虚构的房屋买卖纠纷展示从导入到导出的过程。

## 用 Agent 安装

把本页链接和下面的话一起发给能操作这台电脑的 Agent。

> 请按这个 GitHub 页面上的「用 Agent 安装」帮我安装材料脱敏助手。先识别我的系统和处理器，下载对应版本并核对文件，再安装并打开软件。遇到权限、校验或系统拦截，请停下来告诉我原因。

- **下载**　从上表打开对应的 Release，在 **Assets** 下载 EXE 或 DMG 和 `SHA256SUMS.txt`。无法访问时，请用自己的 GitHub 账号登录并向发送链接的人确认权限。
- **校验**　对实际下载的文件计算 SHA-256。Windows 可用 `Get-FileHash -Algorithm SHA256 -LiteralPath "实际 EXE 路径"`，Mac 可用 `shasum -a 256 "实际 DMG 路径"`。将结果与该发布页或校验文件中的值比对，匹配后再安装。GitHub 可能调整显示的附件文件名，以校验值为准。
- **Windows x64**　运行 EXE，点「立即安装」。安装完成后，从开始菜单打开「材料脱敏助手」，看到主界面即完成安装与启动检查。
- **Apple 芯片 Mac 内测**　打开 DMG，把「材料脱敏助手」拖到「应用程序」，再尝试打开。若 Gatekeeper 拦截，停止并报告原提示。应用主界面正常打开后才记为启动成功。

## 处理一份材料

1. **添加材料**　新建或打开项目，选入文件。软件在工作区里处理副本。
2. **自动解析**　启动本机解析。扫描 PDF 默认使用本地 OCR 识别文字，并列出可能需要脱敏的内容。
3. **复核结果**　对照原文逐项决定替换还是保留。例如，确认把同一当事人在多份文书中的姓名统一替换为同一个代称。
4. **导出材料**　复核并通过检查后，从发布区取出脱敏稿，供同事或 AI 助手使用。
5. **产物复敏（按需）**　收到使用代称的稿件后，选回原项目，粘贴或导入正文，在本机还原已确认的代称。还原后的文书含有真实信息。

## 使用与署名

允许个人和组织安装、运行「材料脱敏助手」，包括在有偿业务中使用。

经授权对外分发本软件或其改版时，须保留原项目名称、原作者署名、版权声明及[原仓库链接](https://github.com/leekimhae/legal-document-desensitizer)，并注明自行修改的部分。不得将本项目或其改版冒充为自己独立开发的产品，也不得以此名义宣传、销售或收费。

第三方组件及资源适用各自的许可条款。

## 项目资料

- 想查某个版本测了什么、哪些问题还在跟进，见[版本与验收记录索引](docs/记录索引.md)。
- 准备开发，先看[项目导航](docs/项目导航.md)，再按[开发环境与模块](docs/模块索引.md)找到启动命令、源码和测试。

<details>
<summary>维护者参考 · 任务书阶段与早期验收</summary>

下文摘自开发任务书。核对某个安装包时，请以[该版本的验收报告](docs/记录索引.md)为准。

> 当前阶段：P00-P03、T04.1-T04.5、T05-T09（含 T08.4）已完成（T04.4/T04.5 仅限受控维护；T05-T09.5 仅限合成语料；WB-02 八动作已接 IPC；WB-03 安全出图与复核就绪已接通；WB-04a 已完成（本机合成验收）；WB-04b 已完成（本机合成验收）；WB-04 发布链已收口（本机合成））；P05 剩余 IPC 与律师端界面属 P06，P05 全板验收待收口

WB-03 状态：已完成。可查阅[当时的收口记录](docs/verification/WB-03-收口核验.md)、[11 月 12 日 WB08 候选复测记录](docs/verification/WB08-完整候选复测-20261112.md)和[完整任务书](docs/产品设计与分阶段任务书.md)。

</details>
