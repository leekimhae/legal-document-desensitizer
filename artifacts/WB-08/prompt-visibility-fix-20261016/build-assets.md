# WB-08 prompt visibility incremental tooling

This new sibling prepares the bounded GUI prompt spawn repair. It reads the installed mapping-bootstrap repair payload at `artifacts/WB-08/mapping-bootstrap-fix-20261015/repair-bundle/payload`, pins that manifest to `686a1f080532a53bacfc08695837f4c57ebf99e3c228f65da7cbebd16eddeb57`, and retains the same 73 engine/native/start prerequisites. Retained prerequisite bytes come from the previous worktree's ignored verified baseline; every byte is checked against the installed manifest and finalized previous contract. The two user-deleted old ZIPs are not read or recreated.

The fixed allowlist remains eleven existing application paths, with manifest last. A private build must prove that only `out/main/chunks/window-Bsmbn-rA.js` changes among the ten production application files. Native binaries, Python, model/dependency files, start scripts and the other nine app bytes retain their installed identity. The private build config removes `build-native-path-broker` and emits all three roles under this sibling's `candidate-out/`.

No build, source capture, final contract or ZIP is allowed before the root supplies the product commit. From the main repository root, after product source is committed (set `WB08_PROMPT_SOURCE_ROOT` only when explicitly building the isolated worktree):

```powershell
node artifacts/WB-08/prompt-visibility-fix-20261016/capture-source.mjs
node node_modules/electron-vite/bin/electron-vite.js build --config artifacts/WB-08/prompt-visibility-fix-20261016/build.config.mjs
node artifacts/WB-08/prompt-visibility-fix-20261016/prepare-payload.mjs
node artifacts/WB-08/prompt-visibility-fix-20261016/make-contract.mjs --source-commit <EXACT_PRODUCT_COMMIT> --finalize
node --test artifacts/WB-08/prompt-visibility-fix-20261016/asset-validation.test.mjs
& '.runtime/python/python.exe' -I -B artifacts/WB-08/prompt-visibility-fix-20261016/package-repair.py
```

Before building, `compose-baseline.py`, `make-applier.mjs` and `tooling.test.mjs` prepare and check the new tooling. The installer matrix uses only newly owned `repair-bundle/mock-apply-*/owned-target-<UUID>` directories. It retains the previous account, no-reparse, process-refusal, shared mutex, preflight-before-write, backup, manifest-last, reverse rollback and idempotency algorithm. A new case covers the real patch's nine identical app bytes. It never runs product/native processes or modifies a real installation/case.

`capture-source.mjs` records all tracked Main/shared/renderer/config/package/lock inputs. `make-contract.mjs` binds current raw bytes, committed LF bytes, no tracked product diff and commit ancestry. Source binding does not establish functional acceptance. The new ZIP is exclusively created as `WB08-prompt-visibility-repair-<PRODUCT_COMMIT_8>.zip`; it contains exactly fifteen members, verified by CRC and byte equality. Prior artifacts remain unchanged.

Root owns source/native verification, independent review, local commits and T handoff. Packaging checks cannot establish T dialog visibility, first-create completion, mapping integrity, formal acceptance, distribution permission or production readiness. All those gates remain false until separately supported.

## Preparation verification

Tooling passed 4/4 and syntax checks passed for nine JavaScript and two Python files. The first sandbox matrix encountered account/junction restrictions and is retained as `applier-sandbox-red.log`. The actual-account matrix passed 18/19, then stopped in one injected write8 rollback after restoring two files; its verified backup and original fixture remain. Read-only inspection is recorded in `rollback-failure-inspection.json`, with raw synthetic contract/report copies retained. A single targeted rerun of the rollback case passed all eleven injected write prefixes, 1/1, exit0. All nineteen cases therefore have passing evidence across runs; this is not one uninterrupted full green run. Initial native rollback cause remains unknown and is not attributed to antivirus or the product fix. `installer-verification.json` preserves these separate outcomes.

## Product-bound preparation

