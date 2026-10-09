# WB-06 Bounded Preparation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete WB-06 with bounded case preparation that fits the existing one-shot module grant, then verify a fresh source-bound candidate.

**Architecture:** Compute the case preparation budget and module TTL together in engine-session.ts. Ordinary case jobs receive 120000ms preparation; longer jobs use the remaining part of the existing 900000ms grant ceiling, with at least the original 60000ms preparation. The shared supervisor and grant implementation remain unchanged; no renewal is added.

**Tech Stack:** TypeScript, Node 24 native test runner, Electron, Windows SidecarHost and PathGrantService, pnpm.

**Spec:** The approved in-chat WB-06 design (2026-10-09), reproduced below for executors. The user explicitly approved the product change, fixture update, boundary tests, package rebuild/actual prerequisites, new fresh six-category regression, pnpm test and static checks.

## Global Constraints

- Reuse the existing checkout at `C:\Users\29628\Desktop\2026案件脱敏软件`; starting HEAD c42e16910e1af52ce8b6e6713dc98088eda755cb, runtime source baseline b10e6ef.
- For valid integer workerTimeoutMs in 1..840000, prepareTimeoutMs=min(120000,900000-workerTimeoutMs); moduleGrantTtlMs=workerTimeoutMs+prepareTimeoutMs. Validate invalid input; do not clamp an invalid worker configuration into a valid grant.
- Preserve the existing PATH_INVALID rejection category for invalid/over-cap module timing configuration. No public protocol or schema changes.
- Keep the shared supervisor default 60000ms, native Mutex 60000ms, worker request timeout, terminal exit 5000ms, terminate grace 15000ms and case cleanup 120000ms unchanged.
- Grant timing starts before staging and supervision; TTL alignment does not promise full remaining worker budget after expensive staging. Expiry still revokes and refuses; no renewal or ACL reach expansion.
- Scope product edits to engine-session.ts and test fixture case-engine-chain.mjs, plus existing related tests. No edits to PathGrantService, shared supervisor, NativeHost, GPU/window settings or outer acceptance budgets.
- Root alone runs native/GUI/ACL acceptance and commits explicit owned paths; agents may run pure tests. Preserve historical dirty/untracked files. No GitHub sync.
- Preserve c42e169 checkpoint and all raw failed/interrupted evidence. Changed product source invalidates reuse of the old successful full as new-source acceptance.
- During formal source-bound acceptance do not edit source, rebuild or mutate bound documentation. Final status updates use unbound documents only; leave the main product task book unchanged.
- WB-06 closure requires all required commands exit0, current sources/payload, cleanup, no unexpected skip/cancel/timeout, independent review and local commit. productionReady=false, powerLossTested=false; WB-07 not started.

## Review Focus

- Preparation arriving after 60s but before its new finite bound must run exactly once; no worker before prepared.
- Preparation exceeding its bound must not run even when prepared arrives later; cleanup succeeds before TIMEOUT, incomplete cleanup remains ISOLATION_REQUIRED.
- A long or invalid worker budget must not silently extend the 900000ms grant ceiling or lose the existing supported 840000ms maximum.
- Cancellation, expiry and revoke failures retain refusal and recovery evidence, even during preparation.
- Preparation time must not consume/reset the worker conversation budget; grant expiry from earlier staging remains an independent enforced boundary.

### Task 1: Implement and prove the bounded timing policy

**Files:**
- Modify: desktop/electron/case/engine-session.ts (budget helper, grantModule TTL and superviseConversation hook).
- Modify: tests/product/fixtures/case-engine-chain.mjs (prepareSid spawnSync timeout 120000ms only).
- Test: tests/product/case-engine-refusal-contract.test.mjs (policy and invalid boundary cases).
- Test: tests/product/sidecar-supervisor.test.mjs (controlled host with case policy, lifecycle and finite-clock behavior).
- Evidence/ledger: artifacts/WB-06/prepare-fix-20261009/ (RED/GREEN logs, decisions and review).

**Interfaces:**
- Export `caseEngineBudgets(workerTimeoutMs: number): {prepareTimeoutMs: number; moduleGrantTtlMs: number}` from engine-session.ts.
- Compute once for a job and supply that same result to grantModule and superviseConversation. Invalid inputs must use existing PathError('PATH_INVALID') behavior, not a new public error code.
- prepareSid remains `(jobId,installRoot,recoveryRoot)=>sid`, with the same synchronous host.prepare/EOF exchange, no retry.

