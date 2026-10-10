# WB-06 closeout checker draft

Owner scope: only this new closeout artifact directory, including the root-authorized artifact-only pure selftests. Drafted without invoking native acceptance, CIM, GUI, builds, package refresh, actual receipt evaluation, or Git writes. No active package/full outputs were modified. This draft is not final acceptance evidence.

The checker has one CLI:

```text
node artifacts/WB-06/closeout-resume-b067205c-b281-463e-bd18-3532ac71a223/verify-closeout.mjs --manifest <repository-relative JSON path>
```

There is no close flag, force flag, mock OS entry, native runner, retry runner, or output override. It checks completed evidence and creates only its own `status.json` with exclusive creation. Existing status refuses execution. Missing, mismatched, partial, or stale inputs produce exit 1 without writing success evidence. A successful check writes `status=checks-passed`, `closed=false`, `formalAcceptance=false`, `productionReady=false`, `powerLossTested=false`, and `wb07Started=false`. The root owns the final formal closure decision, unbound documentation, final identity recheck, and local commit.

## Root-supplied manifest

Use schema 1 with these fields; all commit and digest values must be exact, full-length actual values:

```json
{
  "schemaVersion": 1,
  "task": "WB-06",
  "runId": "b067205c-b281-463e-bd18-3532ac71a223",
  "currentHead": "<40-hex HEAD used by final freeze>",
  "productCandidateHead": "<40-hex approved product candidate commit>",
  "inputs": {
    "freeze": {"path": "artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1/freeze.json", "sha256": "<actual 64-hex>"},
    "fullStatus": {"path": "artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1/status.json", "sha256": "<actual 64-hex>"},
    "packageStatus": {"path": "artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/status.json", "sha256": "<actual 64-hex>"},
    "packageCandidate": {"path": "artifacts/WB-06/package-resume-7368637d-fbcb-45ae-a4d6-3c279c0f735c/candidate.json", "sha256": "<actual 64-hex>"},
    "nativeStatus": {"path": "artifacts/WB-06/native-prepare-8d278542-dbb3-49fd-b9e0-2b3744c91fc8/status.json", "sha256": "<actual 64-hex>"},
    "t032Result": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-result.json", "sha256": "<actual 64-hex>"},
    "t032Cleanup": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-cleanup.json", "sha256": "<actual 64-hex>"},
    "t032Log": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-native-tree.log", "sha256": "<actual 64-hex>"},
    "t032Contract": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t032-contract.log", "sha256": "<actual 64-hex>"},
    "t092Result": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t092-result.json", "sha256": "<actual 64-hex>"},
    "t092Log": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t092-environment.log", "sha256": "<actual 64-hex>"},
    "t092Contract": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/t092-contract.log", "sha256": "<actual 64-hex>"},
    "preflightStatus": {"path": "artifacts/WB-06/preflight-06e30f97-e634-4154-9fee-03c8870f719b/status.json", "sha256": "<actual 64-hex>"},
    "t032Receipt": {"path": "<actual retained refreshed T03.2 native-tree receipt path>", "sha256": "<actual 64-hex>"},
    "t092Receipt": {"path": "<actual retained refreshed T09.2 environment receipt path>", "sha256": "<actual 64-hex>"},
    "finalReview": {"path": "<external final independent-review JSON path>", "sha256": "<actual 64-hex>"}
  }
}
```

The named thirteen run files have fixed paths. The two actual refreshed receipt snapshots and external final review have root-selected repository-relative paths. Do not use `t032-prior-native-tree` or `t092-prior-environment`; paths containing `prior-` are rejected. Preserve actual refreshed canonical receipts before any intentional later replacement. These prerequisites retain their actual measured scope and verify their bound source subsets against current frozen files after the original newline normalization. They do not require the historical preflight's entire source set to equal the repaired candidate, and do not contribute old full-suite pass counts.

## External final independent-review JSON

