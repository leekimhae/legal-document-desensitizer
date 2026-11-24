# C04-P1 可复验只读清单

观测：2026-11-24T15:14:46.264Z。本文件由 inventory.json 渲染，不是正式 G/full 证据。

owning root 草案：`C:\Users\29628\orca\workspaces\2026案件脱敏软件\wb08-wb09-closeout-20261124`；历史来源：`E:\CodexData\Home\worktrees\wb08-g04\2026案件脱敏软件`；安全原件镜像：`E:\Codex-CaseRedactor-Verification\origin11\2026案件脱敏软件`。

非 G 48 项：物理输入就绪 5（未暂存/未测试），需 Codex 接线/真实 producer/修复 42，原件或用户决定阻塞 1；严格 G 1 项单列未通过。

原 addendum：89134B，SHA-256 `b16bafa960e0742a45edafc07f337deb2748aabd5763ea25a4d8d5db14a52d85`，READY。

候选：`35d420c971d8abcc2ef9ee9efdf7cc2119b46d32`；原 ZIP SHA `52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30`；清单 SHA `2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03`。

## 只读复验命令

```powershell
node tools/wb08/c04-preflight/audit.mjs > artifacts/WB-08/c04-preflight-20261124/inventory.json
node tools/wb08/c04-preflight/render-checklist.mjs > artifacts/WB-08/c04-preflight-20261124/checklist.md
node --test tests/product/wb08-c04-preflight.test.mjs
```

## 关键载荷与模型

| 相对包路径 | 字节数 | 实读 SHA-256 | 状态 |
| --- | ---: | --- | --- |
| `out/main/chunks/parsing-batch-service-Dqk97Syu.js` | 768210 | `93b77e9863f3f03ab3f4754e128fd28b46cfcfcb279b86793a0e8bd810bf2e0f` | READY |
| `out/main/index.js` | 601266 | `383af27addd5b3213bff6dba6a75058fe5c023ea6a84a74775fe2c3df6e9f36a` | READY |
| `out/main/paddle-smoke.js` | 11524 | `058859cb1f5583ba4a39a3e2cbafeca790f084eca6a372f74325401aa2783be4` | READY |
| `out/native/MineruHost.exe` | 66560 | `8a4d0590f6ece24d3a913457a3f3c6bd00d7f714ba46ac8b7a87cb22087a9914` | READY |
| `out/native/PathBroker.exe` | 41984 | `610d07fd6e84dade70d7ce2ada96c76d4cab65ac26e59676980a9bcf46202962` | READY |
| `out/native/SecretPrompt.exe` | 10752 | `16bbcdfb1cf429fb50a5c84504dc9cffd296578199b07b21db5b1fd3cab4c1a6` | READY |
| `out/native/SidecarHost.exe` | 78848 | `462a298145965df6065f6c4f2969203c1f8a77f0fbcdab524f2dfc4025cd7a22` | READY |
| `out/preload/index.js` | 548935 | `b0d920529a89cf6675fe1a5a055327c9c8475198959e63eabe869f93e97840a1` | READY |
| `out/renderer/assets/index-9LSDjGGb.js` | 1234343 | `a68cc91a43bf0703b75649773a56f7511002303be23c890612767713ea688d33` | READY |
| `out/renderer/assets/index-CiDBeKvT.css` | 57855 | `0db94f6ee1b4ec5a744f81936810916dd884f2070c92ac2d3b8d56981d7c23da` | READY |
| `out/renderer/index.html` | 518 | `117755f802defe1da6bcd32f561ba7146ea611de98aec717751bdbb506f3cb25` | READY |
| `runtime/electron/electron.exe` | 245289472 | `11246b242f4fb967283b6d50d5800fa30e7c3f43d47353a6d20fc8d6ac07b87f` | READY |
| `package.json` | 183 | `0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75` | READY |
| `start-portable.cmd` | 304 | `c95fd0d5ecd3c924b15db62906a34fa1f62778ba89b37113d4ea0b25924d09f1` | READY |
| `tools/portable-start.mjs` | 14093 | `93118a7335534005d33e4d75fdd25f70e1072cc255c297419cdfd97db484a766` | READY |
| `.runtime/markitdown-0.1.7/magika/models/standard_v3_3/model.onnx` | 3163737 | `fe2d2eb49c5f88a9e0a6c048e15d6ffdf86235519c2afc535044de433169ec8c` | READY |
| `.runtime/paddleocr-cpu/models/PP-LCNet_x1_0_textline_ori/inference.pdiparams` | 6743918 | `0de2bcf996cf553e2b848dd7b1769dafffc6917b1ccdf55c1d8efe7909fbf743` | READY |
| `.runtime/paddleocr-cpu/models/PP-OCRv6_small_det/inference.pdiparams` | 9817888 | `5043d4ccc8d63402ccea8feefcee4db57077431a873e78d2191836a178a492da` | READY |
| `.runtime/paddleocr-cpu/models/PP-OCRv6_small_rec/inference.pdiparams` | 21074618 | `406e1e689c9a7fbb04178007a3fe10cf852afe7bf8bb3bc6dbb9d532b13bd907` | READY |

