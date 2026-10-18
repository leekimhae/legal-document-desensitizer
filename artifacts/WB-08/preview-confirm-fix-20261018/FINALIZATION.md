# Main 状态修复的独立定稿工具

`finalize-repair.mjs` 保留 `repair-bundle`、`draft-receipt.json` 及既有草案测试不变。只有主任务提供的 verification receipt 及其全部证据文件指纹通过后，才在独立 `final-bundle` 内写入 `finalized=true` 合同，生成固定名称 `WB08-preview-confirm-repair-20b56243.zip`。工具不会运行安装器、工作台、native、OCR 或模型，也不修改实际便携目录。

该 profile 为 `WB08_PREVIEW_CONFIRM_MAIN_STATUS_ONLY`，范围固定为 `main-readiness-negative-empty-case-and-repair-installer`。本地空案负例不能升级成实际确认正例或完整 UI 验收；旧区域长链未完成，作为额外范围单独记录，不是本轮定稿的等待条件。T 电脑及签署仍需另测。整体功能、正式验收、分发、生产门禁始终为 false。

## 固定输入和成员

- Main 来源：`20b56243bff53b72ff29b73a6261448e18130cbd`。
- 保留 runtime 来源：`c3a96dd0770094fec36cf60e9a99ec94c4d29831`。
- C3 清单 SHA：`4ccf966b7a0cb8fd927cfa49f8e19619be67815e8d64a10630486bb3a5199ae1`。
- 本轮清单 SHA：`ccdb7576a1f440c46162d97ed1a9fb12f93cb657819d04b571d878fd77479e2e`。
- window chunk SHA：`15b6f9387aa3a2c6f7d504981199ac65ff0a0bfb4b682cbc12fddbcad46ac43a`。

ZIP 必须恰好 **11 个成员**，没有额外顶层目录：

```text
apply-repair.ps1
apply-repair.cmd
repair-prerequisites.json
repair-contract.json
README.txt
payload/out/main/index.js
payload/out/main/chunks/window-CRgHVNod.js
payload/out/main/chunks/acceptance-material-DlOrjlWm.js
payload/out/main/chunks/acceptance-ocr-Bm_jXmpm.js
payload/使用说明.txt
payload/便携清单.json
```

测试、日志、verification receipt、draft receipt、源码、Python、native、模型均不入 ZIP。最终相对草案只改变 helper 的 `repair-contract.json`（`finalized` 一项变为 true）及 helper `README.txt`；六个 payload 和两个入口脚本/前置清单保持原字节。

## 主任务提供的 verification receipt

先打印模板，再由主任务依据已完成的实际日志填写 **另一个** `root-verification.json`，不能把模板默认的预期值当作实测结果：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\finalize-repair.mjs' --receipt-template
```

顶层字段必须与模板完全一致：`schemaVersion`、`sourceHead`、`verificationScope`、`baseManifestSha256`、`candidateManifestSha256`、`draftReceipt`、`draftFiles`、`checks`、`limitations`、四个 false 门禁。`draftFiles` 列出上述 11 件草案文件的 path/bytes/SHA，`draftReceipt` 单列原 receipt 的 bytes/SHA。工具将重新读取实际草案并比对，拒绝过期或更换的输入。

`checks` 必须包含且仅包含以下五项。每项 `exitCode` 必须为数字 0，`evidence` 至少一件，最多八件：

| 检查 | 必需实际结果 |
| --- | --- |
| `portableSelfCheck` | conclusion 为 `PORTABLE-SELF-CHECK-OK`，manifestSha256 为本轮清单 SHA |
| `actualElectronEmptyProbe` | scope 为 `empty-case-negative-only`，runtime 为 `electron`，ready 为 false，blockers 含 `PREVIEW_NOT_CONFIRMED`，`freshDigestEchoBlocked=true`，`positiveConfirmationProven=false`，清单/window 指纹一致 |
| `installerRegression` | passed=29，failed/skipped/cancelled=0，helperScriptSha256 与本轮草案安装器一致 |
| `mappedPayloadHandlers` | passed=17，failed/skipped/cancelled=0，windowChunkSha256 与本轮 payload 一致 |
| `physicalPackagePins` | verified=112，mismatched/missing=0，manifestSha256 一致 |

`freshDigestEchoBlocked` 的模板值为 null；必须从实际 Electron 空案 probe 证实回填新鲜 digest 仍被 `PREVIEW_NOT_CONFIRMED` 阻断后，才能填 true。仅 null 查询被阻断，不能证明原问题已覆盖。

每条证据必须严格为 `{path, bytes, sha256}`，path 为 Windows 绝对文件路径，bytes 为不超过 32 MiB 的非负整数，SHA 为 64 位小写十六进制。工具复核文件字节与 SHA，并固定收据中的结果口径；实际检查的执行及日志解释由主任务负责，指纹本身不代替真实运行证据。

证据文件及 root receipt 仅允许位于：

- 本 artifact 目录及子目录。
- 原仓库 `.task-work\WB08-PREVIEW-CONFIRM-01`。
- 隔离工作树 `.task-work\WB08-PREVIEW-CONFIRM-01`。

所有文件及祖先必须无 reparse point。重复证据、缺失文件、字节数/SHA 变化、非零退出、跳过/取消/失败、未知字段、错误 scope、错误来源、提升门禁、把空案写成正例等都会拒绝定稿。

`limitations` 固定保留：

```json
{
  "oldRegionChain": "NOT_COMPLETED_EXTRA_SCOPE",
  "actualPositiveConfirmation": "NOT_PROVEN_BY_EMPTY_CASE_PROBE",
  "wholeUiAcceptance": "NOT_ESTABLISHED_BY_THIS_PROFILE",
  "targetMachineRetest": "PENDING",
  "signatureRetest": "PENDING"
}
```

## 验证和定稿命令

纯测试只验证内存中的合成 receipt、最终文件组合、ZIP 成员计划、确定性压缩与 reader 回执判断，不调用 finalize，不创建 ZIP 文件：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' --test 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\finalize-repair.test.mjs' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\zip-tool.test.mjs'
```

主任务填好实际 root receipt 后，可先只读复核，成功不会写 `final-bundle` 或 ZIP：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\finalize-repair.mjs' --verify-only --verification-receipt 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\root-verification.json'
```

以下命令仅由主任务在核过实际收据后执行，本工具准备子任务未执行：

```powershell
& 'C:\Users\29628\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\finalize-repair.mjs' --finalize --verification-receipt 'C:\Users\29628\Desktop\2026案件脱敏软件\artifacts\WB-08\preview-confirm-fix-20261018\root-verification.json'
```

工具复用现有 deterministic ZIP writer，并由独立 ZIP reader 回读恰好 11 个成员、CRC、大小及 SHA。随后重查 root receipt 与证据文件未变，才写 `delivery-identity.json`。已存在交付 ZIP 会被拒绝，既有草案和旧证据不覆盖。真实 ZIP roundtrip 尚需主任务实际执行，不能把本轮内存测试写成已完成的 ZIP 检查。
