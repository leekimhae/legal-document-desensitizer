# T04.3 MinerU OCR inference budget fix

## Scope

This bounded fix changes only `python-core/desensitizer_core/mineru_ocr.py` and
`python-core/tests/test_mineru_ocr.py`. It does not modify the MinerU runtime
tree, model files, locks, process/job limits, or stored page-render geometry.

## Root cause and fixed configuration

Pinned `mineru-vl-utils` 1.2.1 constructs `MinerUClient` with a default
`layout_image_size` of `1036 x 1036`; its helper unconditionally resizes every
layout input to that size. Its Transformers backend then sends both the layout
image and every extracted crop through the shared Qwen2-VL image processor.
The pinned model preprocessor permits `max_pixels: 1605632`. The former OCR
path capped generation tokens only, so both visual inference paths remained at
their defaults.

Before the first `two_step_extract`, `_cap_inference` now:

- sets the pinned helper's `layout_image_size` to `(728, 728)`;
- sets the Qwen2-VL image processor's public `max_pixels` and matching
  `size['longest_edge']` to `728 * 728 = 529984`;
- retains the existing token caps (1024 generally and 2048 for tables);
- rejects a missing or inconsistent helper/processor state before recognition.

The cap affects transient model inputs only. Rendered PNG files, normalised
pixel bboxes, PDF affine matrices, crop artifacts, and their manifest entries
remain at their original render resolution.

The fixed processor aligns dimensions to its 28-pixel grid. A 2400 x 2400 crop
is therefore processed as 700 x 700 (2500 image patches), which is below the
728 x 728 / 2704-patch ceiling. This leaves material headroom versus the prior
1,605,632-pixel crop budget while the retained rendered-page images continue to
be accounted for separately.

## Verification evidence

No model inference, native build, or runtime/package mutation was run.

- Red: `python-core/tests/test_mineru_ocr.py` failed before implementation
  because `_cap_inference` did not exist.
- Green: `python-core/tests/test_mineru_ocr.py` completed with 11 tests passed.
- Static syntax: `python -m py_compile` completed for the changed module and
  test file.
- The new regression imports the pinned MinerU helper and pinned Qwen2-VL image
  processor without loading a model. It verifies actual 728 x 728 layout
  preparation, the 2500-patch large-crop result, and invalid client-state
  rejection. A second new regression verifies that untrusted paragraph and
  image-caption Markdown cannot create external images, links, references, or
  code fences; generator-owned crop links remain active.
