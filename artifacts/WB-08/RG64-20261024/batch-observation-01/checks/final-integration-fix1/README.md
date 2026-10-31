# Final integration fix 1 — private control only

Base: W2 `af0f776d1482d25192ef343fe301728042e3b001`. The five original files were copied without changing W2. `before/`, `after/`, and their SHA256 manifests retain the preimage and tested result. Root applies and commits the patch after independent review; this task did not stage, commit, push, or start a real observation.

## Changes

- Every renderer evaluation now has a bounded wait using the existing default 60000 ms UI budget. Readiness polling shares its phase deadline. Late replies cannot resume the flow, queued scripts reject after expiry, and clicks are never retried.
- Failure-time screenshot capture also has a bounded 60000 ms wait, so an unresponsive renderer cannot indefinitely block result sealing and the existing app.quit lifecycle. No hard kill or product cancellation path was added.
- After the actual Electron child `close`, the launcher rereads journal/audit, leases, ordinary runtime and MinerU runtime directories using existing `collectPostchecks`. It writes `postquit-checks.json` with an independent SHA256 pin. Completion verifies raw pins, source/config/workspace binding, current directory readability and current contents against that snapshot.
- `complete` means diagnostic evidence is complete. `postquitResidualsPresent` and full residual names report leftovers. No cleanup acceptance, G, full regression, WB08 or WB09 pass is inferred. Residuals are neither removed nor hidden.

## Evidence

- `ui-red.log`: 16 tests, 7 pass, 9 expected failures against the original implementation (six real unresolved Promise boundaries, late readiness, phase deadline, expired queued click). `ui-green.log`: 16/16.
- `screenshot-red.log`: two expected failures for missing bounded screenshot consumer; `screenshot-green.log`: 16/16 including existing main tests.
- `postquit-red.log`: 27 tests, 16 pass, 11 expected failures for missing, corrupted, wrongly bound, stale or unreadable post-quit evidence and absent sealing. `postquit-green.log`: 27/27.
- `private-suite-first-missing-fixture.log`: 141/142, one isolation-fixture ENOENT for the existing material manifest. Original failure retained. A byte-for-byte copy of the existing manifest was then supplied in the isolated fixture; `private-suite-green.log`: 142/142, exit 0.
- `static-checks.json`: all five changed mjs files pass syntax checks; main/run inert import passes. `apply-check.log` and `apply-whitespace-check.log`: standard patch check and whitespace-error patch check both exit 0 against the unchanged W2 base.
- Initial restricted toolchain invocation hit EPERM; the pinned private Node was then used through authorized escalation. Initial patch generation lost mixed CR line endings; `patch-first-windows-paths.patch` retains the path-format attempt. The final patch preserves original mixed line endings and requires no ignore-whitespace option.

Patch SHA256: `3a6ddab6f49b2723825e8a090e486500c22c0fbbbc7f0598e5174a8beb772d4b`.

The repository-wide pnpm test command starts Native builds and was not run under the explicit task restriction. No Electron, Native, models, ACL watcher, real batch or G was started. Product code, product 840000 ms timeout, observation 1200000 ms deadline, config and prior receipts were not modified. Fresh independent review and Root's applied-file verification remain required.