- [x] Write failing policy tests for 60000→120000/180000; 180000→120000/300000; 780000→120000/900000; 780001→119999/900000; 800000→100000/900000; 840000→60000/900000; reject 840001 and invalid values.
- [x] Run and save RED; ensure the intended missing behavior is the cause, not a setup/import/native error.
- [x] Add controlled lifecycle cases: delayed prepared within bound, over bound no host.run/request, worker budget starts on started, preparation cancellation, grant-expired onPrepared refusal/cleanup and revoke/cleanup failure precedence. Use a virtual clock/controlled host, not two-minute real sleeps.
- [x] Implement the smallest approved policy and fixture change; keep all other deadlines and security boundaries.
- [x] Run affected pure suites, existing PathGrant related contract coverage as appropriate, lint/typecheck/schema/build; root executes affected original native flow with separate diagnostics if needed.
- [x] Independently review spec compliance and quality; fix concrete failures via RED/GREEN.
- [x] Update unbound verification/operation records, explicit local candidate commit, record new source inventory before formal acceptance.

### Task 2: Refresh actual evidence and complete new-source acceptance

**Files:** existing tools/wb05 and tools/regression orchestrators; new execution artifacts only; final unbound WB-06 verification/WorkBuddy status/README/operation log.

**Interfaces:**
- Current package verifier must accept actual regenerated package evidence with 303+ current source bindings, actual runtime payload and current ZIP, not edited hashes.
- New formal driver must accept current candidate HEAD and actual source inventory (re-enumerate changes), preserving all historical run receipts.

- [ ] Rebuild the runtime and package, preserve old prerequisite evidence, refresh affected real-window/package acceptance and check clean process/journal/lease state.
- [ ] Run only required targeted evidence contracts before expensive full acceptance; preserve any failures and fix their actual causes.
- [ ] Freeze candidate; execute fresh six-category full with unique run ID, no carried readings, then independent literal pnpm test and lint/typecheck/schema/build.
- [ ] Verify exit/signal/counts/skip/cancel/timeout/crash/source/payload/cleanup and original evidence preservation; run separate closing contract if required by the existing suite.
- [ ] Fresh-context final review, update only unbound completion documents when every gate passes, documentation checks, explicit local closeout commit and final verification.
- [ ] Report local Windows synthetic acceptance only; retain productionReady=false and powerLossTested=false.

## Execution Ledger

- Setup: approval received; c42e169 checkpoint independently reviewed, raw artifacts staged byte-identically. Existing historical dirty files retained.
- Ruling: reuse the attached checkout and preserve its paused/historical artifacts; no additional worktree needed for this tightly scoped continuation.
- Preflight ruling: the four proposed source changes intersect the current WB-05 package binding, while security/IPC/shell, T03.2 and T09.2 source tables do not intersect. Refresh the actual candidate package after rebuilding; retain those unchanged actual prechecks. Historical v1 receipts and frozen pins remain historical and are never rebound.
- Policy RED: implementer recorded 18 intentional failures for missing caseEngineBudgets behavior, with no import/setup/native error; root still owns native execution.
- Task1 pure GREEN: 41/41, exit0; independent task review spec/quality passed. Lifecycle RED7 also intentionally failed on missing policy entry, so only GREEN establishes lifecycle execution; no claim of seven separately reproduced old regressions.
- Root preflight: lint/typecheck/schema/build each exit0; real path-grants 33/33, child0/cleanuptrue. Original wrapper source guard incomplete because rebuilt Vite chunk names replaced old fixed entries; raw driver/status retained.
- Ruling: generated payload names must be dynamically enumerated for a rebuilt candidate. The new inventory excludes prior fixed out paths; independent postclosure verifies 1319 current entries, only17 main/preload/renderer build changes, other product/native source stable, oldraw intact, native0/workspaceequal/ownedTempsabsent. Existing passed commands are not repeated.
- Root native target: original v1 regional chain completed 13:21:24.553–14:03:13.541 UTC, selected/pass1/1, fail/cancel/skip/todo0, child/launcher0, signalnull, owned recovery and Temp/cache cleanup complete. Source1319 equal, oldraw equal, native0/workspaceequal. This binds c42 HEAD plus the scoped working-tree repair bytes, pending same-byte candidate commit; formalAcceptance=false/closed=false.
- Driver review: corrected the separate closing-contract membership/target count error before execution, RED99!==98, read-only validator GREEN9/9, syntax0, fresh read-only review clear. No new-source full or package success claimed.
- Candidate: local commit 25c8ba0fb7f13c3ad05472ac21f4b70aac44cb71, 53 explicitly scoped files; staged bytes equal working bytes, navigation3/3, diffcheck0. Source inventory before/after commit remains1319/0159a9ad...46b55, matching the native target. All266 committed WB-06 artifact bytes verified against Git blobs.
- Package startup a7d684bb: incomplete before archive/build/native, steps=[], no ZIP move. A legitimate historical empty append log was rejected by the artifact path helper's size>0 requirement. All266 protected files/source map unchanged; original status/driver/launch raw retained. New scope7fea9ea2 separates ordinary protected bytes (including zero) from nonempty actual ZIP/JSON/PNG, with final artifact-only9/9 GREEN, syntax0 and independent review passed; root real-input preflight pending. OS-inspection mocks are limited to the unit invocation and have no CLI entry. No product change or native retest is required for this artifact-only correction.
