# G04 后同版本 full 前置与候选包路线（只读规划）

本审查只读源码、固定小型声明和文件存在性，未运行 full、`--plan`、`--fresh`、测试、Native、模型、UI、安装、复制、打包或初始化。此文件是规划报告，不是 full 准入、执行预算消耗或通过证据。G04 原 reader/proof、独立验收及正式提交完成前，真实 full 继续关闭。

唯一候选 SOURCE 为 `E:/CodexData/Projects/WB08G04-20261031`，HEAD 固定 `22642772a40daa7119657db4a26029c430c7acb0`；任务消息中的 `E:/Projects/...` 简写不应进入任何实际命令或收据。旧 W2、旧 S、C01/G03 记录不是新的执行根。

## 原完整入口及一次逻辑 full

- T09.1 原完整回归入口：`tools/regression/run-full-regression.mjs`。读取原 categories、任务书 T09.1 六类名，对 `tests/product`、`python-core/tests`、`demo/tests` 的全成员作覆盖校验，逐文件读取结果，最后执行自身 contract。产品/演示使用调用者 Node；Python固定为 SOURCE `.runtime/python/python.exe`；cwd 分别为 SOURCE 或 SOURCE/demo。
- 固定 WB05 终验入口：`tools/regression/run-isolated-wb05-final.mjs`，不接收覆盖参数。它建立 owned TEMP/cache，调用同 SOURCE `tools/wb05/final-acceptance.mjs`，记录前后身份、子进程 close 和清理结果。
- `final-acceptance.mjs:87–104` 先读取并验证当前版真实 packaged evidence，然后自身启动 `run-full-regression.mjs --fresh --target-timeout-ms=900000 --channel=wb05-final-<runId>`，接着 `pnpm typecheck`、`pnpm lint`、`pnpm schema:check`。其正式 passed 条件要求六类全成员、无 pending/skip/crash/失败、`carriedFromPrevious=[]`、匹配本轮 channel、完整来源与包绑定、Native 和 owned TEMP 清理。
- 因此若选择 WB05 原终验作为同版最终收束，应让该包装器拥有唯一一次逻辑 full。先独立跑 full 再运行该包装器，会因它自带 `--fresh` 再测一遍，不能默认为仍只消费一次 full 预算。`pnpm test` 也不是本任务的 canonical full：它会先重新构建 Native，并不能替代 T09.1 的 Python/六类/终验证据协议。
- 原 runner 支持分窗和同版本续测，但 WB05 终验固定 fresh、channel、完整无 carry 条件。不能通过手改现有结果、减少成员、关闭 GUI/Native/慢文件、提升通过口径或借用另一 HEAD 来满足它。

## G 证据的消费边界

`tests/product/sidecar-host-contention.test.mjs:43–49` 的真实证据测试仅调用新 SOURCE 的 `readCurrentContentionInputs({sourceRoot:process.cwd()})` 和 `assertCurrentContention`。它消费当前 G receipt/events/terminal/绑定；不调用真实 capture 或 G CLI。前两个用例是模拟计时器/Host 的 cleanup 单元测试。

完整 runner 仅启动声明的测试文件，不启动各板块验收台，源码 `run-full-regression.mjs:700–701` 明确说明此边界。其分区成员与 owning G 的导入图仍须保持原样；本报告没有授权或准备第二次 G。full 中其他真实 Native/格式/GUI 测试属于 full 测试本身，不能宣传为“全纯测试”或“只读证据检查”。

## 历史输入与当前 generation 输入是两种来源

