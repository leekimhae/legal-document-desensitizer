# Completed regression failure details

Run-start source commit: f5e6498a2c079ab46a7e9dd421ffe7ad0d48ef39

Command exit codes: full-test=1, demo-test=0

This file preserves factual final failure blocks. It does not classify causes, rerun tests, or promote functional, clean-machine, distribution or freeze gates.

Documentation and fixed evidence were committed during the run. The saved source context reports product/test/tool input stability; it does not pin the entire tree to the run-start commit.

Source context: full-run-input-stability.json; raw SHA-256: 972c52052bf40e6a81d259e18bf36bd4f8a0b98bc1f5d34be818360ce2a8a6e5.
Saved source-context note: Documentation and archived evidence were committed during the run; no product/test/tool inputs changed.

## full-test

Exit code: 1; signal: none; elapsed: 9654664 ms.
Command cwd from its start receipt: C:\\Users\\29628\\.codex\\worktrees\\wb08-ui-integration\\2026案件脱敏软件.
Stdout SHA-256: 5044810e4e06e889a3dea8ffb63eb2725288d1f7e3b5c661680413fa44f88863; stderr SHA-256: f75952665b6107ca616321e43712b317e016d1b70b820cd57f30d6ab7cf402a5.

Complete reported summary groups: 1. Extracted final failure blocks: 64.

### 1. the hashes are still the hashes of the files on disk

Source stdout lines: 2710–2730.

```text
test at tests\product\agent-access-acceptance-contract.test.mjs:260:1
✖ the hashes are still the hashes of the files on disk (4.5775ms)
  AssertionError [ERR_ASSERTION]: the acceptance must be re-run after these changed
  + actual - expected
  
  + [
  +   'python-core/desensitizer_core/publish/agent_access.py'
  + ]
  - []
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/agent-access-acceptance-contract.test.mjs:272:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [ 'python-core/desensitizer_core/publish/agent_access.py' ],
    expected: [],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 2. T02.4 policy evidence binds real CLI decisions, Main reads, cleanup and generated artifacts

Source stdout lines: 2731–2749.

```text
test at tests\product\agent-policy-acceptance-contract.test.mjs:6:1
✖ T02.4 policy evidence binds real CLI decisions, Main reads, cleanup and generated artifacts (4.9368ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/paths/path-grant-service.ts: stale policy evidence
  + actual - expected
  
  + '7fc152e0fd08a7cdc9fa87e273ea4f6887a7bdc74b9b42099ed38e4fef0ff247'
  - '381d67b9f1b098f7e4d94aad8d955415e19d87b54fc6aa77456e8d2f02ddebc8'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/agent-policy-acceptance-contract.test.mjs:13:75)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '7fc152e0fd08a7cdc9fa87e273ea4f6887a7bdc74b9b42099ed38e4fef0ff247',
    expected: '381d67b9f1b098f7e4d94aad8d955415e19d87b54fc6aa77456e8d2f02ddebc8',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 3. the evidence is bound to the current engine, mirror, pins and fixture

Source stdout lines: 2750–2768.

```text
test at tests\product\batch-acceptance-contract.test.mjs:192:1
✖ the evidence is bound to the current engine, mirror, pins and fixture (2.1162ms)
  AssertionError [ERR_ASSERTION]: stale evidence for python-core/desensitizer_core/sensitive/decisions.py
  + actual - expected
  
  + '6777cbf067f39826580309be6cd020c53f9072a236caed4977994bde896d1911'
  - 'eedc04033841335c1ce37e636c50a30a065e090af1231373a163e11b16900535'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/batch-acceptance-contract.test.mjs:198:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '6777cbf067f39826580309be6cd020c53f9072a236caed4977994bde896d1911',
    expected: 'eedc04033841335c1ce37e636c50a30a065e090af1231373a163e11b16900535',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 4. the evidence is bound to the current engine, mirror, pins and fixture

Source stdout lines: 2769–2787.

```text
test at tests\product\decision-acceptance-contract.test.mjs:159:1
✖ the evidence is bound to the current engine, mirror, pins and fixture (2.3468ms)
  AssertionError [ERR_ASSERTION]: stale evidence for python-core/desensitizer_core/sensitive/decisions.py
  + actual - expected
  
  + '6777cbf067f39826580309be6cd020c53f9072a236caed4977994bde896d1911'
  - 'eedc04033841335c1ce37e636c50a30a065e090af1231373a163e11b16900535'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/decision-acceptance-contract.test.mjs:165:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '6777cbf067f39826580309be6cd020c53f9072a236caed4977994bde896d1911',
    expected: 'eedc04033841335c1ce37e636c50a30a065e090af1231373a163e11b16900535',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 5. deleting the whole audit directory cannot turn a witnessed v2 case into an empty one

Source stdout lines: 2788–2807.

```text
test at tests\product\decision-journal-store.test.mjs:275:1
✖ deleting the whole audit directory cannot turn a witnessed v2 case into an empty one (614.2447ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'PATH_IO'
  - 'INVALID_RESPONSE'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/decision-journal-store.test.mjs:280:10)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'PATH_IO',
    expected: 'INVALID_RESPONSE',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 6. real routing evidence proves text, scan, forced modes, one fallback and bound source hashes

Source stdout lines: 2808–2826.

```text
test at tests\product\document-routing-acceptance.test.mjs:18:1
✖ real routing evidence proves text, scan, forced modes, one fallback and bound source hashes (5.3368ms)
  AssertionError [ERR_ASSERTION]: desktop/shared/workspace-contract.ts
  + actual - expected
  
  + '8e84c3def5d0c0239a89803a5ee420b15a4f2b25e8d1dfb73a6d6d867c9beccc'
  - '20270ee9d116bc39f5ccde1bdacb3ca60304206c211c276a9125e776ab8a3d3e'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/document-routing-acceptance.test.mjs:28:75)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '8e84c3def5d0c0239a89803a5ee420b15a4f2b25e8d1dfb73a6d6d867c9beccc',
    expected: '20270ee9d116bc39f5ccde1bdacb3ca60304206c211c276a9125e776ab8a3d3e',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 7. window evidence and screenshot bind the current renderer and main sources

Source stdout lines: 2827–2845.

```text
test at tests\product\document-routing-acceptance.test.mjs:93:1
✖ window evidence and screenshot bind the current renderer and main sources (1.2873ms)
  AssertionError [ERR_ASSERTION]: desktop/renderer/src/RecognitionPanel.tsx
  + actual - expected
  
  + '89f5dc7d6e9d88bf32429b4a07defb43c7cdc7c42b9fd01f984431bb71f685e0'
  - '33e833c0055bc2db8cbe49575ad6372494309b7f2e9366ff541cd1c35fad7fb2'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/document-routing-acceptance.test.mjs:98:73)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '89f5dc7d6e9d88bf32429b4a07defb43c7cdc7c42b9fd01f984431bb71f685e0',
    expected: '33e833c0055bc2db8cbe49575ad6372494309b7f2e9366ff541cd1c35fad7fb2',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 8. the window evidence is the aggregate of its own checks and is source-bound

Source stdout lines: 2846–2864.

```text
test at tests\product\findings-list-window.test.mjs:98:1
✖ the window evidence is the aggregate of its own checks and is source-bound (5.7794ms)
  AssertionError [ERR_ASSERTION]: desktop/renderer/src/styles.css
  + actual - expected
  
  + '076d7a46c9294c4c6c5d00564bed7f30a82d51f8d01f4aba2982a0e9630e72e5'
  - 'dade5eba2acb1a77f9ec889448fb44dff9cd535762478137334de58a92c0dfeb'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/findings-list-window.test.mjs:108:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '076d7a46c9294c4c6c5d00564bed7f30a82d51f8d01f4aba2982a0e9630e72e5',
    expected: 'dade5eba2acb1a77f9ec889448fb44dff9cd535762478137334de58a92c0dfeb',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 9. every member file of a category has exactly one reading, and no reading is a stranger

Source stdout lines: 2865–2901.

```text
test at tests\product\full-regression-acceptance-contract.test.mjs:86:1
✖ every member file of a category has exactly one reading, and no reading is a stranger (1.2651ms)
  AssertionError [ERR_ASSERTION]: 单元: member files with no reading at all
  + actual - expected
  
  + [
  +   'tests/product/case-parsed-source.test.mjs',
  +   'tests/product/import-capacity.test.mjs',
  +   'tests/product/parsing-batch.test.mjs',
  +   'tests/product/parsing-batch-monitor.test.mjs',
  +   'python-core/tests/test_import_capacity.py',
  +   'tests/product/unicode-text.test.mjs',
  +   'python-core/tests/test_nonbmp_region_workflow.py',
  +   'tests/product/preview-tampering.test.mjs',
  +   'python-core/tests/test_agent_material_display.py',
  +   'tests/product/release-supplementary.test.mjs',
  +   'tests/product/agent-material-display.test.mjs',
  +   'tests/product/authorized-material-consumers.test.mjs',
  +   'tests/product/wb08-authorized-read-ui.test.mjs'
  + ]
  - []
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/full-regression-acceptance-contract.test.mjs:95:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [ 'tests/product/case-parsed-source.test.mjs', 'tests/product/import-capacity.test.mjs', 'tests/product/parsing-batch.test.mjs', 'tests/product/parsing-batch-monitor.test.mjs', 'python-core/tests/test_import_capacity.py', 'tests/product/unicode-text.test.mjs', 'python-core/tests/test_nonbmp_region_workflow.py', 'tests/product/preview-tampering.test.mjs', 'python-core/tests/test_agent_material_display.py', 'tests/product/release-supplementary.test.mjs', 'tests/product/agent-material-display.test.mjs', 'tests/product/authorized-material-consumers.test.mjs', 'tests/product/wb08-authorized-read-ui.test.mjs' ],
    expected: [],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 10. the artefact is still true of the test files that exist now

Source stdout lines: 2902–2922.

```text
test at tests\product\full-regression-acceptance-contract.test.mjs:127:1
✖ the artefact is still true of the test files that exist now (8.4084ms)
  AssertionError [ERR_ASSERTION]: the recorded file count no longer matches the tree: re-run the regression
  
  409 !== 451
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/full-regression-acceptance-contract.test.mjs:129:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 409,
    expected: 451,
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 11. the artefact is bound to the partition, the runner and the task book that produced it

Source stdout lines: 2923–2945.

