# WB-06 frozen driver draft

This is an execution artifact for root review. No full, pnpm, native, CIM, GUI, build, package or preflight execution was performed by the drafting agent. Root authorized syntax checks and, after independent review, a pure validator selfcheck against an existing passed report and crafted report mutations. Root must refresh actual prerequisites, commit the candidate, prepare freeze.json, review the driver, and then execute with native Windows/CIM permission and exclusive native ownership.

## Exact freeze.json schema

Create freeze.json in this directory after the candidate commit and actual package refresh. Values below are explanatory placeholders, not executable evidence.

```json
{
  "schemaVersion": 1,
  "task": "WB-06",
  "runId": "32fb1e91-3f63-481e-8ad4-5913077ce8f1",
  "candidateHead": "EXACT_40_LOWERCASE_HEX_HEAD",
  "sourceCount": 0,
  "sourceMap": { "ALL_CURRENT_REPO_RELATIVE_SOURCE_AND_PAYLOAD_PATHS": "SHA256" },
  "driverSha256": "SHA256_OF_FINAL_REVIEWED_RUN_FROZEN_MJS",
  "helperSha256": {
    "artifacts/WB-06/prepare-fix-20261009/source-inventory.mjs": "SHA256",
    "tools/regression/run-isolated-wb05-final.mjs": "SHA256",
    "tools/regression/test-process.mjs": "SHA256",
    "tools/regression/owned-test-temp.mjs": "SHA256"
  },
  "packageReceipt": { "path": "CURRENT_ACTUAL_PACKAGE_RECEIPT_REPO_RELATIVE_PATH", "sha256": "SHA256" },
  "protectedRawSha256": { "EACH_HISTORICAL_RAW_ARTIFACT_PATH_TO_RETAIN": "SHA256" }
}
```

sourceMap must equal the complete fresh result of `captureInventory(repo)` from source-inventory.mjs, including the actual generated payload names; sourceCount equals its key count. Do not copy the b10 map or old fixed out names. Every hash is lowercase 64-digit hex; every path uses forward slashes and remains within the repository. helperSha256 requires exactly the four displayed keys. packageReceipt is the refreshed actual verifier receipt, not a manually rebound historical receipt; root verifies its package/source/payload semantics separately. protectedRawSha256 is nonempty and must include all original failed/interrupted/frozen raw files that root requires preserved; enumerate exact files, not directories.

The canonical artifacts/T09.1/full-regression-acceptance.json is intentionally not protected because the existing runner writes its new actual report. Preserve any old canonical report at a historical path and include that historical copy in protectedRawSha256 if required. The driver also copies the initial canonical report into prior-t091-before.json before running and copies the post-full canonical report into this directory even on child failure. It never writes canonical old WB-06 receipts. Keep this run directory out of protectedRawSha256.

## Execution and validation

`node run-frozen.mjs --preflight` validates freeze/HEAD/current complete map/helper/driver/package receipt/protected raw without writes or CIM. Do not run it until freeze.json exists. `node run-frozen.mjs` executes six serial gates: full `--fresh --target-timeout-ms=900000 --window-ms=0 --channel=wb06-final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1`, literal `cmd /d /s /c "pnpm test"`, lint, typecheck, schema:check, build. Each child runs through the existing isolated launcher in a fresh wrapper, with pnpm dependency verification set to warn. A pre-existing status or gate log refuses reuse; use a new driver/run ID for a failed retry.

Bindings are checked before and after each gate and again in final cleanup. Native CIM snapshots require status0, signalnull, no launch error, valid JSON array and zero active matching hosts/repository Python. No native processes are stopped by the driver. Workspace directory equality covers .runtime and its case-engine-recovery/t032-native-fixture children, retaining existing historical names. Cleanup requires launcher0/child0/signalnull/failurenull/removedtrue/managedCacheRemovedtrue. Logs, isolated receipt hashes, source snapshots and status remain in the unique run directory; failure stops remaining gates and status remains incomplete.

The full report must be this invocation's actual six-category passed report, unique channel, zero carried/discarded readings, no failure/pending/crash/cancel/skip, all checks true and matching report source hashes. CATEGORY_NAMES/MEMBERSHIP/CLOSING_CHECK/TEST_ROOTS are imported from the unchanged current categories module, already bound by the complete source map. Each category.members must equal its full declared membership length; its exact targets must equal that membership excluding CLOSING_CHECK. Unique declared files must match a fresh read-only test-directory discovery; uniqueTestFiles/plan discovery and claim counts must match that set. filesMeasured/plannedFiles/attemptedFiles must equal the precise sum of measured membership lengths excluding closing, allowing declared cross-category overlap. Category case/count summaries must also equal their target totals. The full runner's closing contract assertion count is separately extracted from its actual report check detail; it is not assumed to be 20 or 13. Literal pnpm test must report both product and Demo summaries, positive tests, pass=tests and zero fail/cancel/skip; no expected case count is hardcoded.

checks-passed means these six gates passed with the guards. It does not establish WB-06 formal closure or production readiness: formalAcceptance=false, closed=false, productionReady=false, powerLossTested=false remain fixed. Root still owns any separately required closing/review/commit/documentation gates. WB-07 is outside scope.

## Review correction RED evidence

Before changing the validator, a pure extraction of the current assertFullReport function was invoked on the actual existing passed artifacts/T09.1/full-regression-acceptance.json. Only the historical channel/time/source context was supplied for this isolated validator check; no freeze, commands, CIM or acceptance were executed. Result: RED reproduced, AssertionError `99 !== 98` (category.members=99, targets.length=98), reproducer exit0 because the expected rejection was caught. The existing runner's categorySummary records full MEMBERSHIP[name].length, while membersOf excludes CLOSING_CHECK from measured category targets. This establishes the incorrect draft assertion before the correction.

The added `--pure-validator-selfcheck` branch is read-only: it never calls the execution/preflight branch, freezes sources, writes status, invokes CIM, or starts a child. It supplies an explicitly historical report channel/time/source context only to test the pure report validator. Normal execution still supplies the fixed current run channel, external frozen source map, and fresh directory discovery, retaining every frozen execution guard.

GREEN: syntax check exit0; pure validator selfcheck exit0, 9/9 outcomes correct. The actual unchanged passed report is accepted; wrong declared member count, fake member with unchanged total, swapped category members with unchanged global union/count, missing target with coherently adjusted totals, wrong target total, wrong unique file count, wrong case total with coherently adjusted category totals, and duplicate target with unchanged total are all rejected by their intended guard. Actual historical data remains uniqueFiles=409, measuredTargets=414; these values are recorded, not hardcoded. Report SHA256 remains `5ae51cec8d9eedcb8188ec50d6fcae026c08178903c68bed8d78a7933bb467f7`. Reviewed driver SHA256 is `74038a9aa620affe9c35f415f25c3df8c60c7729aad63e587f3f682daa8af836`; root must use the final driver hash when preparing freeze.json. No product/tools source, historical report, freeze, native process, Git or canonical acceptance was changed.
