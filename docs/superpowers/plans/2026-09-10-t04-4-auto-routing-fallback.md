# T04.4 Auto Routing and Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add deterministic PDF quality sampling, a Main-owned two-engine routing workflow, durable route history, and lawyer-operated automatic or forced retries.

**Architecture:** A new `DocumentRoutingService` composes the existing MarkItDown and MinerU services without weakening either boundary. A small ordinary-sidecar sampling method emits source-bound metadata; Main decides the route, executes at most two distinct engines under one deadline, and commits a strict immutable route record. Workspace IPC exposes only material IDs and public summaries to a new recognition panel.

**Tech Stack:** Electron 44, React 19, TypeScript 5.9, Zod 4, Python 3.12, C# native host, Node test runner, Playwright/Electron acceptance.

**Spec:** `docs/superpowers/specs/2026-09-10-t04-4-auto-routing-fallback-design.md`

## Global Constraints

- MinerU remains restricted to SHA-256 values in `references/mineru/ocr-policy.json`; every public route result is `productionReady:false`.
- Automatic mode samples pages `[1, ceil(n/4), ceil(n/2), ceil(3n/4), n]`, sorted and deduplicated, and runs each engine at most once.
- Sampling and attempts share one caller deadline. Cancellation never falls back.
- Security, integrity, source-change, invalid-request and isolation failures never fall back.
- Route records contain no document text or absolute paths and never overwrite older records or artifacts.
- T04.5 scoring, T05 findings, T06 block editing/review and Agent publication remain out of scope.
- Every behavior follows red-green TDD. Each completed implementation group gets a local commit; no GitHub push.

---

### Task 1: Deterministic PDF sampling in the ordinary sidecar

**Files:**
- Modify: `desktop/shared/pdf-routing-contract.ts`
- Modify: `desktop/shared/sidecar-contract.ts`
- Modify: `desktop/electron/ipc/sidecar-codec.ts`
- Modify: `desktop/electron/sidecar/service.ts`
- Modify: `desktop/native/SidecarHost.cs`
- Modify: `python-core/desensitizer_core/markitdown_adapter.py`
- Modify: `python-core/desensitizer_core/sidecar_worker.py`
- Modify: `python-core/tests/test_pdf_quality.py`
- Modify: `python-core/tests/test_sidecar_worker.py`
- Modify: `tests/product/pdf-routing.test.mjs`
- Modify: `tests/product/sidecar-native.test.mjs`

**Interfaces:**
- Produces: `samplePageNumbers(pageCount:number):number[]` and Python `_sample_page_numbers(page_count)` with identical output.
- Produces: sidecar method `document.sample-pdf`, output file `pdf-sample.json`, and `pdfSampleResultSchema`.
- Produces: `SidecarService.samplePdf({workspaceId,materialId,timeoutMs}, options)` returning the validated sample plus child `jobId`.

- [ ] **Step 1: Write failing sampling-policy tests**

Add literal cases to Python and TypeScript tests:

```ts
assert.deepEqual(samplePageNumbers(1), [1]);
assert.deepEqual(samplePageNumbers(4), [1, 2, 3, 4]);
assert.deepEqual(samplePageNumbers(20), [1, 5, 10, 15, 20]);
assert.equal(preferredPdfEngine(samplesWith('NO_TEXT_LAYER')), 'mineru');
assert.equal(preferredPdfEngine(cleanSamples), 'markitdown');
```

Assert that the sample JSON contains exactly `policyVersion:'pdf-route-v1'`, `pageCount`, sorted unique `samplePages`, bounded page metrics, aggregated reasons, `preferredEngine`, and `sourceSha256`; reject unknown fields and mismatched totals.

- [ ] **Step 2: Run the new tests and capture the expected red result**

Run the two focused Python files with the fixed ordinary runtime and the named Node tests. Save concise output to `artifacts/T04.4/task1-red.log`. The failure must name the missing sample API or method, not a fixture/setup error.

- [ ] **Step 3: Implement sampling without extracting unselected pages**

Factor one-page metric extraction from `_pdf_quality`, then implement:

```python
def _sample_page_numbers(page_count):
    values = (1, math.ceil(page_count / 4), math.ceil(page_count / 2),
              math.ceil(3 * page_count / 4), page_count)
    return sorted(set(values))
```

Open the verified PDF once, inspect only selected `pdfplumber` pages, preserve encrypted/invalid/200-page failures, and write `pdf-sample.json` through the existing exclusive commit path. Do not call MarkItDown or include extracted text in the sample.

- [ ] **Step 4: Extend protocol and native validation**

Add the strict request/result union branches, method-specific progress order, C# request/result checks, and trusted source hashes. `SidecarService.samplePdf` must use the same material lookup, identity, read-only grant, native cleanup and source-hash verification as `convert`, while validating the sample file hash and strict JSON before return.

- [ ] **Step 5: Run Task 1 green verification and commit**

