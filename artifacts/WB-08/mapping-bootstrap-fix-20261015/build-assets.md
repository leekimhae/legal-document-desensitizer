# WB-08 mapping bootstrap incremental candidate tooling

This sibling prepares the approved first-create mapping status/entry repair. It does not modify an installation, case, publication, passphrase or mapping. Product source is owned by the root agent. The root has supplied a private frozen product build; eleven candidate payload files are now prepared. No finalized contract or ZIP has yet been created.

The current T baseline is the immutable original full ZIP (`70604f73...`) plus quiet `e51b9c7b...`, parsed-source `8928b9db...`, and mixed-region `0787366b...`. Its exact manifest is `1b4e0efcf0734f1506e0fcb829152494aefb7bbe9148b612b420bcebf1995985`. The input archive/bundles remain read-only under `C:/Users/29628/Desktop/2026案件脱敏软件`. The deleted old mixed-region ZIP is never recreated.

The explicit replacement allowlist has eleven existing files: the four production Main files, one Preload, five production renderer files, and the manifest last. The complete inherited engine source/native/start prerequisites (73) are pinned. No Python, native host, dependencies or model is replaced. The local baseline has 83 selected entries plus its manifest; `baseline/`, `candidate-out/` and owned synthetic fixture directories are ignored build working data.

After the root confirms product source is ready and committed, run from the new worktree repository root:

```powershell
node artifacts/WB-08/mapping-bootstrap-fix-20261015/capture-source.mjs
node node_modules/electron-vite/bin/electron-vite.js build --config artifacts/WB-08/mapping-bootstrap-fix-20261015/build.config.mjs
node artifacts/WB-08/mapping-bootstrap-fix-20261015/prepare-payload.mjs
node artifacts/WB-08/mapping-bootstrap-fix-20261015/make-contract.mjs --source-commit <EXACT_PRODUCT_COMMIT> --finalize
node --test artifacts/WB-08/mapping-bootstrap-fix-20261015/asset-validation.test.mjs
node --test --test-concurrency=1 artifacts/WB-08/mapping-bootstrap-fix-20261015/repair-bundle/apply-repair.test.mjs
& 'C:/Users/29628/Desktop/2026案件脱敏软件/.runtime/python/python.exe' -I -B artifacts/WB-08/mapping-bootstrap-fix-20261015/package-repair.py
```

`capture-source.mjs` refuses any untracked product input under the three product source roots. It records every tracked Main/shared/renderer input and package/config/lock source. `make-contract.mjs` requires the explicit exact commit, ancestry, current raw hashes, normalized LF hashes at that commit and no product-input diff. A later docs/evidence commit can be HEAD.

The private config preserves all three build roles but disables the normal native build plugin. Every output directory is below this sibling; no model installation, native process or real product run occurs. The normal Main chunks and renderer index/styles role filenames are normalized back to the baseline pins, including all internal references. Preparation checks emitted JS syntax, relative JS/HTML/CSS closure, unchanged bare dependency sets and unchanged manifest rows outside the allowlist. Only the explicitly named error-boundary-acceptance JS output can be excluded, and only when neither production index.html nor any production asset references its exact filename. Unknown emitted asset roles are refused. The production relative closure is checked after normalization.

`make-applier.mjs` writes a new sibling applier using the existing audited replacement algorithm. The fixed target is `C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版`. It preserves real SID/ProfileList and LocalAppData account checks, reparse refusal, no live target processes, the shared inherited-quiet repair mutex, fixed old fingerprints, all-or-nothing state classification, complete backup/staging, per-write validation, reverse rollback and fully-applied idempotency. Process discovery that cannot prove an executable path is refused. It never terminates a process. Manifest replacement commits last. A failed apply retains its backup and structured report.

The installer tests operate only on newly created `mock-apply-*/owned-target-<UUID>` fixtures under this sibling. They use actual Windows file replacement, hashing, backup, rollback, account and junction behavior; only the process inventory is substituted. No fixture can name T's installation. Tests need the ordinary development account, not an account/environment mismatch; do not weaken the account check to make a sandbox pass. They check every interrupted prefix and every write failure, plus malformed contracts, current-target/prerequisite mutation, junctions, process/unknown-path refusals, idempotency and normal pinned contract validation. They do not exhaustively enumerate all 2046 nonterminal eleven-file masks.

All generated artifacts are exclusive-create or accept an already identical byte sequence. Finalized source binding is separate from functional acceptance. New output name is `WB08-mapping-bootstrap-repair-<PRODUCT_COMMIT_8>.zip`, exact fifteen members under `WB08-mapping-bootstrap-repair/`; CRC and every member's byte equality are checked. Never overwrite or regenerate a ZIP with different bytes.

Root owns final product tests, review, local commits, ZIP creation and T handoff. This work is not target/clean-machine acceptance. `actualTargetRun=false`, `functionalAcceptance=false`, `distributionAllowed=false`, `productionReady=false`.

## Final execution

Product commit: `65674e672796dc18ee8d27f0a17d69cf14c3c510`. Private build and all 213 input checks passed. The full synthetic installer matrix passed18/18 before payload finalization; after finalization, asset checks4/4 and normal contract/prerequisite/mutex/non-final refusal checks4/4 passed. The unchanged rollback matrix was not repeated. ZIP CRC and all15 member byte equality checks passed. T has not installed this patch yet; see `T电脑安装与复验.md` and `delivery.json`.
