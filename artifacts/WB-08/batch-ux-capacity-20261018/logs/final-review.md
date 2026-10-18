# WB08-BATCH-UX-01 independent whole-change review

Review base: c7b268815746e57a82df503a36b24a2247fb7796; uncommitted working tree. Final source rereview completed after the coordinated fixes below.

## Review result

No remaining actionable code/security finding in the reviewed changes. All six P2 findings raised during this review have been addressed and the final source paths reread. This is code review clearance, not completion of build/native/UI/package verification or T-machine acceptance.

The implementation owner still owns the known Set.has string typing annotation cleanup after its source-frozen native run. Root must verify the resulting typecheck, required affected checks, source-bound native/UI integration and package identity before delivery. Those checks are not claimed by this reviewer.

## Findings resolved

1. **P2 — stale monitor response could release the next batch busy lease.** A delayed A cancel reply could overwrite B after A completed by polling and B started. A direct Node reproduction of the actual monitor showed B busy=true/inflight=1 become busy=false/inflight=0 with A's snapshot. The monitor now captures generation and batchId across start/status/cancel, checks them on success/error continuations, and binds timers and status promise finalizers. The owner reports 12/12 focused tests, renderer typecheck and scoped lint passing. Final source rereview found no remaining race in this path.

2. **P2 — rejected source scope retained an unused lifecycle lock permanently.** withParsingSession now closes failed-acquisition brokers and releases the lifecycle broker when an operation fails before any grant issuance begins. ParsingBatchService distinguishes known clean pre-dispatch refusal/contended admission from ambiguous recovery failure via requiresRecovery; the controller releases the case guard using that explicit property. Hard cleanup failure still retains the lifecycle lock and blocks further work. Native coverage includes refusal followed by reopening the same case.

3. **P2 — start snapshot was discarded before queued dispatch.** The new parsing-source module validates and records path, hash, size and native file identity. ParsingBatchService passes this Main-only expectedSource through routing, Sidecar/MinerU and final route commit. Metadata is compared at use, native identity is checked before launch, and commit verifies identity/hash/size again. A targeted native test coherently changes both source bytes and receipt and asserts rejection against the original snapshot. No new renderer-controlled expectedSource field was introduced.

4. **P2 — stale batch item status masked a later single-item retry.** RecognitionPanel now has batch-specific single-retry overrides and includes current failed/cancelled batch items without route records in retry selection. Root also exposes batch-level fatal errorCode visibly. Root reports affected Electron/mock-IPC UI checks passing; reviewer source-reread these changes.

5. **P2 — recovery aggregation hid a real failure behind BUSY.** A direct Node reproduction of DocumentRoutingService with Sidecar BUSY and MinerU TRANSPORT_ERROR returned BUSY. Recovery now inspects all rejected children; any non-contention failure dominates, and BUSY is propagated only when every final rejection is contention. The new mixed-failure regression is included in the owner's reported 64/64 pure tests.

6. **P2 — one clean invalid document poisoned its reused worker.** A shared cleanDocumentFailures set is now used by batch classification and both scoped engine services, covering CANCELLED/TIMEOUT/INTERNAL_ERROR/MODEL_LOAD_FAILED/MEMORY_LIMIT/RESOURCE_LIMIT/PDF_ENCRYPTED/INVALID_PDF/DOCUMENT_LIMIT_EXCEEDED. These cleanup-certified errors no longer leave a scoped worker blocked, including the PDF sampling path outside the engine fallback loop. ISOLATION_REQUIRED remains outside the set; isolationFailed and grant-cleanup failures still dominate. A real invalid-PDF then valid-TXT test on the same router was added; its final native result remains implementation-owner/root-owned.

## Safety and lifecycle coverage

- Supervisor requestSent guard preserves request-before-cancel ordering when onStarted triggers cancellation.
- Workers have independent lease journals and share a session ACL lifecycle lock; grant ACL operations serialize locally and running workers skip global recovery.
- Scoped recover cannot clear hard isolationFailed state merely because dirtyGrants is empty. close reports runtime cleanup uncertainty even when case grant cleanup succeeded.
- Shared OCR conversion and its safe local reset hold the same single permit; siblings cannot begin during that reset.
- Batch waits for both workers and shared OCR close before terminal state. Failed snapshots require a batch errorCode; only bounded enum codes and constrained progress metadata leave Main.
- Batch status/cancel bind workspaceId and batchId; IPC success matching, global Main batch admission, workspace transaction and case-session write guards remain present.
- Selected import reads validate all receipt metadata and rehash selected materials. Capacity remains 32 MiB/file, 64 files/import, 256 files/case, with 2 GiB/import and 8 GiB/case; rejected candidates do not consume successful-copy quota.
- Formal production OCR synthetic-only policy, explicit review/signature/authorization, and acceptance gates remain unchanged.

## Reviewer execution and limits

Reviewer performed source/spec/test review and two isolated Node reproductions (monitor stale reply and mixed recovery classification). No native tests, full suite, product edits, commits or packaging were performed by reviewer. Native runtime overlap, cleanup, failed-document continuation and final source-bound validation are owner/root responsibilities. This report does not promote functionalAcceptance, formalAcceptance, distributionAllowed, productionReady or WB-09 state, and does not assert T-machine acceptance.
