# WB-03 Safe Image and Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Do not dispatch subagents unless the user explicitly requests them.

**Goal:** Give WB-03 a decision-aware safe PNG result, durable page readback, and a current, read-only review readiness verdict without implementing WB-04 publication.

**Architecture:** Keep the existing `region.plan` as an OCR suggestion preview. Add a final plan computed from committed lawyer decisions and manual rules; run PNG painting in the isolated Python worker with fixed, digest-bound file input and output. Main verifies and commits immutable pages before atomically committing a manifest, then serves only verified pages and a recomputed readiness snapshot.

**Tech Stack:** Electron Main/Renderer, TypeScript and Zod, Python stdlib PNG engine, SidecarHost/PathBroker, Node product tests and real Electron window acceptance.

**Spec:** [WB-03 安全图片与复核就绪设计](../specs/2026-09-25-wb03-safe-image-readiness-design.md)

## Global Constraints

- Work only on WB-03; `release.plan`, `release.publish`, signing, Agent reading and their real publication gate remain WB-04.
- Keep Renderer pathless, Sidecar frame limit 1 MiB, original OCR images inside the internal case, and all errors fail closed with named codes.
- Preserve `region.plan` as the OCR suggestion preview; a final render must fold standing decisions and in-force manual rules.
- Manifest rename is the visible commit point; a missing, changed, stale or only partly written page is never a usable result.
- Serialize native case tests sharing `Global\CaseRedactor.SidecarAcl`; use synthetic content for every screenshot.
- After each independently complete code change, update relevant tests and make a local commit. Never push GitHub without user authorization.

## Review Focus

1. A `keep` decision on an OCR occurrence must leave that page's pixels unchanged when nothing else on that page needs masking. Pin in Task 1 and Task 5.
2. A manual selection spanning two OCR blocks must refuse before any manifest becomes visible. Pin in Task 1 and Task 3.
3. A page file or the manifest changed after a successful render must make `region.page` and readiness refuse; no automatic regeneration. Pin in Task 3 and Task 4.
4. A cancelled or killed Sidecar after some pages are written must leave no committed manifest or raw-input copy; recovered orphan pages cannot be served. Pin in Task 2 and Task 3.
5. A changed policy, standing decision, OCR receipt or page image between final planning and rendering must reject the old `planDigest`; a changed preview digest must block readiness. Pin in Task 3 and Task 4.

---

### Task 1: Final Mask Plan and Cross-language Contract

**Files:** Create `desktop/shared/final-region-contract.ts`, `python-core/tests/test_final_regions.py`, `tests/product/final-region-contract.test.mjs`; modify `python-core/desensitizer_core/sensitive/regions.py`, `tools/regression/categories.mjs`.

**Interfaces:** Produce `FinalRegionPlan` with `planDigest`, source/context digests, per-page source SHA-256, boxes with decision or manual origin, named blockers and bounded counts. Python exposes `plan_final_regions(materials, resolution, decisions, manual_draft)` and reuses the existing PNG coordinate and pixel helpers. The TS contract parses the exact Python shape and cross-field identities.

- [ ] Write failing tests for `confirm`, `edit`, `keep`, undecided, revoked decision, in-force/revoked manual rule, same-block mapping and cross-block refusal. Require no-box page bytes to stay byte-identical after render.
- [ ] Run `python -m unittest python-core/tests/test_final_regions.py` and `node --test tests/product/final-region-contract.test.mjs`; record the expected failures before implementation.
- [ ] Implement the final projection without changing existing `plan_regions` output. Map manual hits from material offsets to exactly one sealed OCR block; union overlapping boxes; reject mismatched text, image geometry or undecided rows by named code.
- [ ] Run the two targeted suites plus `pnpm typecheck` and `pnpm schema:check`; register the new tests in T09.1 categories.
- [ ] Review `git diff --check`, update `docs/操作日志.md` with task-specific facts, and commit this tested unit locally.

### Task 2: Bounded Off-wire Input and Worker PNG Products

