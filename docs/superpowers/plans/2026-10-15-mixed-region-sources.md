# WB08 mixed region sources implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this approved bounded repair; independent Python implementation and read-only review may run alongside Main changes.

**Goal:** Keep all four verified documents in review and publication while projecting image masks only onto verified OCR pages.

**Architecture:** Main obtains an explicit source kind from the same verified route snapshot as text. A mandatory full `caseDocuments` list travels beside the exact OCR `materials` subset in a version 2 internal stage index. Python validates the full receipt and decisions, binds all source provenance into the final context, and renders only OCR pages.

**Tech Stack:** TypeScript Main, native path broker, Python sidecar, Node test runner, unittest.

**Spec:** User approved the bounded in-chat design on 2026-10-15; diagnostic source: `artifacts/WB-08/remote-ui-20261013/diagnostics/raw-region-root-anchor-20261015/next-step.md`.

## Global constraints

- Preserve 23 existing dirty tracked files and historical receipts/bundles. No GitHub synchronization.
- UI beautification/layout remains deferred. No acceptance or distribution gates become true.
- `caseDocuments` items: `{documentId,text,sourceKind:'ocr'|'verified-text',sourceSha256,routeJobId,jobId}`. Only legacy unrouted UTF8 TXT may use null route/job IDs.
- `materials` exactly matches the ordered OCR-declared subset, with at least one real page per OCR document. No fabricated geometry or missing-source fallback.

## Review focus

- Missing or changed text sources and a newer failed route must refuse, including text-only documents.
- Non-OCR undecided findings and manual rules must still affect full-case readiness and safe text.
- Source omissions, duplicates, order changes, and OCR classification mismatches must refuse.
- Text/route changes outside OCR must invalidate source/context and preview confirmation.
- Staged raw pages must be removed on success/failure; only OCR pages may be copied/rendered.

### Task 1: Main verified sources and staging

- [x] Add failing route classification and mixed staging tests; record RED.
- [x] Return explicit `sourceKind` from `parsedTextSource`; use it in both region controller paths.
- [x] Stage full case documents in `region-input-v2`, validate exact OCR subset before writes, retain native identity/digest/size fences.
- [x] Feed full text documents to manual state and readiness preview; run related Node tests/typecheck.

### Task 2: Python full-case validation and OCR projection

- [x] Add mixed documents with text findings/manual rules and invalid-source cases; record RED.
- [x] Add `case_documents` keyword to region planners, full ordered binding and exact OCR subset validation.
- [x] Require v2 stage input, bind full provenance into source/context digest; derive all safe texts from full documents.
- [x] Verify Python suite and worker output/image tests.

### Task 3: Integration, historical binding and delivery

- [x] Exercise real Main/native sidecar mixed chain and refusal/cleanup paths serially.
- [x] Keep historical failure proof pinned to its original Git revision instead of current repaired source.
- [x] Run required product/demo, lint, type/schema and affected build checks; independently review. The original full suite exits 1 and its remaining evidence gates are explicitly open.
- [x] Update latest-first operation log and task status, commit exact scoped files locally.
- [x] Build a new sibling incremental patch with hashes, rollback and original-case retest instructions; do not replace existing bundles or claim target retest.

## Execution ledger

