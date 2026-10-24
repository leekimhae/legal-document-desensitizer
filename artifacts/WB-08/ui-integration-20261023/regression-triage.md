# WB08 新 UI 本轮全量失败独立分类

这是阻塞清单，不是产品缺陷裁定。原终态保持：产品 2,198 = 2,134 PASS + 64 FAIL；Demo 81 PASS；无 skip/cancel；pnpm test exit 1。未重跑 native 或任何测试，未修改产品及旧 receipt。

基线 e918e709；运行起点 f5e6498a2c079ab46a7e9dd421ffe7ad0d48ef39。固定摘要 SHA256：05ef41d9c5b5ad16df26f52feda3f8aaaffd2e8a4811d7e6fab24fa5dca59b3f。运行期间文档有提交，不能称整棵树固定于起点；原 source context 仅说明产品/测试/工具输入稳定。分类时读取的当前HEAD另记 JSON。

## 分类数量

| 分类 | 失败条数 |
| --- | ---: |
| 历史来源/归档/文档契约失配 | 49 |
| 真实运行断言尚未收口 | 3 |
| 历史界面绑定且本轮UI追加改变 | 2 |
| 当前运行环境或setup | 9 |
| 本轮目录登记遗漏（含旧缺项） | 1 |

数量是失败测试条数，同一首因可能阻断多项；不是独立缺陷数量。源码与e918相同不等于已在e918重跑或全部都是历史失败。每项置信度针对分类，非产品根因裁定。

## 必须保留的边界

- #5 audit目录删除后 load实际 PATH_IO、预期 INVALID_RESPONSE。当前load先native inspect，外层只处理ENOENT；记录为真实错误码契约未收口，不归咎机器环境。
- #36/#37 ready实际false、预期true；测试先断言ready再confirm-preview，现有控制器要求持久确认witness。静态顺序冲突明确，失败日志未记录blockers，不伪称单一根因已证。
- #58仅对旧log与旧receipt进行来源摘要核对，不是本轮native转换失败。
- #16 MarkItDown已通过ZIP/成员验证后，在仓库成员摘要处失败；adapter当前/e918为1c0485…，manifest为ad4a43…。旧归档漂移不是缺wheelhouse或CRLF。
- #38 8个未登记文件：本轮2个wb08-ui候选/成功态测试与既有6个分开；修复结果另记，原64保持。
- #8/#57直接击中新CSS/App旧绑定；e918已不同于旧pin，本轮UI再次改变绑定源。其他旧window/WB05 receipt也绑定App/styles；JSON列出追加影响，不把旧证据当新UI验收。
- #47–49首个metadata fixture失败由CRLF解释；描述符全体512项raw不符中510项LF匹配、2项不匹配，未继续查因或修补。
- #50 SymPy两份原件CRLF检出差异可限定修正，pin分别7885B/07a5e981…与1075B/007bc30a…；父代理独立跟进，不修改许可内容/pin/旧receipt，不减原64。
- #61旧dirty快照首个图片与当前Git checkout身份不同；当前图精确等e918。#62旧文档状态断言滞后且文档等e918。#63旧ZIP及#45旧raw child在主目录存在、W缺失；只证缺输入，不证补入后全部通过。

## 逐项清单