**Files:** Modify `desktop/shared/sidecar-contract.ts`, `desktop/electron/case/engine-session.ts`, `python-core/desensitizer_core/sidecar_worker.py`; create `tests/product/region-worker-products.test.mjs`; extend Python Task 1 tests and the native worker protocol tests.

**Interfaces:** Add `sensitive.region-final-plan` and `sensitive.region-render` methods; migrate existing `sensitive.region-plan` to the same fixed `region-input/index.json` plus page PNG files. The request names only the fixed index, SHA-256 and total size. The worker writes fixed per-page output PNG names and one metadata receipt under its authorized job directory. The Main engine session returns metadata and page descriptors, never image bytes in a frame or `resultPayload`.

- [ ] Write failing tests for >1 MiB aggregate OCR input without frame growth, forged input filename/digest, extra output files, oversized input/output, cancellation after the first page, and stale source bytes.
- [ ] Pin 4 MiB source PNG, 8 MiB result PNG, 20 pages/material, 64 materials/case, and 256 MiB input and output per job in the shared contract; test both sides against the same values. Use `RESOURCE_LIMIT` for exceeded bounds, with no partial success.
- [ ] Implement fixed-name input staging with PathBroker identity checks and SHA-256 verification. Store source pages as separate fixed-name files beneath `region-input/`; remove the raw copy in `finally` and in startup recovery after a killed worker. The worker must not accept a Renderer path, an arbitrary filename, or an output location outside its job directory.
- [ ] Refactor the region input adapter to retain bounded metadata while opening and releasing one page PNG at a time; do not build a list of decoded pixels for the full case. Use the existing PNG decode/paint/check code for each page. Write temporary files, fsync, then rename in the job directory; return only exact file names, sizes, SHA-256 and pixel counts.
- [ ] Run targeted Python/Node protocol tests and native host recovery tests serially, then typecheck/schema checks. Inspect cleanup on both successful and faulted runs; log and commit.

### Task 3: Main Commit, Idempotency and Verified Page Read

**Files:** Create `desktop/electron/case/region-artifact-store.ts`, `desktop/shared/region-render-contract.ts`, `tests/product/region-artifact-store.test.mjs`; modify `desktop/electron/case/case-controller.ts`, `desktop/electron/case/commit-store.ts`, `desktop/shared/case-contract.ts`, `tools/ipc/export-schemas.mjs` and generated `contracts/ipc/*.json`.

**Interfaces:** Add read-only `region.final-plan`, write `region.render`, and read-only `region.page`. `region.render` consumes only a current final `planDigest` and `clientToken`. Its success response is a strict manifest digest and per-page metadata; `region.page` returns one bounded safe PNG and its hash after revalidating the manifest and current context. Keep all path derivation in Main.

- [ ] Write failing controller/store tests for stale plan, missing pages, changed PNG bytes, forged symlink/junction, duplicate token, same token after changed request, concurrent writer, crash before manifest rename, and restart readback. Test that the raw page is never returned by `region.page`.
- [ ] Implement case-locked source revalidation and the final-plan call. Verify every worker product through PathBroker: resolved path and identity, PNG signature, size, SHA-256, page mapping, schema and cross-field counts. Acceptance separately decodes pixels to verify the worker's claims.
- [ ] Store pages as immutable content-addressed files in `05_发布暂存/regions/pages/`. Commit the fixed current manifest by atomic rename only after all pages pass; reject an existing same-name page with different bytes. Read and write paths must recheck manifest and page hashes. Unreferenced pages may be garbage-collected only after checking all valid manifests.
- [ ] Bind the manifest into the existing write ledger and retry logic. A replay returns the first result without repainting; an incomplete, divergent or tampered commit is a named refusal. Verify crash checkpoints around first page, last page, manifest rename and ledger settlement.
- [ ] Regenerate schema pins, run targeted tests and `pnpm typecheck`, `pnpm schema:check`, `pnpm lint`; log and commit.

### Task 4: Read-only Review Readiness

**Files:** Create `desktop/shared/review-readiness-contract.ts`, `desktop/electron/case/review-readiness.ts`, `tests/product/review-readiness.test.mjs`; modify `desktop/electron/case/case-controller.ts`, `desktop/shared/case-contract.ts`, schema registry and pins.

