# WB08 P2 parent rejection diagnostics implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Preserve the three PARENT_UNPROVEN branches and safe rejected identities without changing admission or performing another measurement.

**Architecture:** Attach a first-rejection snapshot to the existing lineage state and final result. Project only typed identity fields; annotate existing cached pin and returned exit evidence. All diagnostics are best effort and must preserve the original error code.

**Tech Stack:** Windows PowerShell 5.1/STA; Node test runner with synthetic inputs and controlled AST excerpts.

**Spec:** User approval of the local minimum patch on 2026-11-17; [third P2 gaps](../../verification/WB08-P2-第三次只读诊断-20261117.md).

## Constraints and choices

- No VM/product, fresh P2 run/manifest/output/claim or source availability probe.
- Do not change P1, product files, old01/02/03 evidence, the three rejection predicates, their evaluation order or their error code.
- Keep 89 unrelated working-tree entries; stage only this patch/tests/docs and commit locally without pushing.
- Retain mainPid/startedUtc/parentPid/account/session/exe/role/argumentKind/handle. Never copy CommandLine, Value, appName or unknown objects into the new diagnostic.
- Cached pin evidence is labelled CACHED_AT_LINEAGE_OBSERVATION. A null Get-P2PinExitUtc result means only that the function returned null; it does not prove the parent was running.
- Branch1/2 do not read exit time; label NOT_EVALUATED. Branch3 consumes the existing computed result and never calls the provider again.
- Snapshot parent candidates can be unvalidated: allowlist scalar fields, mark their source and keep accepted lineage ahead of duplicate snapshot rows.
- Clone the first rejection, preserve it through receipt serialization, and record diagnostic capture failures without masking PARENT_UNPROVEN.

## Tasks

### 1. Executable red cases

- [x] Add `tests/product/wb08-p2-parent-diagnostics.test.mjs`: missing/nonunique parent, child before parent, both temporal-proof failures, missing bootstrap bridge, privacy and receipt retention.
- [x] Observe original PARENT_UNPROVEN plus missing diagnostics before changing the implementation; do not count preparation errors as valid red evidence.

### 2. Minimum P2 patch

- [x] Modify only `tools/wb08/p2-readiness/diagnose.ps1`: pure scalar projection, best-effort first-rejection capture and direct result retention.
- [x] Keep New/Update lineage, sampling/verdict and closing behavior unchanged outside those added diagnostics.
- [x] Adapt only historical03's canonical baseline in `wb08-p2-third-binding.test.mjs` to the immutable AED snapshot; retain current P1/helper byte checks.

### 3. Verification and handoff

- [x] Run new diagnostics cases and related lineage/guest/frozen-evidence checks; no project command that launches products.
- [x] PS5.1 strict UTF-8 full parse source and dispatch texts; verify no new provider/event queries, unchanged guard predicates and one-launch/sample/close AST limits; Node syntax/scoped lint/diff checks.
- [x] Independently review diagnostic purity, privacy, source labels and first-error retention; verify 372 protected inputs unchanged.
- [x] Update status/navigation/log, stage only this patch, create local commit and stop before any source availability probe.

Verification: 17 diagnostics + 41 lineage + 18 guest + 1 changed historical assertion + 5 navigation = 82 distinct passing cases; no failures/skips. PS5.1 full parse 5/5; three predicates, ten core functions and provider/action counts unchanged; 372 protected inputs retained. Independent review passed. This plan is delivered by the corresponding local Git commit; no source availability probe was executed.