This must be outside this closeout directory, produced after the completed six gates, and supplied by exact path plus byte hash in the manifest. It must contain:

```json
{
  "schemaVersion": 1,
  "task": "WB-06",
  "kind": "final-independent-evidence-review",
  "reviewer": "<actual reviewer identity>",
  "verdict": "no-blocking-findings",
  "blockingFindings": [],
  "completedAt": "<actual review completion ISO timestamp>",
  "candidateHead": "<same full final freeze HEAD>",
  "inventorySha256": "<SHA256 of JSON.stringify(current ordered source map)>",
  "checkerSha256": "<actual SHA256 of final verify-closeout.mjs bytes>",
  "reviewedSha256": {"<path of every manifest input except finalReview, plus the six reused build anchors>": "<that input's actual digest>"},
  "scope": ["actual-package", "cleanup", "final-six-gates", "named-prerequisites", "old-raw-preservation", "source-payload-zip"]
}
```

The review is an independently supplied evidentiary input, not an identity authentication protocol. The checker requires the exact completed artifact hashes, scope, chronology, and checker bytes; an arbitrary boolean cannot close the task. Root must obtain the actual independent review and must not fabricate this JSON from a desired verdict.

## Resumed package and immutable built archive

The package status must have runId `7368637d-fbcb-45ae-a4d6-3c279c0f735c`, exactly two steps in order (`actual-package`, `ten-contracts`), seven exact genuine checkpoints, and unchanged wrapper/path-budget-helper hashes. Step rows are retrieved by name. The full freeze must reference this new package status and its final byte hash; it remains in `final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1`.

`reusedBuiltArchive` is an exact schema-1 object containing `sourceRunId`, `statusPath/statusSha256`, `buildLogPath/buildLogSha256`, `buildStep`, `candidatePath/candidateSha256/candidateHead`, `sourcesBeforePath/sourcesBeforeSha256`, `sourcesAfterPath/sourcesAfterSha256`, `sourceCount`, `inventorySha256`, `archive`, `oldZip`, `builtIdentity`, `previousIdentity`, `previousManifestPath/previousManifestSha256`, and `previousRaw`. It matches the short-package driver; no extra sourceProof field is required.

The source run is fixed to `7fea9ea2-30d2-492f-8e00-f6021819fb59`. Its status must remain `incomplete`; its actual single build row must have exit 0, null signal/error, and the matching immutable build-log hash. The log's actual JSON build identity must match its status. The before/after/candidate maps must each match the current frozen 1,319-file inventory, whose digest is `0159a9adb37797f157b76e37960203fe20ee378b90f1e26cce2c6d910df46b55`. The delivered ZIP is fixed to `releases/portable/legal-redactor-portable-full-wb05-candidate.zip`, 2,386,286,284 bytes, digest `ace66b6d4fead79c49c06ef9ce5a7a5c761ec9d9e7f1cee2ead58a1c040e02f9`. The old staging identity, old ZIP, b4ff previous identity, and all thirteen original raw rows must remain exact.

The final independent review must include these additional six fixed paths and hashes in `reviewedSha256`, alongside every manifest input except finalReview. The checker rechecks them at end of read:

| File under the original package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59 directory | SHA256 |
| --- | --- |
| status.json | fa95ee552545436518cf8803467919eb6e14b6b1bf66f6b247ce7565ebb24cb6 |
| build-package.log | 7c4afb1b63a01f7cfb4648cd2b9a31f758e714a79b97afa5f84ea25f0ae6258d |
| candidate.json | d6c8e96b6a0cd2b696f71d5a749315328c0afa5d036cc943ca7d4c5de3f34864 |
| sources-before.json | 5af62917f37e2f295e58ad01ea844776ebee6a9368f12436657a4ec8a4429bd9 |
| sources-after.json | 5af62917f37e2f295e58ad01ea844776ebee6a9368f12436657a4ec8a4429bd9 |
| previous-package-manifest.json | 0b27e0c38cb567b886f0f3e1a7346d3700cf839690acca27e3489189fa8a05bb |