**Interfaces:** `review.readiness(workspaceId, expectedPreviewDigest | null)` returns `ready`, `contextDigest`, `previewDigest`, `renderDigest | null`, and deterministic named `blockers`. The controller reads all inputs and validates any current render manifest inside one case lock. A corrupt ledger or manifest is a named refusal, never an empty-ready state.

- [ ] Write failing tests for unresolved grouping, undecided/revoked decisions, absent/old preview digest, policy change, OCR source change, absent/stale/tampered image manifest, in-force manual rule changes, and a complete ready case.
- [ ] Implement a single canonical context digest from on-disk policy/scan/resolution, standing decision trail, manual rules, OCR source and current final image digest. Share the computation with Task 3 so render and readiness cannot disagree.
- [ ] Prove `ready === (blockers.length === 0)` and stable blocker order; Main must derive blockers, never trust Renderer state. Explicitly document that this is not a WB-04 release authorization.
- [ ] Run targeted product and schema tests, then log and commit.

### Task 5: Lawyer Window and Independent Pixel Acceptance

**Files:** Modify `desktop/renderer/src/RegionPlanPanel.tsx`, `desktop/renderer/src/ImageRegionPanel.tsx`, `desktop/renderer/src/App.tsx` and scoped CSS; extend `desktop/electron/case-ipc-acceptance.ts`; create `tools/acceptance/run-case-safe-image-window.mjs`, `tests/product/region-safe-image-window.test.mjs`, and independent PNG mutation tests.

**Interfaces:** The review stage retains OCR suggestion coordinates, then offers a final plan, render, safe page inspection and readiness state. The page fetch uses `region.page` only. UI state resets on case switch and rejects stale late responses; no original image data or filesystem path enters Renderer.

- [ ] Write failing UI tests for button sequence, visible OCR-to-mask correspondence, `keep` leaving a page unchanged, manual mask, named refusal, case switch, BUSY and restart.
- [ ] Wire the UI through preload/IPC to Main, showing pixel counts and the verified output page from the existing image review component. Disable stale actions and display exact named blockers.
- [ ] Run the real Electron window against synthetic OCR pages: plan → decision/manual changes → render → page read → restart read → tamper/stale refusal. Record distinct PIDs, screenshot hashes, source/build binding, exit code and cleanup.
- [ ] Run an independent decoder over produced PNGs. Mutate painter output to leave boxed pixels unchanged, change pixels outside boxes, retain source metadata, alter page bytes and split a manual selection across blocks; require exact expected refusal/check failures.
- [ ] Targeted UI/native tests, build, typecheck, lint and schema checks; log and commit.

### Task 6: Current-version Regression and Honest WB-03 Closeout

**Files:** Update `docs/verification/WB-03-验收.md`, `docs/verification/WB-03-收口核验.md`, `docs/WorkBuddy交付收口任务书.md`, `README.md`, `docs/产品设计与分阶段任务书.md`, `docs/操作日志.md`; update T09.1 categories and final evidence artifacts only as needed.

- [ ] Run static preflight and one targeted pass over changed modules. Attribute any failure, fix the cause and rerun its targeted test before expensive aggregate acceptance.
- [ ] Run current `node --test --test-concurrency=1 'tests/product/*.test.mjs'` in native Windows with UTF-8 Python environment, Demo tests, T09.1 six-category suite, required builds, typecheck, lint and schema checks. Record each command's exit code, pass/fail/cancel/skip and declared scope. Serialize native files sharing the Sidecar ACL.
- [ ] Verify zero `.sidecar.json` recovery residue, no `.wb03-*` temporary case root, no remaining SidecarHost, reports' current SHA-256 bindings, screenshot hashes and `git diff --check`.
- [ ] Update status only to the extent verified. State that WB-03 image/readiness conditions passed if they did, and that WB-04 actual publication, Agent reading and packaged whole-journey acceptance remain unrun. Retain the approved T5 detection limit.
- [ ] Run navigation and document contract tests after doc edits; stage only current final reports and needed screenshots, create the required local commit, and do not push.