## 工具、reader、assert、observer、config 现状

READY 仅表示该路径字节可读；不等于已经接入新候选或可以执行。历史与当前 raw SHA 详见 inventory.tools。

| 源码路径 | 当前 | 历史 |
| --- | --- | --- |
| `tools/wb08/c04-preflight/render-checklist.mjs` | READY | MISSING |
| `desktop/native/SidecarHost.cs` | READY | READY |
| `tools/wb08/c04-preflight/audit.mjs` | READY | MISSING |
| `tools/wb08/c04-preflight/catalog.json` | READY | MISSING |
| `tools/wb05/final-acceptance.mjs` | READY | READY |
| `artifacts/WB-08/formal-g05-20261031/qualification.mjs` | MISSING | READY |
| `artifacts/WB-08/formal-g05-20261031/admission-readonly.mjs` | MISSING | READY |
| `artifacts/WB-08/formal-g05-20261031/spec-02.json` | MISSING | READY |
| `tools/wb05/historical-origin-guard.mjs` | MISSING | READY |
| `tools/wb08/historical-observation-evidence.mjs` | MISSING | READY |
| `tools/wb08/historical-observation-pins.json` | MISSING | READY |
| `tests/product/helpers/metadata-history-fixture.mjs` | READY | READY |
| `tests/product/fixtures/wb08-authorized-read-electron.cjs` | READY | READY |
| `tools/regression/categories.mjs` | READY | READY |
| `tools/regression/run-full-regression.mjs` | READY | READY |
| `tools/regression/test-process.mjs` | READY | READY |
| `tools/wb08/repair-admission.mjs` | MISSING | READY |
| `contracts/acceptance/wb08-repair-admission.json` | MISSING | READY |
| `desktop/electron/acceptance-generation.ts` | MISSING | READY |
| `contracts/acceptance/current-generation.json` | MISSING | READY |
| `tools/acceptance/generation-lifecycle-cli.mjs` | MISSING | READY |
| `tools/acceptance/generation-lifecycle.mjs` | MISSING | READY |
| `tools/acceptance/generation-lifecycle-real.mjs` | MISSING | READY |
| `tools/acceptance/run-sidecar-contention.mjs` | MISSING | READY |
| `tools/acceptance/capture-sidecar-contention.mjs` | MISSING | READY |
| `tools/acceptance/sidecar-contention-generation.mjs` | MISSING | READY |
| `tools/acceptance/sidecar-contention-proof.mjs` | MISSING | READY |
| `tools/acceptance/sidecar-contention-worker.mjs` | MISSING | READY |
| `tools/acceptance/sidecar-contention-acl-observer.mjs` | MISSING | READY |
| `tools/acceptance/sidecar-contention-acl-observer.ps1` | MISSING | READY |
| `tools/acceptance/sidecar-contention-coordination.mjs` | MISSING | READY |
| `tools/portable/zip-read.mjs` | READY | READY |
| `tests/product/sidecar-host-contention.test.mjs` | READY | READY |

## 40 项当前代证据

全部新代主证据 MISSING，producer 只是源码路径，不会被清单脚本调用。真实主收据中引用的 PNG/page/phase log/原始 JSON 必须后续逐件展开；主收据缺失时不编造文件名。legacyLocal 的 READY 绝不提升为当前代证据。

