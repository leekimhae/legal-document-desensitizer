# WB08 P2 process lineage repair implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Repair only the P2 diagnostic's CMD → bootstrap → GUI handoff and reject incomplete closeout evidence.

**Architecture:** Keep process observation separate from a deterministic lineage state machine. Preserve observed identities after bootstrap exit; bind only a unique proven GUI with a window handle. Close and promote success only with complete, non-null, error-free receipts.

**Tech Stack:** Windows PowerShell 5.1/STA, Node.js test runner; synthetic process fixtures only.

**Spec:** User approval dated 2026-11-17 and [P2 retry evidence and next minimum proposal](../../verification/WB08-P2-只读诊断重试-20261117.md).

## Global constraints

- No VM, product launch, new P2 run/manifest/output/claim, business operation, force kill or network change.
- P1 source/verdict, product package and all historical evidence remain unchanged.
- Preserve 89 unrelated working-tree entries; stage only this repair and its tests/documentation; local commit only.
- Existing frozen run01/run02 tests validate their frozen bytes rather than demanding that current canonical P2 source never change.

## Design choices and review focus

Controlled lineage is the approved approach. Retaining the early PID cannot handle the observed handoff; adopting any same-exe window would lose ownership proof. Neither alternative satisfies the scope.

- Capture each node's PID/startUtc/parent/account/session/exe and allowlisted role/argument kind; never persist raw candidate command lines.
- Require a proven parent: overlapping observation, or its verified process handle retained through handoff with child creation no later than actual parent exit. A bootstrap never captured still causes failure; no speculative adoption.
- Reject PID reuse, changed identity, wrong parent, unapproved arguments and ambiguous GUI candidates.
- Do not fix an anchor until a unique owned GUI has a nonzero handle; use this anchor for sampling and normal close.
- Residual provider failure, null arrays, incomplete checks or any closeout error must remain failure, even if an earlier read was empty.

Ruling: retain verified query process handles until closeout rather than relying only on a shared polling snapshot. The portable bootstrap exits immediately after spawning its GUI, so polling can miss that overlap. [Windows PROCESS_INFORMATION](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/ns-processthreadsapi-process_information) documents that the process object and PID remain reserved while handles are open. Read CLR Handle/HasExited/ExitTime through reflection with explicit types; null or getter exceptions never prove a pin. This adds no product launch or guest operation during local tests.

## Tasks

### 1. Local red fixtures

Files: new `tests/product/wb08-p2-lineage.test.mjs`; extend `tests/product/wb08-p2-readiness-host.test.mjs`.

- [x] Prove the current wrong-parent admission and closeout gaps with executable PS5.1/Node fixtures.
- [x] Cover bootstrap exit with GUI alive, wrong parent, PID reuse, multiple candidates and final residual read failure.
- [x] Record expected failures before implementation; preparation failures are not valid bug evidence.

### 2. Minimal tool repair

Files: `tools/wb08/p2-readiness/diagnose.ps1`, `tools/wb08/p2-readiness/prepare.mjs`; adapt affected existing guest/historical binding tests.

Interfaces: `New-P2LaunchState(Launcher, Install, Account, NotBefore)`, `Update-P2LaunchState(State, Snapshot, ObservedUtc)`; snapshot nodes expose only approved identity/role data. `Get-P2CandidateSnapshot(Install)` returns an explicit completed flag, array and error. `assertCloseProof(result)` enforces the same closeout contract on the host.

- [x] Add safe observation and persistent lineage with strict ownership/uniqueness checks.
- [x] Replace fixed-early-PID polling with lineage polling; retain safe lineage in existing receipts without adding a deployment closure file.
- [x] Close only GUI/WINDOW anchors and require complete, error-free residual evidence before success.
- [x] Keep frozen historical source and claims unchanged; update historical tests to use frozen inputs.

### 3. Verify, review and commit

- [x] Run changed lineage/guest/host tests, affected frozen-evidence tests and navigation checks; use no product-running project command.
- [x] Parse full source and generated dispatch texts using PS5.1 Parser::ParseInput with strict UTF-8; run read-only/one-start/one-sample/one-close AST checks, Node syntax, scoped lint and diff checks.
- [x] Review boundary cases independently; verify P1 and historical fingerprints unchanged.
- [x] Update task status, navigation and operation log; stage only repair files and create a local commit.
- [x] Stop. A fresh real P2 measurement requires separate approval and fresh bindings.

Local validation: 116 distinct related cases passed, PS5.1 strict UTF-8 full parse 5/5, Node syntax/scoped lint/diff checks and independent review passed. All 216 protected inputs and 89 unrelated status entries were retained. No live run was authorized or dispatched. The final step is recorded by this plan’s local Git commit.
