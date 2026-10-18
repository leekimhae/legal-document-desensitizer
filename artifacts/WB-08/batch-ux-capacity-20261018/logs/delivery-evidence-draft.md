# WB08-BATCH-UX-01 交付证据摘要草稿（只读核对）

核对日期：2026-10-18。仅编写本草稿，未修改产品、测试或正式文档，未启动 native 测试。以下是核对时已有证据；root 计划运行的最终 main/native/closure、提交及 full 包仍需补入结果。

## 可以直接说明的改动

1. 批量解析：一键处理全部待解析材料，普通文档最多并行 2 份；OCR 共享 1 个名额，全部运行作业最多 2 个。每份分别展示状态，支持失败/取消后重试，停止批次会等待子进程和授权回收。真实 Python 并发已有历史实跑证明，最终冻结源码组合复验待补。
2. 新手界面：添加材料 → 自动解析 → 复核结果 → 导出材料。技术参数、诊断、分组调整和人工工具默认折叠；错误、忙态、最终预览和明确确认保持可见。当前窗口证据是本机真实 Electron 加合成/mock IPC，不等于真实案件全链或 T 电脑验收。
3. 整案容量：每批 2 GiB、每案 8 GiB；已实际导入并重新打开 33 份 × 32 MiB = 1,056 MiB（1,107,296,256 B）。这证明真实文件复制、哈希、成功导入记录与复开校验，不证明这 33 份超长 TXT 已完成识别、复核、脱敏或导出。

## 已核实的现有日志

| 证据 | 准确读数 | 可以证明的范围 |
| --- | --- | --- |
| `safe-import-final.log` | 18/18；fail/cancelled/skipped 均 0；49.709 s | 包括实际 1,056 MiB 整夹复制/哈希/复开；无效内容不占成功名额；64 份/批、256 份/案在成功复制处生效；路径/链接/并发/变更/回执边界。大容量用例本身 15.312 s，不是端到端脱敏耗时。 |
| `ui-regression.log` | 35/35；fail/cancelled/skipped 均 0；13.003 s | 新手折叠/反馈/确认、稳定材料标签、批量 UI、旧识别 UI、外壳和只读相关回归。 |
| `ui-layout-final.log` | 20/20；fail/cancelled/skipped 均 0；14.224 s | 容量契约、批次监控时序、批量窗口、授权读取和布局。布局测试单独核对 36 场景：3 个窗口尺寸 × 3 个缩放 × 4 个步骤，报告 scope 为 `local-electron-mock-ipc-layout-only`。 |
| `review-confirmation-final.log` | 20/20；fail/cancelled/skipped 均 0；1.885 s | 映射创建/跨案/旧回执/忙态回归，以及显式预览确认和 readiness 契约。 |
| `batch-ui-final.log` | 1/1；fail/cancelled/skipped 均 0；5.262 s | Electron + mock IPC 的待处理筛选、重复点击、离开返回、失败重试和取消等待。已被后续 UI 日志覆盖，不能另加总。 |
| `capacity-green-python.log` | 4/4；OK；1.314 s | 32 MiB worker 读取/哈希/超限及 converter/output 边界。 |
| `capacity-adapter-final.log` | 8/8；OK；2.706 s | 固定运行时的转换器回归，包括真实 32 MiB TXT 输入。 |
| `capacity-worker-final.log` | 48/48；OK；14.688 s | Python worker 的格式转换、协议、变更、取消和资源边界。 |
| `backend-native-invalid-green.log` | 1/1；fail/cancelled/skipped 均 0；66.576 s | 同一个真实 native worker 中，非法 PDF 失败后下一份 TXT 能继续成功。 |
| `final-schema-check.log` | IPC JSON Schemas verified: 15 | 当前导出契约一致性。 |

这些日志有重叠，不应相加为一个“总测试数”。未见相应完整 stdout 的历史结果，只可按 `backend-evidence.md` 明确标注为执行者记录，不能伪装为本次重新实跑。

## 后端历史实跑与复验状态