| ID / 测试文件 | 主要 member（新代均 MISSING） | 对应 producer | 旧直接路径 / 旧 generation 状态 | 原始日志行 |
| --- | --- | --- | --- | --- |
| C04-01<br>`tests/product/release-supplementary.test.mjs` | `contracts/release/portable-delivery-v1.json` | `tools/portable/build-portable.mjs` | READY / MISSING | 188–603 |
| C04-02<br>`tests/product/agent-access-acceptance-contract.test.mjs` | `artifacts/T07.5/agent-access-acceptance.json` | `tools/review/run-agent-access-acceptance.mjs` | READY / MISSING | 1200–1414 |
| C04-03<br>`tests/product/agent-policy-acceptance-contract.test.mjs` | `artifacts/T02.4/policy-acceptance.json` | `tools/acceptance/run-agent-policy.mjs` | READY / MISSING | 1423–1456 |
| C04-04<br>`tests/product/batch-acceptance-contract.test.mjs` | `artifacts/T06.4/batch-acceptance.json` | `tools/review/run-batch-acceptance.mjs` | READY / MISSING | 1463–1587 |
| C04-05<br>`tests/product/decision-acceptance-contract.test.mjs` | `artifacts/T06.3/decision-acceptance.json` | `tools/review/run-decision-acceptance.mjs` | READY / MISSING | 1596–1720 |
| C04-06<br>`tests/product/import-acceptance-contract.test.mjs` | `artifacts/T02.2/import-acceptance.json` | `tools/acceptance/run-import-window.mjs` | READY / MISSING | 1727–1760 |
| C04-07<br>`tests/product/ipc-acceptance-contract.test.mjs` | `artifacts/T01.3/ipc-acceptance.json` | `tools/acceptance/run-ipc-window.mjs` | READY / MISSING | 1761–1800 |
| C04-08<br>`tests/product/journey-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 1803–1882 |
| C04-09<br>`tests/product/manual-acceptance-contract.test.mjs` | `artifacts/T06.6/manual-acceptance.json` | `tools/review/run-manual-acceptance.mjs` | READY / MISSING | 1883–1989 |
| C04-10<br>`tests/product/ocr-quality-acceptance-contract.test.mjs` | `artifacts/T04.5/ocr-quality-acceptance.json`<br>`artifacts/T04.5/output/route.json`<br>`artifacts/T04.5/output/ocr.json` | `tools/acceptance/run-mineru-quality.mjs` | READY / MISSING<br>READY / MISSING<br>READY / MISSING | 1992–2031 |
| C04-11<br>`tests/product/office-acceptance-contract.test.mjs` | `artifacts/T03.3/office-service-acceptance.json` | `tools/acceptance/run-sidecar-service.mjs` | READY / MISSING | 2032–2065 |
| C04-12<br>`tests/product/packaged-release-ipc-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 2557–2600 |
| C04-13<br>`tests/product/packaged-release-ui-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 2601–2650 |
| C04-14<br>`tests/product/path-grants-acceptance-contract.test.mjs` | `artifacts/T02.3/path-grants-acceptance.json` | `tools/acceptance/run-path-grants.mjs` | READY / MISSING | 2068–2101 |
| C04-15<br>`tests/product/portable-package-contract.test.mjs` | `artifacts/T09.3/portable-acceptance.json`<br>`artifacts/T09.3/portable-cleanup.json`<br>`artifacts/T09.3/portable-mutations.json` | `tools/portable/run-portable-acceptance.mjs`<br>`tools/portable/run-portable-mutations.mjs` | READY / MISSING<br>MISSING / MISSING<br>READY / MISSING | 2102–2143 |
| C04-16<br>`tests/product/preview-acceptance-contract.test.mjs` | `artifacts/T06.2/preview-acceptance.json` | `tools/review/run-preview-acceptance.mjs` | READY / MISSING | 2144–2268 |
| C04-17<br>`tests/product/recovery-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 2275–2318 |
| C04-18<br>`tests/product/region-acceptance-contract.test.mjs` | `artifacts/T06.5/region-acceptance.json` | `tools/review/run-region-acceptance.mjs` | READY / MISSING | 2319–2425 |
| C04-19<br>`tests/product/release-discard-window-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 2434–2491 |
| C04-20<br>`tests/product/release-manifest-contract.test.mjs` | `artifacts/T09.5/release-acceptance.json`<br>`contracts/release/portable-delivery-v1.json`<br>`artifacts/T09.5/release-mutations.json` | `tools/release/run-release-acceptance.mjs`<br>`tools/release/run-release-mutations.mjs`<br>`tools/portable/build-portable.mjs` | READY / MISSING<br>READY / MISSING<br>READY / MISSING | 2721–2762 |
| C04-21<br>`tests/product/release-matrices-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 2492–2556 |
| C04-22<br>`tests/product/release-sign-recovery-acceptance-contract.test.mjs` | `artifacts/WB-05/packaged-acceptance.json`<br>`releases/portable/legal-redactor-portable-full-wb05-candidate.zip` | `tools/wb05/run-packaged-acceptance.mjs` | READY / MISSING<br>MISSING / MISSING | 2651–2714 |
| C04-23<br>`tests/product/review-list-acceptance-contract.test.mjs` | `artifacts/T06.1/findings-list-acceptance.json` | `tools/review/run-findings-acceptance.mjs` | READY / MISSING | 2765–2889 |
| C04-24<br>`tests/product/security-acceptance-contract.test.mjs` | `artifacts/T01.2/security-acceptance.json` | `tools/acceptance/run-security-window.mjs` | READY / MISSING | 2896–2963 |
| C04-25<br>`tests/product/sensitive-audit-acceptance-contract.test.mjs` | `artifacts/T08.3/audit-log-acceptance.json` | `tools/sensitive/run-audit-acceptance.mjs` | READY / MISSING | 2966–3162 |
| C04-26<br>`tests/product/sensitive-integrity-acceptance-contract.test.mjs` | `artifacts/T08.1/mapping-integrity-acceptance.json` | `tools/sensitive/run-verify-acceptance.mjs` | READY / MISSING | 3169–3347 |
| C04-27<br>`tests/product/sensitive-recovery-acceptance-contract.test.mjs` | `artifacts/T08.2/recovery-flow-acceptance.json` | `tools/sensitive/run-recovery-acceptance.mjs` | READY / MISSING | 3350–3528 |
| C04-28<br>`tests/product/sensitive-signature-acceptance-contract.test.mjs` | `artifacts/T08.4/release-signature-acceptance.json` | `tools/sensitive/run-signature-acceptance.mjs` | READY / MISSING | 3539–3771 |
| C04-29<br>`tests/product/shell-acceptance-contract.test.mjs` | `artifacts/T01.4/shell-acceptance.json` | `tools/acceptance/run-shell-window.mjs` | READY / MISSING | 3780–3813 |
| C04-30<br>`tests/product/sidecar-native-acceptance-contract.test.mjs` | `artifacts/T03.2/native-tree-acceptance.json` | `tools/acceptance/run-sidecar-native-tree.mjs` | READY / MISSING | 3816–3852 |
| C04-31<br>`tests/product/sidecar-service-acceptance-contract.test.mjs` | `artifacts/T03.2/sidecar-service-acceptance.json` | `tools/acceptance/run-sidecar-service.mjs` | READY / MISSING | 3853–3886 |
| C04-32<br>`tests/product/workspace-acceptance-contract.test.mjs` | `artifacts/T02.1/workspace-acceptance.json` | `tools/acceptance/run-workspace-window.mjs` | READY / MISSING | 3887–3920 |
| C04-33<br>`python-core/tests/test_markitdown_bundle.py` | `references/markitdown/offline-bundle.json`<br>`releases/markitdown/markitdown-0.1.7-cp312-win_amd64-offline.zip` | `tools/markitdown/bundle.py` | READY / MISSING<br>MISSING / MISSING | 4033–4059 |
| C04-34<br>`tests/product/mineru-adapter.test.mjs` | `artifacts/T04.2/mineru-service.json`<br>`artifacts/T04.2/native-tree.json` | `tools/acceptance/run-mineru-service.mjs`<br>`tools/acceptance/run-mineru-native-tree.mjs` | READY / MISSING<br>READY / MISSING | 4242–4306 |
| C04-35<br>`tests/product/mineru-management.test.mjs` | `references/mineru/offline-bundle.json`<br>`artifacts/T04.1/runtime-probe.json`<br>`artifacts/T04.1/offline-deployment.json` | `tools/mineru/bundle.py`<br>`tools/mineru/probe.py`<br>`tools/mineru/verify_deployment.py` | READY / MISSING<br>READY / MISSING<br>READY / MISSING | 4307–4381 |
| C04-36<br>`tests/product/mineru-ocr-evidence.test.mjs` | `artifacts/T04.3/ocr-acceptance.json`<br>`artifacts/T04.3/output/ocr.json` | `tools/acceptance/run-mineru-ocr.mjs` | READY / MISSING<br>READY / MISSING | 4384–4423 |
| C04-37<br>`tests/product/pdf-routing.test.mjs` | `artifacts/T03.4/pdf-routing-acceptance.json` | `tools/acceptance/run-sidecar-service.mjs` | READY / MISSING | 4436–4511 |
| C04-38<br>`tests/product/document-routing-acceptance.test.mjs` | `artifacts/T04.4/routing-acceptance.json`<br>`artifacts/T04.4/routing-window.json` | `tools/acceptance/run-document-routing.mjs`<br>`tools/acceptance/run-routing-window.mjs` | READY / MISSING<br>READY / MISSING | 4707–4780 |
| C04-39<br>`tests/product/findings-list-window.test.mjs` | `artifacts/T06.1/findings-window.json` | `tools/acceptance/run-findings-window.mjs` | READY / MISSING | 4781–4883 |
| C04-40<br>`tests/product/preview-window.test.mjs` | `artifacts/T06.2/preview-window.json` | `tools/acceptance/run-preview-window.mjs` | READY / MISSING | 4890–5009 |

