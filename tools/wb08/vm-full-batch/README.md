# WB08 VM import/parse phase driver

This is a separate QA entry for the fixed R4 candidate and 2026-11-13 VM. It does not modify the portable software or the old journey runners. It is not G, full regression, a native chooser test, or complete functional acceptance.

## 2026-11-14 authorized bounded continuation

The user authorized continuing with a total ceiling of five attempts, including the already-consumed d843 attempt as number 1. New manifests bind `attemptLimit: 5` and `attemptNumber: 2..5`; `attemptBudget: 1` still means one submission for that particular run. The host appends numbered scan ledgers without modifying the original ledger, and the guest uses matching numbered reservation paths. New UUIDs do not reset this count. The existing legacy mode remains single-use.

Root binds each concrete run to the same original five-attempt user instruction, reviews its exact manifest and commits consumed evidence before submission. No additional user confirmation is required within that authorized ceiling. A failed attempt remains consumed; diagnose and observe the previous task before progressing to the next number. Product timeouts and all overall acceptance gates remain unchanged.

The R4 full carrier has actual read-back SHA256 `06fdc20782ea88567447defe24a88b605433cdf91bb997144ea13be0f96ae379`. Its software manifest is `8f2c89...d997`, MineruHost is `4869a8...1789`, OCR policy is `88ad3e...950c6`; native build source is `1eb769...c38`. Business Main/renderer and the three journey helpers remain bound to `5c1108ac...9485`. All scope constants are fixed in `policy.mjs`; there is no identity/root/hash override argument.

## Runtime files to package

Preserve these relative paths from the repository:

- `tools/wb08/vm-full-batch/main.mjs`
- `tools/wb08/vm-full-batch/policy.mjs`
- `tools/wb08/vm-full-batch/flow.mjs`
- `tools/wb08/vm-full-batch/token-proof.ps1`
- `tools/wb08/vm-full-batch/package.json`
- `tools/portable/journey/ui-controls.mjs`
- `tools/portable/journey/ui-ipc-observer.mjs`
- `tools/portable/journey/capture-page.mjs`

The last three files must retain the hashes in `HELPERS` and match source commit `5c1108ac230d6e3c8e6edec9a8ff2bd92559b485`. No npm packages, development Node/Python, old journey main, or engine journey script are needed in the VM. Use only the fixed candidate's Electron binary, with `ELECTRON_RUN_AS_NODE`, `ELECTRON_RENDERER_URL`, and `T011_SMOKE` removed before launch. The driver also clears these inherited variables before importing production Main.

The QA package's `main` is `./main.mjs`; `wb08CandidateIdentity` separately pins the real candidate's name/version/productName and `main: ./out/main/index.js`. The candidate package itself is never edited.

## Binding required before execution

The entry accepts only `--wb08-run-manifest <file> --wb08-run-sha256 <sha256>`. The caller independently reviews and fixes that manifest and its hash before any actual run.

Required manifest properties are defined and validated in `validateRunManifest()`:

- `schemaVersion: 1`, the exact `task`, UUID-v4 `runId`, source commit and candidate/manifest/new-scan hashes from `SCOPE`.
- `attemptBudget: 1`, `phase: import-parse-only`.
- `hostBudgetReceiptPath` and `hostBudgetReceiptSha256`: guest path and exact byte SHA of the original host-consumed budget receipt copy. Minimum receipt JSON: `{schemaVersion:1,runId,candidateZipSha256,scanSha256,consumedBeforeLaunch:true}`. If `task` is present it must equal `SCOPE.task`. Run/candidate/scan must match this manifest and fixed scope.
- `inputs`: exactly the seven `MATERIALS` rows, each with `group`, `relativePath`, `bytes`, and `sha256`. Reviewer-only truth is not an input.
- `driverFiles`: SHA256 for precisely `main.mjs`, `policy.mjs`, `flow.mjs`, `token-proof.ps1`, and `package.json`.
- `deadlines`: explicit observation bounds `startupMs`, `actionMs`, `positiveBatchMs`, `negativeBatchMs`, `shutdownMs`. These do not alter production timeouts. Production's real auto batch request must still contain `timeoutMs: 840000`.
- `prerequisites.selfcheck`, `native`, `nativeWorker`, `nativeWrapper`: exact paths and original-byte SHA256 from `PREREQUISITES`. The first is the actual R4 `DEPLOYED_NOMODEL_PACKAGECHECK_PASS` report, including ordinary token, natural exit 0 and all 30,447 payload hashes. The other three are original Run03 report/worker/wrapper bytes copied into `results/prerequisites-r4/`; require the matching R4 software/Host/policy, no-model lifecycle, natural host/worker exit 0, complete capture, empty recovery, successful task cleanup and no retry. A PENDING report, old A4 selfcheck, forced termination or a mismatched receipt is rejected.
- `prerequisites.network`: JSON evidence `path`, SHA256 and an explicit `declaredStatus`: `NETWORK_UNVERIFIED`, `RULES_ONLY`, or `REVIEWED_APP_DENIAL_EVIDENCE`. The declaration is recorded as caller supplied; it does not promote offline acceptance.

The actual Electron process is checked using read-only token APIs before production Main loads. It must belong to the fixed user, have no elevation or active administrator role, medium integrity, and interactive session 1. Membership in the Administrators group by itself is not rejected. The PS5 producer suppresses its own module progress; stdout, stderr and exit metadata are reserved with exclusive creation, saved and synchronized before parsing. Every nonempty stderr, including whitespace, remains a hard failure with its original bytes preserved.

