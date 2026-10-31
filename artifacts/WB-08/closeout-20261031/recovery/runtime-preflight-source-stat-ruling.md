# Second runtime preflight: source stat cache, copy count zero

This records the second Root invocation without changing the frozen runtime script or either original failure. Script SHA256 remains `0a0648205598f7176bb96c4883e882d8bb643ae1a7d3a4b711947b4c5b1e8dc0`.

Observed originals in the parent closeout directory:

- `runtime-restoration-first-copy.exit.json`: exit 1, finished `2026-10-31T04:31:15.2903256Z`, script SHA above, previous preflight failure preserved.
- `runtime-restoration-first-copy.stderr.log`: `SOURCE_NOT_FIXED_CLEAN:E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件`.
- stdout is empty. Independent read-only checks after the failure found both target `.runtime` and sibling `runtime-restored-01` absent. The script reaches `performRestore()` only after the complete `planRuntime()` preflight, so this failure occurred before runtime/output creation: zero runtime payload copies.

Root identified that executable recovery and runtime prehash had been run concurrently against the same source root. Executable recovery restored three Python files from old CRLF checkout bytes to exact source-7b HEAD bytes while runtime preflight was in progress. Git's old index/stat cache subsequently reported those paths modified. Root retains the native `update-index --refresh` exit-1/needs-update original and reports that a subsequent native status refreshed the stat state; the no-optional-locks status is now empty. The parallel source preparation was the scheduling error; the runtime guard is kept strict.

Independent read-only verification confirmed current bytes equal both fixed `7b59e84c4de3c500e41376752c944cc3a1739638` Git blobs and the executable recovery's `python-exact-head.json` after-pins:

| Relative file | Bytes | SHA256 |
| --- | ---: | --- |
| `python-core/desensitizer_core/sensitive/review.py` | 16947 | `1dff4affa944ac4d05c9c72a95e570475e2cd1a4767f28925a858d7b9147c142` |
| `python-core/desensitizer_core/sensitive/decisions.py` | 38241 | `6777cbf067f39826580309be6cd020c53f9072a236caed4977994bde896d1911` |
| `python-core/desensitizer_core/sensitive/batch.py` | 28885 | `ce95329cd0fedbe5763022150d2afe77e051222e296945e5c3263221602dda09` |

The independent no-optional-locks tracked-status command exited 0 with empty output. No independent index mutation was performed. A first ad hoc read-only Git-blob comparison used backslash paths and Git rejected that query; the corrected comparison used forward-slash repository paths and all three exact-byte checks passed. This did not modify files or either original restore log.

## Execution ruling

Keep all source preparation, stat refresh and final source verification strictly serial. Stop other source/build/recovery writers before Root invokes the frozen runtime script. Do not weaken the clean-source guard or manufacture a passed receipt for either failed invocation.

Both runtime failures were preflight failures with zero runtime copy. After source contents/state are fixed and Root reviews this evidence, the next authorized invocation remains the first actual runtime payload copy into the same existing source root. It does not permit retry after any mutative copy failure, creation of an alternate root, or reset of any observation marker.

Read-only interface recheck: the 19,723,314-byte epoch is consumed through its fixed SHA; runtime prehash completes before `performRestore`, a fresh output/target check is repeated there, source Git identities are rechecked before copying, and current donor identities/hashes are checked before and after the independent copy. No additional known interface correction is required by this stat-cache incident. The script remains unchanged. No script execution, runtime copy, Native/model/G/build/test or Git/index mutation was performed for this note.

Later while completing this note, a second existence-only check found both `.runtime` and `runtime-restored-01` present. This is a later snapshot, distinct from the original failed invocation's confirmed absence. Existence does not prove copy/verification completion. Root was immediately notified to avoid a parallel duplicate invocation. This agent did not create either path.