- Product implementation checkpoint: `0787366bb4c89d2cff4c26b75900e63dfad5c2c2`; meaningful Main 16, stage native 5, Python targeted 72 passed. Full native mixed chain still awaits its place in the serial product suite.
- Related publication-cache fixture update: `6518b734310a39a9171089f8a82bf5c31a7b4469`, RED observed then 12/12 passed; five product files unchanged.
- Candidate/evidence checkpoint: `f6792a467837ac26ba2b9bf4088f82b3b9fd99fc`; 19 installer, 4 asset, 3 source-binding tests passed; independent source/bundle review found no introduced blocker. New ZIP is 1925478 bytes, SHA256 89eb746ef0fbc98f541eb09fabd559d397facaf37afacb18bbd9177463c4e47d.
- Received snapshot replay: four sources/450 characters produced only the scan PDF two pages/12 blocks/two organization boxes; 4/4 tests. No target machine execution.
- Ruling: preserve the current checkout and its 23 pre-existing dirty tracked files; user approved this bounded repair in the existing task. No remote synchronization.
- Ruling: finalization binds the fixed product commit plus all 180 source pins; later documentation/test-only ancestor commits do not require changing a frozen ZIP.
- Complete `pnpm test` is still running under source fingerprint binding. Its first three legacy Python harness files failed on GBK stdout; an explicit UTF8 environment targeted rerun passed 24/24 without product/runtime edits. Keep the first run and its actual eventual exit separately. Do not call it an all-green immutable run.
- The already-loaded checkout newline tests exposed three stale simulated-document failures. Updating only that test fixture retained all original checks and added pending-work/freeze negative controls: RED 8/11 passed, GREEN 12/12 passed. Five product files and frozen candidate bytes unchanged; this is another explicit test-tree boundary update during the run.
- Independent `pnpm --dir demo test` completed 81/81, exit 0, with no native execution; the full command's product failure would short-circuit its Demo stage.
- Further encoding-only probes passed: manual/preview contracts 16/16 with UTF8/backslashreplace; the failed frozen-preview receipt item 1/1 with an exact name filter, without invoking its native window or build tests.
- The already-loaded refresh-runner audit test exceeded spawnSync's default 1 MiB capture and returned ENOBUFS. Only that harness now uses a bounded 64 MiB capture plus explicit process-error checking. Actual auditor output above 1 MiB and an 8192-binding synthetic input were tested RED then GREEN 2/2; original LF/source and raw/runtime assertions remain. Product and frozen bundle unchanged; test tree remains explicitly non-immutable during the run.
- Current-evidence gate audit is partial/static: 13 files/19 observed checks still need independent current acceptance or final stack attribution. Preserve their real failures and the protected historical evidence. Do not substitute historical pins or claim full-regression success; native all-OCR/mixed chains and full exit remain pending.
- Protection incident: the existing fixed-output findings UI smoke rewrote the pre-existing dirty PNG. Its exact original 91435 bytes/SHA256 8aa6318c…3219b were recovered from Git blob e20a91ae1c99df80ce47fefb85bc5037cb92eca1 and restored only after matching the pre-suite digest. All 22 artifact bytes match again; both generated and original PNGs plus all 23 current protected files are independently backed up. Do not claim final protection yet: the later capacity test will write its historical measurement, whose verified original must be restored after preserving the new measurement and after its writer finishes.
- First native all-OCR chain (storage v1) passed in 3196836ms, including its 1-job recovery cleanup (40990ms). Storage v2 is running and the mixed chain remains pending in the same serial full suite. Full command has not exited.
- T quickstart was cross-checked against the actual frozen ZIP SHA/bytes, fixed product commit/case/install path and supplied UI labels; its data-reference receipt is separate from functional evidence. The first OCR suggestion shows page/coordinate summaries, not rendered safe images, and has no commit.json.
- Both all-OCR storage formats passed (v1 3196836ms, v2 3234321ms). The four-document mixed native chain passed in 3054983ms with recovery cleanup 41926ms, including full-cohort safe-text preparation and current-source refusal probes. Its pass excerpt and frozen product/test/ZIP binding are recorded separately; no T original-case execution is implied.
- The new mixed test was missing from the runner's long-file budget and privacy membership. Only its existing 60-minute case plus existing 30-minute cleanup were registered (RED 0/2, GREEN 10/10), and one privacy membership was added (RED 1/2, GREEN 2/2). Finite total windows, ordinary budgets and all other membership entries remain unchanged. Separate receipts record these additional test/tool tree changes while the original full suite runs.
- The existing single-OCR safe-text native case also passed (1469218ms; recovery cleanup 41284ms). One unrelated native staged-cancellation case failed before host.run after a 65.851-second preparation; the existing deadline is 60 seconds, but the final code/stack remains pending. Preserve it and perform one precise native retest only after the full suite exits and the host is idle; do not loosen the product deadline.
- A readiness-image Controller mock still supplied only materials instead of caseDocuments. Original RED was 39/44 with five map TypeErrors; the fixture now models three text documents with one OCR subset. Two additional full-cohort/missing-source tests bring GREEN to 46/46, while all original image/refusal assertions remain. This is another explicit test-only tree change during the original full run; product and bundle bytes remain frozen.
- Additional encoding-only checks passed 46/46 across safe-markdown/audit/recovery/resolution/vault files and two exact sensitive-engine cases. The resolution default probe returned status 1 with zero stdout and a surrogate UnicodeEncodeError; it was not ENOBUFS. No test source or assertions changed, and the original full failures remain separate. Concurrent documentation/standalone-demo commits df0164ea/50fe563a are preserved; their UI work remains independently pending.
- Local closeout: original full suite exited 1 after 1947 tests (1883 passed, 64 failed, no cancelled/skipped). All 64 final failure blocks were extracted: 10 fixture/budget/capture failures received targeted corrections, 22 received isolated UTF8 passes, five allowlist failures received a full isolated 11/11 contract pass, and the sole native TIMEOUT received one exact 1/1 pass after the full run. These follow-ups do not turn the original run green. Nineteen files still have 26 old current-source/tree/package evidence gates requiring a separately bound acceptance refresh.
- The native retest used the unchanged 60-second preparation deadline, reached real plaintext staging/cancellation/cleanup, and prepared in 39758ms. The allowlist Node fixture now uses an identity-checked owned temporary root and original harness functions through runpy, preserving all 11 original test bodies; old shared BASE and protected bytes remained unchanged. Independent review found no blocker.
- Capacity pressure output was preserved separately, then the exact old 975 bytes/SHA02975cd4…970ec were restored atomically from the verified backup ZIP. All 22 original artifact SHA values and recorded agent_index baseline match. The initial agent_index raw SHA gap and earlier PNG overwrite/recovery remain disclosed. No native helpers remained in the final snapshot; the unpacked owned backup is intentionally kept as evidence.
- All 180 source pins, 67 host pins and frozen ZIP bytes remain verified. Demo passed 81/81 independently; final navigation tests passed 4/4. Final local validation is in final-local-validation-20261015.json. Pending: T original-case patch/retest, final preview/publication journey, UI tasks and separate current/clean/offline acceptance. All overall acceptance/distribution/production/WB09 gates remain false.