## 其余 8 项非 G

| ID / 测试文件 | 历史 family | 输入 / 修复源 | 本轮处置 |
| --- | --- | --- | --- |
| C04-41<br>`tests/product/wb08-authorized-read-ui.test.mjs` | UI_CAPTURE_CHAIN_FAILED_AFTER_BROWSER_FIXTURE | `tests/product/fixtures/wb08-authorized-read-browser.tsx`<br>`tests/product/fixtures/wb08-authorized-read-electron.cjs` | CODEX_REPAIR |
| C04-42<br>`tests/product/wb08-repair-admission.test.mjs` | ZIP_REVALIDATION_MEMORY_ALLOCATION_FAILED | `tools/portable/zip-read.mjs`<br>`tools/wb08/repair-admission.mjs` | CODEX_REPAIR |
| C04-43<br>`tests/product/wb08-t-ui-observation.test.mjs` | HISTORICAL_ORIGIN_REPARSE_REFUSED | `artifacts/WB-08/t-ui-observation-20261016/preservation-baseline.json`<br>`tools/wb08/historical-observation-evidence.mjs`<br>`tools/wb05/historical-origin-guard.mjs` | PHYSICAL_OR_DECISION |
| C04-44<br>`python-core/tests/test_markitdown_lock.py` | MARKITDOWN_OFFLINE_WHEELHOUSE_INPUT_MISSING | `references/markitdown/runtime-lock.json`<br>`tools/markitdown/prepare.py`<br>`tools/markitdown/lock.py` | READY_INPUT_REQUIRES_EXPLICIT_STAGING |
| C04-45<br>`python-core/tests/test_markitdown_runtime.py` | MARKITDOWN_OFFLINE_WHEELHOUSE_INPUT_MISSING | `references/markitdown/runtime-lock.json`<br>`tools/markitdown/prepare.py`<br>`tools/markitdown/lock.py` | READY_INPUT_REQUIRES_EXPLICIT_STAGING |
| C04-46<br>`tests/product/markitdown-adapter.test.mjs` | MARKITDOWN_OFFLINE_WHEELHOUSE_INPUT_MISSING | `references/markitdown/runtime-lock.json`<br>`tools/markitdown/prepare.py`<br>`tools/markitdown/lock.py` | READY_INPUT_REQUIRES_EXPLICIT_STAGING |
| C04-47<br>`python-core/tests/test_mineru_lock.py` | MINERU_IMMUTABLE_PACKAGING_WHEEL_MISSING | `references/mineru/runtime-lock.json`<br>`tools/mineru/prepare.py`<br>`tools/mineru/lock.py` | READY_INPUT_REQUIRES_EXPLICIT_STAGING |
| C04-48<br>`tests/product/release-sign-recovery-metadata-history.test.mjs` | HISTORICAL_RELEASE_ZIP_MISSING | `releases/.wb04b-history/metadata-before-case-lock-fix/full-ec52866f781e92deca30138a821d0970b82887dc452f08faed14e76734b41a94.zip`<br>`tests/product/helpers/metadata-history-fixture.mjs` | READY_INPUT_REQUIRES_EXPLICIT_STAGING |