Main product commit is `ffd060c7e7bba45f43b5c2b1f501908d1161be46`. Its 213 source inputs, private build, dependency closure and finalized four asset checks passed. Build text normalization has separate red/green evidence and tooling now passes5/5: only the two fixed CSS newline conversions and the single empty line immediately after the root div in index.html may be matched; exact installed bytes are retained for these three files. Changed HTML text/script/style, CSS content or an empty line elsewhere is rejected. No JS whitespace is normalized.

Only the Main window chunk and manifest differ. New manifest is `058e1f121b8b28d3692216394f537488d50c0eecff9f094b23b8c2509e401182`. The required finalized full installer matrix again passed18/19 then failed one injected rollback (write11/rolledBack6), so packaging remains blocked and no ZIP is created. A diagnostic copy later observed an actual APPLY file-operation failure at write3 with complete rollback; outer error was not recorded in that revision. Another diagnostic revision and a bounded20-fixture stress passed, but it adds an I/O write before intentional rollback and therefore has a timing caveat. Cause remains unknown. `diagnostic-stress-verification.json` records the separate evidence without promoting it to a final installer pass. The diagnostic scripts/tests are excluded from the fixed fifteen ZIP members.

## Same-sequence diagnostic

One authorized full nineteen-case sequence used the original harness with only its script pathname changed to diagnostic v3. It completed125.48s,18/19,exit1, with no cancellation or skip. It captured a real `File.Replace` APPLY exception: inner `System.IO.IOException`, HResult`0x80070497`, Win32`1175` (`ERROR_UNABLE_TO_REMOVE_REPLACED`). One prior write was completely rolled back and all eleven original target hashes were verified afterward. Exact error, contract, report, harness/script diffs and read-only inspection are preserved in `sequence-native-error*.json` and `sequence-diagnostic-verification.json`. This identifies the Windows error but does not establish why Windows could not delete the replaced file. The normal installer remains unchanged and no ZIP is generated.

## Bounded package installer repair

The package installer now shares `Replace-RepairFile` between APPLY and ROLLBACK. It retries only an IOException in the exception chain with the exact HRESULT`0x80070497` (`-2147023721`), at most four native attempts with100/200/300ms delays. Before every attempt it rechecks the fixed root, active-process refusal, plain source/destination paths and exact fingerprints. There is no deletion/move fallback or ACL change. Existing callers record a successful physical replacement before post-write verification and rollback accounting. Exhaustion retains refusal and the verified backup.

The helper had a missing-function RED; independent review then found that lowword-only matching was too broad. The facility collision`0x80130497` produced a separate RED (four calls), followed by GREEN (one refused call) after tightening the full HRESULT. The first lowword version's28/28 run is historical. The final exact-HResult version passed29/29 (normal installer19 + retry10),151.78s,exit0,cancelled/skipped0. Final tooling and asset checks passed9/9. A real no-delete-share lock produced error32 and was refused on its first native call; successful retry of actual file replacement after controlled1175 is separately verified. No actual-lock1175 recovery claim is made. Product source, payload and manifest remain unchanged by the installer repair. Final independent review confirmed the exact installer bytes and found no remaining blocker.

## Final package

`WB08-prompt-visibility-repair-ffd060c7.zip` is2175979 bytes with15 exact members, SHA256`a8073b396e79e58b7ca828b19d3cdb8b7f5afdea14e3d2a0a5987c52a89fe1aa`. CRC and every member's byte equality passed. Installer is33616 bytes, SHA256`9bf624eee23cdd51969a05e89eeb65e9d6f4cba220d80aad06ca05dd29802c09`; contract SHA256`cef644de4651d671b81d9d06c6e300e7b68b3affaf00dee732691899b943ea7e`. Final source recheck again matched213 raw/LF source inputs, committed-source diff was empty and contract binding held. See`delivery.json`,`package-verification.json`,`source-bind-recheck.json` and`T电脑安装与复验.md`.

The package is ready for T retest. T's prior hidden prompt was normally cancelled and controls returned by user report; normal workbench closure and this patch installation have not been observed. Target first-create, integrity and whole functional/formal/distribution/production gates remain pending or false.