Run focused Python, protocol, native request rejection, TypeScript and lint checks. Save `artifacts/T04.4/task1-green.log`, then commit only Task 1 files and generated IPC schema with message `feat: add deterministic PDF route sampling`.

---

### Task 2: Main routing coordinator and immutable attempt records

**Files:**
- Create: `desktop/shared/routing-contract.ts`
- Create: `desktop/electron/sidecar/route-record-store.ts`
- Create: `desktop/electron/sidecar/document-routing-service.ts`
- Create: `tests/product/document-routing.test.mjs`
- Create: `tests/product/route-record-store.test.mjs`

**Interfaces:**
- Consumes: `SidecarService.samplePdf`, `SidecarService.convert`, `MineruOcrService.convert`.
- Produces: `routeModeSchema = z.enum(['auto','force-markitdown','force-mineru'])`.
- Produces: `DocumentRoutingService.route(input, options)` and `list(workspaceId)`.
- Produces: immutable internal `route.json` and public `routeSummarySchema`.

- [ ] **Step 1: Write failing contract and orchestration tests**

Use injected dependency interfaces, real schemas and temporary `WorkspaceStore` data. Cover:

```ts
await router.route({workspaceId, materialId:textPdf, mode:'auto', timeoutMs:30_000});
assert.deepEqual(calls, ['sample', 'markitdown']);

await router.route({workspaceId, materialId:scanPdf, mode:'auto', timeoutMs:30_000});
assert.deepEqual(calls, ['sample', 'mineru']);

await router.route({workspaceId, materialId:textPdf, mode:'auto', timeoutMs:30_000});
assert.deepEqual(calls, ['sample', 'markitdown', 'mineru']);
```

The third case injects a recoverable MarkItDown error. Separate tests prove no fallback for cancellation/security errors, no third attempt, one shared deadline, forced single-engine behavior, MarkItDown handoff handling, concurrent request rejection, and `close()` cancellation.

- [ ] **Step 2: Run coordinator tests and capture red output**

Run only the two new Node test files and save `artifacts/T04.4/task2-red.log`. Confirm failures are caused by missing schemas/services.

- [ ] **Step 3: Implement strict route schemas**

Define attempts as `{engine,status,jobId,errorCode?}` with `engine` restricted to `markitdown|mineru` and `status` to `succeeded|failed|quality-rejected`. Define the record with schema version 1, policy version, identities, mode, sample or null, 1–2 unique attempts, final status, final engine, optional artifact `{jobId,output,sha256,bytes}`, and `productionReady:false`. Add a super-refinement that rejects impossible success/failure combinations and any artifact on failure.

- [ ] **Step 4: Implement the record store**

Create a UUID route directory under `02_解析中间产物`, inspect the parent and directory with `NativePathBroker`, and submit `route.json` via `writeNew`. On list, enumerate at most 1024 UUID job directories, ignore ordinary child jobs without `route.json`, require a single route file in a route directory, bind workspace/material/source hashes to `importedInputs`, and validate every referenced child artifact/receipt. Return only public summaries.

- [ ] **Step 5: Implement bounded orchestration**

Use an absolute monotonic deadline and calculate each child timeout from its remainder. Map sample reasons to the first engine, keep a `Set` of attempted engines, and consult one explicit recoverable-code set. Forced modes bypass sampling and never fall back. Persist a final record after all child cleanup; a failure to persist is a route failure and blocks further work until recovery. `recover()` calls both child recoveries and validates route enumeration idempotently.

- [ ] **Step 6: Run Task 2 green verification and commit**

Run both new tests plus existing `pdf-routing`, `mineru-ocr`, `sidecar-service`, path-grant and crash-recovery tests. Save `artifacts/T04.4/task2-green.log`, then commit Task 2 files with message `feat: coordinate bounded document engine fallback`.

---

### Task 3: Workspace IPC and lawyer retry interface

**Files:**
- Modify: `desktop/shared/workspace-contract.ts`
- Modify: `desktop/shared/workspace-client.ts`
- Modify: `desktop/electron/workspace/workspace-controller.ts`
- Modify: `desktop/electron/workspace/register.ts`
- Create: `desktop/renderer/src/RecognitionPanel.tsx`
- Modify: `desktop/renderer/src/App.tsx`
- Modify: `desktop/renderer/src/shell-model.ts`
- Modify: `desktop/renderer/src/styles.css`
- Modify: `tests/product/workspace-ipc.test.mjs`
- Modify: `tests/product/ipc-contract.test.mjs`
- Modify: `tests/product/renderer-shell.test.mjs`

**Interfaces:**
- Adds workspace actions `list-routes` and `route-material`.
- `route-material` accepts only `materialId`, `mode`, and `timeoutMs`; response optionally carries strict `routes` and one `route` summary.
- `RecognitionPanel` consumes `workspace`, shares parent busy state, and invokes only `window.caseWorkspace.request`.

- [ ] **Step 1: Write failing IPC and UI tests**