| # | 测试位置 | 分类/置信度 | 可证结论 |
| ---: | --- | --- | --- |
| 1 | tests/product/agent-access-acceptance-contract.test.mjs:260 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 2 | tests/product/agent-policy-acceptance-contract.test.mjs:6 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 3 | tests/product/batch-acceptance-contract.test.mjs:192 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 4 | tests/product/decision-acceptance-contract.test.mjs:159 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 5 | tests/product/decision-journal-store.test.mjs:275 | 真实运行断言尚未收口 / medium | 运行错误码契约未收口；非环境定因。测试已删除审计目录，load实际PATH_IO，预期INVALID_RESPONSE。load先broker.inspect，缺目录Win32错误可映射PATH_IO，而外层仅将ENOENT映射INVALID_RESPONSE。 |
| 6 | tests/product/document-routing-acceptance.test.mjs:18 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 7 | tests/product/document-routing-acceptance.test.mjs:93 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 8 | tests/product/findings-list-window.test.mjs:98 | 历史界面绑定且本轮UI追加改变 / high | 旧findings-window CSS摘要与新UI CSS不符；e918 CSS本身也已不同于旧pin。是本轮UI再次改变被绑定源，不能称本轮才首次引入失败，也不能当视觉缺陷。 |
| 9 | tests/product/full-regression-acceptance-contract.test.mjs:86 | 历史来源/归档/文档契约失配 / high | 旧T09.1全量receipt缺13个已声明成员的reading；本轮实际日志是独立新代。不得补写旧reading冒充复跑。 |
| 10 | tests/product/full-regression-acceptance-contract.test.mjs:127 | 历史来源/归档/文档契约失配 / high | 旧receipt文件数409与本轮运行时451不符。此项包含旧树增长及本轮新增测试的继续增长；不能把差42全部归于新UI，也不能将该次当前集合断言称纯baseline。 |
| 11 | tests/product/full-regression-acceptance-contract.test.mjs:282 | 历史来源/归档/文档契约失配 / high | 旧全量receipt绑定categories摘要已失效；e918到run-start该categories无变化。本轮后续目录修正必须独立记，不改64终态。 |
| 12 | tests/product/import-acceptance-contract.test.mjs:6 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 13 | tests/product/ipc-acceptance-contract.test.mjs:18 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 14 | tests/product/journey-acceptance-contract.test.mjs:106 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 15 | tests/product/manual-acceptance-contract.test.mjs:209 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 16 | tests/product/markitdown-adapter.test.mjs:12 | 历史来源/归档/文档契约失配 / high | MarkItDown离线ZIP已通过归档摘要与成员检查，实际失败在仓库成员raw hash（Python测试23行）：markitdown_adapter.py当前/e918均1c0485…，旧manifest ad4a43…。属于旧归档与当前源码漂移，不是缺运行时或换行。 |
| 17 | tests/product/mineru-adapter.test.mjs:15 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 18 | tests/product/mineru-adapter.test.mjs:32 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 19 | tests/product/mineru-management.test.mjs:53 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 20 | tests/product/mineru-ocr-evidence.test.mjs:14 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 21 | tests/product/ocr-quality-acceptance-contract.test.mjs:15 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 22 | tests/product/office-acceptance-contract.test.mjs:9 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 23 | tests/product/packaged-release-ipc-acceptance-contract.test.mjs:13 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 24 | tests/product/packaged-release-ui-acceptance-contract.test.mjs:26 | 当前运行环境或setup / high | 历史v1截图绝对路径指向主checkout，测试却要求当前worktree解析后路径相等。是历史路径绑定不具迁移性；未执行新UI功能旅程。 |
| 25 | tests/product/packaged-release-ui-acceptance-contract.test.mjs:42 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 26 | tests/product/path-grants-acceptance-contract.test.mjs:6 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 27 | tests/product/pdf-routing.test.mjs:92 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 28 | tests/product/portable-package-contract.test.mjs:144 | 历史来源/归档/文档契约失配 / high | 历史portable归档中的launcher与当前仓库launcher内容不同（已归一换行）。不能替换旧归档或receipt以消除此历史断言。 |
| 29 | tests/product/portable-package-contract.test.mjs:309 | 历史来源/归档/文档契约失配 / high | 历史portable归档缺当前profile声明的stdio_runtime.py seam。该源码/profile在e918已存在，非新UI Renderer遗漏结论。 |
| 30 | tests/product/portable-package-contract.test.mjs:405 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 31 | tests/product/portable-package-contract.test.mjs:428 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 32 | tests/product/preview-acceptance-contract.test.mjs:162 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 33 | tests/product/preview-window.test.mjs:155 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 34 | tests/product/recovery-acceptance-contract.test.mjs:11 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 35 | tests/product/region-acceptance-contract.test.mjs:167 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 36 | tests/product/region-mixed-case-chain.test.mjs:40 | 真实运行断言尚未收口 / medium | 实际运行ready.ready=false，预期true。测试在review.confirm-preview之前要求ready；当前controller先绑定持久确认witness，null会加PREVIEW_NOT_CONFIRMED。静态顺序冲突明确，但原失败未输出blockers，不能宣称单一运行根因已证。 |
| 37 | tests/product/region-unicode-case-chain.test.mjs:51 | 真实运行断言尚未收口 / medium | 实际运行ready.ready=false，预期true。测试在review.confirm-preview之前要求ready；与持久确认witness门禁存在同类顺序冲突。原失败未输出blockers，需保留真实未收口运行项。 |
| 38 | tests/product/regression-membership-completeness.test.mjs:6 | 本轮目录登记遗漏（含旧缺项） / high | 目录登记漏8项：本轮新增wb08-ui-candidate和wb08-ui-populated两项；旧六项另列。当前pnpm test通配实际执行产品文件，不等于T09.1 categories已登记。是本轮确切维护遗漏，修复与定点复验另记，不减原64。 |
| 39 | tests/product/release-discard-window-acceptance-contract.test.mjs:5 | 当前运行环境或setup / high | 历史discard receipt传入旧checkout绝对artifactPath，被当前worktree路径边界拒绝unsafe historical child path。不是本次discard业务执行失败。 |
| 40 | tests/product/release-discard-window-acceptance-contract.test.mjs:13 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 41 | tests/product/release-manifest-contract.test.mjs:449 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 42 | tests/product/release-manifest-contract.test.mjs:481 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 43 | tests/product/release-matrices-acceptance-contract.test.mjs:7 | 当前运行环境或setup / high | 历史cancel matrix的旧绝对log路径被当前worktree边界拒绝unsafe historical child path；冻结receipt不应改写成新路径。 |
| 44 | tests/product/release-matrices-acceptance-contract.test.mjs:24 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 45 | tests/product/release-sign-recovery-acceptance-contract.test.mjs:6 | 当前运行环境或setup / high | 历史raw child sensitive-prepare-c3ed309b-cdc4-4224-affd-8927591e0922.json在W缺失而主checkout存在。可证为setup缺历史输入，未核该主文件是否满足pin，不能直接称补齐即全绿。 |
| 46 | tests/product/release-sign-recovery-acceptance-contract.test.mjs:20 | 历史来源/归档/文档契约失配 / high | WB05旧current-v2 receipt的source binding coverage缺11个当前文件；逐文件在e918已存在。首次失败是覆盖缺项；App/styles本轮也再次变化，旧receipt不能被提升为本轮新包验收。 |
| 47 | tests/product/release-sign-recovery-metadata-history.test.mjs:9 | 当前运行环境或setup / high | 历史metadata fixture在body前raw hash失败。首项agent-data-policy-v1.json是CRLF检出差异，LF归一精确等于pin。整个fixture512项raw不符，其中510项LF可解释、2项不能用LF解释；不扩修旧fixture。 |
| 48 | tests/product/release-sign-recovery-metadata-history.test.mjs:27 | 当前运行环境或setup / high | 与47同一fixture准入失败；未运行到该用例声称的closing变异断言。不把被前置阻断的路径称通过。 |
| 49 | tests/product/release-sign-recovery-metadata-history.test.mjs:41 | 当前运行环境或setup / high | 与47同一fixture准入错误触发assert.rejects验证器不匹配；不是已经证明环境恢复实现损坏。 |
| 50 | tests/product/release-supplementary.test.mjs:72 | 当前运行环境或setup / high | SymPy许可fixture两份原件CRLF检出与exact-byte pin不符：8038/1096实际字节，pin7885/1075；LF归一后逐一精确匹配。可作限定2文件检出修正+定点复验；不改许可文字/pin/旧receipt，不进行许可调查。 |
| 51 | tests/product/review-list-acceptance-contract.test.mjs:153 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 52 | tests/product/security-acceptance-contract.test.mjs:21 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 53 | tests/product/sensitive-audit-acceptance-contract.test.mjs:232 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 54 | tests/product/sensitive-integrity-acceptance-contract.test.mjs:150 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 55 | tests/product/sensitive-recovery-acceptance-contract.test.mjs:213 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 56 | tests/product/sensitive-signature-acceptance-contract.test.mjs:366 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 57 | tests/product/shell-acceptance-contract.test.mjs:17 | 历史界面绑定且本轮UI追加改变 / high | 旧shell evidence App.tsx摘要与新UI不符；e918 App本身亦不同于旧pin。本轮UI追加改变了绑定输入，不能泛称与本轮完全无关；也不是UI行为失败。 |
| 58 | tests/product/sidecar-host-contention.test.mjs:44 | 历史来源/归档/文档契约失配 / high | 并非本轮native转换执行失败。用例只读旧ordinary-concurrency-fixed.log和旧service receipt；59行比较旧3617b859…与当前7578d831…失败。service及test均e918==run-start==当前LF。 |
| 59 | tests/product/sidecar-native-acceptance-contract.test.mjs:6 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 60 | tests/product/sidecar-service-acceptance-contract.test.mjs:7 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |
| 61 | tests/product/wb08-t-ui-observation.test.mjs:104 | 历史来源/归档/文档契约失配 / high | 测试绑定旧主checkout的25个dirty快照；首个recovered-1366x768.png当前b4e3…精确等于e918/run-start Git blob，旧dirty pin a58f…。是快照身份不相同，不是新UI破坏旧图的证据。 |
| 62 | tests/product/wb08-t-ui-observation.test.mjs:115 | 历史来源/归档/文档契约失配 / high | 旧观察测试要求20261016交接文档第3行匹配T有限观察结束，后续文档已记Unicode重建状态；该文档e918==run-start==当前LF。属旧文档契约滞后。 |
| 63 | tests/product/wb08-t-ui-observation.test.mjs:128 | 当前运行环境或setup / high | 旧20261016交接链接的ZIP在W未复制、主checkout存在；当前setup缺历史归档。不能换链接为新UI ZIP来冒充旧观察证据。 |
| 64 | tests/product/workspace-acceptance-contract.test.mjs:6 | 历史来源/归档/文档契约失配 / high | 来源摘要断言失败；已将首个相关源及测试与e918/run-start/current对照。源未变化只证明本轮未修改该源，不证明基线曾运行或本轮故障全部由历史造成。 |

每项原始 stdout 行号、原失败块 SHA256、源码对照的 raw/LF 摘要与证据引用均在 regression-triage.json。未运行到的后续断言保持 unknown。

## WB08 接续与 WB09

可将已绑定的新UI软件候选用于用户选择的另一台WB07已测电脑进行受限的候选身份核对及人工WB08接续；必须携带64失败和3运行未收口清单，不能声称新UI完整功能通过。之后补干净机。

不得冻结：真实运行断言、必要当前证据与回归、UI01/02及干净机关键流程尚未全部收口。 functionalAcceptance、cleanEnvironmentVerified、formalAcceptance、distributionAllowed、productionReady、wb09HandoffReady 均 false。旧 inflection 完整ZIP合成继续暂停，未重建旧验收或扩展WB07后端/许可任务。
