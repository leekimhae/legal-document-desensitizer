# T04.3 bounded whole-branch review

## Verdicts

- **Spec compliance: changes requested; full acceptance pending.** The three previous Main findings remain addressed. The 1 MiB manifest ruling is documented. The resource-limit validation and plain-text Markdown serialization still need the fixes below.
- **Code/verification quality: changes requested.** The verification resume mechanism can attribute earlier checks to changed source. No additional confirmed Main/native method-routing, source-allowlist, raw-error privacy, or completion-cleanup regression was found in this pass.

The in-progress Python inference-budget changes, including `_cap_generation`, are excluded from this review and require the separately planned scoped review. The reported full OCR crash, intentionally red evidence test, and unfinished delivery documentation are known work in progress, not newly discovered defects.

## Actionable findings

### [P2] Do not relabel resumed checks with current source hashes

**File:** `tools/acceptance/verify-t043.mjs:21,26,34-35`.

`--resume` keeps every previously passing step and skips that many current steps without checking the prior source snapshot or matching step names. At the end, it overwrites `sourceSha256` with the current checkout. If source changes after preflight, the resulting record can claim that the old checks verified the new files; if all steps were already passed, it can do this without running any step. This undermines the verification record's source binding.

Retain the source snapshot associated with each performed step, and reuse a pass only when its relevant inputs remain unchanged. A simpler safe implementation can reject stale resume records; selective reruns are preferable where dependency scopes are explicit. Add a small mocked-runner regression proving a source/step-list change cannot silently inherit and restamp an old pass. Avoid expanding this into repeated real-model runs.

### [P2] Include manifest bytes in Main's aggregate artifact budget

**Files:** `desktop/shared/ocr-contract.ts:30-51`; `desktop/electron/sidecar/mineru-ocr-service.ts:28-31`.

The schema sums only Markdown, page images, and crops. `validateOcrArtifacts` checks `result.bytes` separately but never adds the manifest to that aggregate. A self-consistent output set whose listed artifacts total 256 MiB is therefore accepted even though `ocr.json` pushes the actual set above the promised total. Python's `ArtifactBudget` already charges the manifest write, so Main's independent validator is weaker than the producer and documented boundary.

After parsing the document, independently reject `result.bytes + sum(ocrArtifacts(doc).bytes) > 256 * 1024 * 1024`. Test the arithmetic boundary with an injected/stubbed broker or a small pure budget helper; there is no need to allocate a 256 MiB fixture.

### [P2] Escape OCR plain text for Markdown as well as HTML

**File:** `python-core/desensitizer_core/mineru_ocr.py:572-574` at the time of inspection; the paragraph/image-caption calls to `escape(block['text'], quote=False)` inside `_markdown`.

HTML escaping leaves Markdown syntax unchanged. A recognized literal `![x](https://example.com/image)` becomes an active external-image reference in `document.md`; links, reference definitions, code fences, and headings can similarly change the intended plain-text content. The generator otherwise deliberately owns its anchors and local crop references, so untrusted OCR strings should not introduce additional Markdown structure.

Escape Markdown metacharacters in paragraph and image-caption text while preserving only generator-owned anchors/crop links and sanitized table markup. Include inline image/link, reference-definition, code-fence, and literal-backslash cases. This is separate from the previously approved Main fixes.

**Current-exposure distinction:** there is currently no OCR Markdown preview endpoint or render/download operation in this flow. Therefore this is not evidence of a present network or HTML-loading bypass, and the current invocation-scope statement that no external images are downloaded remains true. It is a concrete text serialization defect and a latent resource reference in the delivered Markdown artifact; fix it before a consumer renders the artifact.

## Reviewed boundaries and evidence

Reused the prior Main-fix review and inspected the current OCR service/contract, native OCR request/result branches and schema additions, source-hash binding in the host build, workspace lifetime/recovery integration, current acceptance/evidence regression scripts, and scoped call-surface/acceptance documents. The real acceptance script checks an unlisted input, expected content plus region overlap, absence of failure receipts, host cleanup events, process/profile absence, journals, repeated recovery, and before/after source/binary hashes. The added evidence test intentionally cannot pass until real two-page acceptance is saved; that is appropriate and must not be bypassed.

No tests, binaries, models, or production files were changed or rerun. This report was the only written artifact. Current inference behavior, visual OCR quality, source freeze, final combined regression, and the required local commit remain outside this read-only review's evidence.