`backend-evidence.md` 记录：pure backend 64/64；scoped native session 5/5；重型真实 Python 并发与取消 112.0 s 通过；小文件真实取消 59.1 s 通过。重型用例两份约 19.8 MiB 的合成 HTML 在两个独立 Python 进程中出现重叠生命周期，均成功；取消后进程、运行目录、逐作业授权日志清空，之前四个输出/路由文件哈希不变。

历史结果包含最终审查修订前的实跑，不能直接称为最终冻结源码的组合通过。当前 `parsing-session-native.test.mjs` 有 5 项，`parsing-batch-native.test.mjs` 有 3 项；最终 native 组合预期是 8 项，必须等 root 的真实运行日志再写结论。

`final-review.md` 明确：6 个 P2 已修复，复读后无剩余可操作代码/安全发现；这只是代码审查结论。报告中“仍待 Set.has typing cleanup”属于审查当时的待办描述；已有后续 node/web typecheck exit 0，root 可在正式文档中写清当前结果，不必继续沿用该陈旧待办。

## 必须保留的旧失败

`legacy-package-contract.log` 是 16 项中 12 通过、4 失败，fail=4、cancelled/skipped=0；不能改述成全仓全绿，也不能用新包通过倒写旧包通过。4 个失败的具体含义：

- 旧归档内启动器内容与当前源码启动器不一致（该测试先核模块，再在源码全文一致性处失败）。
- 旧归档缺少当前 profile 声明的 `python-core/desensitizer_core/stdio_runtime.py` seam。
- 旧证据绑定的 `tools/portable/profile.mjs` 摘要与当前磁盘源码不同。
- 旧 mutation report 绑定的 `tools/portable/portable-start.mjs` 摘要与当前磁盘源码不同。

这些是旧 T09.3 包/证据和当前源码的绑定检查失败；本轮新 full 包必须独立核验当前提交、成员完整性、自检与启动。不能仅凭“这是历史资料”删掉或跳过结果。

## 仍需 root 收口

- 核对时 `final-static.json`：schema export/check、node/web typecheck、lint 均 exit 0；lint 有原有 warning；build 为 exit 1，原因是共享依赖中的 picocolors 缺失。依赖修复后必须保留新的成功构建结果，不能把当前 JSON 描述为全部通过。
- `run-final.mjs main/native/closure` 的最终日志、退出码和准确计数；受影响源若再改，补对应验证并说明源码绑定。
- `git diff --check`、操作日志/任务状态与必要导航同步、按范围创建本地 Git commit；本轮不推 GitHub。
- 新 full 候选 ZIP 的位置、大小、SHA-256、当前提交绑定、所有成员 CRC/SHA、完整解压自检和启动证据；历史 ZIP 和旧证据保持独立。
- T 电脑复测尚未运行。functionalAcceptance、formalAcceptance、distributionAllowed、productionReady、powerLossTested 均不得因本轮局部验证提升，WB-09 不冻结。

## 对用户必须说清的限制

- “1 GB”按案件文件夹总量支持；单文件仍最多 32 MiB（33,554,432 B）。没有单文件 1 GB 的承诺。
- 每批成功导入最多 64 份、每案最多 256 份；敏感信息识别与归并仍最多 64 份。导入 256 份不表示这 256 份可在当前同一复核链中全部处理。
- 扫描件 OCR 仍只接收白名单合成测试 PDF，当前 OCR 页数上限 20；真实案件扫描件尚未开放。文字 PDF 的既有 200 页、输出/文本长度和解压保护仍生效。
- 1,056 MiB 用例是合成 ASCII TXT 的导入与复开验证。正常大小材料的批量解析和新手全流程应在 T 电脑使用测试案继续验收。

## 用户交付短文建议（包与提交完成后填入）

已完成三处修改：一键批量解析（普通文件最多同时 2 份）、四步简化界面，以及整案容量提高到每批 2 GiB/每案 8 GiB。本机已实际导入并重新打开 1,056 MiB 的测试文件夹。

新测试包：[包链接]；本地提交：[提交号]。接下来到 T 电脑检查导入、批量解析、停止/重试及预览确认。

请注意：单份仍限 32 MiB，当前识别/归并最多 64 份；真实扫描件 OCR 尚未开放。本机检查不替代 T 电脑验收，旧包绑定检查的 4 项失败已单独保留。
