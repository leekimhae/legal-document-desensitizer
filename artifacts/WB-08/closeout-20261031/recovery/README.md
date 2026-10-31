# Cold runtime recovery preparation

Prepared only. No `--plan`, `--restore`, payload copy, build, Native, model or G has been executed by this agent.

The script fixes target `E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件`, donor `E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件`, and source `7b59e84c4de3c500e41376752c944cc3a1739638`. Both Git heads and tracked-clean states are checked before/after. No old receipt, config, attempt marker or runtime is overwritten.

Root review/execution:

1. Review script/test SHA and this exact donor/target. Run `node --preserve-symlinks --preserve-symlinks-main --test --test-reporter=tap ABS/restore-runtime.test.mjs` if desired. This runs synthetic in-memory policy tests only.
2. Root alone may run `node --preserve-symlinks --preserve-symlinks-main ABS/restore-runtime.mjs --plan`, redirecting stdout/stderr and retaining the actual exit. This reads and hashes all donor runtime files; it does not copy or create runtime/output. An environment/identity/hash failure blocks restoration.
3. After review/approval, Root alone may run the same script with `--restore`. It performs a fresh full preflight, writes a new sibling `runtime-restored-01/`, copies each file with COPYFILE_EXCL, then independently hashes both donor and target. Do not rerun after failure; preserve stdout/stderr, output and partial target. There is no deletion, retry or alternate-root option.
4. Root separately reviews the new `validation.json`, `raw-manifest.json`, epoch/directory originals and exact sets, then decides config/authoritative receipt updates. Restoring runtime does not build `out`, restore Node dependencies/Electron or admit an observation batch.

Closed inputs required:

- W2 `.task-work/WB08-BATCH-OBS-01/runtime-inputs/donor-current-epoch.json` or its archived `artifacts/WB-08/RG64-20261024/batch-observation-01/checks/task-3/preparation/runtime-inputs/donor-current-epoch.json`; every available copy must be 19,723,314 bytes / SHA256 `d8cfe73f225b5cf58fb80cea294d78d572afa000ab3f39d569fac33572c1b911`.
- W2 `artifacts/WB-08/RG64-20261024/origin06-setup-01/raw/w6-setup-06/runtime-source-inventories.json`; 8,034,184 bytes / SHA256 `ed3f5fa8016ca9f1b14b5072e64b0c142a01d9a3bdbf83296fceabcc92705944`. This original has four roots. Only missing `mineru-artifacts` is handled by the closed epoch's explicit 99 files / 2,606,212,526 bytes / 2-directory proof plus the parents of all 99 hash-pinned members. These are exactly `models` and `wheels`; both contain pinned files. No unproved empty directory or fallback for another missing root is permitted. The real donor directory set is still compared exactly, rejecting additional empty directories.
- Current14's five real runtime roots and fixed source Git; system PowerShell and Git must be available. PowerShell reads attributes only and refuses all ReparsePoint entries before descending.

Expected runtime: 30,144 files / 6,120,074,386 bytes, five exact file/directory sets and 99 pinned artifact files. The closed epoch contains 648 zero-byte runtime files; they are permitted only with the SHA256 of empty bytes. Historical ctime is not compared across epochs. Current identities (including ctime) are frozen before each raw read and checked again afterward and at final closure. Historical dev/inode/mtime/size/link-count identity must still match, and every current raw hash must match the sealed epoch.

Evidence: `01-red.log` is the preserved Node alias-resolution EPERM (environment failure), `02-red.log` is the actual missing-feature red (17 tests, 9 fail), `03-green-attempt.log` is 17/17, `04-zero-byte-red.log` is the added zero-byte regression (18 tests, 1 fail), and `05-green-final.log` is final 18/18 (no skipped/cancelled).

## Directory-schema correction and execution ruling

Root's original restore preflight exited 1 at `DIRECTORIES:mineru-artifacts`. Original stdout/stderr/exit remain under the parent closeout directory; no `.runtime` or `runtime-restored-01` was created. The initial script is preserved as `before-directories-fix.mjs`, SHA256 `453c78782b11a685d0784501b508126a8437d8a80657ac8012b2c6c44536f6c8`, with its separate hash record. The original failure is not relabelled green.

`06-real-metadata-red.log` consumes the real 19,723,314-byte epoch and 8,034,184-byte directory inventory after verifying their sealed SHA values: 20 tests, 18 pass / 2 fail. The narrow fifth-root correction passes 20/20 in `07-real-metadata-green.log`, including actual metadata and read-only enumeration of current14's 99 artifact files / two exact directories. Missing ordinary-root directory inventory and missing fifth-root epoch proof remain hard failures. No restore, payload copy, product or model was executed by this agent.

The no-retry rule continues to forbid retry after a mutative copy failure. This original failure was before mutation with copy count zero. After Root's review, the corrected execution is the first actual payload copy for the same existing target, not a retry of an interrupted copy or permission to reset any observation budget. A later copy failure must preserve its output/partial target and stop.
