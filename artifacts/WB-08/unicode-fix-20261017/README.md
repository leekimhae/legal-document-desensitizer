# WB08-T-NONBMP-REGION-01 修复证据

源码提交：`a49aa2d7a9ec01b6abf04ab5ec51958a7494178d`。隔离工作树构建，未将根目录未提交的 `agent_index.py` 带入新包。状态：最终原生发布签署、包校验、自检和启动均通过；T 新包复测未运行。汇总见`verification-summary.json`。

## 修复及验证范围

普通正文按 Unicode 码点统一长度与偏移，支持原 T TXT 中的 U+20BB7。保留 OCR 自身 BMP 坐标限制、非法代理项拒绝和原有来源/摘要/代际/顺序/跨度校验；未扩大协议和自定义代称格式。

| 检查 | 结果与证据 |
| --- | --- |
| Python 定向及相关九套 | 206/206，`python-related-green.log`；新流程11项包含在206项内 |
| TypeScript 跨语言契约 | 32/32，`unicode-contracts-final-captured.log` |
| Main 实际来源方法、实际渲染与选区 | 8/8，`main-render-green.log` |
| 相关界面/契约 | 首轮49项47过2失败；两失败文件修正测试加载器及重生成当前schema后15/15，原日志及定点复验保留，不相加为独立总数 |
| 回归登记及运行时限 | 24/24，`runner-registration-final.log`；新链保留一小时及清理预算，同一检查暴露的旧vault测试预算遗漏一并补齐 |
| 导航 | 4/4，`navigation-final.log` |
| 类型与lint | Node/Web类型检查exit0；lint exit0，既有警告保留 |
| Schema | IPC 15件、sensitive 9件一致，`schema-final.log`、`sensitive-schema-final.log` |
| 正式构建 | `app-build-final.log`，exit0；使用项目显式config，保留构建警告 |
| 原生完整链 | 1/1，约36分31秒，exit0、无跳过/取消；四受控材料、真实T TXT加前后命中及人工值（120码点/121 UTF-16）、一页BMP OCR种子，发布/签署/状态/清理通过；未运行模型，不是原T四原件两页OCR全链重放 |
| ZIP | 全部30,449成员CRC/SHA通过，见`full-zip-verification.json` |
| 包输入绑定 | 75件与隔离构建匹配，含新Python Unicode模块，见`packaged-input-binding.json` |
| 解压包自检与启动 | 正常Windows权限下两项均exit0、无超时，见`package-self-check-native/`及`package-smoke-native/` |

## 失败和环境记录

两次新原生测试先后停在基础预览token及不同层次context摘要的错误预期；保留`native-unicode-chain-first.log`及`native-unicode-chain-retest.log`。后段断言经独立逐项审阅，按实际发布契约修正材料索引、文书派生路径及图片SHA去重；最终正文编辑/人工代称、精确清单、字节、签署和清理强断言保留。这些测试错误不记作产品故障或成功。

首次解压包自检的受限进程中Electron版本子进程以`2147483651`退出，其余包文件、Python和引擎检查正常；原报告保留。同一未修改解压包在正常Windows权限下自检与启动通过，只证明执行环境差异，未独立定位该退出码的底层原因。

构建依赖缺项从固定版本本地SHA512缓存按清单补齐，仅补缺、不覆盖已有字节、不改锁文件、不联网获取模型。两份缓存清单和恢复报告保留；未解析边均明确optional，不能由此推断未索引zod缓存完整性。真实构建已通过。`package-delta.json`另核固定runtime字节不变，三只native因绝对构建路径种子而变更PE标识，Sidecar另更新本轮Python sourcepin；四只均重新构建并与当前包绑定，不宣称与旧native逐字节相同。

## 包身份与门禁

- 新包：`releases/portable/wb08-unicode-20261017-a49aa2d7/legal-redactor-portable-full-0.1.0.zip`，2,386,299,807 B。
- SHA256：`9e87c556aa21366b32842324230da18f170e51897c332def9c81b34df84ba0df`。
- 解压后3,847,310,317 B；清单SHA256：`22fec8b77869d3cc05bf4790235c384b99032c3155396d9e1c88e8bf5483aaa8`。
- ZIP及解压检测副本不进入Git；本目录提交选定日志及JSON，并保持原字节。
- 旧25条改动与4份历史失败检查29项保持，见`protected-files-prepackage.json`。旧包、T原失败和64项旧失败不覆盖。
- `functionalAcceptance=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`；T、干净环境及断电检查仍未完成。仅本地提交，不推GitHub。