```text
test at tests\product\full-regression-acceptance-contract.test.mjs:282:1
✖ the artefact is bound to the partition, the runner and the task book that produced it (1.1917ms)
  AssertionError [ERR_ASSERTION]: tools/regression/categories.mjs: changed since the regression ran — re-run it rather than editing the digest
  + actual - expected
  
  + '0cf29b855707c4e8bcc368f8ea3fe532743ecf34a0494f4390741eec4b388113'
  - 'f6d9d24dcbe4f3f4e292230c7bb7a7ac17a9f6683a99b3374b77c9b970fc5f00'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/full-regression-acceptance-contract.test.mjs:286:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '0cf29b855707c4e8bcc368f8ea3fe532743ecf34a0494f4390741eec4b388113',
    expected: 'f6d9d24dcbe4f3f4e292230c7bb7a7ac17a9f6683a99b3374b77c9b970fc5f00',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 12. T02.2 real Electron import evidence binds the implementation and three screenshots

Source stdout lines: 2946–2964.

```text
test at tests\product\import-acceptance-contract.test.mjs:6:1
✖ T02.2 real Electron import evidence binds the implementation and three screenshots (7.9662ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/import/collect-sources.ts: stale acceptance
  + actual - expected
  
  + '95c7debe245db201063a54991296abc502dc0b2650b416e078f142f7cb1d90c6'
  - '7a0379599e3be2a5ddac5240f8e1722a8e7807ad2c9e0bdb27d323ec4d88d429'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/import-acceptance-contract.test.mjs:21:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '95c7debe245db201063a54991296abc502dc0b2650b416e078f142f7cb1d90c6',
    expected: '7a0379599e3be2a5ddac5240f8e1722a8e7807ad2c9e0bdb27d323ec4d88d429',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 13. IPC acceptance is bound to current sources and real production bridge behavior

Source stdout lines: 2965–2983.

```text
test at tests\product\ipc-acceptance-contract.test.mjs:18:1
✖ IPC acceptance is bound to current sources and real production bridge behavior (6.1521ms)
  AssertionError [ERR_ASSERTION]: desktop/shared/sidecar-contract.ts evidence is stale
  + actual - expected
  
  + '21b2f0f28897ac860dd8f216ebea42be4d3e7592a77cf78c106a46710f5b6fdb'
  - '3a7ee51acf049514df54ad7888febb6e5e78d1450d963c99a9d1f7885fe9cc42'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/ipc-acceptance-contract.test.mjs:33:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '21b2f0f28897ac860dd8f216ebea42be4d3e7592a77cf78c106a46710f5b6fdb',
    expected: '3a7ee51acf049514df54ad7888febb6e5e78d1450d963c99a9d1f7885fe9cc42',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 14. WB05 current v2 journey independently requires complete delivered-source binding and real IPC/UI

Source stdout lines: 2984–3189.

```text
test at tests\product\journey-acceptance-contract.test.mjs:106:1
✖ WB05 current v2 journey independently requires complete delivered-source binding and real IPC/UI (39.9282ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/journey-acceptance-contract.test.mjs:106:115)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 15. the evidence is bound to the current engine, contracts, pins and fixture

Source stdout lines: 3190–3208.

```text
test at tests\product\manual-acceptance-contract.test.mjs:209:1
✖ the evidence is bound to the current engine, contracts, pins and fixture (2.2745ms)
  AssertionError [ERR_ASSERTION]: stale evidence for python-core/desensitizer_core/sensitive/manual.py
  + actual - expected
  
  + '8d892e709e7b2bb27a2f05f5c5c3a6860575983ca3741c07b779aeff3f462728'
  - '235dc86fa3f4d7885b0df4c6e7eae26e389bde0c54832a95c61f0c222e80241a'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/manual-acceptance-contract.test.mjs:215:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '8d892e709e7b2bb27a2f05f5c5c3a6860575983ca3741c07b779aeff3f462728',
    expected: '235dc86fa3f4d7885b0df4c6e7eae26e389bde0c54832a95c61f0c222e80241a',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 16. T03.1 real embedded Python conversion and offline integrity regression

Source stdout lines: 3209–3245.

```text
test at tests\product\markitdown-adapter.test.mjs:12:1
✖ T03.1 real embedded Python conversion and offline integrity regression (28103.8573ms)
  AssertionError [ERR_ASSERTION]: test_markitdown_bundle.py: 
  
  F
  ======================================================================
  FAIL: test_offline_bundle_matches_every_declared_member (__main__.BundleTests.test_offline_bundle_matches_every_declared_member)
  ----------------------------------------------------------------------
  Traceback (most recent call last):
    File "C:\Users\29628\.codex\worktrees\wb08-ui-integration\2026案件脱敏软件\python-core\tests\test_markitdown_bundle.py", line 23, in test_offline_bundle_matches_every_declared_member
      self.assertEqual(hashlib.sha256((REPO / entry["path"]).read_bytes()).hexdigest(), entry["sha256"])
  AssertionError: '1c0485b250fd7737a66d30c107b66b6778fd670e9b970bb1500bb7fc01a5038e' != 'ad4a4339a588d3036a906ae3181675e5af77b8fe9c3025425c8304c3ac955ea0'
  - 1c0485b250fd7737a66d30c107b66b6778fd670e9b970bb1500bb7fc01a5038e
  + ad4a4339a588d3036a906ae3181675e5af77b8fe9c3025425c8304c3ac955ea0
  
  
  ----------------------------------------------------------------------
  Ran 1 test in 0.316s
  
  FAILED (failures=1)
  
  
  1 !== 0
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/markitdown-adapter.test.mjs:17:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.start (node:internal/test_runner/test:1242:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 1,
    expected: 0,
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 17. T04.2 real confined model initialization, cancellation and cleanup evidence is current

Source stdout lines: 3246–3268.

```text
test at tests\product\mineru-adapter.test.mjs:15:1
✖ T04.2 real confined model initialization, cancellation and cleanup evidence is current (11.4653ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/sidecar/supervisor.ts
  + actual - expected
  
  + '91d4f71e948dddb78facbaa3a62376b9f81ecc0a657bfdfb78df1b6cc8b33593'
  - '8f45d2093f3641e8a4d29d349462920019602b586ec3bb9621074371bf78cccd'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/mineru-adapter.test.mjs:30:77)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '91d4f71e948dddb78facbaa3a62376b9f81ecc0a657bfdfb78df1b6cc8b33593',
    expected: '8f45d2093f3641e8a4d29d349462920019602b586ec3bb9621074371bf78cccd',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 18. MinerU native fixture proves process-tree, network and filesystem boundaries

Source stdout lines: 3269–3291.

```text
test at tests\product\mineru-adapter.test.mjs:32:1
✖ MinerU native fixture proves process-tree, network and filesystem boundaries (2.615ms)
  AssertionError [ERR_ASSERTION]: desktop/native/SidecarHost.cs
  + actual - expected
  
  + 'a45b2cd9c2f18fc1cce1917a994a25d21d477a5f499d7ecbf108573d177836b1'
  - '68e79f2ce2b928a4f1df895c9605a4448896d781a138ed2c89666f4bdb15c140'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/mineru-adapter.test.mjs:43:77)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'a45b2cd9c2f18fc1cce1917a994a25d21d477a5f499d7ecbf108573d177836b1',
    expected: '68e79f2ce2b928a4f1df895c9605a4448896d781a138ed2c89666f4bdb15c140',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 19. T04.1 actual offline deployment and CPU model loading evidence bind current sources

Source stdout lines: 3292–3314.

```text
test at tests\product\mineru-management.test.mjs:53:1
✖ T04.1 actual offline deployment and CPU model loading evidence bind current sources (6.232ms)
  AssertionError [ERR_ASSERTION]: tools/mineru/integrity.py
  + actual - expected
  
  + '4ca4dbfe5f441acbc8a08267c6390a08c561f4d2c2db534c7029c19b0aeb0f56'
  - '2837a384312b7795c1b38a8b1df20399fb913af5638f70bd7f506c2c6a194c95'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/mineru-management.test.mjs:63:73)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '4ca4dbfe5f441acbc8a08267c6390a08c561f4d2c2db534c7029c19b0aeb0f56',
    expected: '2837a384312b7795c1b38a8b1df20399fb913af5638f70bd7f506c2c6a194c95',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 20. real synthetic OCR evidence binds current source, page artifacts and clean terminal outcomes

Source stdout lines: 3315–3333.

```text
test at tests\product\mineru-ocr-evidence.test.mjs:14:1
✖ real synthetic OCR evidence binds current source, page artifacts and clean terminal outcomes (6.4701ms)
  AssertionError [ERR_ASSERTION]: desktop/shared/sidecar-contract.ts
  + actual - expected
  
  + '3a7ee51acf049514df54ad7888febb6e5e78d1450d963c99a9d1f7885fe9cc42'
  - '21b2f0f28897ac860dd8f216ebea42be4d3e7592a77cf78c106a46710f5b6fdb'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/mineru-ocr-evidence.test.mjs:21:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '3a7ee51acf049514df54ad7888febb6e5e78d1450d963c99a9d1f7885fe9cc42',
    expected: '21b2f0f28897ac860dd8f216ebea42be4d3e7592a77cf78c106a46710f5b6fdb',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 21. real pinned-model quality evidence binds current source and both public and stored reports

Source stdout lines: 3334–3352.

```text
test at tests\product\ocr-quality-acceptance-contract.test.mjs:15:1
✖ real pinned-model quality evidence binds current source and both public and stored reports (8.7857ms)
  AssertionError [ERR_ASSERTION]: desktop/native/SidecarHost.cs
  + actual - expected
  
  + 'a45b2cd9c2f18fc1cce1917a994a25d21d477a5f499d7ecbf108573d177836b1'
  - 'e92da752f807fa59b7f56f5dd16f47edd67b59e63b2f9ec49897c982f4034eb3'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/ocr-quality-acceptance-contract.test.mjs:24:73)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'a45b2cd9c2f18fc1cce1917a994a25d21d477a5f499d7ecbf108573d177836b1',
    expected: 'e92da752f807fa59b7f56f5dd16f47edd67b59e63b2f9ec49897c982f4034eb3',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 22. T03.3 real confined service evidence binds the current source and complete corpus

Source stdout lines: 3353–3371.

```text
test at tests\product\office-acceptance-contract.test.mjs:9:1
✖ T03.3 real confined service evidence binds the current source and complete corpus (6.2411ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/sidecar/service.ts
  + actual - expected
  
  + '7578d8311df9b0c8de619a3187a7010623bf6a46752bba1d7b75e3ca81b135cb'
  - '3617b8593afda92d99b9a6128d597e4af5c9f8c6f639d39cef6e68807e095136'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/office-acceptance-contract.test.mjs:18:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '7578d8311df9b0c8de619a3187a7010623bf6a46752bba1d7b75e3ca81b135cb',
    expected: '3617b8593afda92d99b9a6128d597e4af5c9f8c6f639d39cef6e68807e095136',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 23. WB05 current v2 IPC package independently binds the complete current payload, raw evidence and real controls

Source stdout lines: 3372–3577.

```text
test at tests\product\packaged-release-ipc-acceptance-contract.test.mjs:13:1
✖ WB05 current v2 IPC package independently binds the complete current payload, raw evidence and real controls (41.08ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/packaged-release-ipc-acceptance-contract.test.mjs:13:127)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 24. historical v1 actual-control UI journey retains frozen phases and screenshots without claiming current delivery

Source stdout lines: 3578–3600.

```text
test at tests\product\packaged-release-ui-acceptance-contract.test.mjs:26:1
✖ historical v1 actual-control UI journey retains frozen phases and screenshots without claiming current delivery (621.2554ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'C:\\Users\\29628\\Desktop\\2026案件脱敏软件\\artifacts\\WB-04\\packaged-release-ui-publish-81f13237-8e78-4a28-9f9a-44ec41b575e7.png'
  - 'C:\\Users\\29628\\.codex\\worktrees\\wb08-ui-integration\\2026案件脱敏软件\\artifacts\\WB-04\\packaged-release-ui-publish-81f13237-8e78-4a28-9f9a-44ec41b575e7.png'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/packaged-release-ui-acceptance-contract.test.mjs:37:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'C:\\Users\\29628\\Desktop\\2026案件脱敏软件\\artifacts\\WB-04\\packaged-release-ui-publish-81f13237-8e78-4a28-9f9a-44ec41b575e7.png',
    expected: 'C:\\Users\\29628\\.codex\\worktrees\\wb08-ui-integration\\2026案件脱敏软件\\artifacts\\WB-04\\packaged-release-ui-publish-81f13237-8e78-4a28-9f9a-44ec41b575e7.png',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 25. WB05 current v2 UI package independently requires every publication, signing and controlled reading button

Source stdout lines: 3601–3806.

```text
test at tests\product\packaged-release-ui-acceptance-contract.test.mjs:42:1
✖ WB05 current v2 UI package independently requires every publication, signing and controlled reading button (37.9156ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/packaged-release-ui-acceptance-contract.test.mjs:42:125)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 26. T02.3 real AppContainer evidence binds minimum access, expiry, cleanup and production sources

Source stdout lines: 3807–3825.

```text
test at tests\product\path-grants-acceptance-contract.test.mjs:6:1
✖ T02.3 real AppContainer evidence binds minimum access, expiry, cleanup and production sources (7.5456ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/paths/path-grant-service.ts: stale acceptance
  + actual - expected
  
  + '7fc152e0fd08a7cdc9fa87e273ea4f6887a7bdc74b9b42099ed38e4fef0ff247'
  - '381d67b9f1b098f7e4d94aad8d955415e19d87b54fc6aa77456e8d2f02ddebc8'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/path-grants-acceptance-contract.test.mjs:30:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '7fc152e0fd08a7cdc9fa87e273ea4f6887a7bdc74b9b42099ed38e4fef0ff247',
    expected: '381d67b9f1b098f7e4d94aad8d955415e19d87b54fc6aa77456e8d2f02ddebc8',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 27. T03.4 real routing evidence binds current source and PDF corpus

Source stdout lines: 3826–3844.

```text
test at tests\product\pdf-routing.test.mjs:92:1
✖ T03.4 real routing evidence binds current source and PDF corpus (12.7521ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/sidecar/host-transport.ts
  + actual - expected
  
  + '86cd29f16d6377f05bed4f6ac01008ac11055acf40500973738907a20778124b'
  - '5ca92019c37de7dd3253961b066156a30dddf420332f70a8d9ecf98d9b50b4c4'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/pdf-routing.test.mjs:103:17)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '86cd29f16d6377f05bed4f6ac01008ac11055acf40500973738907a20778124b',
    expected: '5ca92019c37de7dd3253961b066156a30dddf420332f70a8d9ecf98d9b50b4c4',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 28. the launcher shipped in the archive imports exactly the modules the board declares

Source stdout lines: 3845–3912.

```text
test at tests\product\portable-package-contract.test.mjs:144:1
✖ the launcher shipped in the archive imports exactly the modules the board declares (3.9621ms)
  AssertionError [ERR_ASSERTION]: the launcher inside the archive is not the launcher in the repository
  + actual - expected
  ... Skipped lines
  
    "// The portable package's launcher, and the only thing in this board that runs\n" +
      '// *inside* the archive.\n' +
      '//\n' +
      '// It is written against one assumption, and that assumption is checked rather\n' +
      '// than trusted: **this file ships at `<package>/tools/portable-start.mjs`, so the\n' +
  ...
      "import { createHash } from 'node:crypto';\n" +
  +   "import { existsSync, readFileSync, statSync } from 'node:fs';\n" +
  -   "import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';\n" +
      "import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';\n" +
      "import { fileURLToPath } from 'node:url';\n" +
      '\n' +
      'const HERE = dirname(fileURLToPath(import.meta.url));\n' +
      'const ROOT = dirname(HERE);\n' +
  ...
      '\n' +
  +   "const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');\n" +
  -   'function sha256(path) {\n' +
  -   "  const descriptor = openSync(path, 'r');\n" +
  -   '  try {\n' +
  -   "    const hash = createHash('sha256');\n" +
  -   '    const buffer = Buffer.allocUnsafe(64 * 1024);\n' +
  -   '    for (;;) {\n' +
  -   '      const count = readSync(descriptor, buffer, 0, buffer.length, null);\n' +
  -   '      if (count === 0) break;\n' +
  -   '      hash.update(buffer.subarray(0, count));\n' +
  -   '    }\n' +
  -   "    return hash.digest('hex');\n" +
  -   '  } finally {\n' +
  -   '    closeSync(descriptor);\n' +
  -   '  }\n' +
  -   '}\n' +
      '\n' +
      "const relativeOrNull = (path) => (insideRoot(path) ? relative(ROOT, path).split(sep).join('/') : null);\n" +
      '\n' +
      'function readManifest() {\n' +
      "  return JSON.parse(readFileSync(MANIFEST, 'utf8'));\n" +
  ...
      "  if (electron.status !== 0) problems.push('the packaged electron runtime did not answer --version');\n" +
  +   "  if (python.status !== 0) problems.push('the packaged python runtime did not answer -V');\n" +
  +   '  if (!electron.version.endsWith(manifest.runtime.electron)) {\n' +
  +   '    problems.push(`the packaged electron answers ${electron.version}, not ${manifest.runtime.electron}`);\n' +
  +   '  }\n' +
  +   '  if (!python.version.endsWith(manifest.runtime.python)) {\n' +
  +   '    problems.push(`the packaged python answers ${python.version}, not ${manifest.runtime.python}`);\n'... 3011 more characters
  -   "  if (python.status !== 0) problems.push('the packaged python runtim"... 3366 more characters
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/portable-package-contract.test.mjs:157:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '// The portable package\'s launcher, and the only thing in this board that runs\n// *inside* the archive.\n//\n// It is written against one assumption, and that assumption is checked rather\n// than trusted: **this file ships at `<package>/tools/portable-start.mjs`, so the\n// package root is its parent directory**.  Nothing is read from the working\n// directory, nothing is looked up on `PATH`, and nothing is taken from the\n// machine\'s own Node or Python.  The launcher is itself executed by the runtime\n// that travelled with the package (`ELECTRON_RUN_AS_NODE=1` on the packaged\n// `electron.exe`), which is what makes "解压即可启动" a property of the first\n// thing the user touches: if the carried runtime is missing or wrong, the\n// launcher never gets to print anything.\n//\n// Two modes:\n//   (no arguments)   check that the launcher can see a payload, then start the\n//                    application with the packaged runtime.\n//   --self-check     verify every entry against `便携清单.json`, re-derive the\n//                    package totals, report the resolved runtime identities, run\n//                    one real engine job under the packaged interpreter, and\n//                    print a single machine-readable line.  This is the mode the\n//                    acceptance measures.\n//\n// One trap this file exists to close: an Electron started with\n// `ELECTRON_RUN_AS_NODE=1` in its environment refuses to create a window, because\n// it believes it *is* Node.  The launcher inherits that variable by design, so it\n// removes it again for the window it starts - otherwise "解压即可启动" fails with a\n// module-export error that looks like a broken build.\n//\n// A second trap, and the reason for the `process.noAsar` line below: Electron\n// patches `fs` so that any path containing `.asar` is treated as a path *inside*\n// an asar archive.  The payload contains `runtime/electron/resources/default_app.asar`,\n// which is a real file the manifest has to be able to hash, and hashing it under\n// the patched `fs` throws `ENOENT, not found in .../default_app.asar` because the\n// file part is empty.  This launcher only ever reads ordinary files, so the\n// interception is switched off for the whole process before anything is read.\nprocess.noAsar = true;\n\n//\n// Nothing printed by `--self-check` contains an absolute path: the evidence it\n// produces is supposed to be quotable outside this machine.\n\nimport { spawn, spawnSync } from \'node:child_process\';\nimport { createHash } from \'node:crypto\';\nimport { existsSync, readFileSync, statSync } from \'node:fs\';\nimport { basename, dirname, isAbsolute, join, relative, sep } from \'node:path\';\nimport { fileURLToPath } from \'node:url\';\n\nconst HERE = dirname(fileURLToPath(import.meta.url));\nconst ROOT = dirname(HERE);\n\nconst MANIFEST = join(ROOT, \'便携清单.json\');\nconst APP_MANIFEST = join(ROOT, \'package.json\');\nconst ELECTRON = join(ROOT, \'runtime\', \'electron\', \'electron.exe\');\nconst PYTHON = join(ROOT, \'.runtime\', \'python\', \'python.exe\');\nconst ENGINE_CORE = join(ROOT, \'python-core\');\n\nconst MARKER = \'T09.3-SELF-CHECK \';\n\n/**\n * One real job for the packaged engine: the sensitive-information scanner, on a\n * document built in memory from an IANA-reserved example domain.\n *\n * It is a job and not an import test - a broken rule module, a missing catalogue\n * or a stale variant table fails it - and it reports counts and category ids\n * only, because a preflight has no business printing the text it scanned.  The\n * expected category is asserted rather than just counted: "one finding" would\n * also be satisfied by one finding of the *wrong* kind.\n */\nconst ENGINE_JOB = [\n  \'import json, sys, time\',\n  \'core = sys.argv[1]\',\n  \'sys.path.insert(0, core)\',\n  \'from desensitizer_core.sensitive import categories, scan\',\n  \'text = "\\u8054\\u7cfb\\u90ae\\u7bb1\\u4e3a " + "ops" + chr(64) + "example" + chr(46) + "com" + "\\uff0c\\u8bf7\\u52ff\\u8f6c\\u53d1\\u3002"\',\n  \'policy = {"policyVersion": categories.POLICY_VERSION, "enabled": ["email"]}\',\n  \'started = time.perf_counter()\',\n  \'receipt = scan(text, policy)\',\n  \'elapsed = (time.perf_counter() - started) * 1000.0\',\n  \'print(json.dumps({\',\n  \'    "policyVersion": receipt["policyVersion"],\',\n  \'    "ruleSetVersion": receipt["ruleSetVersion"],\',\n  \'    "catalogSize": len(categories.CATEGORIES),\',\n  \'    "implementedSize": len(categories.IMPLEMENTED_IDS),\',\n  \'    "findingCount": receipt["stats"]["findingCount"],\',\n  \'    "verifiedCount": receipt["stats"]["verifiedCount"],\',\n  \'    "categoriesFound": sorted({finding["categoryId"] for finding in receipt["findings"]}),\',\n  \'    "enabledCount": len(receipt["enabled"]),\',\n  \'    "disabledCount": len(receipt["disabled"]),\',\n  \'    "elapsedMs": round(elapsed, 3),\',\n  \'}))\',\n].join(\'\\n\');\n\nfunction insideRoot(path) {\n  if (!isAbsolute(path)) return false;\n  const prefix = ROOT.endsWith(sep) ? ROOT : ROOT + sep;\n  return path === ROOT || path.startsWith(prefix);\n}\n\nconst sha256 = (path) => createHash(\'sha256\').update(readFileSync(path)).digest(\'hex\');\n\nconst relativeOrNull = (path) => (insideRoot(path) ? relative(ROOT, path).split(sep).join(\'/\') : null);\n\nfunction readManifest() {\n  return JSON.parse(readFileSync(MANIFEST, \'utf8\'));\n}\n\n/**\n * Verify the payload against the manifest, and re-derive the totals the manifest\n * declares.  The second half is what makes the manifest a *reading* rather than a\n * claim: the archive\'s stated file count and byte total are compared with what is\n * actually on disk next to the manifest.\n */\nfunction verifyPayload(manifest) {\n  const missing = [];\n  const mismatched = [];\n  let verified = 0;\n  let bytes = 0;\n  let listsItself = false;\n  for (const entry of manifest.entries) {\n    if (entry.path === manifest.selfDigestExcluded) listsItself = true;\n    const path = join(ROOT, entry.path.split(\'/\').join(sep));\n    if (!existsSync(path)) {\n      missing.push(entry.path);\n      continue;\n    }\n    bytes += statSync(path).size;\n    if (sha256(path) !== entry.sha256) {\n      mismatched.push(entry.path);\n      continue;\n    }\n    verified += 1;\n  }\n  const manifestBytes = statSync(MANIFEST).size;\n  return {\n    verified,\n    bytes,\n    missing,\n    mismatched,\n    listsItself,\n    manifestBytes,\n    countedBytes: bytes + manifestBytes,\n    countedEntries: manifest.entries.length + 1,\n    declaredCountAgrees: manifest.declaredEntries === manifest.entries.length + 1,\n    declaredBytesAgrees: manifest.declaredBytes === bytes + manifestBytes,\n  };\n}\n\nfunction readVersion(program, args, env) {\n  const result = spawnSync(program, args, { encoding: \'utf8\', windowsHide: true, env, timeout: 60000 });\n  const line = `${result.stdout ?? \'\'}${result.stderr ?? \'\'}`.trim().split(\'\\n\').pop() ?? \'\';\n  return { status: result.status, version: line.trim().slice(0, 60) };\n}\n\n/**\n * The tail of a child\'s stderr, with this machine\'s directories taken out.\n *\n * "The packaged engine did not complete its job" is a conclusion, not a\n * diagnosis; the first line of a Python traceback is what turns it into one.  It\n * is scrubbed rather than dropped because the report promises not to carry\n * absolute paths, and a probe that hides its own failure is the trap this board\n * exists to avoid.\n */\nfunction scrub(text) {\n  return String(text ?? \'\')\n    .replace(/[A-Za-z]:[\\\\/][^\\s"\']*/g, \'<path>\')\n    .replace(/\\r?\\n/g, \' | \')\n    .trim()\n    .slice(0, 240);\n}\n\nfunction runEngineJob() {\n  const result = spawnSync(PYTHON, [\'-I\', \'-B\', \'-u\', \'-c\', ENGINE_JOB, ENGINE_CORE], {\n    encoding: \'utf8\',\n    windowsHide: true,\n    cwd: ROOT,\n    env: {\n      SystemRoot: process.env.SystemRoot ?? \'\',\n      SystemDrive: process.env.SystemDrive ?? \'\',\n    },\n    timeout: 120000,\n  });\n  const line = (result.stdout ?? \'\').trim().split(\'\\n\').pop() ?? \'\';\n  let report = null;\n  try {\n    report = JSON.parse(line);\n  } catch {\n    report = null;\n  }\n  return {\n    status: result.status,\n    report,\n    stderrBytes: (result.stderr ?? \'\').length,\n    stderrTail: scrub(result.stderr),\n    stdoutTail: scrub(result.stdout),\n  };\n}\n\nfunction launchCommand() {\n  return { program: ELECTRON, args: [ROOT] };\n}\n\n/** The environment a started window gets: the inherited one, minus the trap. */\nfunction launchEnvironment() {\n  const environment = { ...process.env };\n  delete environment.ELECTRON_RUN_AS_NODE;\n  return environment;\n}\n\nfunction selfCheck() {\n  const problems = [];\n  const manifest = readManifest();\n  const payload = verifyPayload(manifest);\n  if (payload.missing.length) problems.push(`payload missing: ${payload.missing.length}`);\n  if (payload.mismatched.length) problems.push(`payload changed: ${payload.mismatched.length}`);\n  if (payload.listsItself) problems.push(\'the manifest lists itself, so its own digest cannot be trusted\');\n  if (!payload.declaredCountAgrees) {\n    problems.push(`the declared file count ${manifest.declaredEntries} is not the ${payload.countedEntries} on disk`);\n  }\n  if (!payload.declaredBytesAgrees) {\n    problems.push(`the declared byte total ${manifest.declaredBytes} is not the ${payload.countedBytes} on disk`);\n  }\n  if (manifest.archiveRoot && basename(ROOT) !== manifest.archiveRoot) {\n    problems.push(`the package directory ${basename(ROOT)} is not the declared ${manifest.archiveRoot}`);\n  }\n\n  const electron = readVersion(ELECTRON, [\'--version\'], launchEnvironment());\n  const python = readVersion(PYTHON, [\'-I\', \'-B\', \'-V\'], {\n    SystemRoot: process.env.SystemRoot ?? \'\',\n    SystemDrive: process.env.SystemDrive ?? \'\',\n  });\n  if (electron.status !== 0) problems.push(\'the packaged electron runtime did not answer --version\');\n  if (python.status !== 0) problems.push(\'the packaged python runtime did not answer -V\');\n  if (!electron.version.endsWith(manifest.runtime.electron)) {\n    problems.push(`the packaged electron answers ${electron.version}, not ${manifest.runtime.electron}`);\n  }\n  if (!python.version.endsWith(manifest.runtime.python)) {\n    problems.push(`the packaged python answers ${python.version}, not ${manifest.runtime.python}`);\n'... 3011 more characters,
    expected: '// The portable package\'s launcher, and the only thing in this board that runs\n// *inside* the archive.\n//\n// It is written against one assumption, and that assumption is checked rather\n// than trusted: **this file ships at `<package>/tools/portable-start.mjs`, so the\n// package root is its parent directory**.  Nothing is read from the working\n// directory, nothing is looked up on `PATH`, and nothing is taken from the\n// machine\'s own Node or Python.  The launcher is itself executed by the runtime\n// that travelled with the package (`ELECTRON_RUN_AS_NODE=1` on the packaged\n// `electron.exe`), which is what makes "解压即可启动" a property of the first\n// thing the user touches: if the carried runtime is missing or wrong, the\n// launcher never gets to print anything.\n//\n// Two modes:\n//   (no arguments)   check that the launcher can see a payload, then start the\n//                    application with the packaged runtime.\n//   --self-check     verify every entry against `便携清单.json`, re-derive the\n//                    package totals, report the resolved runtime identities, run\n//                    one real engine job under the packaged interpreter, and\n//                    print a single machine-readable line.  This is the mode the\n//                    acceptance measures.\n//\n// One trap this file exists to close: an Electron started with\n// `ELECTRON_RUN_AS_NODE=1` in its environment refuses to create a window, because\n// it believes it *is* Node.  The launcher inherits that variable by design, so it\n// removes it again for the window it starts - otherwise "解压即可启动" fails with a\n// module-export error that looks like a broken build.\n//\n// A second trap, and the reason for the `process.noAsar` line below: Electron\n// patches `fs` so that any path containing `.asar` is treated as a path *inside*\n// an asar archive.  The payload contains `runtime/electron/resources/default_app.asar`,\n// which is a real file the manifest has to be able to hash, and hashing it under\n// the patched `fs` throws `ENOENT, not found in .../default_app.asar` because the\n// file part is empty.  This launcher only ever reads ordinary files, so the\n// interception is switched off for the whole process before anything is read.\nprocess.noAsar = true;\n\n//\n// Nothing printed by `--self-check` contains an absolute path: the evidence it\n// produces is supposed to be quotable outside this machine.\n\nimport { spawn, spawnSync } from \'node:child_process\';\nimport { createHash } from \'node:crypto\';\nimport { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from \'node:fs\';\nimport { basename, dirname, isAbsolute, join, relative, sep } from \'node:path\';\nimport { fileURLToPath } from \'node:url\';\n\nconst HERE = dirname(fileURLToPath(import.meta.url));\nconst ROOT = dirname(HERE);\n\nconst MANIFEST = join(ROOT, \'便携清单.json\');\nconst APP_MANIFEST = join(ROOT, \'package.json\');\nconst ELECTRON = join(ROOT, \'runtime\', \'electron\', \'electron.exe\');\nconst PYTHON = join(ROOT, \'.runtime\', \'python\', \'python.exe\');\nconst ENGINE_CORE = join(ROOT, \'python-core\');\n\nconst MARKER = \'T09.3-SELF-CHECK \';\n\n/**\n * One real job for the packaged engine: the sensitive-information scanner, on a\n * document built in memory from an IANA-reserved example domain.\n *\n * It is a job and not an import test - a broken rule module, a missing catalogue\n * or a stale variant table fails it - and it reports counts and category ids\n * only, because a preflight has no business printing the text it scanned.  The\n * expected category is asserted rather than just counted: "one finding" would\n * also be satisfied by one finding of the *wrong* kind.\n */\nconst ENGINE_JOB = [\n  \'import json, sys, time\',\n  \'core = sys.argv[1]\',\n  \'sys.path.insert(0, core)\',\n  \'from desensitizer_core.sensitive import categories, scan\',\n  \'text = "\\u8054\\u7cfb\\u90ae\\u7bb1\\u4e3a " + "ops" + chr(64) + "example" + chr(46) + "com" + "\\uff0c\\u8bf7\\u52ff\\u8f6c\\u53d1\\u3002"\',\n  \'policy = {"policyVersion": categories.POLICY_VERSION, "enabled": ["email"]}\',\n  \'started = time.perf_counter()\',\n  \'receipt = scan(text, policy)\',\n  \'elapsed = (time.perf_counter() - started) * 1000.0\',\n  \'print(json.dumps({\',\n  \'    "policyVersion": receipt["policyVersion"],\',\n  \'    "ruleSetVersion": receipt["ruleSetVersion"],\',\n  \'    "catalogSize": len(categories.CATEGORIES),\',\n  \'    "implementedSize": len(categories.IMPLEMENTED_IDS),\',\n  \'    "findingCount": receipt["stats"]["findingCount"],\',\n  \'    "verifiedCount": receipt["stats"]["verifiedCount"],\',\n  \'    "categoriesFound": sorted({finding["categoryId"] for finding in receipt["findings"]}),\',\n  \'    "enabledCount": len(receipt["enabled"]),\',\n  \'    "disabledCount": len(receipt["disabled"]),\',\n  \'    "elapsedMs": round(elapsed, 3),\',\n  \'}))\',\n].join(\'\\n\');\n\nfunction insideRoot(path) {\n  if (!isAbsolute(path)) return false;\n  const prefix = ROOT.endsWith(sep) ? ROOT : ROOT + sep;\n  return path === ROOT || path.startsWith(prefix);\n}\n\nfunction sha256(path) {\n  const descriptor = openSync(path, \'r\');\n  try {\n    const hash = createHash(\'sha256\');\n    const buffer = Buffer.allocUnsafe(64 * 1024);\n    for (;;) {\n      const count = readSync(descriptor, buffer, 0, buffer.length, null);\n      if (count === 0) break;\n      hash.update(buffer.subarray(0, count));\n    }\n    return hash.digest(\'hex\');\n  } finally {\n    closeSync(descriptor);\n  }\n}\n\nconst relativeOrNull = (path) => (insideRoot(path) ? relative(ROOT, path).split(sep).join(\'/\') : null);\n\nfunction readManifest() {\n  return JSON.parse(readFileSync(MANIFEST, \'utf8\'));\n}\n\n/**\n * Verify the payload against the manifest, and re-derive the totals the manifest\n * declares.  The second half is what makes the manifest a *reading* rather than a\n * claim: the archive\'s stated file count and byte total are compared with what is\n * actually on disk next to the manifest.\n */\nfunction verifyPayload(manifest) {\n  const missing = [];\n  const mismatched = [];\n  let verified = 0;\n  let bytes = 0;\n  let listsItself = false;\n  for (const entry of manifest.entries) {\n    if (entry.path === manifest.selfDigestExcluded) listsItself = true;\n    const path = join(ROOT, entry.path.split(\'/\').join(sep));\n    if (!existsSync(path)) {\n      missing.push(entry.path);\n      continue;\n    }\n    bytes += statSync(path).size;\n    if (sha256(path) !== entry.sha256) {\n      mismatched.push(entry.path);\n      continue;\n    }\n    verified += 1;\n  }\n  const manifestBytes = statSync(MANIFEST).size;\n  return {\n    verified,\n    bytes,\n    missing,\n    mismatched,\n    listsItself,\n    manifestBytes,\n    countedBytes: bytes + manifestBytes,\n    countedEntries: manifest.entries.length + 1,\n    declaredCountAgrees: manifest.declaredEntries === manifest.entries.length + 1,\n    declaredBytesAgrees: manifest.declaredBytes === bytes + manifestBytes,\n  };\n}\n\nfunction readVersion(program, args, env) {\n  const result = spawnSync(program, args, { encoding: \'utf8\', windowsHide: true, env, timeout: 60000 });\n  const line = `${result.stdout ?? \'\'}${result.stderr ?? \'\'}`.trim().split(\'\\n\').pop() ?? \'\';\n  return { status: result.status, version: line.trim().slice(0, 60) };\n}\n\n/**\n * The tail of a child\'s stderr, with this machine\'s directories taken out.\n *\n * "The packaged engine did not complete its job" is a conclusion, not a\n * diagnosis; the first line of a Python traceback is what turns it into one.  It\n * is scrubbed rather than dropped because the report promises not to carry\n * absolute paths, and a probe that hides its own failure is the trap this board\n * exists to avoid.\n */\nfunction scrub(text) {\n  return String(text ?? \'\')\n    .replace(/[A-Za-z]:[\\\\/][^\\s"\']*/g, \'<path>\')\n    .replace(/\\r?\\n/g, \' | \')\n    .trim()\n    .slice(0, 240);\n}\n\nfunction runEngineJob() {\n  const result = spawnSync(PYTHON, [\'-I\', \'-B\', \'-u\', \'-c\', ENGINE_JOB, ENGINE_CORE], {\n    encoding: \'utf8\',\n    windowsHide: true,\n    cwd: ROOT,\n    env: {\n      SystemRoot: process.env.SystemRoot ?? \'\',\n      SystemDrive: process.env.SystemDrive ?? \'\',\n    },\n    timeout: 120000,\n  });\n  const line = (result.stdout ?? \'\').trim().split(\'\\n\').pop() ?? \'\';\n  let report = null;\n  try {\n    report = JSON.parse(line);\n  } catch {\n    report = null;\n  }\n  return {\n    status: result.status,\n    report,\n    stderrBytes: (result.stderr ?? \'\').length,\n    stderrTail: scrub(result.stderr),\n    stdoutTail: scrub(result.stdout),\n  };\n}\n\nfunction launchCommand() {\n  return { program: ELECTRON, args: [ROOT] };\n}\n\n/** The environment a started window gets: the inherited one, minus the trap. */\nfunction launchEnvironment() {\n  const environment = { ...process.env };\n  delete environment.ELECTRON_RUN_AS_NODE;\n  return environment;\n}\n\nfunction selfCheck() {\n  const problems = [];\n  const manifest = readManifest();\n  const payload = verifyPayload(manifest);\n  if (payload.missing.length) problems.push(`payload missing: ${payload.missing.length}`);\n  if (payload.mismatched.length) problems.push(`payload changed: ${payload.mismatched.length}`);\n  if (payload.listsItself) problems.push(\'the manifest lists itself, so its own digest cannot be trusted\');\n  if (!payload.declaredCountAgrees) {\n    problems.push(`the declared file count ${manifest.declaredEntries} is not the ${payload.countedEntries} on disk`);\n  }\n  if (!payload.declaredBytesAgrees) {\n    problems.push(`the declared byte total ${manifest.declaredBytes} is not the ${payload.countedBytes} on disk`);\n  }\n  if (manifest.archiveRoot && basename(ROOT) !== manifest.archiveRoot) {\n    problems.push(`the package directory ${basename(ROOT)} is not the declared ${manifest.archiveRoot}`);\n  }\n\n  const electron = readVersion(ELECTRON, [\'--version\'], launchEnvironment());\n  const python = readVersion(PYTHON, [\'-I\', \'-B\', \'-V\'], {\n    SystemRoot: process.env.SystemRoot ?? \'\',\n    SystemDrive: process.env.SystemDrive ?? \'\',\n  });\n  if (electron.status !== 0) problems.push(\'the packaged electron runtime did not answer --version\');\n  if (python.status !== 0) problems.push(\'the packaged python runtim'... 3366 more characters,
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 29. the archive excludes what the profile says it excludes, and nothing forbidden slipped in

Source stdout lines: 3913–3930.

```text
test at tests\product\portable-package-contract.test.mjs:309:1
✖ the archive excludes what the profile says it excludes, and nothing forbidden slipped in (0.9909ms)
  AssertionError [ERR_ASSERTION]: python-core/desensitizer_core/stdio_runtime.py: a declared seam is missing
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/portable-package-contract.test.mjs:327:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

```

### 30. every bound source is the file on disk, including this contract test

Source stdout lines: 3931–3953.

```text
test at tests\product\portable-package-contract.test.mjs:405:1
✖ every bound source is the file on disk, including this contract test (0.674ms)
  AssertionError [ERR_ASSERTION]: tools/portable/profile.mjs: the bound digest is not the file on disk
  + actual - expected
  
  + '8a3019cee78e3c979df3670b1b4772718dfccfd7499717fd2b28112c7315d607'
  - 'b6e05874dd9299614d1d1c7fcf3ca7d4f7f5001100fcfa0778f0646f0994be8c'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/portable-package-contract.test.mjs:423:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '8a3019cee78e3c979df3670b1b4772718dfccfd7499717fd2b28112c7315d607',
    expected: 'b6e05874dd9299614d1d1c7fcf3ca7d4f7f5001100fcfa0778f0646f0994be8c',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 31. the mutation report shows the board would have gone red, on a tree it put back

Source stdout lines: 3954–3976.

```text
test at tests\product\portable-package-contract.test.mjs:428:1
✖ the mutation report shows the board would have gone red, on a tree it put back (1.9913ms)
  AssertionError [ERR_ASSERTION]: tools/portable/build-portable.mjs: the report's digest is not the file on disk
  + actual - expected
  
  + 'b5ecb77ea97a8d87674f56e2a5f138294d6ae2086fd9cb13730a9e132470496f'
  - '81e76b378fb240fde55672c35c600277c51be92eff3b27872d5c7b31c1b56422'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/portable-package-contract.test.mjs:462:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'b5ecb77ea97a8d87674f56e2a5f138294d6ae2086fd9cb13730a9e132470496f',
    expected: '81e76b378fb240fde55672c35c600277c51be92eff3b27872d5c7b31c1b56422',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 32. the evidence is bound to the current engine, mirror, pins and harness

Source stdout lines: 3977–3995.

```text
test at tests\product\preview-acceptance-contract.test.mjs:162:1
✖ the evidence is bound to the current engine, mirror, pins and harness (3.6069ms)
  AssertionError [ERR_ASSERTION]: stale evidence for python-core/desensitizer_core/sensitive/preview.py
  + actual - expected
  
  + '722bbcd44a9214b88b1d7d7f483db1ea42efd226873238942360122557ff2fcc'
  - '21d6a95be3cc12e3ef12aba43dccce017bb6d3ac39639e5507bc4d6e5767171f'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/preview-acceptance-contract.test.mjs:167:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '722bbcd44a9214b88b1d7d7f483db1ea42efd226873238942360122557ff2fcc',
    expected: '21d6a95be3cc12e3ef12aba43dccce017bb6d3ac39639e5507bc4d6e5767171f',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 33. the window evidence is the aggregate of its own checks and is source-bound

Source stdout lines: 3996–4014.

```text
test at tests\product\preview-window.test.mjs:155:1
✖ the window evidence is the aggregate of its own checks and is source-bound (2.8248ms)
  AssertionError [ERR_ASSERTION]: desktop/renderer/src/PreviewPanel.tsx
  + actual - expected
  
  + 'f83176621990d0c0de0ae075e71187ec7c21347ef79a10033feafbf53e854e95'
  - 'b609058216e888337fceb1380936c796e6a8d02e73f4eeabde9206b636f8b62d'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/preview-window.test.mjs:166:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'f83176621990d0c0de0ae075e71187ec7c21347ef79a10033feafbf53e854e95',
    expected: 'b609058216e888337fceb1380936c796e6a8d02e73f4eeabde9206b636f8b62d',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 34. WB05 current v2 delivery independently requires real restart, signing and authorized readback

Source stdout lines: 4015–4220.

```text
test at tests\product\recovery-acceptance-contract.test.mjs:11:1
✖ WB05 current v2 delivery independently requires real restart, signing and authorized readback (41.9882ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/recovery-acceptance-contract.test.mjs:11:112)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 35. the evidence is bound to the current engine, contracts, pins and fixture

Source stdout lines: 4221–4239.

```text
test at tests\product\region-acceptance-contract.test.mjs:167:1
✖ the evidence is bound to the current engine, contracts, pins and fixture (1.8788ms)
  AssertionError [ERR_ASSERTION]: stale evidence for python-core/desensitizer_core/sensitive/regions.py
  + actual - expected
  
  + '1e4dcdd18b8f483e07fb5320e881f32491c3ed2f6a893a8160c5fd9a7728e89f'
  - '31e93dcb883c85760efad8281287ddafb047983bea333b83c762de8791a4db28'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/region-acceptance-contract.test.mjs:173:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '1e4dcdd18b8f483e07fb5320e881f32491c3ed2f6a893a8160c5fd9a7728e89f',
    expected: '31e93dcb883c85760efad8281287ddafb047983bea333b83c762de8791a4db28',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 36. v2 mixed OCR and three verified-text routes retain the whole case through review, manual rules and safe publication

Source stdout lines: 4240–4257.

```text
test at tests\product\region-mixed-case-chain.test.mjs:40:1
✖ v2 mixed OCR and three verified-text routes retain the whole case through review, manual rules and safe publication (737945.6166ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  false !== true
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/region-mixed-case-chain.test.mjs:154:10)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 37. v2 non-BMP TXT and seeded OCR complete a signed four-material publication

Source stdout lines: 4258–4275.

```text
test at tests\product\region-unicode-case-chain.test.mjs:51:1
✖ v2 non-BMP TXT and seeded OCR complete a signed four-material publication (591726.4124ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  false !== true
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/region-unicode-case-chain.test.mjs:198:10)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 38. every current test file belongs to a regression category without stale declarations

Source stdout lines: 4276–4303.

```text
test at tests\product\regression-membership-completeness.test.mjs:6:1
✖ every current test file belongs to a regression category without stale declarations (4.5962ms)
  AssertionError [ERR_ASSERTION]: new suites must participate in full regression
  + actual - expected
  
  + [
  +   'tests/product/portable-command.test.mjs',
  +   'tests/product/wb07-implementation-plan.test.mjs',
  +   'tests/product/wb07-reentry-audit.test.mjs',
  +   'tests/product/wb08-ui-candidate.test.mjs',
  +   'tests/product/wb08-ui-populated.test.mjs',
  +   'python-core/tests/test_mineru_integrity.py',
  +   'python-core/tests/test_wb07_probe_preparation.py',
  +   'python-core/tests/test_wb07_reentry_audit.py'
  + ]
  - []
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/regression-membership-completeness.test.mjs:16:9)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [ 'tests/product/portable-command.test.mjs', 'tests/product/wb07-implementation-plan.test.mjs', 'tests/product/wb07-reentry-audit.test.mjs', 'tests/product/wb08-ui-candidate.test.mjs', 'tests/product/wb08-ui-populated.test.mjs', 'python-core/tests/test_mineru_integrity.py', 'python-core/tests/test_wb07_probe_preparation.py', 'python-core/tests/test_wb07_reentry_audit.py' ],
    expected: [],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 39. historical v1 discard window uses the pinned accepted run rather than a mutable latest file

Source stdout lines: 4304–4314.

```text
test at tests\product\release-discard-window-acceptance-contract.test.mjs:5:1
✖ historical v1 discard window uses the pinned accepted run rather than a mutable latest file (131.0671ms)
  Error: unsafe historical child path
      at readPinnedV1Artifact (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/historical-v1-evidence.mjs:43:109)
      at pinnedArtifact (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/fixtures/wb05-historical-contract.mjs:9:44)
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-discard-window-acceptance-contract.test.mjs:10:35)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.start (node:internal/test_runner/test:1242:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17)

```

### 40. WB05 current v2 delivery independently requires a signed version to survive restart and controlled access

Source stdout lines: 4315–4520.

```text
test at tests\product\release-discard-window-acceptance-contract.test.mjs:13:1
✖ WB05 current v2 delivery independently requires a signed version to survive restart and controlled access (36.0683ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-discard-window-acceptance-contract.test.mjs:13:124)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 41. every source this板块 binds is on disk at the digest the artifact recorded

Source stdout lines: 4521–4543.

```text
test at tests\product\release-manifest-contract.test.mjs:449:1
✖ every source this板块 binds is on disk at the digest the artifact recorded (1.2968ms)
  AssertionError [ERR_ASSERTION]: tools/release/manifest.mjs: the bound digest is not the file on disk
  + actual - expected
  
  + '116e889d45a31ac6754f101ac2e2ea12955b6471f16b5a17031a6e621d664e4c'
  - '58d9105e8bc1488fae591942903227d6369eaa4eba7fe8b239f1733c3c555b97'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-manifest-contract.test.mjs:465:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '116e889d45a31ac6754f101ac2e2ea12955b6471f16b5a17031a6e621d664e4c',
    expected: '58d9105e8bc1488fae591942903227d6369eaa4eba7fe8b239f1733c3c555b97',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 42. the mutation report shows the board would have gone red, on a tree it put back

Source stdout lines: 4544–4566.

```text
test at tests\product\release-manifest-contract.test.mjs:481:1
✖ the mutation report shows the board would have gone red, on a tree it put back (1.4739ms)
  AssertionError [ERR_ASSERTION]: tools/release/build-release-manifest.mjs: the report's digest is not the file on disk
  + actual - expected
  
  + '2738c16774c2ce28746e3d0bb4c23f67a78552fe45bb1f013376ba6d95d3a4c1'
  - '127c8cc02f894b65e2429be1f6cada7356f1c6c1dac675ff4fb5ed77e44cb128'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-manifest-contract.test.mjs:511:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '2738c16774c2ce28746e3d0bb4c23f67a78552fe45bb1f013376ba6d95d3a4c1',
    expected: '127c8cc02f894b65e2429be1f6cada7356f1c6c1dac675ff4fb5ed77e44cb128',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 43. historical v1 cancel matrix retains frozen real-process outcomes and raw evidence

Source stdout lines: 4567–4579.

```text
test at tests\product\release-matrices-acceptance-contract.test.mjs:7:2
✖ historical v1 cancel matrix retains frozen real-process outcomes and raw evidence (125.1128ms)
  Error: unsafe historical child path
      at readPinnedV1Artifact (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/historical-v1-evidence.mjs:43:109)
      at pinnedArtifact (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/fixtures/wb05-historical-contract.mjs:9:44)
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-matrices-acceptance-contract.test.mjs:15:38)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3)

```

### 44. WB05 current v2 delivery independently requires real publish/sign/restart and grant/read/revoke controls

Source stdout lines: 4580–4785.

```text
test at tests\product\release-matrices-acceptance-contract.test.mjs:24:1
✖ WB05 current v2 delivery independently requires real publish/sign/restart and grant/read/revoke controls (35.9541ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-matrices-acceptance-contract.test.mjs:24:123)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 45. historical v1 native sign/recovery window retains four distinct processes, raw phases and separate closing

Source stdout lines: 4786–4803.

```text
test at tests\product\release-sign-recovery-acceptance-contract.test.mjs:6:1
✖ historical v1 native sign/recovery window retains four distinct processes, raw phases and separate closing (204.4056ms)
  Error: ENOENT: no such file or directory, open 'C:\Users\29628\.codex\worktrees\wb08-ui-integration\2026案件脱敏软件\artifacts\WB-04b\sensitive-prepare-c3ed309b-cdc4-4224-affd-8927591e0922.json'
      at Object.openSync (node:fs:622:18)
      at readFileSync (node:fs:488:35)
      at readPinnedV1Artifact (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/historical-v1-evidence.mjs:46:9)
      at pinnedArtifact (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/fixtures/wb05-historical-contract.mjs:9:44)
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-sign-recovery-acceptance-contract.test.mjs:9:13)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.start (node:internal/test_runner/test:1242:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    errno: -4058,
    code: 'ENOENT',
    syscall: 'open',
    path: 'C:\\Users\\29628\\.codex\\worktrees\\wb08-ui-integration\\2026案件脱敏软件\\artifacts\\WB-04b\\sensitive-prepare-c3ed309b-cdc4-4224-affd-8927591e0922.json'
  }

```

### 46. WB05 current v2 sign/access package independently requires actual signing, isolated read and revoked lease refusal

Source stdout lines: 4804–5009.

```text
test at tests\product\release-sign-recovery-acceptance-contract.test.mjs:20:1
✖ WB05 current v2 sign/access package independently requires actual signing, isolated read and revoked lease refusal (37.0259ms)
  AssertionError [ERR_ASSERTION]: source binding coverage
  + actual - expected
  ... Skipped lines
  
    [
      'desktop/electron.vite.config.ts',
      'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',
      'desktop/electron/case-acceptance.ts',
  ...
      'desktop/electron/case/session-registry.ts',
  -   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',
  ...
      'desktop/electron/shell-acceptance.ts',
  -   'desktop/electron/sidecar/document-failures.ts',
      'desktop/electron/sidecar/document-routing-service.ts',
      'desktop/electron/sidecar/host-transport.ts',
      'desktop/electron/sidecar/lifetime.ts',
      'desktop/electron/sidecar/mineru-handoff.ts',
      'desktop/electron/sidecar/mineru-ocr-service.ts',
      'desktop/electron/sidecar/mineru-service.ts',
      'desktop/electron/sidecar/ocr-quality-report.ts',
  -   'desktop/electron/sidecar/parsing-batch-service.ts',
  -   'desktop/electron/sidecar/parsing-source.ts',
      'desktop/electron/sidecar/route-record-store.ts',
      'desktop/electron/sidecar/service.ts',
      'desktop/electron/sidecar/supervisor.ts',
      'desktop/electron/window.ts',
      'desktop/electron/workspace-acceptance.ts',
  ...
      'desktop/electron/workspace/migration-source.ts',
  -   'desktop/electron/workspace/parsing-session.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/workspace/register.ts',
      'desktop/electron/workspace/switch-steps.ts',
      'desktop/electron/workspace/v2-workspace.ts',
      'desktop/electron/workspace/workspace-controller.ts',
  ...
      'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  -   'desktop/renderer/src/MappingVaultPanel.tsx',
      'desktop/renderer/src/MigrationPanel.tsx',
      'desktop/renderer/src/PreviewPanel.tsx',
      'desktop/renderer/src/RecognitionPanel.tsx',
      'desktop/renderer/src/RegionPlanPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx',
  ...
      'desktop/renderer/src/manual.css',
  -   'desktop/renderer/src/parsing-batch-monitor.ts',
      'desktop/renderer/src/preview.css',
      'desktop/renderer/src/publication-view.ts',
      'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css',
      'desktop/renderer/src/review-grouping.ts',
  ...
      'desktop/shared/ocr-contract.ts',
  -   'desktop/shared/parsing-batch-contract.ts',
      'desktop/shared/pdf-routing-contract.ts',
      'desktop/shared/preview-contract.ts',
      'desktop/shared/publication-generation-contract.ts',
      'desktop/shared/region-contract.ts',
      'desktop/shared/region-render-contract.ts',
  ...
      'desktop/shared/source-binding.ts',
  -   'desktop/shared/unicode-text.ts',
      'desktop/shared/workspace-client.ts',
      'desktop/shared/workspace-contract.ts',
      'desktop/tsconfig.node.json',
      'desktop/tsconfig.web.json',
      'package.json',
  ...
      'python-core/desensitizer_core/sensitive/source_binding.py',
  -   'python-core/desensitizer_core/sensitive/unicode_text.py',
      'python-core/desensitizer_core/sensitive/vault.py',
      'python-core/desensitizer_core/sensitive/verify.py',
      'python-core/desensitizer_core/sidecar_worker.py',
  -   'python-core/desensitizer_core/stdio_runtime.py',
      'tests/fixtures/WB-04/synthetic-small-scan.pdf',
      'tools/portable/journey-process.mjs',
      'tools/portable/journey/capture-page.mjs',
      'tools/portable/journey/engine_journey.py',
      'tools/portable/journey/main.mjs',
  
      at verifyBindingTables (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:12:9)
      at verifyCurrentV2Package (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tools/wb05/current-package-evidence.mjs:27:8)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-sign-recovery-acceptance-contract.test.mjs:20:133)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/import-acceptance.ts',
      'desktop/electron/import/collect-sources.ts',                  'desktop/electron/import/file-kind.ts',
      'desktop/electron/import/import-recovery.ts',                  'desktop/electron/import/import-store.ts',
      'desktop/electron/import/source-copy.ts',                      'desktop/electron/import/source-path.ts',
      'desktop/electron/ipc-acceptance-preload.ts',                  'desktop/electron/ipc-acceptance.ts',
      'desktop/electron/ipc/dispatcher.ts',                          'desktop/electron/ipc/register.ts',
      'desktop/electron/ipc/sender.ts',                              'desktop/electron/ipc/sidecar-codec.ts',
      'desktop/electron/ipc/strict-json.ts',                         'desktop/electron/main.ts',
      'desktop/electron/paths/contained-recovery-lease.ts',          'desktop/electron/paths/controlled-material-lease.ts',
      'desktop/electron/paths/native-broker.ts',                     'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/paths/path-recovery.ts',                     'desktop/electron/paths/publisher-paths.ts',
      'desktop/electron/preload.ts',                                 'desktop/electron/recovery-acceptance.ts',
      'desktop/electron/release-adoption-matrix-acceptance.ts',      'desktop/electron/release-cancel-matrix-acceptance.ts',
      'desktop/electron/release-discard-window-acceptance.ts',       'desktop/electron/release-discard-window-wb04b-acceptance.ts',
      'desktop/electron/release-ipc-acceptance-budget.ts',           'desktop/electron/release-ipc-acceptance.ts',
      'desktop/electron/release-sign-recovery-acceptance.ts',        'desktop/electron/release-status-acceptance.ts',
      'desktop/electron/release/plan-job-cleanup.ts',                'desktop/electron/release/private-publication-candidate.ts',
      'desktop/electron/release/protected-material-job.ts',          'desktop/electron/release/protected-release-access.ts',
      'desktop/electron/release/publication-context.ts',             'desktop/electron/release/publication-generation-store.ts',
      'desktop/electron/release/publication-intent-v2.ts',           'desktop/electron/release/publication-lock.ts',
      'desktop/electron/release/publication-manifest.ts',            'desktop/electron/release/publication-ownership.ts',
      'desktop/electron/release/publication-snapshot.ts',            'desktop/electron/release/publication-status-v2.ts',
      'desktop/electron/release/register.ts',                        'desktop/electron/release/release-access-controller.ts',
      'desktop/electron/release/release-access-engine-session.ts',   'desktop/electron/release/release-adoption-controller.ts',
      'desktop/electron/release/release-adoption-gate.ts',           'desktop/electron/release/release-adoption-io.ts',
      'desktop/electron/release/release-audit-controller.ts',        'desktop/electron/release/release-audit-engine-session.ts',
      'desktop/electron/release/release-controller.ts',              'desktop/electron/release/release-discard-controller.ts',
      'desktop/electron/release/release-engine-session.ts',          'desktop/electron/release/release-plan-controller.ts',
      'desktop/electron/release/release-pointer-intent.ts',          'desktop/electron/release/release-publish-controller.ts',
      'desktop/electron/release/release-publish-v2.ts',              'desktop/electron/release/release-recover-engine-session.ts',
      'desktop/electron/release/release-recover-v2.ts',              'desktop/electron/release/release-recovery-controller.ts',
      'desktop/electron/release/release-recovery-engine-session.ts', 'desktop/electron/release/release-recovery-intent.ts',
      'desktop/electron/release/release-rollback-controller.ts',     'desktop/electron/release/release-rollback-engine-session.ts',
      'desktop/electron/release/release-rollback-v2.ts',             'desktop/electron/release/release-sign-controller.ts',
      'desktop/electron/release/release-sign-engine-session.ts',     'desktop/electron/release/release-sign-intent.ts',
      'desktop/electron/release/release-sign-job.ts',                'desktop/electron/release/release-sign-v2.ts',
      'desktop/electron/release/safe-page-package.ts',               'desktop/electron/release/safe-text-package.ts',
      ... 203 more items
    ],
    expected: [
      'desktop/electron.vite.config.ts',                             'desktop/electron/acceptance-timeout.ts',
      'desktop/electron/acceptance.ts',                              'desktop/electron/case-acceptance.ts',
      'desktop/electron/case-ipc-acceptance.ts',                     'desktop/electron/case/acceptance-material.ts',
      'desktop/electron/case/acceptance-ocr.ts',                     'desktop/electron/case/append-store.ts',
      'desktop/electron/case/case-controller.ts',                    'desktop/electron/case/case-storage.ts',
      'desktop/electron/case/commit-container.ts',                   'desktop/electron/case/commit-store.ts',
      'desktop/electron/case/engine-session.ts',                     'desktop/electron/case/generation-commit-store.ts',
      'desktop/electron/case/generation-ledger.ts',                  'desktop/electron/case/generation-recovery.ts',
      'desktop/electron/case/generation-store.ts',                   'desktop/electron/case/head-fences.ts',
      'desktop/electron/case/idempotency-ledger.ts',                 'desktop/electron/case/passphrase-record.ts',
      'desktop/electron/case/region-artifact-store.ts',              'desktop/electron/case/region-input-stage.ts',
      'desktop/electron/case/register.ts',                           'desktop/electron/case/review-readiness.ts',
      'desktop/electron/case/review-salt.ts',                        'desktop/electron/case/secret-prompt.ts',
      'desktop/electron/case/session-registry.ts',                   'desktop/electron/case/vault-status.ts',
      'desktop/electron/import-acceptance.ts',                       'desktop/electron/import/collect-sources.ts',
      'desktop/electron/import/file-kind.ts',                        'desktop/electron/import/import-recovery.ts',
      'desktop/electron/import/import-store.ts',                     'desktop/electron/import/source-copy.ts',
      'desktop/electron/import/source-path.ts',                      'desktop/electron/ipc-acceptance-preload.ts',
      'desktop/electron/ipc-acceptance.ts',                          'desktop/electron/ipc/dispatcher.ts',
      'desktop/electron/ipc/register.ts',                            'desktop/electron/ipc/sender.ts',
      'desktop/electron/ipc/sidecar-codec.ts',                       'desktop/electron/ipc/strict-json.ts',
      'desktop/electron/main.ts',                                    'desktop/electron/paths/contained-recovery-lease.ts',
      'desktop/electron/paths/controlled-material-lease.ts',         'desktop/electron/paths/native-broker.ts',
      'desktop/electron/paths/path-grant-service.ts',                'desktop/electron/paths/path-recovery.ts',
      'desktop/electron/paths/publisher-paths.ts',                   'desktop/electron/preload.ts',
      'desktop/electron/recovery-acceptance.ts',                     'desktop/electron/release-adoption-matrix-acceptance.ts',
      'desktop/electron/release-cancel-matrix-acceptance.ts',        'desktop/electron/release-discard-window-acceptance.ts',
      'desktop/electron/release-discard-window-wb04b-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
      'desktop/electron/release-ipc-acceptance.ts',                  'desktop/electron/release-sign-recovery-acceptance.ts',
      'desktop/electron/release-status-acceptance.ts',               'desktop/electron/release/plan-job-cleanup.ts',
      'desktop/electron/release/private-publication-candidate.ts',   'desktop/electron/release/protected-material-job.ts',
      'desktop/electron/release/protected-release-access.ts',        'desktop/electron/release/publication-context.ts',
      'desktop/electron/release/publication-generation-store.ts',    'desktop/electron/release/publication-intent-v2.ts',
      'desktop/electron/release/publication-lock.ts',                'desktop/electron/release/publication-manifest.ts',
      'desktop/electron/release/publication-ownership.ts',           'desktop/electron/release/publication-snapshot.ts',
      'desktop/electron/release/publication-status-v2.ts',           'desktop/electron/release/register.ts',
      'desktop/electron/release/release-access-controller.ts',       'desktop/electron/release/release-access-engine-session.ts',
      'desktop/electron/release/release-adoption-controller.ts',     'desktop/electron/release/release-adoption-gate.ts',
      'desktop/electron/release/release-adoption-io.ts',             'desktop/electron/release/release-audit-controller.ts',
      'desktop/electron/release/release-audit-engine-session.ts',    'desktop/electron/release/release-controller.ts',
      'desktop/electron/release/release-discard-controller.ts',      'desktop/electron/release/release-engine-session.ts',
      'desktop/electron/release/release-plan-controller.ts',         'desktop/electron/release/release-pointer-intent.ts',
      'desktop/electron/release/release-publish-controller.ts',      'desktop/electron/release/release-publish-v2.ts',
      'desktop/electron/release/release-recover-engine-session.ts',  'desktop/electron/release/release-recover-v2.ts',
      'desktop/electron/release/release-recovery-controller.ts',     'desktop/electron/release/release-recovery-engine-session.ts',
      'desktop/electron/release/release-recovery-intent.ts',         'desktop/electron/release/release-rollback-controller.ts',
      'desktop/electron/release/release-rollback-engine-session.ts', 'desktop/electron/release/release-rollback-v2.ts',
      'desktop/electron/release/release-sign-controller.ts',         'desktop/electron/release/release-sign-engine-session.ts',
      'desktop/electron/release/release-sign-intent.ts',             'desktop/electron/release/release-sign-job.ts',
      'desktop/electron/release/release-sign-v2.ts',                 'desktop/electron/release/safe-page-package.ts',
      ... 214 more items
    ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 47. historical QA metadata rejects changed measurement, pin, peer, scope and raw closing

Source stdout lines: 5010–5029.

```text
test at tests\product\release-sign-recovery-metadata-history.test.mjs:9:1
✖ historical QA metadata rejects changed measurement, pin, peer, scope and raw closing (4.8138ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'a94e6250be027d401ac947d3c243b45eb81a697cef6240dbb6b4fe089b99eb07'
  - '2bee0c1d8a82c6875f11dca54f185c6be280df809badb63841cccd7eafa7fb6a'
  
      at withMetadataHistory (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/helpers/metadata-history-fixture.mjs:23:33)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-sign-recovery-metadata-history.test.mjs:10:3)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'a94e6250be027d401ac947d3c243b45eb81a697cef6240dbb6b4fe089b99eb07',
    expected: '2bee0c1d8a82c6875f11dca54f185c6be280df809badb63841cccd7eafa7fb6a',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 48. historical QA closing rejects incomplete peer journey, cleanup and missing repair graph

Source stdout lines: 5030–5049.

```text
test at tests\product\release-sign-recovery-metadata-history.test.mjs:27:1
✖ historical QA closing rejects incomplete peer journey, cleanup and missing repair graph (2.4314ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'a94e6250be027d401ac947d3c243b45eb81a697cef6240dbb6b4fe089b99eb07'
  - '2bee0c1d8a82c6875f11dca54f185c6be280df809badb63841cccd7eafa7fb6a'
  
      at withMetadataHistory (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/helpers/metadata-history-fixture.mjs:23:33)
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-sign-recovery-metadata-history.test.mjs:28:3)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'a94e6250be027d401ac947d3c243b45eb81a697cef6240dbb6b4fe089b99eb07',
    expected: '2bee0c1d8a82c6875f11dca54f185c6be280df809badb63841cccd7eafa7fb6a',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 49. historical QA uses its admitted temporary environment and restores it on exception

Source stdout lines: 5050–5082.

```text
test at tests\product\release-sign-recovery-metadata-history.test.mjs:41:1
✖ historical QA uses its admitted temporary environment and restores it on exception (3.2073ms)
  AssertionError [ERR_ASSERTION]: The validation function is expected to return "true". Received false
  
  Caught error:
  
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'a94e6250be027d401ac947d3c243b45eb81a697cef6240dbb6b4fe089b99eb07'
  - '2bee0c1d8a82c6875f11dca54f185c6be280df809badb63841cccd7eafa7fb6a'
  
      at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-sign-recovery-metadata-history.test.mjs:51:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    + actual - expected
    
    + 'a94e6250be027d401ac947d3c243b45eb81a697cef6240dbb6b4fe089b99eb07'
    - '2bee0c1d8a82c6875f11dca54f185c6be280df809badb63841cccd7eafa7fb6a'
    
        at withMetadataHistory (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/helpers/metadata-history-fixture.mjs:23:33)
        at async waitForActual (node:assert:646:5)
        at async strict.rejects (node:assert:769:25)
        at async TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-sign-recovery-metadata-history.test.mjs:51:5)
        at async Test.run (node:internal/test_runner/test:1389:7)
        at async Test.processPendingSubtests (node:internal/test_runner/test:960:7),
    operator: 'rejects',
    diff: 'simple'
  }

```

### 50. SymPy exact original bundle expresses simultaneously shipped BSD and MIT with AND

Source stdout lines: 5083–5102.

```text
test at tests\product\release-supplementary.test.mjs:72:1
✖ SymPy exact original bundle expresses simultaneously shipped BSD and MIT with AND (8.3942ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + null
  - 'BSD-3-Clause AND MIT'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/release-supplementary.test.mjs:73:80)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: null,
    expected: 'BSD-3-Clause AND MIT',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 51. the evidence is bound to the current engine, mirror, pin and harness

Source stdout lines: 5103–5121.

```text
test at tests\product\review-list-acceptance-contract.test.mjs:153:1
✖ the evidence is bound to the current engine, mirror, pin and harness (4.4017ms)
  AssertionError [ERR_ASSERTION]: stale evidence for desktop/shared/review-contract.ts
  + actual - expected
  
  + '537b289a7881e56d85fd67fa066d401669ef2c2ca859dc70c9a160ff832eabca'
  - 'f4eef080c61c1420bfa6609b944cd6d965579183bbde4d42ad46cab4080b1fce'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/review-list-acceptance-contract.test.mjs:158:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '537b289a7881e56d85fd67fa066d401669ef2c2ca859dc70c9a160ff832eabca',
    expected: 'f4eef080c61c1420bfa6609b944cd6d965579183bbde4d42ad46cab4080b1fce',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 52. T01.2 records real default-deny Electron behavior without machine-local paths

Source stdout lines: 5122–5140.

```text
test at tests\product\security-acceptance-contract.test.mjs:21:1
✖ T01.2 records real default-deny Electron behavior without machine-local paths (6.055ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/window.ts evidence is stale
  + actual - expected
  
  + '6cfd0263cc825a978a456e18fffe3769539f389eb343f681cd90bcc3f39869c8'
  - 'a9c7943ec4785364a318da72e3255eb1de831bb5da18ffa5400588cdb60a6105'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/security-acceptance-contract.test.mjs:74:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '6cfd0263cc825a978a456e18fffe3769539f389eb343f681cd90bcc3f39869c8',
    expected: 'a9c7943ec4785364a318da72e3255eb1de831bb5da18ffa5400588cdb60a6105',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 53. the evidence is bound to the current engine sources

Source stdout lines: 5141–5161.

```text
test at tests\product\sensitive-audit-acceptance-contract.test.mjs:232:1
✖ the evidence is bound to the current engine sources (6.2305ms)
  AssertionError [ERR_ASSERTION]: 以下被绑定的源已改动，本产物是陈旧证据：desktop/shared/sensitive-contract.ts
  + actual - expected
  
  + [
  +   'desktop/shared/sensitive-contract.ts'
  + ]
  - []
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sensitive-audit-acceptance-contract.test.mjs:244:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [ 'desktop/shared/sensitive-contract.ts' ],
    expected: [],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 54. the evidence is bound to the current engine sources

Source stdout lines: 5162–5180.

```text
test at tests\product\sensitive-integrity-acceptance-contract.test.mjs:150:1
✖ the evidence is bound to the current engine sources (6.5002ms)
  AssertionError [ERR_ASSERTION]: stale evidence for desktop/shared/sensitive-contract.ts
  + actual - expected
  
  + '8ca09b0300b01e6fd99a9e24530d801ba5386b4a161cde7819525f058ab147d6'
  - '3bb83055da8d07c1d96475a8684f277f7bcda7a267c8deb9089cc6c69ba92ec0'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sensitive-integrity-acceptance-contract.test.mjs:156:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '8ca09b0300b01e6fd99a9e24530d801ba5386b4a161cde7819525f058ab147d6',
    expected: '3bb83055da8d07c1d96475a8684f277f7bcda7a267c8deb9089cc6c69ba92ec0',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 55. the evidence is bound to the current engine sources

Source stdout lines: 5181–5199.

```text
test at tests\product\sensitive-recovery-acceptance-contract.test.mjs:213:1
✖ the evidence is bound to the current engine sources (6.5127ms)
  AssertionError [ERR_ASSERTION]: stale evidence for desktop/shared/sensitive-contract.ts
  + actual - expected
  
  + '8ca09b0300b01e6fd99a9e24530d801ba5386b4a161cde7819525f058ab147d6'
  - '3bb83055da8d07c1d96475a8684f277f7bcda7a267c8deb9089cc6c69ba92ec0'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sensitive-recovery-acceptance-contract.test.mjs:219:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '8ca09b0300b01e6fd99a9e24530d801ba5386b4a161cde7819525f058ab147d6',
    expected: '3bb83055da8d07c1d96475a8684f277f7bcda7a267c8deb9089cc6c69ba92ec0',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 56. the evidence is bound to the current engine sources

Source stdout lines: 5200–5220.

```text
test at tests\product\sensitive-signature-acceptance-contract.test.mjs:366:1
✖ the evidence is bound to the current engine sources (6.8897ms)
  AssertionError [ERR_ASSERTION]: 以下被绑定的源已改动，本产物是陈旧证据：desktop/shared/sensitive-contract.ts
  + actual - expected
  
  + [
  +   'desktop/shared/sensitive-contract.ts'
  + ]
  - []
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sensitive-signature-acceptance-contract.test.mjs:378:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [ 'desktop/shared/sensitive-contract.ts' ],
    expected: [],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

```

### 57. T01.4 real Electron journeys and screenshots match the current shell sources

Source stdout lines: 5221–5239.

```text
test at tests\product\shell-acceptance-contract.test.mjs:17:1
✖ T01.4 real Electron journeys and screenshots match the current shell sources (5.3672ms)
  AssertionError [ERR_ASSERTION]: desktop/renderer/src/App.tsx: stale shell evidence
  + actual - expected
  
  + 'e97754252c753e792ab383a6edde593395b2ca894d50efc40492d6dabac73a8d'
  - 'e8302b6b3f333d8222303674f27e6a27023cbc9df07026df2a006733392ab4af'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/shell-acceptance-contract.test.mjs:33:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'e97754252c753e792ab383a6edde593395b2ca894d50efc40492d6dabac73a8d',
    expected: 'e8302b6b3f333d8222303674f27e6a27023cbc9df07026df2a006733392ab4af',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 58. real ordinary conversions survive MinerU ACL contention with current service code

Source stdout lines: 5240–5262.

```text
test at tests\product\sidecar-host-contention.test.mjs:44:1
✖ real ordinary conversions survive MinerU ACL contention with current service code (2.5418ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + '3617b8593afda92d99b9a6128d597e4af5c9f8c6f639d39cef6e68807e095136'
  - '7578d8311df9b0c8de619a3187a7010623bf6a46752bba1d7b75e3ca81b135cb'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sidecar-host-contention.test.mjs:59:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: '3617b8593afda92d99b9a6128d597e4af5c9f8c6f639d39cef6e68807e095136',
    expected: '7578d8311df9b0c8de619a3187a7010623bf6a46752bba1d7b75e3ca81b135cb',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 59. T03.2 native evidence binds real descendant termination and recovery to current host source

Source stdout lines: 5263–5283.

```text
test at tests\product\sidecar-native-acceptance-contract.test.mjs:6:1
✖ T03.2 native evidence binds real descendant termination and recovery to current host source (2.9303ms)
  AssertionError [ERR_ASSERTION]: desktop/native/SidecarHost.cs: stale acceptance
  + actual - expected
  
  + 'e92da752f807fa59b7f56f5dd16f47edd67b59e63b2f9ec49897c982f4034eb3'
  - 'a45b2cd9c2f18fc1cce1917a994a25d21d477a5f499d7ecbf108573d177836b1'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sidecar-native-acceptance-contract.test.mjs:11:280)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.start (node:internal/test_runner/test:1242:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'e92da752f807fa59b7f56f5dd16f47edd67b59e63b2f9ec49897c982f4034eb3',
    expected: 'a45b2cd9c2f18fc1cce1917a994a25d21d477a5f499d7ecbf108573d177836b1',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 60. T03.2 real Main service evidence binds conversion, cancellation and resource cleanup to current sources

Source stdout lines: 5284–5302.

```text
test at tests\product\sidecar-service-acceptance-contract.test.mjs:7:1
✖ T03.2 real Main service evidence binds conversion, cancellation and resource cleanup to current sources (5.616ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/sidecar/service.ts: stale acceptance
  + actual - expected
  
  + '7578d8311df9b0c8de619a3187a7010623bf6a46752bba1d7b75e3ca81b135cb'
  - '3617b8593afda92d99b9a6128d597e4af5c9f8c6f639d39cef6e68807e095136'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/sidecar-service-acceptance-contract.test.mjs:44:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '7578d8311df9b0c8de619a3187a7010623bf6a46752bba1d7b75e3ca81b135cb',
    expected: '3617b8593afda92d99b9a6128d597e4af5c9f8c6f639d39cef6e68807e095136',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 61. pre-existing dirty files and four historical failure records retain their original bytes

Source stdout lines: 5303–5325.

```text
test at tests\product\wb08-t-ui-observation.test.mjs:104:1
✖ pre-existing dirty files and four historical failure records retain their original bytes (0.9789ms)
  AssertionError [ERR_ASSERTION]: artifacts/T02.5/recovered-1366x768.png
  + actual - expected
  
  + 'b4e3d8b1d47ca834a3abb74acfe7f75bbad69feeb0e9809e3aad7279c7ce440d'
  - 'a58fbe2489c1caeb1eff77a625c7b4a8d0f7d13c66bf378c46d9f6380b0d222e'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/wb08-t-ui-observation.test.mjs:110:17)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 'b4e3d8b1d47ca834a3abb74acfe7f75bbad69feeb0e9809e3aad7279c7ce440d',
    expected: 'a58fbe2489c1caeb1eff77a625c7b4a8d0f7d13c66bf378c46d9f6380b0d222e',
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### 62. current handoff points to partial T evidence and does not retain a current NOT\_RUN claim

Source stdout lines: 5326–5346.

```text
test at tests\product\wb08-t-ui-observation.test.mjs:115:1
✖ current handoff points to partial T evidence and does not retain a current NOT_RUN claim (0.4462ms)
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /T.*有限.*观察.*结束/. Input:
  
  '状态：UI-R07、WB08-UI-01/02 本机候选修复、相关验证及旧 full 便携包重建已完成；T 独立合成案在 OCR 来源规划受阻，用户已授权 [Unicode 修复及新包重建](WB08-Unicode修复与T复测-20261017.md)。完整 T 复测仍部分完成，待办不关闭。WB-08 整体未通过，不进入 WB-09 冻结。'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/wb08-t-ui-observation.test.mjs:117:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: '状态：UI-R07、WB08-UI-01/02 本机候选修复、相关验证及旧 full 便携包重建已完成；T 独立合成案在 OCR 来源规划受阻，用户已授权 [Unicode 修复及新包重建](WB08-Unicode修复与T复测-20261017.md)。完整 T 复测仍部分完成，待办不关闭。WB-08 整体未通过，不进入 WB-09 冻结。',
    expected: /T.*有限.*观察.*结束/,
    operator: 'match',
    diff: 'simple'
  }

```

### 63. new observation report, handoff and latest operation-log links resolve to real evidence

Source stdout lines: 5347–5364.

```text
test at tests\product\wb08-t-ui-observation.test.mjs:128:1
✖ new observation report, handoff and latest operation-log links resolve to real evidence (8.0391ms)
  AssertionError [ERR_ASSERTION]: docs/verification/WB08-UI-统一修复与T复测-20261016.md: ../../releases/portable/wb08-ui-20261016-a6979c1e/legal-redactor-portable-full-0.1.0.zip
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/wb08-t-ui-observation.test.mjs:143:14)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)
      at Test.postRun (node:internal/test_runner/test:1522:19)
      at Test.run (node:internal/test_runner/test:1447:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

```

### 64. T02.1 real window evidence matches current sources and screenshot bytes

Source stdout lines: 5365–5383.

```text
test at tests\product\workspace-acceptance-contract.test.mjs:6:1
✖ T02.1 real window evidence matches current sources and screenshot bytes (4.9896ms)
  AssertionError [ERR_ASSERTION]: desktop/electron/workspace/workspace-controller.ts: stale acceptance
  + actual - expected
  
  + '2069095d62e340c047384ea3cec79607f4bef32f7167d75e871263785b515172'
  - '9a131f3929605f8c4c70128a27f580e91d08d8956521a380ca4d13a6c34f9a5a'
  
      at TestContext.<anonymous> (file:///C:/Users/29628/.codex/worktrees/wb08-ui-integration/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/tests/product/workspace-acceptance-contract.test.mjs:21:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: '2069095d62e340c047384ea3cec79607f4bef32f7167d75e871263785b515172',
    expected: '9a131f3929605f8c4c70128a27f580e91d08d8956521a380ca4d13a6c34f9a5a',
    operator: 'strictEqual',
    diff: 'simple'
  }
[ELIFECYCLE] Test failed. See above for more details.
```

## demo-test

Exit code: 0; signal: none; elapsed: 5428 ms.
Command cwd from its start receipt: C:\\Users\\29628\\.codex\\worktrees\\wb08-ui-integration\\2026案件脱敏软件.
Stdout SHA-256: 2b2671467dc0b58c00e49ab87fc0bf0b454688710791cc10cc09e2e41810fd40; stderr SHA-256: ef9a654b271729a3456978ad9d8c644f96fc38a50765e4600a61517d31f97cde.

Complete reported summary groups: 1. Extracted final failure blocks: 0.

No final “✖ failing tests:” section was recorded. This is a parsing fact, not an inferred pass.
