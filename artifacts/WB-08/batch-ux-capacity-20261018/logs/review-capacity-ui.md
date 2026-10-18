# Independent capacity and novice UI review

Base: c7b268815746e57a82df503a36b24a2247fb7796 plus current working changes. Read-only review; no product edits, commits, native or Electron test runs. Inspected specification, plan, implementation reports, diffs, tests and their recorded outputs. One metadata-only temporary fixture repro was run with native identity IPC substituted.

## Findings

1. [P2] Content-rejected candidates still consume accepted-file budget.
   Location: desktop/electron/import/collect-sources.ts:24-29.
   Concrete trigger: a folder containing 000-binary.txt with a NUL byte followed by 64 valid text files. Independent repro returned candidates=64, binarySelected=true, validCandidates=63, rejected=064-valid.txt/IMPORT_LIMIT. Extension validation passes for the invalid TXT, then it spends a files slot before copySource/identifyFile can reject its content. importSelected later imports only63valid files although all64valid files fit the allowed batch. The same issue affects changed/unreadable candidates after collection. This leaves the explicit plan requirement that rejected entries must not consume later supported-file budget incomplete. The new unsupported-file test covers an EXE extension only. Enforce successful-copy count/byte limits while preserving bounded traversal and rejection output, and add the mixed invalid-content/64-valid regression.

2. [P2] Generic material labels change meaning across review panels for mixed OCR/text cases.
   Location: desktop/renderer/src/RegionPlanPanel.tsx:133-138.
   Concrete trigger: resolution.documents=[textA, ocrB]. CaseReviewActionsPanel.tsx:161-165 labels A as material1 and B as material2. RegionPlanPanel seeds its independent ID list with finalPlan.materials, which contains only OCR materials (regions.py:503-506 and880-928), then appends preview.documents. Its final preview labels B as material1 and A as material2. Thus the novice user cannot reliably correlate the final preview/safe-image buttons with the material numbers just reviewed; raw IDs survive only in titles for several views. Use one full-case document ordering or actual material names for the labels across both panels, and add a mixed-source label-consistency regression.

## Validation scope

Recorded logs confirm capacity Node5/5, novice UI source/SSR5/5, novice Electron probe1/1 and safe-import16/16 passed in their reported runs. These probes do not cover either finding above. Native/Electron re-execution was deliberately omitted because the backend worker holds the native slot. No other actionable regression found within the assigned scope. RecognitionPanel, monitor and active batch backend edits were excluded.
