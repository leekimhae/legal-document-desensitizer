# WB08 fixed R4 component native isolation preflight

This QA-only task implements the parent-approved fixed-candidate native lifecycle; it does not change production code or consume a business/OCR attempt.

The A4 and former five-metadata R3 scopes are disabled history because their Host pins are inconsistent. Only the independently audited exact R4 no-model component is eligible. A separately reviewed Limited scheduler observes for 900 seconds without killing a pending Native cleanup.

- [x] Add failing pure admission tests and an asynchronous framed fake Host test.
- [x] Implement a strict lifecycle client and fixed-scope candidate/token admission.
- [x] Document invocation, evidence schema, time limits, incomplete-cleanup preservation and limits.
- [x] Run only mock tests, syntax and targeted lint; obtain independent source review.
- [x] Complete fixed-R4 scheduler mock checks and independent review.
- [x] Preserve failed A4/R3 gates; rebind only the audited R4 component before any Native launch.
- [ ] Parent records the operation-log entry and commits the owned paths before any VM execution.

The only allowed controls are prepare, run, terminate and cleanup, in that order after each required event. No worker request is sent. The installation path and software-manifest SHA are constants; a run manifest cannot widen them. Any fault fails closed and is never retried automatically. Native, VM, Electron, model and OCR execution are forbidden during development and tests.
