# Mixed-region incremental candidate

The product checkpoint is `0787366bb4c89d2cff4c26b75900e63dfad5c2c2`.
The baseline is the original full ZIP (`70604f73…`) followed by the exact e51 quiet payload and the exact 8928 parsed-source payload. Its manifest is `ef949f8d…`; the original worker byte hash `5991da79…` is not this target baseline. The target worker before this repair is 136453 bytes, `f661210d…`.

Run these from the repository root. All outputs stay in this sibling artifact directory; no command executes a native host, creates a real sandbox profile, installs models, or starts the product.

```powershell
.runtime/python/python.exe -B artifacts/WB-08/mixed-region-fix-20261015/compose-baseline.py
node artifacts/WB-08/mixed-region-fix-20261015/build-staged-hosts.mjs
node artifacts/WB-08/mixed-region-fix-20261015/prepare-payload.mjs
node artifacts/WB-08/mixed-region-fix-20261015/make-applier.mjs
node artifacts/WB-08/mixed-region-fix-20261015/make-contract.mjs --source-commit 0787366bb4c89d2cff4c26b75900e63dfad5c2c2 --finalize
node --test artifacts/WB-08/mixed-region-fix-20261015/asset-validation.test.mjs
node --test --test-concurrency=1 artifacts/WB-08/mixed-region-fix-20261015/repair-bundle/apply-repair.test.mjs
.runtime/python/python.exe -B artifacts/WB-08/mixed-region-fix-20261015/package-repair.py
```

The applier test must run as the ordinary development account: its real SID/ProfileList check correctly refuses the `CodexSandboxOffline` identity when its environment points at another user's profile. The synthetic target remains a newly generated `owned-target-<UUID>` below a new `mock-apply-` folder. Only the process inventory is supplied by the test to exercise live/unknown/no related process branches; the account, path, file replacement, backup, hashing, and rollback code are real. No test may point at T's installation. The repair shares the old Local repair mutex; it does not acquire the product's AppContainer ACL mutex.

`compose-baseline.py` hashes the complete original ZIP, verifies both prior immutable contract/payload pairs in order, and extracts only 74 relevant pinned entries. It writes exclusively or verifies an existing identical result. It never rewrites the full ZIP or either old repair bundle.

`build-staged-hosts.mjs` copies the original normal builders and current C# into `build-staging/tools/windows` and `build-staging/desktop/native`. This matters because each normal builder derives its source root from its own `import.meta.url`; setting only `outDir` would still pin developer source bytes. Two approved Python files overlay the exact baseline. The builders compile two private hosts, then their generated integrity tables are checked against their actual source bytes. The union has 67 paths; all 65 unchanged paths must retain the exact baseline bytes, including `agent_index.py`, `stdio_runtime.py`, and `mineru_worker.py`.

`prepare-payload.mjs` reads the existing authorized Main candidate. It restores only the four original Main filenames, checks relative imports close within those four files, preserves their export interface and bare dependency set, then updates exactly eight manifest rows and the declared byte count. Unreferenced acceptance build outputs are not packaged.

`make-contract.mjs` without `--finalize` records the current HEAD only as a placeholder and writes `finalized=false`; the ordinary T apply path refuses it. With explicit `--source-commit` and `--finalize`, the fixed product checkpoint must resolve to a Git commit and be an ancestor of HEAD. All 180 captured Main/C#/builder/approved Python inputs must still match the snapshot, their committed text at that fixed checkpoint, and a per-path `git diff --quiet` against it. Later tests/docs/evidence commits may be HEAD; they do not replace the fixed product checkpoint. Source finalization is separate from functional acceptance.

The finalization command above can be repeated after those later commits. Existing contract and binding reports are accepted only if every output byte is identical; there is no overwrite path, timestamp update, or ZIP rebuild. `source-binding.test.mjs` runs the exact command at the later HEAD, compares all frozen bundle/payload/ZIP/report fingerprints before and after, exercises missing/non-ancestor commit refusal and source-drift gates, and records `reproducible-source-binding.json`. Run it with:

```powershell
node --test artifacts/WB-08/mixed-region-fix-20261015/source-binding.test.mjs
```

The applier pins nine old target fingerprints and all 65 prerequisite fingerprints in its own source. It keeps the old account/process/reparse boundaries, complete backup and staging before any replacement, fixed write order ending in the manifest, inverse rollback, complete-candidate idempotency, and rejection of every partial state. Reports contain fixed codes/counts/hashes, never raw exception messages or document bodies.

`package-repair.py` is exclusive-create. It writes 13 exact members (four handoff files plus nine payload files), then checks ZIP CRC, member names, and every member's byte equality. Rebuilding a ZIP under the same name requires a new explicitly reviewed artifact path; the script refuses overwrite.

Preserve the scripts, JSON binding reports, RED/GREEN logs, and `repair-bundle` handoff/payload files for review. The selected `baseline`, `candidate-out`, private `build-staging`, and owned synthetic mock directories are local build/test working data. The root task owns the full product-suite result, final bundle review, local commit, and target handoff.

No target run is recorded here. `functionalAcceptance=false`, `distributionAllowed=false`, and `productionReady=false` remain false.
