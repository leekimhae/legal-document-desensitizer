# 第 3 步单材料专项工具与独立审计

仅用于 `step03-chain-20261116-01`，完整R4授权始终为false。审计、seal及制包器本身不执行业务；生成的专项桥须先核完整调用表和独立SPECIAL绑定，原普通入口由唯一start once控制。后续阶段锚同一真实启动/同案，仅执行用户批准的单材料第3步，不授权完整R4。

`audit.mjs` 静态导入 Paddle05 冻结候选的 owning contracts、V2 container、activation、ledger 校验器。宿主必须在对应阶段或 current-proof 行动前冻结本文件及完整静态导入闭包的 SHA；各阶段修订保留原件，并锚定原实际启动的同一 PID/同案。本文件不替代调用表准入。

输入原字节包括：冻结专项 config，真实 `product-bound.json`、`product-launch.intent.json`、`step01-materials.json`、`parse-proof.json`、一次封印的 `runtime-facts-seal.json`，以及客机只读 `capture-review`、`export-settled` 采集。

`seal.refs` 必须有且仅有 `productBound`、`launchIntent`、`step01`、`parse` 四项，各为 `{name, bytes, sha256}`。`capture.live` 必须记录采集时的 `{pid, uiPid, startedUtc, exe, identity, session, elevated}`。两个采集的顶层 `run` 必须等于专项 run。

前置的四份真实原件回读后，`seal-runtime.mjs` 在宿主纯 JSON 构建 seal，并以 `wx` 保存。阶段 2 使用主专项目录下独立 `step03-tools` 子目录，固定该 seal 和四份证据副本的原字节，保留 basic 包及正常关闭入口。制包器把 `special-scope-template.ps1` 中的 `__TOOL_ROOT__`、`__CONFIG_SHA__`、`__SEAL_SHA__` 实填；配置 `guestRunDir/mainRunDir` 指向主目录，`guestToolRoot` 指向子目录。Scope 每次重新读主目录中的四份现场原件和真实解析正文，核封印 SHA、同 PID/启动时间、入口、普通账号/会话和单材料新案。它不启动产品或点击按钮。

```text
node tools/wb08/step03-special/seal-runtime.mjs config product-bound launch-intent step01 parse-proof runtime-facts-seal.json
```

`current-scan` 从完整目录覆盖、V2 activation/container/ledger 和独立解析正文验证一次识别；只在单材料、一次 scan、尚无 resolve、默认 policy 时产生 `CURRENT_SCAN_VALID`。它不代表第 3 步通过。

原 `complete` 整句UI断言及其失败原样保留。真实Chrome UIA会把计数句拆成多个Text；最终使用独立 `snapshot-render-verifier.mjs`，先重算原审计的全部store/source/ledger事实，再限定唯一review-title所属复核进度框后的连续Text段解析4/0/4。旧131闭包不变，新132闭包另冻结并核SHA后才导入；结果明确 `rawSnapshot: NOT_CAPTURED`、`releaseValidity: NOT_VERIFIED`、`releaseAllowed:false`。分组结果保留在 `resources.resolve` 的原始container中。

命令行（所有输出均 `CreateNew`，不覆盖既有证据）：

```text
node tools/wb08/step03-special/audit.mjs current-scan config product-bound launch-intent step01 parse-proof seal capture settled output [scan-proof-output]
node tools/wb08/step03-special/snapshot-render-verifier.mjs frozen-call-table.json final-capture.json new-output.json
```

每个路径参数指向对应 JSON 原件。JavaScript 接口 `auditSpecialStep03` 接收同名 `*Bytes` Buffer、`phase` 和可选 `paths` 证据引用。完成专项后仍需用户另行批准完整第 17 次 R4。

`prepare-group-recovery.mjs` 仅生成失败准备恢复与新generate两个动作的独立表；原fixed02包、manifest和已通过动作不改。读取成功证据及intent必须从客机回读原字节，不能从对象重新序列化替代。新生成的准备记录标记真实source，未知Invoke或来源漂移硬拒。

`prepare-closeout.mjs` 只在真实普通normal-close回执到齐后生成新收集绑定；收集器以Limited/PS5.1/STA/无Bypass运行，只复制新案/runtime/output，重核95旧目录、12文件、78旧案原件与5安装钉值。02仅允许本案发布根的209B初始化标记，核原SHA、完整契约与案件manifest的根/epoch/format SHA；任何额外输出文件仍拒。失败01保留，新02排除自身并把01纳runtime。`verify-closeout.py` 核总SHA、CRC、精确成员、逐件SHA及保护结果；收集工具不判第3步业务PASS。

`stage-current-proof.mjs` 是独立 SPECIAL 交付协议。它先核完整阶段调用表、固定主目录/子目录、原 basic02 一次启动证明和 auditor 静态导入闭包全部 SHA，再导入该 auditor，从真实保存字节重算单材料证明。它不复用完整 R4 的六材料准入函数。

阶段表的 `specialProof` 声明 `auditorFile`、`inputFiles`（`config/productBound/launchIntent/proof/parse/seal/capture/settled`）、`auditFile` 和 `proofFile`。前六份既有事实须在 inventory 固定；最后两份采集只声明未来路径，运行后以原字节 `CopyFileEXCL` 填入，禁止空占位。`auditorDependencies` 必须与从实际 entry 收集的闭包和 inventory 完全一致，不硬写历史文件数量。

`prepareSpecialCurrentProofTransfer(root)` 只读生成可审查计划；`stageSpecialCurrentProof(root)` 先以 `wx` 认领一次性传输，再通过既有 broker 交付 JSON、客机 `CreateNew` 保存并回读收据和证明原字节。若传输回执不明，保留一次标记和证据，禁止自动重放。交付只写事实文件，不启动产品、切页、识别或分组。

```text
node tools/wb08/step03-special/stage-current-proof.mjs phase2-tool-root
```
