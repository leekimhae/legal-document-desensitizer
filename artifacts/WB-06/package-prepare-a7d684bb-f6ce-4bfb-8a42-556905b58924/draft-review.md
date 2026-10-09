# WB-06 actual package refresh driver draft

Scope: only this driver and this review note. No package build, native/GUI/ACL invocation, Git operation, target test, or acceptance was executed by the drafting agent. Root reviews and executes the driver after the original native target passes and the new candidate is committed. This is a package prerequisite, not WB-06 closeout.

## External candidate.json

Root writes `candidate.json` next to the driver **after** its candidate commit. The driver never creates, updates, or repairs that input. Required shape:

```json
{
  "schemaVersion": 1,
  "task": "WB-06",
  "rootCandidateCommitted": true,
  "head": "<exact 40-character current candidate commit>",
  "createdAt": "<ISO timestamp after candidate commit>",
  "sourceCount": "<integer equal to all entries in sources>",
  "inventorySha256": "<sha(JSON.stringify(sources))>",
  "sources": {"<every path returned by captureInventory(repo)>": "<exact SHA256>"},
  "protectedMap": {"<optional unchanged historical repo-relative file>": "<SHA256>"}
}
```

`sourceCount` must be a JSON number. `sources` must be the complete, unchanged, sorted map returned by `artifacts/WB-06/prepare-fix-20261009/source-inventory.mjs`, including current generated payload names. No old fixed `out/` list, partial map, or hash rebinding. The driver compares HEAD and full maps before, between and after stages. Candidate input and driver SHA256 are frozen too. Candidate creation time must be no earlier than the candidate commit time.

The driver automatically protects both old canonical T09.1 full-regression reports, native target status/log/isolated receipt, the interruption anchor and every old full/failed-resume/first-diagnostic raw file named by the native target's evidence map. It verifies their current bytes against that earlier map and rechecks them between and after phases. Root may add other protected originals via `protectedMap`. Current `artifacts/WB-05/packaged-acceptance.json` must be excluded because actual package acceptance replaces it. The old package's versioned raw report, all phase logs/JSON/PNG, old launch log/status and copied byte identities are automatically preserved and rechecked regardless of `protectedMap`.

## Execution sequence and review gates

1. Refuse unless native target `8d278542-dbb3-49fd-b9e0-2b3744c91fc8` has status `targeted-passed`, exact selected tests/pass 1/1 and all fail/cancelled/skipped/todo zero, matching TAP bytes/status digest, launcher exit 0, clean isolated receipt, absent owned temp/cache, unchanged inventories/raw evidence, no native processes and equal workspace directories. Its source digest must match the external candidate's full map.
2. Copy old canonical report `b4ff6652-70aa-4b45-ab04-67ab8bf97c98`, independent versioned raw report, actual phase output logs/JSON/screenshots and old independent launch log/status to exclusive `previous-package/` files. Persist byte sizes/SHA256 manifest. No edited historical hash tables or v1 pins. Old package is intentionally stale and is not passed to the current verifier.
3. Verify old candidate ZIP SHA256 `75731a69bfbb013b4873f9182f9de2eb36fc6fc285b09c939eaa9bab3ae22d5b`. Rename that one file to a unique versioned backup in the same `releases/portable` directory. Resolved directory identity, containment and all ancestor reparse-point guards are checked. No recursive move/delete; no operation targets `legal-redactor-portable-full-0.1.0.zip`.
4. Invoke existing `buildPortable('full', {rootDir:repo,out:<unique staging ZIP>})` under root Node, capturing file build exit/signal/log and verifying returned bytes/SHA256 against disk. No `pnpm build`, model install, native build or source edit. Check no native process/workspace directory changes. Rename staging ZIP to the now absent canonical candidate name, verify again and retain old/new identities.
5. Run the original `tools/wb05/run-packaged-acceptance.mjs` under `runWithIsolatedTemp` and `testEnvironment`. This performs actual extract/first/publish/restart with a new run ID, preserving original raw outputs. Require launcher and child exit 0, signal null, no failure, temp/cache removal and physical absence, four phase exits 0/no timeout/abandon/launch error, clean journal/lease state, matching new ZIP, 303 source bindings and actual dynamic payload count. Copy fresh raw files into `current-package/` with immutable manifests.
6. Run exactly the same ten contract file names as `refresh-8a730e9c-b371-4022-9606-4eb276662e57/run-targeted.mjs`, serially with isolated temp/managed cache. Require positive all-passed TAP count and no failure/cancel/skip/todo. Old 29/29 is not hardcoded; current actual counts are recorded.
7. Call existing `verifyCurrentV2Package` only now. It verifies actual logical IPC/UI outcomes, dynamic source/payload bindings, current ZIP, phase raw logs/JSON and PNG bytes/digests. Require the new run ID and new ZIP identity; keep full maps, HEAD, driver/input hashes and historical bytes unchanged.

All runtime artifacts stay in this unique scope, except the intentionally refreshed canonical candidate ZIP and package acceptance outputs from the original helper. Exclusive status/log/backup names forbid silent reruns. Failed stages stop and preserve raw status/logs/owned roots for root review and narrowly owned cleanup. The driver never broadly kills processes or deletes leftovers, never stages a large ZIP, and never invokes unrelated security/IPC/shell/T03.2/T09.2 acceptance.

Status is `running`, `checks-passed` or `incomplete`; always `closed=false`, `formalAcceptance=false`, `productionReady=false`, `powerLossTested=false`, `wb07Started=false`. `checks-passed` proves only the package prerequisite. Fresh six-category acceptance, literal `pnpm test`, remaining static/final review and closeout remain root work.

## Draft validation

Only `node --check run-package-refresh.mjs` is authorized for this drafting agent. Syntax check passed with exit 0; no runtime safety or acceptance passing claim follows. Root must inspect the candidate schema, native gate, archive guards, original helper failure behavior and concrete status after execution.