Only `docs/verification/WB-06-验收.md` and `docs/操作日志.md` in the package automatic historical map may be verified against their exact Git blobs at `54d6d2100edd8e2e8ba6bdefd2045b8157d46742`, with fixed hashes respectively `c749a2f2b4039f5affbbee1dae69e9f0a0eb36627549a1a1130c0d7b5202f0c3` and `72c4869f320d80f291720cc654d45d05f49eb6e60cab13760503c43c5a92245e`. This permits the root's later metadata maintenance. It applies to no other protected/current raw file and changes no source/payload/final-freeze boundary. Old T09.1 canonical evidence still uses the existing exact retained `prior-t091-before.json`.

## Checks and deliberate boundaries

- Current HEAD and product/package candidate ancestry are read with Git; inventory reads reuse the existing source utility. No Git writes occur.
- The reviewed frozen driver's exact full-report guard is copied here, preserving exact membership, disk discovery, category totals, target pass/timeout/crash rules, no carried/discarded readings, report timestamp/channel, and distinct closing-contract counting.
- Six gates must be ordered full fresh, literal pnpm test, lint, typecheck, schema, build. Their logs and isolated receipts must match actual recorded hashes, child/launcher exits must be 0, signals/failures null, native snapshots empty, directories unchanged, and owned Temp/cache actually absent.
- Actual package checks reuse `verifyCurrentV2Package`, including source/payload coverage, package raw logs/transcripts/screenshots, current delivered paths, actual ZIP, real publish/sign/restart and access flows. The package driver/status and retained old ZIP/raw sets are separately bound.
- The native v1 target remains 1/1 targeted evidence with matching source inventory and protected original hashes; it never substitutes for final full/pnpm gates.
- Protected raw allows legitimate zero-byte files with exact SHA256. JSON, receipts, and actual ZIP remain nonempty. A replaced canonical old T09.1 hash is checked against the frozen driver's `prior-t091-before.json` and its recorded prior digest; all other original raw paths remain checked directly.
- T03.2 applies the existing exact five-mode row checks and 1/1 contract log. T09.2 applies actual report/check/reading/source-subset/cleanup/log identity and 10/10 contract log. It preserves the original synthetic environment limits rather than asserting actual antivirus integration or physical disk exhaustion.
- Counts are derived from completed reports/logs. Report selfchecks, separately executed closing assertions, unique files, category targets, pnpm product/Demo totals, package source/payload totals, and environment counts are distinct. No historical 20/13/409/414 count is inserted as a new result.
- Checker does not query current native processes or repeat any acceptance. It validates the completed run's genuine native cleanup snapshots; root retains the final live observation/identity and formal closure responsibilities.
- Success evidence is exclusively created after all checks and an end-of-read identity recheck. No overall `closed=true` or `formalAcceptance=true` option exists.

## Draft verification

The original twelve pure checks remain intact. New memory-only checks produced RED 12 pass/6 fail (`pure-red-guarded.log`, exit 1), then GREEN 18/18 (`pure-green.log`, exit 0). The precise two-document historical boundary and seven-checkpoint guards produced RED 18 pass/2 fail (`history-red.log`, exit 1), then GREEN 20/20 (`history-green.log`, exit 0); fail/cancelled/skipped/todo all 0. No pure test invokes the current-package helper, inventory, ZIP reads, native queries, acceptance, Git commands, or actual receipt evaluation. Syntax verification and final checker hashes are reported separately after main integration.

Actual receipt evaluation has deliberately not been run while the actual package/full inputs remain incomplete or active. This is a reviewable draft, not a claim that these gates passed. The root should independently review the checker and required schema before its eventual one-time execution and local commit. The checker uses read-only Git identity queries during its eventual actual evaluation; none were called by the pure tests.
