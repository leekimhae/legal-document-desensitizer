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

- [ ] Add failing route classification and mixed staging tests; record RED.
- [ ] Return explicit `sourceKind` from `parsedTextSource`; use it in both region controller paths.
- [ ] Stage full case documents in `region-input-v2`, validate exact OCR subset before writes, retain native identity/digest/size fences.
- [ ] Feed full text documents to manual state and readiness preview; run related Node tests/typecheck.

### Task 2: Python full-case validation and OCR projection

- [ ] Add mixed documents with text findings/manual rules and invalid-source cases; record RED.
- [ ] Add `case_documents` keyword to region planners, full ordered binding and exact OCR subset validation.
- [ ] Require v2 stage input, bind full provenance into source/context digest; derive all safe texts from full documents.
- [ ] Verify Python suite and worker output/image tests.

### Task 3: Integration, historical binding and delivery

- [ ] Exercise real Main/native sidecar mixed chain and refusal/cleanup paths serially.
- [ ] Keep historical failure proof pinned to its original Git revision instead of current repaired source.
- [ ] Run required product/demo, lint, type/schema and affected build checks; independently review.
- [ ] Update latest-first operation log and task status, commit exact scoped files locally.
- [ ] Build a new sibling incremental patch with hashes, rollback and original-case retest instructions; do not replace existing bundles or claim target retest.