## 严格 G（与 48 非 G 严格分列）

C04-49 · `tests/product/sidecar-host-contention.test.mjs`：MISSING_NEW_GENERATION_EVIDENCE；`artifacts/T04.2/sidecar-host-contention/receipt.json`、`artifacts/T04.2/sidecar-host-contention/events.jsonl`、`artifacts/T04.2/sidecar-host-contention/producer-terminal.json` 均须由新代实际 producer 原生生成。

**gAllowed=false / fullAllowed=false；initUsed=0 / gUsed=0 / fullUsed=0；未初始化草案 generation，未创建 once。**

## 原四格式

| 格式 | 原件或来源 | 预期 SHA-256 | 本机状态 |
| --- | --- | --- | --- |
| txt | `tests/fixtures/T03.3/txt-utf16-le.txt` | `76730ea22fc7494fe2abb19c7fd3c89d0bc8c47edc573f31591c63e7f80ffe21` | READY |
| html | `tests/fixtures/T03.3/html-gb18030-structure.html` | `64ffe589102eb5dec7dba89a2870e6d14eb0d2df6c5e2d552e198c9f8bcb8565` | READY |
| docx | `tests/fixtures/T03.3/docx-structure.docx` | `e068a5960ee1813d96a8d94e142efce1b4c779150b1b6081d43357843c614560` | READY |
| pdf | `source.pdf (original producer generated from python-core/tests/test_markitdown_adapter.py::pdf)` | `0d5448d358d5f66d132cb357beea56d22387ac3e43a4886eba57c62dcebb81a2` | MISSING |

