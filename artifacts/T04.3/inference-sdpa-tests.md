# T04.3 MinerU OCR SDPA memory fix

## Scope

This bounded fix changes only `python-core/desensitizer_core/mineru_ocr.py` and
`python-core/tests/test_mineru_ocr.py`. It does not modify the MinerU runtime
tree, model files, locks, process/job limits, or stored page-render geometry.

## Root cause and fixed configuration

The 728-pixel visual-input cap reduced private usage but failed real two-page
OCR quality: page 1 returned no blocks and page 2 returned hallucinated strip
text. The pinned MinerU helper resizes layout images to its trained default
`1036 x 1036`; the Qwen2-VL processor permits its original `1605632` maximum
pixels for layout and crops. Both values are now left unchanged.

The pinned Transformers 4.57.6 Qwen2-VL source exposes the public
`model.set_attn_implementation` API. Its vision and text attention both select
their implementation through `self.config._attn_implementation` and
`ALL_ATTENTION_FUNCTIONS`. Before this OCR call's first `two_step_extract`,
`_enable_cpu_sdpa` requests `sdpa` for both `vision_config` and `text_config`
and verifies both postconditions. Any absent, unsupported, rejected, or
fallback implementation fails closed as `MODEL_LOAD_FAILED`; T04.2 retains its
eager initialization because the switch exists only in `mineru_ocr.ocr`.

Existing response caps remain 1024 tokens generally and 2048 for tables.
Rendered PNG files, normalized pixel bboxes, PDF affine matrices, crop
artifacts, Markdown escaping, and their manifest entries remain unchanged.

## Verification evidence

No pretrained model inference, native build, or runtime/package mutation was
run.

- Red: the new regression failed before implementation because
  `_cap_generation` and `_enable_cpu_sdpa` did not exist.
- Green: `python-core/tests/test_mineru_ocr.py` completed with 13 tests passed.
- Static syntax: runtime `python -m py_compile` completed for the changed
  module and test file.
- A no-pretrained-weight, one-layer Qwen2-VL config verifies the installed
  dynamic API selects SDPA for both vision and text. Its representative
  float32 vision tokens match eager output within `rtol=1e-5, atol=1e-6`.
- The pinned MinerU helper/image processor regression verifies the quality
  defaults stay at layout `1036 x 1036` and crop `1605632` pixels. A failure
  regression verifies a missing dynamic-Qwen interface returns
  `MODEL_LOAD_FAILED` before recognition.
