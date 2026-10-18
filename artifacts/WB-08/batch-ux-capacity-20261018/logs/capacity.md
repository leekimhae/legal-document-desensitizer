# WB08-BATCH-UX-01 capacity implementation - verified

Parent performs serial Git commit. Exact owned tracked/new files:
1. desktop/shared/import-contract.ts
2. desktop/electron/import/collect-sources.ts
3. desktop/renderer/src/ImportPanel.tsx
4. python-core/desensitizer_core/markitdown_adapter.py
5. python-core/desensitizer_core/sidecar_worker.py
6. python-core/tests/test_markitdown_adapter.py
7. python-core/tests/test_sidecar_worker.py
8. python-core/tests/test_import_capacity.py (new)
9. tests/product/import-capacity.test.mjs (new)
10. tests/product/safe-import.test.mjs
11. desktop/electron/import/import-store.ts (only importSelected count-quota/preflight hunks, coordinated with batch_core)

Implemented:2GiB/batch and8GiB/case,32MiB individual import/parser input alignment; counts stay64/batch and256/case. Collection rejects unsupported extensions and enumerates perfile-bounded candidates under the existing512entry/depth16 limits; importSelected counts only successful content-validated copies against64batch/256case and spends byte budgets only on successfulcopies. UI derives capacities from contract, formatsMiB/GiB and displays cumulativebytes; explicitly states current64-material recognition/grouping ceiling and synthetic-only OCR. Page/output/archive expansion/formal gates untouched.

RED logs retained:capacity-red-node.log (budget/folder/unsupported/SSR failures);capacity-red-python.log (exact32MiB refused by16MiB adapter/worker).

Final verification, all exit0:
- node --test tests/product/import-capacity.test.mjs:5/5,1.08s. Real metadata collection64x17MiB >1GiB and64x32MiB=2GiB; unsupported/count/oversize/cancel andSSR copy. Native inspectIPC substituted. capacity-green-node.log.
- .runtime/python/python.exe -I -B python-core/tests/test_import_capacity.py:4/4,1.31s. Real32MiB worker read/hash/oversize and converter-boundary/outputcap checks. capacity-green-python.log.
- .runtime/python/python.exe -I -B python-core/tests/test_markitdown_adapter.py:8/8,2.71s, actual pinned32MiBTXT converter included. capacity-adapter-final.log.
- .runtime/python/python.exe -I -B python-core/tests/test_sidecar_worker.py:48/48,14.69s, real pipes/format conversions/mutation/limits/cancel/protocol. capacity-worker-final.log.
- node --test tests/product/safe-import.test.mjs:16/16,35.77s. New actual1056MiB case passed18.36s:33valid32MiB ASCII files=1,107,296,256bytes; real sourcecopy/hash/readonly records, listImports, freshWorkspaceStore.open and relist all match; Agent folder unchanged. Fixture cleanup passed. capacity-import-final.log. Native slot released to parent.
- node node_modules/typescript/bin/tsc --noEmit -p desktop/tsconfig.node.json --composite false:exit0. capacity-types-node.log.
- git diff --check:exit0 (line-ending normalization warning only).

Resolved environment/test-launch failures retained honestly: early adapter commands omitted required-I, causing runtime-integrity errors (not product failure); worker7/48 real-conversion failures arose with junction-backed runtime. Parent replaced worktree runtime junction with physical pinned copies. Required isolated final launches above all pass. A temporary stdin harness selecting originalRUNTIME also failed due nonisolated launch; no product bypass or verification relaxation was introduced.

Limits:1GiB aggregate is not a1GiB single file promise.256imported materials is broader than64-material recognition/grouping ceiling; UI directs splitting cases.1056MiB evidence proves import/reopen only, not33x32MiB sensitive scanning (separate text/output caps remain). Formal/production/distribution acceptance untouched. Parent owns generated schemas, regression registry, docs/operation log, final full checks/package/window acceptance and local commit. No push.

## Independent-review P2 followup - resolved
Review found malformed supported files still spent provisional collector slots, so binary.txt+64validTXT yielded only63imports. Actual native RED reproduced63!=64 (capacity-invalid-native-red.log); pure collector RED64!=65 retained capacity-invalid-candidate-red.log.

Minimal fix:collector no longer applies aggregate count/bytes to unvalidated candidates; existing512entries/depth16 and32MiB individual bound remain. In import-store.ts remove current+collected preflight and check64batch/256case against successfully copied receipt.files before each copy. ExistingcopySource remaining-byte limit remains the authoritative2GiB/8GiB boundary. Rejection receipt cap64 and explicitoverflow failure unchanged. Core's selected-importedInputs changes untouched.

Final followup checks all exit0:
- node --test tests/product/import-capacity.test.mjs:5/5 (capacity-invalid-candidate-green.log).
- node --test --test-name-pattern='invalid supported material cannot spend|successful copies still enforce' tests/product/safe-import.test.mjs:2/2,15.56s (capacity-invalid-quota-green.log). binary+64valid accepts64;65valid accepts64/rejects1LIMIT;255existing+binary+2valid accepts1 =>256total, rejectsTYPE+LIMIT. listImports matches and cleanup succeeds.
- nodeTS check and git diff --check:exit0.
- Native slot released tocore/root. No native run active fromcapacity. safe-import now18tests, parent final fullsuite will cover all18 including>1GiB again. Earlier16/16 was before this reviewedfix; do not misstate an18/18fullrun yet.