## 离线 wheel 精确名单

3 项 MarkItDown 是 3 个测试文件，不是 3 个 wheel。35 个锁定 wheel：本子树和旧 wb08-g04 均 MISSING，安全镜像均按锁实读 SHA；尚未暂存。候选 ZIP 中仅有 runtime 内 numpy wheel，不能替代此集合。

| 引擎 / 包名 / 版本 | 精确文件名 | 字节数 | 预期 SHA-256 | 本地 / 历史 / 安全镜像 |
| --- | --- | ---: | --- | --- |
| markitdown / beautifulsoup4 / 4.15.0 | `beautifulsoup4-4.15.0-py3-none-any.whl` | 109924 | `d6f88de62e1d4e38ecb1077eb9724cd0eff29d2a08ca16a401e9b9e93f117cf9` | MISSING / MISSING / READY |
| markitdown / certifi / 2026.7.22 | `certifi-2026.7.22-py3-none-any.whl` | 136983 | `62f22742b58a1a33014a2b6b706588a8d7e2a88ae7bd1a6ebe8c992928483775` | MISSING / MISSING / READY |
| markitdown / cffi / 2.1.1 | `cffi-2.1.1-cp312-cp312-win_amd64.whl` | 185919 | `f53e442b08449d42821fa4a4fba000095af9f62742a500f978a9f557ec44339a` | MISSING / MISSING / READY |
| markitdown / charset-normalizer / 3.5.1 | `charset_normalizer-3.5.1-cp312-cp312-win_amd64.whl` | 200551 | `3617ac3cfd8b9888f145ad89dd6e692285834b0201c6074a5eeaad3fd4d668c2` | MISSING / MISSING / READY |
| markitdown / click / 8.5.0 | `click-8.5.0-py3-none-any.whl` | 125251 | `255bc9599cf7748b4b1a446ccc735421bd08a2ae529a8b88597d3de5664ee360` | MISSING / MISSING / READY |
| markitdown / cobble / 0.1.4 | `cobble-0.1.4-py3-none-any.whl` | 3984 | `36c91b1655e599fd428e2b95fdd5f0da1ca2e9f1abb0bc871dec21a0e78a2b44` | MISSING / MISSING / READY |
| markitdown / coloredlogs / 15.0.1 | `coloredlogs-15.0.1-py2.py3-none-any.whl` | 46018 | `612ee75c546f53e92e70049c9dbfcc18c935a2b9a53b66085ce9ef6a6e5c0934` | MISSING / MISSING / READY |
| markitdown / cryptography / 50.0.1 | `cryptography-50.0.1-cp311-abi3-win_amd64.whl` | 3842826 | `aed8db4f6d71c51efb89530e12d9464e7bf2923d46c3205dc794a2a93f8c0648` | MISSING / MISSING / READY |
| markitdown / defusedxml / 0.7.1 | `defusedxml-0.7.1-py2.py3-none-any.whl` | 25604 | `a352e7e428770286cc899e2542b6cdaedb2b4953ff269a210103ec58f6198a61` | MISSING / MISSING / READY |
| markitdown / flatbuffers / 25.12.19 | `flatbuffers-25.12.19-py2.py3-none-any.whl` | 26661 | `7634f50c427838bb021c2d66a3d1168e9d199b0607e6329399f04846d42e20b4` | MISSING / MISSING / READY |
| markitdown / humanfriendly / 10.0 | `humanfriendly-10.0-py2.py3-none-any.whl` | 86794 | `1697e1a8a8f550fd43c2865cd84542fc175a61dcb779b6fee18cf6b6ccba1477` | MISSING / MISSING / READY |
| markitdown / idna / 3.19 | `idna-3.19-py3-none-any.whl` | 68550 | `815e7be7a7806d54abb586dc943addc79e8b2ee16915059658cbeff4b1b43bf4` | MISSING / MISSING / READY |
| markitdown / lxml / 6.1.3 | `lxml-6.1.3-cp312-cp312-win_amd64.whl` | 4005999 | `3e9a00d1c2c30936f7add097c41afc5da6556c580909104aafd382cac92a855c` | MISSING / MISSING / READY |
| markitdown / magika / 0.6.3 | `magika-0.6.3-py3-none-win_amd64.whl` | 12692831 | `e57f75674447b20cab4db928ae58ab264d7d8582b55183a0b876711c2b2787f3` | MISSING / MISSING / READY |
| markitdown / mammoth / 1.11.0 | `mammoth-1.11.0-py2.py3-none-any.whl` | 54752 | `c077ab0d450bd7c0c6ecd529a23bf7e0fa8190c929e28998308ff4eada3f063b` | MISSING / MISSING / READY |
| markitdown / markdownify / 1.2.3 | `markdownify-1.2.3-py3-none-any.whl` | 15732 | `a189a0bedfd14009030fde5f85bb6f77c56897cb839b5c25315dd7d4e3e290ba` | MISSING / MISSING / READY |
| markitdown / markitdown / 0.1.7 | `markitdown-0.1.7-py3-none-any.whl` | 71093 | `4eca912c87c6aa6897284a7f4bf6769a23bccf8544530f5d8b175fbe3797c916` | MISSING / MISSING / READY |
| markitdown / mpmath / 1.3.0 | `mpmath-1.3.0-py3-none-any.whl` | 536198 | `a0b2b9fe80bbcd81a6647ff13108738cfb482d481d826cc0e02f5b35e5c88d2c` | MISSING / MISSING / READY |
| markitdown / numpy / 2.5.3 | `numpy-2.5.3-cp312-cp312-win_amd64.whl` | 12567828 | `0a59a421a32580a009e8a1751345bf829631b990dc1794b80514ab722b435def` | MISSING / MISSING / READY |
| markitdown / onnxruntime / 1.20.1 | `onnxruntime-1.20.1-cp312-cp312-win_amd64.whl` | 11331482 | `19c2d843eb074f385e8bbb753a40df780511061a63f9def1b216bf53860223fb` | MISSING / MISSING / READY |
| markitdown / packaging / 26.3 | `packaging-26.3-py3-none-any.whl` | 129956 | `d7193f7c8e4e93f444fde0262bf90af30e16fa0ad0ad44cb553c87339b23cd1c` | MISSING / MISSING / READY |
| markitdown / pdfminer-six / 20260107 | `pdfminer_six-20260107-py3-none-any.whl` | 6592252 | `366585ba97e80dffa8f00cebe303d2f381884d8637af4ce422f1df3ef38111a9` | MISSING / MISSING / READY |
| markitdown / pdfplumber / 0.11.10 | `pdfplumber-0.11.10-py3-none-any.whl` | 60047 | `7741ea81bf165b474b153e6789d10d18e06b6ddcf3ec84289c3ef2fed6802580` | MISSING / MISSING / READY |
| markitdown / pillow / 12.3.0 | `pillow-12.3.0-cp312-cp312-win_amd64.whl` | 7227137 | `a2b55dd6b2a4c4b7d87ffa56bdb33fdc5fdb9a462173861a7bc097f17d91cb09` | MISSING / MISSING / READY |
| markitdown / protobuf / 7.36.1 | `protobuf-7.36.1-cp310-abi3-win_amd64.whl` | 456518 | `51139351435d9b43d88a55eaa49fb6f737fbb478fb0cbf2cf694d1a04a9d3363` | MISSING / MISSING / READY |
| markitdown / pycparser / 3.0 | `pycparser-3.0-py3-none-any.whl` | 48172 | `b727414169a36b7d524c1c3e31839a521725078d7b2ff038656844266160a992` | MISSING / MISSING / READY |
| markitdown / pypdfium2 / 5.13.0 | `pypdfium2-5.13.0-py3-none-win_amd64.whl` | 3885553 | `47dcca2a8d507b5fd24f94c3c9d48fb379430f097bc20f01beff6c963ffbcedb` | MISSING / MISSING / READY |
| markitdown / pyreadline3 / 3.5.6 | `pyreadline3-3.5.6-py3-none-any.whl` | 85243 | `8449b734232e42a5dcd74048e39b60db2839a4c38cf3ae2bf7707d58b5389c0d` | MISSING / MISSING / READY |
| markitdown / python-dotenv / 1.2.3 | `python_dotenv-1.2.3-py3-none-any.whl` | 22780 | `904552145e8bfed22162c09dab1c2b9b54fefa7b23ba780f4f26ca0316b0f0d9` | MISSING / MISSING / READY |
| markitdown / requests / 2.34.2 | `requests-2.34.2-py3-none-any.whl` | 73075 | `2a0d60c172f83ac6ab31e4554906c0f3b3588d37b5cb939b1c061f4907e278e0` | MISSING / MISSING / READY |
| markitdown / six / 1.17.0 | `six-1.17.0-py2.py3-none-any.whl` | 11050 | `4721f391ed90541fddacab5acf947aa0d3dc7d27b2e1e8eda2be8970586c3274` | MISSING / MISSING / READY |
| markitdown / soupsieve / 2.9.2 | `soupsieve-2.9.2-py3-none-any.whl` | 37370 | `8089a26fd974ca7a1f30276d3d8492ab266ab15af581642dfe8aa162e0c1c823` | MISSING / MISSING / READY |
| markitdown / sympy / 1.14.0 | `sympy-1.14.0-py3-none-any.whl` | 6299353 | `e091cc3e99d2141a0ba2847328f5479b05d94a6635cb96148ccb3f34671bd8f5` | MISSING / MISSING / READY |
| markitdown / typing-extensions / 4.16.0 | `typing_extensions-4.16.0-py3-none-any.whl` | 45571 | `481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8` | MISSING / MISSING / READY |
| markitdown / urllib3 / 2.7.0 | `urllib3-2.7.0-py3-none-any.whl` | 131087 | `9fb4c81ebbb1ce9531cce37674bbc6f1360472bc18ca9a553ede278ef7276897` | MISSING / MISSING / READY |
| mineru / packaging / 26.3 | `packaging-26.3-py3-none-any.whl` | 129956 | `d7193f7c8e4e93f444fde0262bf90af30e16fa0ad0ad44cb553c87339b23cd1c` | MISSING / MISSING / READY |

## 固定历史 ZIP

`releases/.wb04b-history/metadata-before-case-lock-fix/full-ec52866f781e92deca30138a821d0970b82887dc452f08faed14e76734b41a94.zip`：本子树 MISSING，旧 owning root MISSING，安全镜像 READY，2386200955B，SHA `ec52866f781e92deca30138a821d0970b82887dc452f08faed14e76734b41a94`。

固定桌面原路径未访问（protected scope / UNREADABLE）；未重打包、未复制或更改来源。旧 once/descriptor/addendum 审计前后保持一致：true。

## 限制

- This inventory is not a producer receipt or admission authorization.
- Legacy local or old-generation READY bytes never qualify as current evidence.
- No desktop or wb09-code-freeze filesystem read; no blanket disk search; MISSING applies only to listed paths.
- Receipt-dependent page files/screenshots/phase logs remain unenumerated where genuine current primary receipt is missing.
- No token/ACL observer launched: dual permission real ability remains UNVERIFIED.