## Execution and evidence boundaries

Before production Main loads, the VM workspace root must be absent/empty or contain only the known plain, non-reparse runtime directories with an explicitly observed zero immediate-child count. After boot the known runtime directories and this run's owned UUIDs are permitted. Unknown entries, `.v2-creation-*`, foreign UUIDs, nonempty preboot runtime directories and missing child-count observations are refused. Existing output contents, run directories or this attempt's reservation markers are refused. Protected V2 manifests are not decrypted.

The host must complete read-only candidate/sample admission **before** consuming its budget. It then creates an exclusive consumption ledger outside the VM, commits that host evidence locally, transfers the receipt's original bytes and fixes the receipt SHA before launch. VM snapshot rollback does not restore this host budget. The host launcher must never replay a consumed run or automatically issue a new budget. The guest verifies the receipt copy's hash and bindings; it cannot prove the live host ledger state or replace that external launch gate. Rolling back a VM can roll back guest markers and copies, so the guest marker alone is insufficient. A consumed host budget remains consumed even if a later preflight fails.

`host-budget.mjs` is the physical-host consumption boundary. `plannedReceiptBytes()` only computes proposed bytes. `consumeAndSubmit()` requires approval bound to the exact run UUID and manifest SHA, writes a `wx`/fsync ledger keyed by scan rather than run UUID, and preserves it on every later failure. Its seal port must locally commit both ledger and original receipt bytes, returning the commit and their exact SHA values; the submission port is called once only after those bindings are checked again. That port must return `{accepted:true}` only when the remote launch was accepted; a resolved rejection also fails closed. The host integration, reviewed admission and genuine user authorization remain the caller's responsibility. Fixture tests use independent temporary directories and never the real host budget directory.

The driver independently checks the R4 candidate's `references/mineru/ocr-policy.json` against both its fixed `88ad3e...950c6` digest and portable manifest, and verifies the actual fixed `4869a8...1789` MineruHost bytes. Its synthetic-only allowlist must admit the new scan. The pure `validateCandidateOcrPolicy()` also serves the host's pre-consumption check. The old A4 policy does not admit `b5d6b2c4...5296ba` and remains refused. The candidate policy is never edited by the driver, and unknown inputs, scope or productionReady changes remain rejected.

Both cases use delivered DOM controls for creation and import. Each native chooser answer is a single exact rule, recorded as `arranged: true, nativeUiVerified: false`. Unexpected chooser calls are recorded and rejected. Native chooser operation remains unverified.

The driver reserves the global positive once marker with exclusive creation and file synchronization after actual six-material import, before clicking the delivered `parse-pending` button. The marker binds candidate/run/new-scan/host-receipt hashes and actual workspace/material IDs. It is the second layer and is never reset or deleted. The negative has a separate exclusive reservation. There is no automatic retry or same-label replacement case.

R4 uses separate case labels, publish roots and evidence directory. The original guest once paths and host scan ledger remain preserved; the authorized five-attempt mode appends numbered markers and ledgers. Rebinding a candidate or UUID alone never grants a new budget. The network group is `WB08-VM-R4-20261113-A1`, while the caller may continue to declare `NETWORK_UNVERIFIED` for an authorized ordinary network test. Neither this declaration nor arranged chooser responses certify offline operation or native picker UI.

Only the delivered auto batch button starts parsing. The driver does not call `route-material`, force an engine, modify production deadlines, or substitute a controller. It observes production monitor responses; it reads final routes through the unchanged public bridge only after the batch is terminal. Both groups require `batch.state === completed` with no batch error; failed/cancelled batches stop even if every item is terminal. All positive members and real routes/jobs must succeed. The fixed corrupt PDF's error whitelist contains only production `INVALID_PDF`. All other errors, including `MARKITDOWN_RUNTIME_INTEGRITY`, `PROTOCOL_ERROR`, `MEMORY_LIMIT`, `RESOURCE_LIMIT`, `FORBIDDEN` and unknown codes, are explicitly not expected. A final `INVALID_PDF` cannot hide another failed attempt's infrastructure error. Evidence is retained for review and never promotes overall acceptance.

Each run writes `events.jsonl`, page captures and `result.json` under `SCOPE.evidenceRoot/<runId>`. The transcript preserves actual source hashes, route IDs, attempt job IDs, durations, batch members and monotonic observation times; it does not invent missing job or content fields. A positive failure stops later steps without retry and leaves the negative unexecuted.

Shutdown uses `window.close()` and production `app.quit()`. The driver records window/quit/process-exit events and never calls `app.exit()` or `process.exit()`. A shutdown deadline records failure without forcing an exit. The external caller must still verify the process terminal and any required native cleanup; window closure is not ACL/lease cleanup or power-loss evidence.

The successful phase result is `IMPORT_PARSE_OBSERVED_REVIEW_REQUIRED`. Every overall functional/offline/formal/distribution/production gate remains false. Content review, recovery's native password prompt, signatures, actual network denial, system DPI and remaining acceptance matrices are separate work.

## Preparation checks performed without the VM

`tests/product/wb08-vm-full-batch.test.mjs` tests pure policy and a synthetic flow port. It never imports the Electron main, invokes token APIs, starts the candidate, runs OCR or executes G/full. The root task owns final review, run binding, broader required checks and the phase commit.
