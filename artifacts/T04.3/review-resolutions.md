# T04.3 final scoped re-review

## Main aggregate and verification resume: approved

**Spec compliance: approved for these two fixes. Quality: approved for these two fixes. No new confirmed regression found.**

- `mineru-ocr-service.ts:30` now includes the validated manifest byte count in the aggregate with all listed assets. The check occurs after manifest parsing/source binding and before asset reads. The regression makes asset bytes alone fit under 256 MiB while manifest bytes push the sum over it, and asserts that no asset read occurred. This addresses the aggregate-budget finding without allocating large files.
- `verify-t043.mjs:5` rejects `--resume` before directory creation, reading old evidence, or writing any record. The regression checks a nonzero exit and the specific rejection message. There is no remaining cached-pass import path.
- The final-only path creates a fresh step list containing static checks, build, and the full product/Demo regression; it records its limited scope explicitly. Source hashes are captured before those checks and compared afterward, with changes causing failure rather than restamping earlier results. Historical preflight is kept separately as `historical-preflight-passed` with its pre-fix scope and no falsely current source hash.

Read current source, the two added regression cases, and historical preflight record metadata. No tests, builds, or models were run; no production files were modified.

## Remaining review

The previous cancellation, lease-lifetime, and crop-geometry approvals remain unchanged. Python scoped findings after source freeze are recorded below. Real two-page OCR acceptance remains a separate required result.

## Python inference budget and external Markdown references: approved with nonblocking limitation

**Spec compliance: approved for the bounded inference configuration and external-reference escaping. Quality: approved with the formatting limitation below. No new confirmed coordinate-provenance defect found.**

Read `.runtime/t043-work/budget-fix-report.md`, current `_cap_inference`, `_markdown`, and their added tests. Inspected only the relevant installed pinned helper and Qwen2-VL processor code to confirm the integration; did not load a model or rerun tests.

- `_cap_inference` sets the actual MinerU helper's transient layout input to 728 by 728, synchronizes the image processor's `max_pixels` and `size.longest_edge` to 529984, retains bounded generation parameters, and rejects incompatible processor state. The fixed runtime test uses the real helper/processor without a model and checks layout dimensions plus the large-crop patch count. This supports configuration effectiveness, not a claim that peak memory or full OCR quality is already proven.
- Coordinate provenance is preserved. The pinned helper converts layout coordinates to normalized values by division by 1000, then `two_step_extract` passes the original image to crop preparation. That preparation multiplies normalized coordinates by original width/height. The new cap changes transient layout/model inputs, while stored page PNGs, page dimensions, affine matrices, and artifact crops continue to derive from the original rendered image. No second scaling or hidden coordinate distortion was found.
- Markdown escaping now neutralizes inline image/link syntax, reference definitions, URL colons, backslashes, and backtick fences in OCR paragraph/image-caption text. HTML remains escaped. Generator-owned anchors and local crop references remain active. This addresses the external-reference finding without introducing a renderer or network operation.

**Nonblocking limitation:** `literal_text` does not neutralize every Markdown construct: headings, emphasis, lists, tilde fences, and some other formatting can still be interpreted as structure. The original text remains intact in `block.text`. The parent explicitly ruled that full literal Markdown serialization is outside the T04.3 provenance/security requirement and will document the narrower promise: external references are escaped, not all Markdown syntax. Keep this distinction for later rendering work; no current external-loading bypass was identified and no further mutation of the running source is requested.

The 728-pixel inference boundary still needs the parent's stated documentation update. Final model success, measured headroom, expected text/region quality, and combined regressions must come from the running acceptance rather than this source review.
