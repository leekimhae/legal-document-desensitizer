# WB-06 package preparation correction: 7fea9ea2

This scope supersedes execution of `a7d684bb-f6ce-4bfb-8a42-556905b58924` without changing that failed scope, its driver, status, raw receipts, candidate, or root's preoperation diagnosis. Product source and existing helpers remain unchanged. No package/native/GUI/ACL/build workflow, CIM query or Git write was executed here.

## Cause and minimum correction

The old `safePath(file:true)` incorrectly required every ordinary evidence file to be nonempty. The root's package attempt stopped at protected-map validation with `steps=[]`, before package/archive/native operations, because a real protected historical `.idempotency.append.v2.jsonl` is zero bytes. Its valid SHA256 is `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`.

`file:true` now checks containment, every existing ancestor, reparse refusal, resolved parent identity and regular-file type while accepting any byte count. `nonEmpty:true` separately enforces actual ZIPs, parsed JSON receipts/inputs and PNGs. Protected historical raws and ordinary phase/launcher logs preserve their real byte size and SHA256 even when empty; an incorrect expected hash still fails. Original package raw JSON is parsed and compared with phase transcripts; PNG format/size/digest checks remain enforced. All actual old/new/staging/backup ZIP checks explicitly require nonempty bytes.

The copied driver uses new run ID `7fea9ea2-30d2-492f-8e00-f6021819fb59`. All same-directory archive safeguards, native prerequisite, full source inventory, immutable previous/current raws, actual isolated package and ten targeted contracts, final current-package verifier and false closeout/production flags remain.

## Read-only preflight

After root review and local candidate commit, root writes a **new** `candidate.json` next to this driver, with the same schema as the previous draft: `schemaVersion:1`, `task:WB-06`, `rootCandidateCommitted:true`, exact `head`, post-commit `createdAt`, integer `sourceCount`, exact `inventorySha256`, complete current `sources` from `source-inventory.mjs`, and optional `protectedMap`. Preserve the historical zero-byte file in `protectedMap`; do not drop or rebind its hash.

Run `node run-package-refresh.mjs --preflight` first. This entry reads and checks the candidate schema, HEAD/commit timestamp, full current source map, all protected digests, passed native prerequisite and physically absent owned roots, unchanged automatic originals, old canonical/independent raw package receipts/logs/JSON/PNG, old ZIP SHA256 and available exclusive new backup/staging/output names. It creates no status or other file, queries no native process/CIM, moves no package and invokes no package builder/acceptance/test. Unknown CLI arguments are refused. Default execution retains the original recorded native checks and workflow, and must be performed only by root.

## Artifact-only validation

`artifact-check.test.mjs` reads the actual historical empty file and uses real file type/bytes/SHA256. It mocks only OS reparse/realpath inspection for pure policy tests: the child sandbox allows those original bytes but denies `realpath` on retained ACL-evidence directories. Default execution and root `--preflight` retain the actual inspection implementations; mock options have no CLI entry.

- `red.log`: preserved initial environment failure, 2/7 passed and 5/7 failed, including sandbox `realpath` EPERM. This is not valid regression reproduction.
- `red-corrected.log`: controlled OS-inspection mock, 4/7 passed and 3 intended failures: old blanket size rejection of the real empty raw, failure to reach wrong-digest checking, and absent read-only preflight.
- `green.log`: initial 7/7 passing checks after the minimum correction.
- `green-final.log`: final 9/9 passing checks, including actual empty-file acceptance/exact digest, wrong hash, directory, outside root, mandatory nonempty ZIP/JSON/PNG, reparse failure, resolved-parent drift, existing candidate preflight without writes, and missing fresh-input CLI refusal without status; all other TAP counts zero, exit 0.
- Syntax validation uses only `node --check`. Root still owns review, commit, fresh input, real OS preflight and actual execution. No runtime/package acceptance result follows from these pure checks.

The read-only success test uses the old external candidate only as a test input and does not install it as the new candidate. Root must regenerate the new input after its commit. Remaining WB-06 final acceptance and closeout stay pending.
