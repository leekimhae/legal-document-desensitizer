# C02 private binding preparation

Historical preparation record. C02 was subsequently copied by Root and applied
under explicit notice; see application-summary.md for the completed static-only
integration. No runnable configuration, real UI marker or launch was created.

The user's latest choice reserves the new execution budget for one original-
specification formal G03 only. UI launch budget is zero. C02 application and
integration remain static only: no config.actual may be published, no actual
UI marker may be created, and no UI may be started. This preparation has not copied
or written W2/C02, modified C01, created a real marker, or invoked Native,
watchers, product, model, original G or a UI batch. Application is gated on
Root's explicit notice that the independent C02 copy is complete.

## Interface decisions

- Logical scope stays WB08-BATCH-OBS-01 because unchanged launcher completion
  and evaluator bind that schema. C02's static isolation names do not grant a
  UI execution budget; the old marker is not cleared or reused. Root separately
  owns the formal G03 authorization and original tools/profile.
- C02 controller location is batch-observation-01/control-02; run/materials
  siblings are observation-run-02 and batch-inputs-02. The new external marker
  would be W2/.task-work/WB08-BATCH-OBS-02/batch-attempt.json. This reserved path
  is not created or treated as an authorized UI attempt.
- Original runtime/build receipt paths remain under WB08-BATCH-OBS-01. Their
  sourceRoot/targetRoot are already the literal E:/... form. The former single
  task constant is split into receiptTask and attemptTask to preserve them.
- SOURCE is the exact forward-slash sourceRoot string used by both original
  receipts and unchanged evaluator. C02 rejects an equivalent backslash root
  before admission; validateReceipts also uses those literal source comparisons.
  Native/ACL/tool paths retain existing Windows path-equivalence checks.
- Required controls become ten, adding dialog-interface.mjs. The same required
  list is checked in config shape and final scene admission; an old C01 helper
  path cannot substitute for the independently copied C02 tool.
- Config's known-key schema remains unchanged; no new authorization field or
  executable C02 UI configuration is created or published.
  Source commit7b, scope, material membership/hash, runtime counts/locks, Native,
  model, profile, product/driver timeout and original G/evaluator remain unchanged.

## Candidate and tests

The current main-root prepare-scene.mjs is a candidate, not an applied tool.
Its before snapshot is the exact C01 source SHA256
510c892eb10405dfdb865533dbfa7475a618f1525d3d71a80b7ae4ea16597c07.
Original test behaviors are retained for invalid profiles/paths, incomplete
runtime/build receipts, all five runtime roots, raw hash drift, exclusive
marker claim, the four fixed materials and old-input-folder refusal. Pure
fixtures write only below this main-root preparation directory.

01-prepare-red.log: 8 tests, 3 passed / 5 expected failures against original C01.
02-prepare-green.log: 8/8 passed, no skips/cancellations. Syntax check exit0.
prepare-scene.patch is an unapplied review diff; no-index exit1 means differences.

Candidate SHA256:
3ed1cf90b4d84cbd5f511bef85b35943ef5ecd36555b29d66fad602e6e74ca0f.
The test label was corrected after the user's budget choice; the prior green
log's label describing an authorized fresh scene is historical. Test behavior
is unchanged; current test labels describe static-only binding validation.

At preparation handoff, C01 prepare-scene and evaluator hashes remained original;
evaluator c60f212855ebec7db7ec1c7b8a388d1d8834b52e090b4a5f698efa8ea47576b0.
No Git staging, commit or push was performed by this subtask.
