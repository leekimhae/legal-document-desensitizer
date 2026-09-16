# T04.3 SDPA replacement scoped re-review

## Verdict

**Spec compliance: approved for this replacement. Code quality: approved. No new confirmed defect found in the inspected change.**

This review supersedes the earlier 728-pixel configuration approval. That candidate was correctly abandoned after actual content validation failed; its source-level budget checks did not establish OCR quality.

## Findings

- `_cap_generation` preserves the pinned 1036-by-1036 layout input and 1605632-pixel image-processor defaults. It changes only bounded generation parameters. No 728-pixel constant or resizing override remains in this module.
- `_enable_cpu_sdpa` obtains the already-loaded model through the pinned client, invokes the public `set_attn_implementation` API with explicit `vision_config` and `text_config` selections, and verifies both resulting configurations. Missing interfaces, rejected supported API operations, and warning-only fallback that leaves either configuration non-SDPA cannot proceed to OCR success.
- The installed Transformers source confirms that the public API maps subconfiguration keys by their actual config objects. Both pinned Qwen2-VL vision attention and text attention consult `config._attn_implementation` and dispatch through `ALL_ATTENTION_FUNCTIONS` at execution time. The text model builds its causal mask from the current config as well. The selected `sdpa` path invokes PyTorch scaled-dot-product attention; this change introduces no model/path input, download request, or compilation invocation.
- The switch occurs only in `mineru_ocr.ocr`, after existing initialization and before the first `two_step_extract`. The T04.2 adapter and its eager initialization are untouched. Fixed CPU selection, loaded weights, input allowlist, sandbox limits, and normalized error transport remain unchanged.
- Stored page rendering, original-image crops, normalized block coordinates, affine transforms, and manifest geometry are unchanged. There is no new coordinate scaling to undo and no hidden provenance distortion identified.

## Verification adequacy and limits

The new test uses an actual randomly initialized one-layer Qwen2-VL model from the pinned runtime, verifies dynamic switching of both configurations, and compares representative vision-attention outputs against eager within the stated tolerances. Another test checks missing-interface failure before recognition; the helper/processor test preserves the original image defaults. This is meaningful API/numerical regression coverage without loading pretrained weights.

Those tests do not prove full-model text equivalence, peak memory headroom, or two-page OCR quality. The real run already underway must establish those outcomes and pass the existing content/region and cleanup gates. The report's root-cause language should not be treated as proof that the earlier native crash was exclusively an attention-allocation failure.

The updated design and invocation-scope record explicitly describe OCR-only SDPA and the abandoned 728-pixel candidate. The previously documented nonblocking Markdown-formatting limitation remains unchanged.

## Review procedure

Read the updated budget-fix report, current replacement functions and call site, added tests, revised spec/scope passages, and bounded relevant sections of the installed Transformers/Qwen2-VL source. No tests, model runs, builds, runtime writes, or production-source mutations were performed. Only this report was created.