1. WB05 frozen v1 的原八份 receipt 固定于 Git commit `d107490402575f937692a7cbe052f3b28731cdc1`，由 `tools/wb05/historical-v1-pins.json` 列出：T02.5 recovery、T09.4 journey、WB-04 cancel/adoption/packaged-release-ui/release-discard、WB-04b sensitive-window/task-closeout。`historical-v1-evidence.mjs` 用本地 Git object 读取并核 SHA，标明 `currentSource=false`。
2. frozen receipt 引用的未入 Git 原始子日志/截图/JSON，需要逻辑路径+原 SHA 闭合。原工具先读当前 checkout 的同名 raw，缺失时仅回退固定 `C:/Users/29628/Desktop/2026案件脱敏软件` 原始 raw store。不能把回退更改为任意新目录，不能从 G03 capsule 推断 WB-04 历史子件齐全。本次未逐件读取这些历史大/小原件，未来完整前置须核其实际可取性及既有 pins；缺失必须报告，不能运行 full 后把它豁免。
3. **新 generation 不能只有 init+G。** 当前 acceptance 合约读取 `acceptanceGenerationPath*`，强制当前 SOURCE 的 descriptor/config/generation 身份，无法退回根目录旧 artifacts。直接已核实例：T01.3 IPC+PNG、T01.4 shell+PNG、T02.1 workspace+PNG、T02.2 import+PNG、T02.3 path-grants、T02.4 policy、T03.2 service/native-tree、T03.3 office、T03.4 PDF、T04.2 MinerU service/native-tree、T04.3 OCR+output 子件、T04.4 routing+window/截图、T04.5 OCR-quality+route/OCR 子件。其他 review/manual/preview/region/sensitive 合约按其对应当前 generation 逻辑路径读取。
4. 当前 generation 注册范围由未改的 `contracts/acceptance/current-generation.json` 唯一规定，含上述 T01–T08 树、T09.1/T09.3/T09.5/WB-05 输出、offline metadata/ZIP、portable contract/ZIP。`init` 只创建控制描述/初始化事实，不复制这些验收输入。full 自身也不生成全部前置验收证据。根目录已检出同名旧 JSON 不能证明当前 generation 已有输入，更不能直接改 origin/时间后冒充本轮。
5. 当前 WB05 final 还强制要求新 generation `artifacts/WB-05/packaged-acceptance.json` 及其四阶段 extract/first/publish/restart 原日志、JSON、两截图和归档绑定。`run-packaged-acceptance.mjs` 会真实启动包中 Electron，执行 OCR/UI/IPC、发布、重启、授权/撤销并清理。它是 full 前的独立实际验收前置，不是 final 包装器内部自动补出的纯数据，也不是 G04 UI=0 预算已包含的操作。本轮只规划，后续由 Root 在已授权范围内明确安排。

## 依赖和现场条件

- 固定 Node24.19、Git、CSC、Windows PowerShell/原 ACL 原语、可交互 Electron 窗口环境、四 Native 成品和五 runtime 根是必要基础。full 不是 headless-only：已有窗口测试和 Native 测试会真实运行。Native 清理必须保留原 fixture after-hook 和文件预算；部分文件预算达到 1–3 小时，MarkItDown 原测试会离线重建两次，不能用短外围 deadline 杀掉 cleanup 后称完成。
- 新 SOURCE 最终执行 G 时 `node_modules` 必须是独立 plain zod；当前 G04 admission 明确 exact `['zod']`。**任何 dev sibling 在 admit/G 前加入都会被现有 admission 拒绝**，应保持 G04 准备顺序。
- G 正式收口后，增添被锁定的 dev dependency siblings 本身不改变 Git 源码、package.json/pnpm-lock、out 的33文件，也不改变 owning G 五个 binary/integrity raw pins。owning G reader 的闭合域不会枚举整个 node_modules。仍应做增添前后源码/33/G证据 pins 保全、独立来源/版本/全成员收据，保留原 zod 字节与独立身份；不能把整个 node_modules 换回共享 junction，不能调用安装脚本或借此重构建 out。是否临时使用个别 dev junction 需单独受控证明，便携包最终成员必须是普通文件。
- full/Product 直接需要 React19.2.8、react-dom19.2.8、Electron44.1.1、Vite7.2.6/esbuild、TypeScript5.9.3；GUI fixture 的 Vite 构建还会使用既定插件依赖图。WB05 final 的类型/静态检查另外需要已锁定 @types、oxlint1.76.0、pnpm11.19.0/.bin 命令解析。仅 zod 不足以完整回归。
- demo 的原 runner 直接用 Node 启动 demo/tests 文件，不调用 vinext/wrangler build。定点所读 demo 测试是 Node 内置工具/源码契约，不能仅因 demo/package.json 列了整套原型依赖就自动安装全部 demo 包；若后续出现确切模块缺失，应按 owning 测试接口逐件补齐。
- Python runner用 embed Python3.12.10 `-B`；真实 MarkItDown树/全部 wheelhouse、MinerU CPU树/模型/锁必须按原声明可用。`test_markitdown_runtime.py:95–116` 真做两次离线 prepare 并核 committed inventory；这不是 mock。存在性或旧 raw-copy receipt 不替代最终实际 full 的运行结果。

## 可审的候选包 recipe（未执行）

