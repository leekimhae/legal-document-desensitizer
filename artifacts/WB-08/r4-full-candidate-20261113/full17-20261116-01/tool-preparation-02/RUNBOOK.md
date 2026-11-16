# R17 FINAL02：仅17，不开18

Root单通道执行。01准备稿保留，不授权、不启动。任何意外BLOCKED/FAIL/UNKNOWN立即停，不补传或重放业务。

```powershell
$b='.task-work/r17-preparation-02/bridge.mjs'
$p='artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01/tool-preparation-02'
node $b --preflight
```

1. Root核批准来源/SHA，binding填真实session，HOST_ONLY改ROUND_APPROVED（仅17）。`node $b init init-round17` 后，将真实普通冻结result原bytes经SHA检查+CreateNew写入guestRunDir/preflight-binding.json；不能占位或覆盖。该原件含197目录、651额外文件pin。
2. 严格按下列准备顺序；extra ordinary回执/external目录不能提前混入extract的36项允许集合。

```powershell
node $b upload helper-libs attachments/helper-libs.zip
node $b admin stage-helper-libs r4-full17/stage-helper-libs.ps1 attachments/helper-libs-expected.json
node "$p/prepare-existing-inventory.mjs"
pwsh -NoProfile -File .task-work/r17-preparation-02/r4-full17/stage-step03-package.ps1 -ArchivePath "$p/R17-step03-tools.zip" -ManifestPath "$p/step03-transfer/manifest.json" -ExistingInventoryPath "$p/existing-preparation-inventory.json" -EvidenceRoot 'artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01/remote-stage-01'
node $b upload external-tools attachments/external-tools.zip
node $b admin stage-external-tools r4-full17-handoff/stage-tools.ps1
node $b ui r4-full17-preflight-read r4-full17/preflight-read.ps1
node $b ui prestart-offline preflight/prestart-offline.ps1
```

必须核helper28成员、existing36、24工具+manifest共25 ZIP成员/17entry，重叠同字节helper5项。preflight-read依赖已有真实binding及helper，不能前置。Root核普通小李PS5.1STA/Restricted/五Undefined/无Bypass/断网/产品0/输出17不存在。

3. 首启一次，再只读就绪。`PENDING_INITIAL_STATUS`才可顺序使用02..12的已列同名wrapper；每次默认25秒、实际≤30秒、累计≤360秒。禁止盲等、focus、点击、导航。READY_TO_FILL允许空案名时创建按钮disabled。其它失败立即停。resume-create会强制核实际READY原回执及当前同PID/start。

```powershell
node .task-work/r17-preparation-02/start.mjs
node $b ui initial-casefield-readiness-observe-01 readiness/observe-01.ps1
node $b ui create-positive r17-control/resume-create.ps1 r4-full17/action-create-positive.ps1
node $b ui r4-full17-import-six r4-full17/import-six.ps1
node $b ui r4-full17-verify-six r4-full17/verify-six.ps1
node $b ui r4-full17-step02-activate r4-full17/step02-activate.ps1
```

4. 解析只提交一次并留在02；用已列step02-observe/read-worker及只读alias回读。六件route/原件审计通过后，02读类别→识别一次→capture+settled。

```powershell
node $b ui r4-full17-review-load-policy checked-entries/load-policy.ps1
node $b ui r4-full17-review-run-recognition-once checked-entries/run-recognition-once.ps1
node $b ui r4-full17-review-capture-review checked-entries/capture-review.ps1
node $b ui r17-control-export-step2 r17-control/export-step2.ps1
```

回收真实timestamp capture/settled/step01原bytes。先整表+132闭包校验，再同进程import六件auditor，wx保存base/step03-current-scan-audit.json和step03-current-scan-valid.json；evidenceRefs必须指原回读。然后：

```powershell
node .task-work/r17-preparation-02/stage-current-proof.mjs .task-work/r17-preparation-02
node $b ui r4-full17-review-load-review checked-entries/load-review.ps1
node $b ui r4-full17-review-generate-groups-once checked-entries/generate-groups-once.ps1
node $b ui r4-full17-review-prepare-name-split checked-entries/prepare-name-split.ps1
node $b ui r4-full17-review-submit-name-split-once checked-entries/submit-name-split-once.ps1
node $b ui r4-full17-review-read-after-split checked-entries/read-after-split.ps1
node $b ui r4-full17-review-refresh-review-only checked-entries/refresh-review-only.ps1
```

5. 初始group后先capture/strict当前resolve，再做正常name-split/resolve.decide；这些是原B03业务，非恢复。最新capture经原audit-step03语义断言+strict六源/链通过后，才消耗默认refresh once并final capture。不要初始group后提前refresh。snapshot须先整表+validateAuditorImportClosure(root,report,'r4-full17-review/snapshot-render-verifier.mjs','snapshotAuditorDependencies')，后dynamic import。snapshot02仅证明可读，step3Pass固定false/requiresGroupingAudit true；语义分组+strict+快照共同通过才能总第3步PASS。
6. prepare-groups-only在24闭包内，但表中无调用权限，不能首错后恢复。第4–10步按原十步owning顺序，前缀r4-full17/r17-control，精确tuple见action-catalog.json；不得临时造label。第9/10步正常重开继续走同表，不能借首启start-product重复启动。
7. fetch仅固定row/remoteName或24个受限timestamp模板，禁止临时file override。最终独立closeout须对真实binding的additionalFrozenFiles/additionalRoots逐集合/bytes/SHA核验，不能用旧12/5/3保护PASS代替专项新增651pins。恢复明文按原owner规则，禁止扩大回收范围。
