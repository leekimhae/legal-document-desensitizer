# WB-06 closeout checker draft

Owner scope: only this new closeout artifact directory, including the root-authorized artifact-only pure selftests. Drafted without invoking native acceptance, CIM, GUI, builds, package refresh, actual receipt evaluation, or Git writes. No active package/full outputs were modified. This draft is not final acceptance evidence.

The checker has one CLI:

```text
node artifacts/WB-06/closeout-prepare-e83f84e3-7f31-4c8a-9b4b-a8ed0d0b7e50/verify-closeout.mjs --manifest <repository-relative JSON path>
```

There is no close flag, force flag, mock OS entry, native runner, retry runner, or output override. It checks completed evidence and creates only its own `status.json` with exclusive creation. Existing status refuses execution. Missing, mismatched, partial, or stale inputs produce exit 1 without writing success evidence. A successful check writes `status=checks-passed`, `closed=false`, `formalAcceptance=false`, `productionReady=false`, `powerLossTested=false`, and `wb07Started=false`. The root owns the final formal closure decision, unbound documentation, final identity recheck, and local commit.

## Root-supplied manifest

Use schema 1 with these fields; all commit and digest values must be exact, full-length actual values:

```json
{
  "schemaVersion": 1,
  "task": "WB-06",
  "runId": "e83f84e3-7f31-4c8a-9b4b-a8ed0d0b7e50",
  "currentHead": "<40-hex HEAD used by final freeze>",
  "productCandidateHead": "<40-hex approved product candidate commit>",
  "inputs": {
    "freeze": {"path": "artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1/freeze.json", "sha256": "<actual 64-hex>"},
    "fullStatus": {"path": "artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1/status.json", "sha256": "<actual 64-hex>"},
    "packageStatus": {"path": "artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59/status.json", "sha256": "<actual 64-hex>"},
    "packageCandidate": {"path": "artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59/candidate.json", "sha256": "<actual 64-hex>"},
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
  "reviewedSha256": {"<path of every manifest input except finalReview>": "<that input's actual digest>"},
  "scope": ["actual-package", "cleanup", "final-six-gates", "named-prerequisites", "old-raw-preservation", "source-payload-zip"]
}
```

The review is an independently supplied evidentiary input, not an identity authentication protocol. The checker requires the exact completed artifact hashes, scope, chronology, and checker bytes; an arbitrary boolean cannot close the task. Root must obtain the actual independent review and must not fabricate this JSON from a desired verdict.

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

`node --check verify-closeout.mjs` passed (exit 0). The root additionally authorized `checker-pure.test.mjs`: memory fixtures only, 12/12 passed, exit 0; fail/cancelled/skipped/todo all 0. These checks exercise nonzero launcher/child, termination/launch errors, retained Temp/cache, inconsistent cleanup flags, chronology, cancelled/skipped/failing TAP, two-summary literal pnpm parsing, source mutation/missing/addition, missing/arbitrary/stale/incomplete independent review, and changed review input/checker/source hashes. The pure tests do not invoke the current-package helper, inventory, ZIP reads, native queries, acceptance, or Git commands.

Actual receipt evaluation has deliberately not been run while the actual package/full inputs remain incomplete or active. This is a reviewable draft, not a claim that these gates passed. The root should independently review the checker and required schema before its eventual one-time execution and local commit. The checker uses read-only Git identity queries during its eventual actual evaluation; none were called by the pure tests.