1. 完成并封存新 SOURCE2264、安装33的 source→candidate→owning out raw/identity 链，以及 runtime/plain zod 的真实前后验证。G04 通过原 reader、独审并提交后再开放后续步骤；旧 C01/G03 false 结论与标记保持。
2. 针对当前 generation 的 missing-input manifest 先列每个 acceptance 合约实际读取的逻辑文件及子件、来源和 source hash 约束。只沿原工具补足授权且必要的当前证据；历史八 receipt/raw-only 子件继续按历史角色读取。不能复制旧 generation 冒充当前或为了“全绿”改合约。
3. 原离线包工具为 `tools/markitdown/bundle.py --current-generation` 和 `tools/mineru/bundle.py --current-generation`，对应生成当前 generation offline-bundle/ZIP/SHA。它们会写新 generation，MinerU 还会使用 `.runtime/mineru-maintenance/bundle-files`；不是只读 summary。原 metadata 占位源在新 checkout 存在，本次只读确认，不代表 generation metadata 已生成。这些操作必须另行先审输出新鲜性与 G 前后保全，不能当前启动。
4. 使用原 `tools/portable/build-portable.mjs` 的 `full` profile，将 explicit `--out` 指到 **该新 generation** 的 `releases/portable/legal-redactor-portable-full-wb05-candidate.zip`；`generation-io.mjs` 会将此精确路径映射到当前 generation。先核 fresh，保留 recipe/config/source/out/deps/runtime/entry 与 ZIP成员清单+SHA、独立解包回读。不得默认覆盖旧版本 canonical ZIP。原 packager不构建应用/Native，它读取已封的 owning out。
5. full profile 包含：out/main/preload/renderer、四 Native exe、Python engine源码、embed Python、`node_modules/electron/dist` 完整运行时、plain zod、MarkItDown+MinerU CPU树/模型、原锁/完整性依据、licenses 和 portable-start。仅 static33、仅 core profile、缺 Electron dist 或缺 parser/model 的 ZIP 不能称完整可运行候选。包只声明既有平台/硬件限制，不等于冻结或干净机器验证。
6. 正式包原 `run-packaged-acceptance.mjs` 的真实四阶段通过、当前 package/source/ZIP raw 闭合后，再按选定唯一 canonical full 流程执行。`verifyCurrentV2Package` 严格要求真实 IPC/UI report及子日志/截图，并重核当前 payload。单纯制作 ZIP 或纯 fixture 的 packagedProof 不能替代它。
7. full 通过仍只支持同版本本机 synthetic 结论。目标机开机后复验、干净机器、冻结、WB08/WB09 门禁和 GitHub 推送继续按既有条件；本规划不改变它们。

## 本次实际读取的固定入口 raw pins

| SOURCE相对路径 | bytes | SHA256 |
| --- | ---: | --- |
| tools/regression/run-full-regression.mjs | 51427 | 70ddfcf8677e4f34583dd416643d9d08f43b09754cf58bd798d0ddb7f4a1c37a |
| tools/regression/run-isolated-wb05-final.mjs | 8397 | 1f3c21b702d6e7b7373d8a0bc5a4bc670cd6d28502a85b89972e68320f62ffe3 |
| tools/wb05/final-acceptance.mjs | 13938 | 96cb2dbedb0fc67909e709eab1345dc1f2fe4d6cf717228e9f098c686f847498 |
| tools/wb05/current-package-evidence.mjs | 4066 | f045a2259a8be623e646cf213bc2f0fc69c6e7f67c63cf7f256a7dccf1d4889e |
| tools/wb05/historical-v1-evidence.mjs | 7422 | e467416c3f60137ac912ba1a78df1f337ddc2c71eb699ba97294b02648283b11 |
| tools/wb05/historical-v1-pins.json | 1101 | 1a9ac7a6592171e200a0c1dbef15ad4dc860a7588ff765056571aee157487630 |
| tools/portable/build-portable.mjs | 20165 | 0a2eb31797ddba433cc0ba8857d6f352daddd4aacfa0d306e917200f09f56412 |
| tools/portable/profile.mjs | 29330 | 4b9a90f6a7f7e46bb6a65a37a234410a9ff28489c0b92e2a9edc9c48c98bee16 |
| tools/portable/generation-io.mjs | 3986 | ec6cc252fc1f82c0c61bfa197f9818b3b52fac03475f7f57ea796155182cb04f |

结论：路线可以只读确定；当前不能据此宣布 full-ready。主要前置是当前 generation 全验收输入、真实当前包证据、G 后受控补齐 dev tooling，以及选择不重复消费 full 的唯一 owning 流程。此次未散列或枚举 runtime payload、未触旧场景、未消费任何执行预算。
