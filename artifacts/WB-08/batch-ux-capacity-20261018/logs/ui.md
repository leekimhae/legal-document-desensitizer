# WB08-BATCH-UX-01 UI handoff

Scope: novice lawyer UI simplification; behavior/security handlers and shared contracts preserved. This is local source + scoped rendered validation, not functional/formal acceptance, distribution permission, production readiness or clean-machine verification.

## Changes
- Navigation: 添加材料 / 自动解析 / 复核结果 / 导出材料. Parsing copy says click to start; test-only MinerU restriction remains visible.
- App: manual additions/rules are an optional mounted details section. In-flight manual work forces it open and keeps subsequent feedback visible. Workspace request in-flight gating covers import/case-recognition/review/manual/region/release; RecognitionPanel own parsing path is not self-locked.
- Read-only review: progress stays visible; historical rows are optional. Categories use canonical Chinese labels, row IDs stay in title/data attributes. Loading/blocked/error frames are never hidden.
- Active review: obvious confirm/keep controls, explicit save retained. Group adjustment opens for conflicts and otherwise collapses. Optional batch controls keep plans visible and all errors/busy messages are outside collapsed content.
- Final review: final plan -> safe image/text preview -> explicit preview confirmation -> readiness remains fully visible. Only OCR coordinate tools and detailed final boxes collapse. Material names unavailable in current response use stable 材料 N, with actual IDs retained where needed; no extra backend requests.
- Release: hash/version/rollback details collapse; explicit publish, sign, grant/revoke and recovery paths remain available. No automatic publication/signature/access.
- Diagnostics: optional and mounted; busy/error feedback forces tools open.

## Exact changed files (UI ownership)
- desktop/renderer/src/App.tsx
- desktop/renderer/src/shell-model.ts
- desktop/renderer/src/CaseReviewActionsPanel.tsx
- desktop/renderer/src/RegionPlanPanel.tsx
- desktop/renderer/src/ReleasePanel.tsx
- desktop/renderer/src/StatusPanel.tsx
- desktop/renderer/src/ReviewPanel.tsx (root-approved narrow follow-up)
- desktop/renderer/src/styles.css
- tests/product/novice-ui-disclosure.test.mjs (new; source/SSR)
- tests/product/novice-ui-window.test.mjs (new; real Electron, mock IPC)
- tests/product/fixtures/novice-ui-electron.cjs (new)
- tests/product/review-panel.test.mjs (catalog import resolution only; assertions retained)

## Evidence
- Initial source tests RED: 4 failures, expected missing novice behavior; ui-red.log.
- Initial GREEN: 4/4; ui-green.log later includes follow-up.
- Read-only SSR follow-up RED: 1 expected missing details failure; ui-readonly-red.log.
- Final source + SSR GREEN: 5/5 exit 0; ui-green.log.
- New Electron probe: 1/1 exit 0; ui-window.log. Checks default manual/status/OCR collapse, mounted manual controller, running manual/status resist collapse and failures visible, final preview actions visible, signature action visible with digests collapsed.
- Existing renderer-shell + wb08-authorized-read-ui + wb08-layout, sequential native slot: 16/16 exit 0, 36 layout scenarios; ui-existing.log. This preceded narrow ReviewPanel follow-up; root should run affected review-panel suite after capacity releases native slot.
- Final renderer TypeScript: exit 0; ui-typecheck.log.
- Final scoped oxlint: exit 0; ui-lint.log.
- git diff --check: exit 0 at initial completion; root final diff check required after shared edits.
- Visual inspection: generated 1366x768 zoom1 review screenshot confirmed stable navigation/spacing; fixture intentionally displays INVALID_REQUEST and no real case evidence.

## Handoff / limits
No own git commit, docs edits, schema edits, out build, package or pushes. Root owns serial commit, final suite/docs and evidence relocation from historical fixture artifact directories. Native slot released to root before ReviewPanel follow-up; no native processes started afterward. No full acceptance or clean-machine evidence was produced.

## Independent review P2 follow-up
- Fixed mixed-source numbering inversion: text-A / OCR-B can appear in a full resolution but OCR-only final/suggestion payload. Both CaseReviewActionsPanel and RegionPlanPanel now use shell-model.materialLabel(documentId), so the label depends only on the source identifier. Short IDs remain whole; long IDs use the same first/last eight-character display with full IDs retained in existing title/data/key fields. No invented file names or extra backend reads.
- Files changed in this follow-up: shell-model.ts, CaseReviewActionsPanel.tsx, RegionPlanPanel.tsx, novice-ui-disclosure.test.mjs.
- RED: new mixed-source test failed because shared label function absent (ui-mixed-label-red.log). GREEN: source/SSR regression 6/6, exit0 (ui-green.log). Tests check OCR suggestion before preview, final plan before preview, full preview arrival and both panels wiring the same function.
- Renderer typecheck/scoped lint run again. No Electron/native test was run while core held the slot. Root final integration verification remains required.