Assert invalid modes, non-UUID IDs, missing timeouts, response/request mismatches and renderer-gone cancellation. Render the panel with a fake bridge and prove PDF rows expose exactly `自动重试`, `强制 MarkItDown`, `强制 MinerU`; non-PDF rows omit MinerU; actions are disabled while busy; failure focus lands on the material result; public DOM contains no drive-letter path, `ocr.json`, or raw block text.

- [ ] **Step 2: Run UI/IPC tests and capture red output**

Run the three named Node tests and renderer typecheck, saving `artifacts/T04.4/task3-red.log`. The expected failures must be missing actions/component/availability, not snapshots unrelated to T04.4.

- [ ] **Step 3: Wire Main-owned routing through workspace IPC**

Extend `createWorkspaceController` with a narrow routing dependency `{route,list}`. Preserve sender trust, active workspace binding, request replay protection, one-operation busy behavior and `alive()` checks before and after long calls. In `register.ts`, construct one `DocumentRoutingService`, bind its lifetime once, and recover it at startup instead of independently recovering duplicate child services.

- [ ] **Step 4: Build the recognition panel**

On the recognize stage, reload imported documents and route summaries when the workspace changes. Render material name/type, latest route state, sampled pages/reasons, attempt order and final engine. Button clicks are the only processing trigger. Use a live flag to ignore late results after unmount/navigation, restore focus to a per-material status element, and show workspace message plus stable code on error.

- [ ] **Step 5: Run Task 3 green verification and commit**

Run the focused UI/IPC tests, both TypeScript projects, lint and schema export/check. Save `artifacts/T04.4/task3-green.log`, then commit with message `feat: expose lawyer-controlled parsing retries`.

---

### Task 4: Real routing acceptance, visual evidence and delivery

**Files:**
- Create: `tools/acceptance/run-document-routing.mjs`
- Create: `tools/acceptance/run-routing-window.mjs`
- Create: `tests/product/document-routing-acceptance.test.mjs`
- Create: `artifacts/T04.4/`
- Create: `docs/verification/T04.4-自动路由与回退验收.md`
- Modify: `README.md`
- Modify: `docs/产品设计与分阶段任务书.md`
- Modify: `docs/项目导航.md`
- Modify: `docs/操作日志.md`
- Modify: `demo/tests/demo-contract.test.mjs`

**Interfaces:**
- Real acceptance consumes the fixed T03.4 text PDF and T04.3 allowlisted scan PDF.
- Evidence records source hashes, engine order, immutable route IDs, child output hashes, cleanup/profile status, retry history, and current production source hashes.

- [ ] **Step 1: Write the acceptance contract test first**

Require `artifacts/T04.4/routing-acceptance.json` to prove: text auto→MarkItDown, scan auto→MinerU, forced MarkItDown, forced MinerU, automatic retry with a new route ID, old route bytes unchanged, one controlled fallback, no third attempt, recovery twice, no process/profile/journal leak, and unchanged source hashes. Require the window evidence and screenshot to bind the current Renderer/Main source hashes.

- [ ] **Step 2: Run acceptance contract and capture red output**

Save the missing-evidence failure to `artifacts/T04.4/task4-red.log` before writing the runners.

- [ ] **Step 3: Run real process acceptance sequentially**

Build trusted hosts after source freeze. Never run two MinerU models concurrently. Execute text and scan routes, forced modes, controlled recoverable fallback, cancellation/close and two recoveries. Verify all child processes are gone, AppContainer mappings absent, recovery journals empty, route files immutable, and runtime/model/source bytes unchanged. Preserve failure evidence; delete only exact owned synthetic temporary roots after checking for links.

- [ ] **Step 4: Capture and inspect the actual interface**

Seed a synthetic workspace, open the real Electron recognition stage, exercise automatic and forced retry states, navigate by Tab, and capture 1366×768 plus a narrow viewport if layout changes. Verify labels, focus, busy state, reasons, history, no overflow and no private paths. Store screenshot and JSON evidence in `artifacts/T04.4`.

- [ ] **Step 5: Request independent code review and fix confirmed findings**

Give the reviewer the approved spec, plan, base SHA `ce3a255`, current diff, focused green logs and real evidence. Fix every Critical/Important finding with a new red-green cycle; rerun only affected checks and obtain a scoped re-review.

- [ ] **Step 6: Run final verification once**

Run typecheck, lint, IPC schema check, production build, affected native/window acceptances, all product tests and all Demo tests. Record counts, commands, durations and source hashes in `artifacts/T04.4/verification.json`; do not relabel cached passes after source changes.

- [ ] **Step 7: Update delivery documents and commit**

Mark T04.4 complete only after real and full verification are green; advance the roadmap to T04.5 while retaining `productionReady:false`. Document fixed sampling, fallback allow/deny sets, UI controls, evidence and limitations. Run roadmap/navigation tests and `git diff --check`, verify staged hash-bound files equal tested bytes, then commit with message `feat: complete T04.4 automatic routing and retries`. Do not push.
