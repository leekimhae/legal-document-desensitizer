# WB-06 bounded preparation implementer report

Status: scoped implementation ready for independent review and root-owned gates. No commit, staging, push, native/GUI/ACL/build/full test execution was performed by this agent. Starting HEAD: c42e169; original runtime baseline: b10e6ef.

## Exact change scope

- `desktop/electron/case/engine-session.ts`: export `caseEngineBudgets`, reject non-integer/outside 1..840000 as `PathError('PATH_INVALID')`; derive preparation as `min(120000,900000-worker)` and module TTL as their sum. Compute once before opening brokers and pass the same budgets to module issuance and the explicit supervisor preparation hook.
- `tests/product/fixtures/case-engine-chain.mjs`: `prepareSid` synchronous spawn timeout 60000 -> 120000 only; same host.prepare/EOF exchange, no retry.
- `tests/product/case-engine-refusal-contract.test.mjs`: 7 literal valid-budget cases (including worker 1 and each approved boundary) and 11 invalid-budget cases, enforcing the existing PathError category.
- `tests/product/sidecar-supervisor.test.mjs`: 7 controlled lifecycle cases using actual supervisor/conversation transitions, fake interval timers and an injected performance clock. They prove late preparation at 61464ms succeeds exactly once; no early request; bound timeout prevents late worker start and waits for cleanup; the worker receives 60000ms from started after 115000ms preparation/startup; preparation cancellation; PATH_EXPIRED refusal; failed revoke and missing native cleanup retain ISOLATION_REQUIRED precedence.

## TDD and verification evidence

Bundled Node: `C:/Users/29628/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe`; every run uses `--test --test-concurrency=1`.

| Run | Scope | Result | Evidence |
| --- | --- | --- | --- |
| policy RED | case-engine-refusal, `--test-name-pattern=case timing` | 0 pass / 18 expected fail, exit 1, no cancel/skip | `policy-red.log`, `policy-red-exit.txt` |
| lifecycle RED | sidecar-supervisor, selected 7 new cases | 0 pass / 7 expected fail, exit 1, no cancel/skip | `lifecycle-red.log`, `lifecycle-red-exit.txt` |
| first GREEN | both complete allowed files | 41 pass / 0 fail, exit 0, no cancel/skip | `pure-green-first.log`, `pure-green-first-exit.txt` |
| final GREEN | both complete allowed files after self-review corrections | 41 pass / 0 fail, exit 0, no cancel/skip | `pure-green-final.log`, `pure-green-final-exit.txt` |
| diff whitespace | four owned source/test paths | exit 0 | `diff-check.log`, `diff-check-exit.txt` |

RED fails on explicit behavioral absence assertions, not an import, setup or native error. Final run duration: 3885.1849ms. Self-review corrected the expiration fixture from PATH_REVOKED to the actual PATH_EXPIRED code and limited test teardown to still-listening hosts; the final GREEN reflects both corrections. Git only reports normal LF-to-CRLF conversion notices; no whitespace errors.

## Decisions and remaining limits

- Shared supervisor source, its default preparation timeout, worker/terminal/termination-grace/cleanup deadlines, NativeHost, Mutex, grant implementation and ACL reach are unchanged. No renewal.
- One-shot grant time continues to start before staging/supervision. Longer staging can reduce the remaining actual worker allowance; a larger preparation hook does not override expiry.
- The expiration lifecycle fixture supplies the actual PathError from the controlled onPrepared boundary to prove refusal and cleanup behavior. It does not independently establish real PathGrantService expiry/revocation or native cleanup; existing grant and original native-flow checks remain root-owned.
- The new lifecycle harness consumes the exported budget policy directly. Production grant/supervisor wiring is present in the reviewed diff; actual runCaseJob integration remains a root-owned native gate.
- Root must run required path-grant/target/native checks and lint/typecheck/schema/build, conduct fresh review, maintain approved records, commit explicit owned paths, rebuild/bind the new source candidate and run formal WB-06 acceptance. No complete-product/production-ready claim is made; productionReady=false, powerLossTested=false; WB-07 not started.
- Existing unrelated dirty/untracked paths were not changed or cleaned. All raw RED and GREEN evidence is retained in this owned directory.
