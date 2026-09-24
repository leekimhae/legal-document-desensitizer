# WB-03 当前版本全量产品套件归因

## 运行边界

- 初跑：`full-product-initial-07bd6268-fa76-4c22-b81c-13162a3059b1.log`，159 个产品测试文件按文件串行，987 项中 961 通过、26 失败，0 项取消或跳过。下表只归因此次初跑；A 阶段的 12 项失败不计入当前读数。
- 26 项均为验收产物的源码摘要、截图绑定或 T09.1 完成性检查失败；初跑没有指向业务行为断言的失败。重新生成验收产物时另发现并修正了窗口选择器、Python 控制台编码和路由截图时序问题。
- T09.1 当前六类回归已覆盖盘上 217 份测试文件，形成 219 条类别文件读数：2345/2345 项通过、20/20 聚合检查通过；15 处受控变异和 clean control 通过。恢复后的 `case-engine-integration` 是 11/11，通过完整清理，`timedOut=false`。

## 初跑 26 项逐项归因

| # | 失败的产品测试 | 初跑直接原因 | 定点处理 |
| --- | --- | --- | --- |
| 1 | `document-routing-acceptance`: routing evidence | `route-record-store.ts` 摘要过期 | 重跑真实文档路由验收 |
| 2 | `document-routing-acceptance`: window evidence | `App.tsx` 绑定过期 | 修正截图前显示与绘制时序，重跑真实路由窗口 |
| 3 | `environment-acceptance-contract` | `native-broker.ts` 摘要过期 | 重跑环境验收板 |
| 4 | `findings-list-window` | `styles.css` 摘要过期 | 重跑真实发现列表窗口 |
| 5 | `full-regression-acceptance-contract`: completed | T09.1 产物仍是部分读数 | 六类逐文件续跑完成 |
| 6 | 同文件：member reading | 单元类别缺文件读数 | 同上，补齐每一份文件读数 |
| 7 | 同文件：current tree | 产物文件数落后于当前测试树 | 登记 `test_secret_prompt_driver.py` 后重测 |
| 8 | 同文件：category verdict | 存在未完成类别 | 六类全部完成并获通过判词 |
| 9 | 同文件：source binding | `categories.mjs` 摘要过期 | 由运行器重新生成摘要，不手改产物 |
| 10 | `import-acceptance-contract` | `workspace-controller.ts` 摘要过期 | 修正复核页选择器，重跑真实导入窗口 |
| 11 | `ipc-acceptance-contract` | `sidecar-contract.ts` 摘要过期 | 重跑 IPC 验收板 |
| 12 | `mineru-adapter`: service | `sidecar-contract.ts` 摘要过期 | 重跑真实 MinerU 服务验收 |
| 13 | `mineru-adapter`: native fixture | `SidecarHost.cs` 摘要过期 | 重跑原生树验收 |
| 14 | `mineru-ocr-evidence` | `sidecar-contract.ts` 摘要过期 | 重跑合成 OCR 验收 |
| 15 | `ocr-quality-acceptance-contract` | `SidecarHost.cs` 摘要过期 | 重跑真实固定模型质量验收 |
| 16 | `office-acceptance-contract` | `sidecar-contract.ts` 摘要过期 | 重跑 Office 服务验收 |
| 17 | `path-grants-acceptance-contract` | `PathBroker.cs` 摘要过期 | 重跑真实 AppContainer 路径授权验收 |
| 18 | `pdf-routing` | `native-broker.ts` 摘要过期 | 重跑真实 PDF 路由验收 |
| 19 | `preview-window` | `styles.css` 摘要过期 | 重跑真实预览窗口 |
| 20 | `recovery-acceptance-contract` | `workspace-controller.ts` 摘要过期 | 重跑进程崩溃及 Electron 恢复窗口 |
| 21 | `region-acceptance-contract` | `regions.py` 摘要过期 | 固定 Python 子进程 UTF-8，重跑区域验收 50/50 |
| 22 | `security-acceptance-contract` | `electron.vite.config.ts` 摘要过期 | 重跑真实 Electron 默认拒绝验收 |
| 23 | `shell-acceptance-contract` | `App.tsx` 摘要过期 | 修正复核页选择器和无案件禁用判据，重跑外壳窗口 |
| 24 | `sidecar-native-acceptance-contract` | `SidecarHost.cs` 摘要过期 | 重跑原生子进程树验收 |
| 25 | `sidecar-service-acceptance-contract` | `sidecar-contract.ts` 摘要过期 | 重跑 Main 服务与清理验收 |
| 26 | `workspace-acceptance-contract` | `workspace-controller.ts` 摘要过期 | 修正复核页选择器，重跑工作区窗口 |

## 运行中发现的验收台问题

- 旧窗口验收台仍等待已被真实复核面板替换的 `[data-stage="review"]`，导致外壳、工作区和导入板无法走完；更新为复核面板与当前导航检查，并复验无案件时的禁用动作。
- 区域验收的 Python 子进程继承 Windows GBK 控制台编码，非 BMP 夹具输出触发 `UnicodeEncodeError`；固定为 UTF-8 后 50/50 通过。
- 路由窗口的 DOM 检查 9/9 通过，但隐藏窗口截图为空白；显示窗口并等待两帧绘制后，截图非空并经目视检查。
- 19 份初跑失败所涉产品测试定点复验为 61/62；唯一一次 `findings-list-window` 子进程 `UnknownVizError` 随后单文件 7/7 通过。最终总集用于判定该间歇是否复现。
- T09.1 默认单文件 480 秒不足以覆盖 `case-controller-chain` 的 528.5 秒和 `case-engine-integration` 的完整回收。后者直接运行 11/11、约 22.4 分钟；以 1800 秒预算写入 T09.1 的读数为 11/11、`timedOut=false`、约 21.4 分钟，恢复目录归零。两次受预算中断留下的 7 与 14 份日志已分别经生产 `host.recover` 协议回收，均收到确认。另有一处 2026-09-23 的 3 份旧日志不属于本轮，保持原状。

## 最终总集

`full-product-final-current.log` 原生 Windows exit 0：159 个产品测试文件按文件串行，**987/987 通过，0 fail、0 cancelled、0 skipped**，总耗时 3,461,265 毫秒。该日志当前 Windows 工作区字节的 SHA-256 为 `31162557f2b48a296d63fabe15cf3cc47a64d20013de1f0c095f59b516284f15`；Git 索引按仓库换行规则规范化后的字节 SHA-256 为 `c8d357537a51460ef00df3df6dc497cf92624fa154c7f80dcdf24403f18dc77e`。它是本轮当前版本的独立总集结果，不沿用 A 阶段或初跑的失败计数。`demo-tests-current.log` 另为 81/81、0 fail、0 skip、exit 0。

本轮创建或中断的 `case-engine-recovery` 目录在最终总集后均为 0 份 `.sidecar.json`，无运行中的 `SidecarHost.exe`。`source-binding-audit-current.log` 仍对历史归档和 T04.2/T04.3 旧 `verification.json` 给出 stale；这些不是本轮 159 文件产品总集的当前验收读数，不能据此宣称历史验收产物全部刷新。

本轮只验证了图片坐标计划与安全出图拒绝，未交付图片安全导出。T5 整案删除或旧备份回滚，以及见证和审计同时丢失，仍按已批准范围记为案件内不可检出。
