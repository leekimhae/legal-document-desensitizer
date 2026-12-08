import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import {
  CASE_TASK_RETENTION, CASE_WRITE_ACTIONS, caseErrorCodeSchema, caseFailure, casePolicyWriteSchema,
  caseRequestFailure, caseRequestSchema, caseResponseSchema, caseScanRunResultSchema, type CaseErrorCode, type CaseRequest,
  type CaseResponse, type CaseTaskRecord,
} from '../../shared/case-contract.ts';
import {
  caseScanReceiptSchema, decideSensitiveDecisions, decideSensitivePolicy, sensitiveCategoryCatalog,
  sensitivePolicySchema, sensitiveResolutionReceiptSchema, sensitiveVaultReceiptSchema,
  type CaseScanReceipt, type SensitiveCategoryCatalog, type SensitiveResolutionReceipt,
} from '../../shared/sensitive-contract.ts';
import { canonicalDecision, appendDecision, newDecisionJournal, parseDecisionJournal, replayDecisions } from '../review/decision-journal.ts';
import { BATCH_TRAIL, BatchJournalStore, batchTrailFiles } from '../review/batch-journal-store.ts';
import { DECISION_TRAIL, DecisionJournalStore, decisionTrailFiles } from '../review/decision-journal-store.ts';
import { confirmBatch, newBatchJournal, planBatch, replayBatches } from '../review/batch-journal.ts';
import { MANUAL_TRAIL, ManualJournalStore, activeManualTokens, manualOwnsReviewValue, manualTrailFiles } from '../review/manual-journal-store.ts';
import { commitAppendFiles as commitAppendFilesInStorage, readTree, type AppendRequest } from './append-store.ts';
import { SensitiveBatchError, sensitiveBatchPlanSchema } from '../../shared/batch-contract.ts';
import { SensitiveDecisionError, decisionTrailDigest, sensitiveDecisionViewSchema } from '../../shared/decision-contract.ts';
import { SensitiveReviewError, applySensitiveReviewFilter, buildSensitiveReviewList } from '../../shared/review-contract.ts';
import { reviewContextDigest } from '../../shared/review-context.ts';
import { SensitivePreviewError, buildSensitivePreview } from '../../shared/preview-contract.ts';
import { unicodeCodePointLength } from '../../shared/unicode-text.ts';
import { SENSITIVE_MANUAL_VERSION, sensitiveManualDraftSchema, sensitiveManualJournalSchema,
  sensitiveManualPlanSchema } from '../../shared/manual-contract.ts';
import { sensitiveRegionPlanSchema } from '../../shared/region-contract.ts';
import { finalRegionPlanSchema, regionSourceMatchesScan, verifyFinalRegionPlanDigests,
  FINAL_REGIONS_VERSION, type FinalRegionPlan } from '../../shared/final-region-contract.ts';
import { regionManifestSchema, regionPageResultSchema,
  regionRenderResultSchema } from '../../shared/region-render-contract.ts';
import { deriveReadiness, previewConfirmationSchema, readinessPreviewDigest, REVIEW_READINESS_BLOCKERS,
  type ReadinessFacts } from '../../shared/review-readiness-contract.ts';
import { RouteRecordStore } from '../sidecar/route-record-store.ts';
import { ensureReviewSalt, readReviewSalt, reviewSaltValue } from './review-salt.ts';
import { SidecarError, type WorkerDiagnosticObserver } from '../sidecar/supervisor.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { commitReplace, readCommitted, readLedger, withCaseLock as withStorageLock } from './commit-store.ts';
import { readCaseLedger,registeredCaseStorage } from './case-storage.ts';
import type { V2StorageContext } from '../workspace/v2-workspace.ts';
import { GenerationLedgerError } from './generation-ledger.ts';
import { ActivationError } from '../../shared/activation-contract.ts';
import { foldLedger, type LedgerRow } from './idempotency-ledger.ts';
import { PublicationLockError } from '../release/publication-lock.ts';
import { caseDocuments, EngineRefusal, observeScanStep, runCaseJob, type CaseEngineDeps, type SecretSender } from './engine-session.ts';
import { parseRegionManifest, readRegionPage, RegionArtifactError, stageRegionProduct, textOnlyPageBinding,
  verifyRegionManifest } from './region-artifact-store.ts';
import { bindCommittedPreview, readinessSourceProblem } from './review-readiness.ts';
import type { RegionSourceFile, RegionStagePayload, RegionTextInspection } from './region-input-stage.ts';
import { recheckSafeTextPackage, verifySafeTextPackage } from '../release/safe-text-package.ts';
import type { SafeTextPackageReference } from '../release/safe-text-package.ts';
import { bindSafePages, type BoundSafePage } from '../release/safe-page-package.ts';
import { cleanupReleasePlanJob, verifyReleasePlanJob } from '../release/plan-job-cleanup.ts';
import { runPublicationInLock, runPublicationWithOutcome } from '../release/publication-lock.ts';
import type { PublicationLockOutcome, PublicationPointerFact,
  PublicationReceiptFact } from '../release/publication-lock.ts';
import type { ReviewReadiness } from '../../shared/review-readiness-contract.ts';
import { ensureSaltRecord } from './passphrase-record.ts';
import { hasUnsettledVaultAttemptInLock, readVaultStatusInLock } from './vault-status.ts';
import type { CaseSessionRegistry } from './session-registry.ts';
import { verifiedRecoveredPairs, ArtifactRestoreError, type MappingPair } from '../restore/artifact.ts';
import { encryptedFacts } from '../release/release-recovery-engine-session.ts';

const sha256 = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
/** The same digest over bytes that already *are* the bytes.  The engine's
 *  `envelopeSha256` is taken over the envelope's own serialised form, so a reader
 *  that decoded and re-encoded before hashing would be comparing two different
 *  definitions of "the envelope's bytes" and calling a match a mismatch. */
const sha256Bytes = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const canonical = (value: unknown): string => canonicalDecision(value as never);

/** The salt a case's trail is folded under before the case has one.
 *
 *  It is named rather than inlined because a reader who finds it in a
 *  `saltFingerprint` has to be told what it is: it is *not* the fingerprint of the
 *  salt this case will get, and a case reporting it is saying "nothing has been
 *  decided here", which is exactly what an empty trail means.  The alternative -
 *  creating the salt during a read - would make `decisions.state` a write, and
 *  §4.7.3 says a read writes nothing. */
const NO_DECISION_SALT = 'no-review-salt-yet';

/** `requestId` and `protocolVersion` are per-delivery, and `timeoutMs` is a
 *  patience setting rather than part of the intent, so none of them belongs in a
 *  digest that answers "was this the same request as last time" - otherwise a
 *  retry that reuses the token would look like a different intent and be refused
 *  as `IDEMPOTENCY_TOKEN_REUSED`. */
function intentDigest(action: string, fields: Record<string, unknown>): string {
  return sha256(canonical({ action, ...fields }));
}

/** §4.7.4.2 step 1's second half: the version constants travel in the request
 *  digest, so a run assembled against one rule set cannot be replayed against
 *  another and still read as "the same request". */
function requestDigest(action: string, fields: Record<string, unknown>, versions: Record<string, string>): string {
  return sha256(canonical({ protocolVersion: 1, action, versions, ...fields }));
}

export interface CaseControllerDeps extends CaseChannelOptions {
  store: WorkspaceStore;
  session: CaseSessionRegistry;
  catalogue?: SensitiveCategoryCatalog;
  /** Optional test seam. Production verifies the committed preview witness and
   * its ledger in the case lock; a release caller cannot supply a digest. */
  verifyPreviewWitnessInLock?: (broker: NativePathBroker, caseRoot: string,
    workspaceId: string) => Promise<{ expectedPreviewDigest: string }>;
}

/** The engine-facing half of the controller's dependencies, named separately so
 *  a caller wiring the window passes exactly what the write actions need.  Every
 *  field is required: a write action that cannot reach the engine should be
 *  refused at the call site, not discovered when a lawyer clicks seal. */
export interface CaseChannelOptions {
  onScanDiagnostic?: WorkerDiagnosticObserver;
  /** Native product entry enables this; legacy protocol unit adapters stay usable. */
  enforceLegacyReadOnly?:boolean;
  /** Where the sidecar host lives. */
  installRoot: string;
  recoveryRoot: string;
  /** The default per-action engine budget.  `scan.run` carries its own. */
  scanTimeoutMs: number;
  /** The only way a passphrase can enter this process.  `vault.seal` refuses by
   *  name when it is absent rather than deriving a key from an empty secret -
   *  "no collector is wired" and "the lawyer cancelled" are the same refusal
   *  from the caller's side, and both must be named. */
  collectSecret?: () => Promise<Buffer | null>;
  /** Injected so the acceptance can observe what actually went out. */
  sendSecret?: SecretSender;
  /** Arms the trail stores' write seam - see `TrailWriteFault`.  Absent in
   *  production; present only so the interruption tests can stop the *real* writer at
   *  a chosen file instead of arranging the resulting state afterwards. */
  faultInjection?: {
    trailWriteFailureAfter?: number;
    /** WB-03.  Called once **inside** the case lock, before `review.snapshot` reads, so a test
     *  can order events against a read that really is holding the lock.  It controls *when*,
     *  never *what*: the read below it, the lock above it and every decision they make stay the
     *  production ones, and production wiring does not set this. */
    holdSnapshotInLock?: (request: { requestId: string; workspaceId: string }) => Promise<void>;
  };
}

export interface ReleasePointerScope {
  readonly broker: NativePathBroker;
  readonly workspaceId: string;
  readonly signal: AbortSignal;
}

export function createCaseController(deps: CaseControllerDeps) {
  const catalogue = deps.catalogue ?? sensitiveCategoryCatalog;
  const seen = new Set<string>();
  // §4.4: records are kept by `(workspaceId, action)` so that a refresh reads the
  // task that just finished instead of an empty answer, and bounded at four so a
  // long session cannot grow the map without limit.
  const tasks = new Map<string, Map<string, CaseTaskRecord>>();
  const storageContexts=new Map<string,V2StorageContext>();
  function storageFailure(error:unknown):never{
    if(error instanceof GenerationLedgerError||error instanceof ActivationError)throw new CaseRefusal('IDEMPOTENCY_LEDGER_INVALID');
    throw error;
  }
  const withCaseLock=<T>(root:string,operation:(broker:NativePathBroker)=>Promise<T>)=>
    withStorageLock(root,operation,storageContexts.get(root)).catch(storageFailure);
  const commitAppendFiles=(request:AppendRequest)=>commitAppendFilesInStorage({...request,
    storageContext:storageContexts.get(request.caseRoot)}).catch(storageFailure);
  const running = new Set<AbortController>();
  const publicationScopes = new WeakSet<ReleasePointerScope>();
  async function publicationScopeLock<T>(caseRoot: string, workspaceId: string,
    scope: ReleasePointerScope | undefined, operation: (broker: NativePathBroker) => Promise<T>): Promise<T> {
    if (scope === undefined) return await withCaseLock(caseRoot, operation);
    if (!publicationScopes.has(scope) || scope.workspaceId !== workspaceId || scope.signal.aborted)
      throw new EngineRefusal('FORBIDDEN');
    return await operation(scope.broker);
  }
  // The decision trail's own store, built once: it reads and appends the same
  // directory, and two instances would only be two objects over one layout.
  const trailFault = { failAfterWrites: deps.faultInjection?.trailWriteFailureAfter };
  const journals = new DecisionJournalStore(deps.store, trailFault);
  const batchJournals = new BatchJournalStore(deps.store, trailFault);
  const manualJournals = new ManualJournalStore(deps.store);
  const routes = new RouteRecordStore(deps.store);

  const taskKey = (workspaceId: string | null, action: string): string => `${workspaceId ?? '\u0000'}\u0000${action}`;

  function putTask(record: CaseTaskRecord): void {
    const key = taskKey(record.workspaceId, record.action);
    const bucket = tasks.get(key) ?? new Map<string, CaseTaskRecord>();
    bucket.set(record.requestId, record);
    while (bucket.size > CASE_TASK_RETENTION) bucket.delete(bucket.keys().next().value as string);
    tasks.set(key, bucket);
  }

  function startTask(input: CaseRequest, workspaceId: string | null): CaseTaskRecord {
    const record: CaseTaskRecord = { requestId: input.requestId, action: input.action, workspaceId,
      state: 'running', stage: 'starting', percent: 0, startedAt: Date.now(), endedAt: null, code: null };
    putTask(record);
    return record;
  }

  function finishTask(record: CaseTaskRecord, state: 'succeeded' | 'failed' | 'cancelled' | 'unknown',
    code: CaseErrorCode | null, operationId?: string): void {
    putTask({ ...record, state, stage: null, percent: state === 'succeeded' ? 100 : record.percent,
      endedAt: Date.now(), code, ...(operationId === undefined ? {} : { operationId }) });
  }

  /** `task.status` answers about a *task*, and a task belongs to a case.  Main
   *  makes the comparison (§4.11): the queried id must exist, and the record's
   *  workspace has to equal both the envelope's and the live session's.  A
   *  mismatch returns `FORBIDDEN` with no field of the record - not even
   *  `state` - so the answer cannot be used to discover that a task exists. */
  function readTask(input: Extract<CaseRequest, { action: 'task.status' }>): CaseTaskRecord {
    if (input.workspaceId !== null && deps.session.snapshot().workspaceId !== input.workspaceId)
      throw new CaseRefusal('FORBIDDEN');
    for (const bucket of tasks.values()) {
      const record = bucket.get(input.targetRequestId);
      if (!record) continue;
      if (record.workspaceId !== input.workspaceId) throw new CaseRefusal('FORBIDDEN');
      if (record.workspaceId !== null && deps.session.snapshot().workspaceId !== record.workspaceId)
        throw new CaseRefusal('FORBIDDEN');
      return record;
    }
    // Polling a task that has aged out or belongs to a previous Main run is the
    // normal case, not an error: a placeholder says "unknown" and nothing else.
    return { requestId: input.targetRequestId, action: 'unknown', workspaceId: input.workspaceId,
      state: 'unknown', stage: null, percent: 0, startedAt: 0, endedAt: null, code: null };
  }

  async function caseRootOf(workspaceId: string): Promise<string> {
    try {
      const context=await deps.store.businessContext(workspaceId);
      if(context.storage)storageContexts.set(context.caseRoot,context.storage);
      else storageContexts.delete(context.caseRoot);
      return context.caseRoot;
    } catch (error) {
      if (error instanceof WorkspaceError) throw new CaseRefusal(error.code);
      throw error;
    }
  }

  function defaultCasePolicy() {
    return sensitivePolicySchema.parse({
      policyVersion: catalogue.policyVersion,
      enabled: catalogue.categories.map((entry) => entry.id),
    });
  }

  async function handlePolicyGet(workspaceId: string) {
    const caseRoot = await caseRootOf(workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const stored = await readCommitted(broker, caseRoot, 'policy.set');
      if (stored.kind === 'refused') throw new CaseRefusal(stored.code);
      if (stored.kind === 'none') {
        const policy = defaultCasePolicy();
        return { policy, revision: 1, policyDigest: sha256(canonical(policy)) };
      }
      const policy = sensitivePolicySchema.parse(stored.container.payload);
      return { policy, revision: stored.container.resultPayload.revision as number,
        policyDigest: stored.container.resultPayload.policyDigest as string };
    });
  }

  async function handlePolicySet(input: Extract<CaseRequest, { action: 'policy.set' }>) {
    // What the policy *is* is decided before the lock: it is a statement about
    // the request, and no reading of the case can change it.
    const decision = decideSensitivePolicy(input.policy, catalogue);
    if (!decision.ok) throw new CaseRefusal(decision.code);
    const policy = sensitivePolicySchema.parse({ policyVersion: catalogue.policyVersion, enabled: decision.enabled });
    const policyDigest = sha256(canonical(policy));
    const caseRoot = await caseRootOf(input.workspaceId);
    const attempt = async () => await withCaseLock(caseRoot, async (broker) => await commitReplace(broker, {
      caseRoot, action: 'policy.set', workspaceId: input.workspaceId, token: input.clientToken,
      requestId: input.requestId,
      requestDigest: requestDigest('policy.set', { policyDigest, expectedPolicyDigest: input.expectedPolicyDigest,
        workspaceId: input.workspaceId }, { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      // §4.7.4.2 step 1's digest comparison is a statement about the product, so
      // it belongs to the first-run body rather than in front of the admission.
      // In front, it also ran on a *replay*, where it reads as "the policy moved"
      // - which is true of every retry of a successful write, because the write
      // is what moved it - and refused the retry that R1/R6 exist to answer.  The
      // revision is read here for the same reason: "the next revision" is a
      // reading of the state the write is admitted against.
      body: async () => {
        const current = await readCommitted(broker, caseRoot, 'policy.set');
        if (current.kind === 'refused') throw new CaseRefusal(current.code);
        const onDisk = current.kind === 'none'
          ? sha256(canonical(defaultCasePolicy()))
          : current.container.resultPayload.policyDigest as string;
        if (onDisk !== input.expectedPolicyDigest) throw new CaseRefusal('SENSITIVE_POLICY_STALE');
        const revision = (current.kind === 'none' ? 0 : current.container.resultPayload.revision as number) + 1;
        const report = { revision, policyDigest };
        return {
          inputDigest: intentDigest('policy.set', { expectedPolicyDigest: input.expectedPolicyDigest, policyDigest }),
          stableDigest: sha256(canonical(report)), resultPayload: report,
          payload: policy as unknown as Record<string, unknown>,
        };
      },
    }));
    const outcome = await attempt();
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    // The first result comes back from the ledger on a replay and from the caller
    // on a first run; both are checked against the same schema, so "the result
    // taken off the disk" cannot be a looser shape than "the result just made".
    return casePolicyWriteSchema.parse(outcome.payload);
  }

  async function handleScanReceipt(workspaceId: string) {
    const caseRoot = await caseRootOf(workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const stored = await readCommitted(broker, caseRoot, 'scan.run');
      if (stored.kind === 'refused') throw new CaseRefusal(stored.code);
      if (stored.kind === 'none') return { receipt: null, stale: true };
      // The container is a wrapper, not a licence: its `payload` still has to be a
      // receipt, and a container whose payload does not parse is refused rather
      // than handed on as "the receipt, whatever it says".
      const receipt = caseScanReceiptSchema.parse(stored.container.payload);
      // `stale` answers "was this receipt produced under the policy in force
      // now", which is a comparison against the policy product, not against a
      // remembered value.
      const policy = await readCommitted(broker, caseRoot, 'policy.set');
      if (policy.kind === 'refused') return { receipt, stale: true };
      const policyDigest = policy.kind === 'none'
        ? sha256(canonical(defaultCasePolicy()))
        : policy.container.resultPayload.policyDigest as string;
      const receiptPolicy = stored.container.resultPayload.policyDigest as string | undefined;
      return { receipt, stale: policyDigest === null || receiptPolicy !== policyDigest };
    });
  }

  async function handleScanRun(input: Extract<CaseRequest, { action: 'scan.run' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const attempt = async () => await withCaseLock(caseRoot, async (broker) => await commitReplace(broker, {
      caseRoot, action: 'scan.run', workspaceId: input.workspaceId, token: input.clientToken,
      requestId: input.requestId,
      requestDigest: requestDigest('scan.run', { policyDigest: input.policyDigest,
        materialIds: input.materialIds ?? null, workspaceId: input.workspaceId },
        { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      body: async () => {
        // The policy is read inside the lock, not before it: the lock is a named
        // mutex and is not reentrant, so reading it through a second `withCaseLock`
        // would either deadlock or, worse, read a policy that a concurrent write
        // replaced between the check and the job.
        const policy = await readPolicyInLock(broker, caseRoot, input.policyDigest);
        const documents = await observeScanStep(deps.onScanDiagnostic, 'main-scan-input', async () => {
          const material = await caseDocuments(deps.store, input.workspaceId, input.materialIds,
            'SENSITIVE_SCAN_LIMIT_EXCEEDED');
          if (!material.length) throw new CaseRefusal('INVALID_REQUEST');
          return material;
        });
        const payload = { policy, documents };
        const inputDigest = intentDigest('scan.run', { payload });
        const sourceSha256 = sha256(canonical({ payload }));
        // Running the engine is first-run work, so it lives here rather than in
        // front of the admission: a replay is answered from the ledger and must
        // not scan a second time.
        const engine = await runCaseJob(engineDeps(input.timeoutMs), {
          action: 'scan.run', caseRoot, caseId: input.workspaceId, input: payload,
          sourceSha256, secret: null,
        });
        // The engine's `sensitive.scan` answers for the whole case - one entry
        // per document - so the receipt that comes back here is case-level.
        // `sensitiveScanReceiptSchema` describes one scanned text and is the
        // shape the offline harnesses use; parsing this one with it was the
        // §5.3.2 defect, and it is not a looser check that replaced it: the
        // case-level schema carries the same per-text checks for every entry.
        const receipt = caseScanReceiptSchema.parse(engine.receipt);
        if (receipt.ruleSetVersion !== catalogue.ruleSetVersion) throw new CaseRefusal('INVALID_RESPONSE');
        await protectReviewedGrouping(broker, caseRoot, receipt);
        // §666: `resultPayload` is the first response's closed set *verbatim* and
        // `stableDigest` is its canonical digest, so the two are computed from one
        // object.  The digest used to be taken over `receipt` while the reply was
        // `{...receipt, policyDigest}`, which made the ledger's own recomputation
        // (`payloadRecomputes`) disagree with the row - the row would have been
        // read as diverged on the first retry.
        const resultPayload = { ...receipt, policyDigest: input.policyDigest };
        return {
          inputDigest, stableDigest: sha256(canonical(resultPayload)), resultPayload,
          payload: receipt as unknown as Record<string, unknown>,
        };
      },
    }));
    const outcome = await attempt();
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return caseScanRunResultSchema.parse(outcome.payload);
  }

  async function handleResolveRun(input: Extract<CaseRequest, { action: 'resolve.run' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const attempt = async () => await withCaseLock(caseRoot, async (broker) => await commitReplace(broker, {
      caseRoot, action: 'resolve.run', workspaceId: input.workspaceId, token: input.clientToken,
      requestId: input.requestId,
      requestDigest: requestDigest('resolve.run', { scanReceiptDigest: input.scanReceiptDigest,
        workspaceId: input.workspaceId },
        { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      body: async () => {
        // The read-before-write gate: a resolve that was assembled against a
        // different scan is refused rather than applied, because the two products
        // would then disagree about the same case with nothing saying which is which.
        // It sits in the first-run body for the same reason `policy.set`'s does:
        // a retry of a resolve that already committed is asking for the result it
        // already has, not claiming a scan it never saw.
        const scanned = await readCommitted(broker, caseRoot, 'scan.run');
        if (scanned.kind === 'refused') throw new CaseRefusal(scanned.code);
        // `caseScanReceiptSchema` carries no `scanReceiptDigest` of its own,
        // so the staleness comparison is made here, on the request side, against
        // the digest of the receipt the scan actually produced.
        const scan = scanned.kind === 'none' ? null : caseScanReceiptSchema.parse(scanned.container.payload);
        if (!scan || sha256(canonical(scan)) !== input.scanReceiptDigest) throw new CaseRefusal('SENSITIVE_SCAN_STALE');
        await protectReviewedGrouping(broker, caseRoot, scan);
        const policy = await readPolicyInLock(broker, caseRoot, null);
        const documents = await caseDocuments(deps.store, input.workspaceId, undefined,
          'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED');
        const payload = { policy, documents, decisions: [],
          ...(scan.ruleSetVersion === 'sensitive-rules-v4' ? { scanReceipt: scan } : {}) };
        const inputDigest = intentDigest('resolve.run', { payload, scanReceiptDigest: input.scanReceiptDigest });
        const sourceSha256 = sha256(canonical({ payload }));
        const engine = await runCaseJob(engineDeps(deps.scanTimeoutMs), {
          action: 'resolve.run', caseRoot, caseId: input.workspaceId, input: payload,
          sourceSha256, secret: null,
        });
        const receipt = sensitiveResolutionReceiptSchema.parse(engine.receipt);
        if (!regionSourceMatchesScan(policy, scan, receipt)) throw new CaseRefusal('SENSITIVE_SCAN_STALE');
        // §666/§667: `resultPayload` is the first response's closed set verbatim
        // and `stableDigest` is *its* digest, so the two must be one object.  The
        // request's `scanReceiptDigest` used to be copied in here, which put the
        // digest one field away from what it described, made the ledger's own
        // recomputation disagree with the row, and left the reply a shape the
        // resolution receipt contract does not have (§4.7.2: that digest is a
        // request-side precondition and is not a product-side reading).
        return {
          inputDigest, stableDigest: sha256(canonical(receipt)), resultPayload: receipt,
          payload: receipt as unknown as Record<string, unknown>,
        };
      },
    }));
    const outcome = await attempt();
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return sensitiveResolutionReceiptSchema.parse(outcome.payload);
  }

  /** Read the committed grouping without replacing a lawyer's resolve.decide result.
   * The receipt is useful only for the same scan, policy and imported text that
   * produced it; a later input change must not become an editable old grouping. */
  async function handleResolveReceipt(workspaceId: string) {
    const caseRoot = await caseRootOf(workspaceId);
    return await withCaseLock(caseRoot, broker => readFreshResolutionInLock(broker, caseRoot, workspaceId));
  }

  // A new detector can change the findings while all document hashes and
  // selected categories stay the same. Historical decisions bind to those
  // exact rows. Keep both committed receipts intact when they are in use.
  async function groupingMismatch(broker: NativePathBroker, caseRoot: string,
    scan: CaseScanReceipt, resolution: SensitiveResolutionReceipt) {
    if (regionSourceMatchesScan(scan, scan, resolution)) return null;
    const ledger = await readCaseLedger(broker, caseRoot);
    if (!ledger.ok) throw new CaseRefusal(ledger.code);
    const reviewActions = ['resolve.decide', 'review.decide', 'batch.apply', 'manual.apply',
      'manual.revoke', 'review.confirm-preview', 'vault.seal'];
    const reviewed = resolution.decisions.length > 0 || ledger.rows.some(row =>
      row.state === 'committed' && reviewActions.includes(row.action)) ||
      foldLedger(ledger.rows).pending.some(row => reviewActions.includes(row.action));
    return reviewed ? 'SENSITIVE_RESCAN_REVIEW_HISTORY' : 'SENSITIVE_RESOLUTION_STALE';
  }

  async function protectReviewedGrouping(broker: NativePathBroker, caseRoot: string, scan: CaseScanReceipt) {
    const stored = await readCommitted(broker, caseRoot, 'resolve.run');
    if (stored.kind === 'refused') throw new CaseRefusal(stored.code);
    if (stored.kind === 'none') return;
    const mismatch = await groupingMismatch(broker, caseRoot, scan, sensitiveResolutionReceiptSchema.parse(stored.container.payload));
    if (mismatch === 'SENSITIVE_RESCAN_REVIEW_HISTORY') throw new CaseRefusal(mismatch);
  }

  async function checkStoredScan(broker: NativePathBroker, caseRoot: string, resolution: SensitiveResolutionReceipt) {
    const stored = await readCommitted(broker, caseRoot, 'scan.run');
    if (stored.kind === 'refused') throw new CaseRefusal(stored.code);
    if (stored.kind === 'none') return;
    const mismatch = await groupingMismatch(broker, caseRoot, caseScanReceiptSchema.parse(stored.container.payload), resolution);
    if (mismatch) throw new CaseRefusal(mismatch);
  }

  async function readFreshResolutionInLock(broker: NativePathBroker, caseRoot: string, workspaceId: string) {
      const resolved = await readCommitted(broker, caseRoot, 'resolve.run');
      if (resolved.kind === 'refused') throw new CaseRefusal(resolved.code);
      if (resolved.kind === 'none') throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
      const receipt = sensitiveResolutionReceiptSchema.parse(resolved.container.payload);
      const scanned = await readCommitted(broker, caseRoot, 'scan.run');
      if (scanned.kind === 'refused') throw new CaseRefusal(scanned.code);
      if (scanned.kind === 'none') throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
      const scan = caseScanReceiptSchema.parse(scanned.container.payload);
      const mismatch = await groupingMismatch(broker, caseRoot, scan, receipt);
      if (mismatch) throw new CaseRefusal(mismatch);
      const policy = await readPolicyInLock(broker, caseRoot, null);
      const current = await caseDocuments(deps.store, workspaceId);
      const bound = new Map(receipt.documents.map((document) => [document.documentId, document.textSha256]));
      const scanBound = new Map(scan.documents.map((document) => [document.documentId, document.textSha256]));
      if (canonical(receipt.enabled) !== canonical(policy.enabled)
        || canonical(scan.enabled) !== canonical(policy.enabled)
        || current.length !== bound.size || scanBound.size !== bound.size
        || current.some((document) => bound.get(document.documentId) !== sha256(document.text)
          || scanBound.get(document.documentId) !== bound.get(document.documentId)))
        throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
      return receipt;
  }

  /** `resolve.decide`: the same engine op as `resolve.run`, with the lawyer's own
   *  partition in `payload.decisions`, committed into the same slot (§4.9.1 - a
   *  re-grouping changes the resolution the case is under, so there is one).  Four
   *  readings separate it from a plain run, and each is a refusal that would
   *  otherwise be silent:
   *
   *    * the **gate** is `expectedResolutionDigest`, compared against the receipt
   *      on disk.  A decision assembled against a superseded grouping would be
   *      placed on rows that no longer hold what the lawyer saw.
   *    * the **decisions are validated here**, in this language, before the round
   *      trip: `decideSensitiveDecisions` mirrors the engine's own `_decisions`, so
   *      an unknown mention, a mention of a second category, a duplicate, a second
   *      decision for one category and a decision about an identity category are
   *      named refusals rather than a partly applied run.
   *    * the decisions go to the engine **as the caller wrote them**.  The
   *      validated form (`partitions`, keyed by category) is the *engine's* shape,
   *      not the wire's, and reconstructing the caller's array from it would change
   *      the bytes the engine hashes into the receipt's own decision echo.
   *    * what comes back is parsed as a resolution receipt, so a run that answered
   *      with anything else is refused here rather than stored.
   */
  async function handleResolveDecide(input: Extract<CaseRequest, { action: 'resolve.decide' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const attempt = async () => await withCaseLock(caseRoot, async (broker) => await commitReplace(broker, {
      caseRoot, action: 'resolve.decide', workspaceId: input.workspaceId, token: input.clientToken,
      requestId: input.requestId,
      requestDigest: requestDigest('resolve.decide', { expectedResolutionDigest: input.expectedResolutionDigest,
        decisions: input.decisions, workspaceId: input.workspaceId },
        { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      body: async () => {
        const committed = await readCommitted(broker, caseRoot, 'resolve.run');
        if (committed.kind === 'refused') throw new CaseRefusal(committed.code);
        if (committed.kind === 'none') throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
        const current = sensitiveResolutionReceiptSchema.parse(committed.container.payload);
        if (sha256(canonical(current)) !== input.expectedResolutionDigest)
          throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
        await checkStoredScan(broker, caseRoot, current);
        const mentions = current.documents.flatMap((document) => document.findings)
          .map((finding) => ({ mentionId: finding.mentionId, categoryId: finding.categoryId }));
        const decided = decideSensitiveDecisions(input.decisions, mentions);
        if (!decided.ok) throw new CaseRefusal(decided.code);
        const policy = await readPolicyInLock(broker, caseRoot, null);
        const scanned = await readCommitted(broker, caseRoot, 'scan.run');
        if (scanned.kind !== 'ok') throw new CaseRefusal('SENSITIVE_SCAN_STALE');
        const priorScan = caseScanReceiptSchema.parse(scanned.container.payload);
        const documents = await caseDocuments(deps.store, input.workspaceId, undefined,
          'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED');
        const payload = { policy, documents, decisions: input.decisions,
          ...(current.ruleSetVersion === 'sensitive-rules-v4' ? { scanReceipt: priorScan } : {}) };
        const inputDigest = intentDigest('resolve.decide', { payload,
          expectedResolutionDigest: input.expectedResolutionDigest });
        const sourceSha256 = sha256(canonical({ payload }));
        const engine = await runCaseJob(engineDeps(deps.scanTimeoutMs), {
          action: 'resolve.decide', caseRoot, caseId: input.workspaceId, input: payload,
          sourceSha256, secret: null,
        });
        const receipt = sensitiveResolutionReceiptSchema.parse(engine.receipt);
        await checkStoredScan(broker, caseRoot, receipt);
        return { inputDigest, stableDigest: sha256(canonical(receipt)), resultPayload: receipt,
          payload: receipt as unknown as Record<string, unknown> };
      },
    }));
    const outcome = await attempt();
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return sensitiveResolutionReceiptSchema.parse(outcome.payload);
  }

  async function handleVaultSeal(input: Extract<CaseRequest, { action: 'vault.seal' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    // The passphrase lives only as long as one first run: it is not a field of
    // the request, not a field of any stored shape, and `collectSecret` is the
    // only thing that can produce one.  Without a collector wired in the action
    // refuses by name instead of sealing under a key derived from nothing.
    if (!deps.collectSecret) throw new CaseRefusal('SENSITIVE_VAULT_KEY_UNAVAILABLE');
    const collectSecret = deps.collectSecret;
    const attempt = async () => await withCaseLock(caseRoot, async (broker) => {
      // Keep ambiguous first creation behind the refusal boundary, before the
      // normal replace protocol's reconciliation can make it look absent.
      if (input.createOnly && await hasUnsettledVaultAttemptInLock(broker, caseRoot))
        throw new CaseRefusal('IDEMPOTENCY_INDETERMINATE');
      return await commitReplace(broker, {
      caseRoot, action: 'vault.seal', workspaceId: input.workspaceId, token: input.clientToken,
      ...(input.createOnly ? { requireAbsent: true as const } : {}),
      requestId: input.requestId,
      requestDigest: requestDigest('vault.seal', { resolutionDigest: input.resolutionDigest,
        workspaceId: input.workspaceId, ...(input.createOnly ? { createOnly: true } : {}) },
        { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      // Collecting the passphrase is first-run work, and deliberately so: a
      // replay of a seal that already committed is answered from the ledger
      // above, without reaching this body, so the lawyer is not asked to type
      // the passphrase again for a seal that has already happened.  The cost is
      // that the case lock is held across the native prompt - the same cost the
      // seal itself already pays while the engine runs, and the prompt is
      // modal, so there is no concurrent action for the lock to be holding up.
      body: async () => {
        if (input.createOnly) {
          const status = await vaultStatusInLock(broker, caseRoot, input.workspaceId);
          if (status.state !== 'missing') throw new CaseRefusal('SENSITIVE_VAULT_INPUT_INVALID');
          if (status.resolutionDigest !== input.resolutionDigest) throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
        }
        const sealed = await readCommitted(broker, caseRoot, 'resolve.run');
        if (sealed.kind === 'refused') throw new CaseRefusal(sealed.code);
        const resolvedPayload = sealed.kind === 'none' ? null : sealed.container.payload;
        const resolutionDigest = resolvedPayload === null ? null : sha256(canonical(resolvedPayload));
        if (resolutionDigest !== input.resolutionDigest) throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
        const resolved = sensitiveResolutionReceiptSchema.parse(resolvedPayload);
        // No collector is wired and the lawyer cancelling the native prompt are
        // the same refusal from here on: there is no second way to obtain a
        // passphrase, so an absent one means this case cannot be sealed now.
        const collected = await collectSecret();
        if (!collected?.length) throw new CaseRefusal('SENSITIVE_VAULT_KEY_UNAVAILABLE');
        const secret: Buffer = collected;
        let confirmation: Buffer | null = null;
        try {
          if (input.createOnly) {
            confirmation = await collectSecret();
            if (!confirmation?.length) throw new CaseRefusal('SENSITIVE_VAULT_KEY_UNAVAILABLE');
            if (secret.length !== confirmation.length || !timingSafeEqual(secret, confirmation))
              throw new CaseRefusal('SENSITIVE_VAULT_INPUT_INVALID');
          }
          // `vault._checked_records` takes `{token, categoryId, values}`, and the
          // resolution receipt's entities carry exactly those three readings plus
          // provenance this layer does not seal.  The mapping restores *values*,
          // so `surfaceForms` is what goes in - not `mentionIds`, which would
          // restore positions rather than text.
          const records = resolved.entities.map((entity) => ({ token: entity.token,
            categoryId: entity.categoryId, values: entity.surfaceForms }));
          // A fresh salt per seal: the salt is not a secret, but reusing one would
          // make a single disclosure worth more than it should be, and the key is
          // derived from it.  The passphrase's own salt is a different value and
          // lives in `vault-passphrase.json`.
          const envelopeSaltHex = randomBytes(16).toString('hex');
          const payload = { records, envelopeSaltHex, decisions: [] };
          const inputDigest = intentDigest('vault.seal', { resolutionDigest, records });
          const sourceSha256 = sha256(canonical({ payload }));
          // The salt file is Main's, and Main is its only writer (§3.4.2.1).  It is
          // created *here* - after the passphrase exists and before the engine
          // starts - for two reasons: cancelling the native prompt then leaves no
          // file behind, and the engine's very first act is to read this record, so
          // it has to be on disk by the time the job is handed its frame.  Doing it
          // inside `body` also means a replay of a committed seal never rewrites it.
          const sealedBefore = await readCommitted(broker, caseRoot, 'vault.seal');
          if (sealedBefore.kind === 'refused') throw new CaseRefusal(sealedBefore.code);
          // A mapping that is *there but unreadable* counts as sealed: the one thing
          // that must not happen is generating a fresh salt under a case that
          // already has a seal, because that would report a lost salt as a first run.
          const salt = await ensureSaltRecord(caseRoot, { sealed: sealedBefore.kind === 'ok' });
          if (salt.kind === 'refused') throw new CaseRefusal(salt.code);
          const engine = await runCaseJob(engineDeps(deps.scanTimeoutMs), {
            action: 'vault.seal', caseRoot, caseId: input.workspaceId, input: payload,
            sourceSha256, secret,
          });
          const receipt = sensitiveVaultReceiptSchema.parse(engine.receipt);
          // The engine does not write the case's mapping: that path holds the
          // container, and the container carries `operationId`, `requestDigest`
          // and the ledger's `preStateDigest`, none of which the engine has
          // (§4.7.4.4 的 (i)).  It leaves the envelope on the job's own write
          // surface instead, and this is the reading point.
          //
          // The body is the byte string the engine hashed into `envelopeSha256`,
          // so one comparison ties the container's payload to the receipt that
          // travelled on the host-validated frame - and it is a *byte* comparison,
          // so neither side has to canonicalise again to make it agree.  A body
          // that fails this is not this run's envelope, whatever it says it is.
          const body = engine.product;
          if (body === null || sha256Bytes(body) !== receipt.envelopeSha256)
            throw new CaseRefusal('SENSITIVE_VAULT_INPUT_INVALID');
          const envelope = JSON.parse(body.toString('utf8')) as Record<string, unknown>;
          return {
            inputDigest, stableDigest: sha256(canonical(receipt)),
            // §666/§667: `resultPayload` is the first response's closed set
            // verbatim and `stableDigest` is *its* digest, so the two have to be
            // one object.  The request's `resolutionDigest` used to be copied in
            // here, which put the digest one field away from what it described,
            // made the ledger's own recomputation disagree with the row the first
            // time the seal was retried, and left the reply a shape the vault
            // receipt contract does not have - `case-contract.ts` pins this
            // action's answer to the 16-field `envelope_receipt` (§4.9.4 / §959),
            // and the outbound check refused the seventeenth key.  That digest is
            // a request-side precondition; the container already carries the
            // request it was assembled against as `requestDigest`.
            resultPayload: receipt,
            // §4.9.4 / §4.7.4.4 的 (i)：容器的 `payload` 是内层信封逐字（12 字段），
            // `resultPayload` 才是 `envelope_receipt` 的 16 字段读数。两者互换不会
            // 报任何错——两份都是合法的 JSON 对象，形状也都过 schema——所以这一行
            // 由集成验收按字段数（12）与字段名 pin 把关，而不是靠类型。
            payload: envelope,
          };
        } finally {
          // The buffer is wiped on every exit path, including the refusal ones: a
          // passphrase left alive in exactly the run that failed is the one most
          // likely to end up quoted in a report.
          secret.fill(0);
          confirmation?.fill(0);
        }
      },
      });
    });
    const outcome = await attempt();
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return sensitiveVaultReceiptSchema.parse(outcome.payload);
  }

  async function handleVaultStatus(input: Extract<CaseRequest, { action: 'vault.status' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async broker =>
      await vaultStatusInLock(broker, caseRoot, input.workspaceId));
  }

  async function vaultStatusInLock(broker: NativePathBroker, caseRoot: string, workspaceId: string) {
    let resolutionDigest: string | null = null;
    try {
      const receipt = await readFreshResolutionInLock(broker, caseRoot, workspaceId);
      if (receipt.resolved && receipt.entities.length > 0) resolutionDigest = sha256(canonical(receipt));
    } catch { /* Missing, damaged or stale input cannot authorize first creation. */ }
    return await readVaultStatusInLock(broker, caseRoot, workspaceId, resolutionDigest);
  }

  /** The policy in force, read while the caller already holds the case lock.
   *
   *  `expected === null` means "do not compare", for actions that consume a
   *  policy without naming its digest.  The digest is taken from the container
   *  rather than recomputed from the policy: `policy.set` stores the digest it
   *  reported, and two derivations of one value is how two readings of it start
   *  to disagree. */
  async function readPolicyInLock(broker: NativePathBroker, caseRoot: string, expected: string | null) {
    const stored = await readCommitted(broker, caseRoot, 'policy.set');
    if (stored.kind === 'refused') throw new CaseRefusal(stored.code);
    if (stored.kind === 'none') {
      const policy = defaultCasePolicy();
      if (expected !== null && sha256(canonical(policy)) !== expected) throw new CaseRefusal('SENSITIVE_POLICY_STALE');
      return policy;
    }
    const policy = sensitivePolicySchema.parse(stored.container.payload);
    const digest = stored.container.resultPayload.policyDigest as string;
    if (expected !== null && digest !== expected) throw new CaseRefusal('SENSITIVE_POLICY_STALE');
    return policy;
  }

  // ---- WB-03: the review family's reads -------------------------------------
  //
  // The list is the projection of the committed resolution receipt, and every
  // review read starts from it.  A read that built its own list would be a second
  // answer to "what did the engine find", and the two would then disagree about
  // the same case with nothing saying which is which - the same reason
  // `resolve.run` reads the scan receipt under the lock rather than trusting a
  // remembered digest.
  //
  // "Not resolved yet" is a named refusal and not an empty list: the design's own
  // vocabulary for this action is `SENSITIVE_REVIEW_*`, and answering "your case
  // has no occurrences" for a case nobody has resolved would be a false answer
  // about the case rather than a refusal to answer.
  async function reviewListInLock(broker: NativePathBroker, caseRoot: string) {
    const resolved = await readCommitted(broker, caseRoot, 'resolve.run');
    if (resolved.kind === 'refused') throw new CaseRefusal(resolved.code);
    if (resolved.kind === 'none') throw new CaseRefusal('SENSITIVE_REVIEW_INPUT_INVALID');
    try {
      const receipt = sensitiveResolutionReceiptSchema.parse(resolved.container.payload);
      await checkStoredScan(broker, caseRoot, receipt);
      return buildSensitiveReviewList(receipt);
    } catch (error) {
      // The review contract's own code, not a wrapper: `buildSensitiveReviewList`
      // names which of its conditions failed and that name is the one the
      // vocabulary already has for it.
      if (error instanceof SensitiveReviewError) throw new CaseRefusal(error.code);
      throw error;
    }
  }

  /** The latest committed append-files line is an independent reading of the
   * audit tree. A hash chain alone cannot notice deletion of its final record. */
  async function verifyReviewAuditInLock(broker: NativePathBroker, caseRoot: string): Promise<void> {
    const ledger = await readLedger(broker, caseRoot);
    if (!ledger.ok) throw new CaseRefusal(ledger.code);
    if (foldLedger(ledger.rows).pending.some(row => row.action === 'review.decide' || row.action === 'batch.apply'))
      throw new CaseRefusal('IDEMPOTENCY_INDETERMINATE');
    const latest = [...ledger.rows].reverse().find((row) => row.state === 'committed'
      && (row.action === 'review.decide' || row.action === 'batch.apply'));
    if (!latest) return;
    const observed = await readTree(broker, caseRoot,
      latest.action === 'batch.apply' ? BATCH_TRAIL : DECISION_TRAIL);
    if (observed.kind !== 'tree' || observed.digest !== latest.artifactDigest)
      throw new CaseRefusal('SENSITIVE_DECISION_JOURNAL_TAMPERED');
  }

  async function handleReviewList(input: Extract<CaseRequest, { action: 'review.list' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const list = await reviewListInLock(broker, caseRoot);
      await loadTrail(input.workspaceId, 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
      await verifyReviewAuditInLock(broker, caseRoot);
      try {
        // The selector travels as it arrived; `applySensitiveReviewFilter`
        // validates it and refuses a filter that would hide a pending item - the
        // identity `pendingHiddenCount === 0` is the contract's, not this
        // function's, and re-stating it here is how two readings of it start.
        return applySensitiveReviewFilter(list, input.selector);
      } catch (error) {
        if (error instanceof SensitiveReviewError) throw new CaseRefusal(error.code);
        throw error;
      }
    });
  }

  async function handleReviewPreview(input: Extract<CaseRequest, { action: 'review.preview' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    // The receipt is read *first*, because the documents have to be handed to the
    // projection in the order the receipt bound them.  `sourcesMatch` compares the
    // two lists index by index - the binding is about identity and content, but it
    // is expressed positionally - so a caller that sorted its own way would make a
    // correct case look like a case whose text had changed.  Reading the receipt
    // first also means "which documents" is the receipt's answer rather than a
    // second list assembled here.
    const receipt = await withCaseLock(caseRoot, async (broker) => {
      const resolved = await readCommitted(broker, caseRoot, 'resolve.run');
      if (resolved.kind === 'refused') throw new CaseRefusal(resolved.code);
      if (resolved.kind === 'none') throw new CaseRefusal('SENSITIVE_REVIEW_INPUT_INVALID');
      const current = sensitiveResolutionReceiptSchema.parse(resolved.container.payload);
      await checkStoredScan(broker, caseRoot, current);
      return current;
    });
    // The text comes from the case's own imported copies, exactly as the scan's
    // input did, because `buildSensitivePreview` re-derives every occurrence's
    // span from the text and refuses when the text and the receipt disagree.  A
    // preview built from anything else could highlight a word nobody reported.
    const documents = await caseDocuments(deps.store, input.workspaceId);
    const byId = new Map(documents.map((document) => [document.documentId, document]));
    const ordered = receipt.documents
      .map((bound) => byId.get(bound.documentId))
      .filter((document): document is { documentId: string; text: string } => document !== undefined);
    // A receipt naming a material this case no longer has is refused by the name
    // the preview contract already has for it, rather than answered with the
    // documents that happen to remain: "the files we still have" is not this case.
    if (ordered.length !== receipt.documents.length) throw new CaseRefusal('SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN');
    try {
      return buildSensitivePreview(ordered, receipt, input.layout);
    } catch (error) {
      if (error instanceof SensitivePreviewError) throw new CaseRefusal(error.code);
      throw error;
    }
  }

  /** `decisions.state` reads the trail as a state.  Three readings decide which
   *  of the three states a case is in, and all three are about *what exists*:
   *  the salt file, which the first decision creates; the trail directory; and
   *  the review list the trail's records are checked against. */
  /** 清单、盐与日记**在同一个一致性边界内**读取。三者必须来自同一时刻：
   *  决定状态是**对着清单**把每一行重算一遍，中间若换过一次解析回执，读到的就是
   *  "旧决定 × 新清单"——两份都解析成功，但没有任何东西是一致的。
   *
   *  锁序固定为 **`caseRoot` → `internalRoot`**，这也是既有**写路径**的顺序：
   *  `journals.commit` 就在 `commitAppendFiles` 的 `writeTrail` 里，而后者在案件锁内。
   *  全仓 `withCaseLock` 只出现在本文件、`append-store.ts` 与 `commit-store.ts`，
   *  没有任何路径先取仓库锁再取案件锁，所以这条顺序不会反转。
   *  自己给自己加锁也不争用：两把锁的**键不同**（案件根 vs 仓库根），只是 scope 同名。
   */
  async function reviewStateInLock(broker: NativePathBroker, caseRoot: string, workspaceId: string,
    knownListing?: ReturnType<typeof buildSensitiveReviewList>, trailStore = journals) {
    // 内部清单给 `replayDecisions` 用（它要 `documents` 与 `rows`），回报的形状是
    // **筛选后的视图**——`review.list` 交出去的也是这个，快照不得交另一种东西。
    // 这里不传选择器：快照要的是全案读数。
    const listing = knownListing ?? await reviewListInLock(broker, caseRoot);
    const listingView = applySensitiveReviewFilter(listing, undefined);
    const saltRead = await readReviewSalt(caseRoot);
    const trail = await loadTrail(workspaceId, 'SENSITIVE_DECISION_JOURNAL_TAMPERED', trailStore);
    await verifyReviewAuditInLock(broker, caseRoot);
    let salt: string;
    let journal: unknown;
    // The order of these four branches is the rule, not an implementation detail.
    // A *damaged* record is refused **before** the empty case is considered:
    // "there is nothing to read" and "what is there cannot be trusted" are
    // different answers, and only the first is a state a lawyer may act on.
    // Reading a damaged salt as "no decisions yet" would report a case whose
    // trail cannot be verified as a case with nothing to verify - and the next
    // write would then create a salt whose fingerprint matches none of the
    // records already on disk.  Its own test is `case-review-channel.test.mjs`.
    if (saltRead.kind === 'damaged') {
      // The decision contract's own name for this, reused rather than a new code:
      // the salt record is an input to the trail's integrity, so a salt that
      // cannot be read leaves every value digest in the case unverifiable - which
      // is what `SENSITIVE_DECISION_JOURNAL_TAMPERED` says.  A dedicated name
      // would be a sixteenth code for the same condition.
      throw new CaseRefusal('SENSITIVE_DECISION_JOURNAL_TAMPERED');
    }
    if (saltRead.kind === 'ok') {
      salt = reviewSaltValue(saltRead.record);
      journal = trail ?? newDecisionJournal(listing.resolutionVersion, salt);
    } else if (trail === null) {
      // An *absent* record with no trail is the normal state of a case nobody has
      // decided anything in: the salt is created by the first decision, not by a
      // read (§4.7.3 - a read writes nothing).  The empty state is still folded
      // through `replayDecisions`, under a named placeholder, so that "nothing
      // decided yet" is not a second construction of the view that could drift
      // from the one a decided case gets.
      salt = NO_DECISION_SALT;
      journal = newDecisionJournal(listing.resolutionVersion, salt);
    } else {
      // A trail with no salt: the salt was lost, and every value digest in that
      // trail was taken under it.  Reading it anyway would report decisions whose
      // binding cannot be checked as if it had been.
      throw new CaseRefusal('SENSITIVE_DECISION_JOURNAL_TAMPERED');
    }
    try {
      return { decision: replayDecisions(journal, listing, salt), listing: listingView };
    } catch (error) {
      if (error instanceof SensitiveDecisionError) throw new CaseRefusal(error.code);
      throw error;
    }
  }

  /** `decisions.state` 与 `review.snapshot` 只差一件事：前者只要一半。
   *  两者**共用同一个核心**，所以不存在"其中一个读的是分段的东西"——这正是
   *  本轮要修的缺陷：原来它先在锁内取清单、出锁后才读盐与日记。 */
  async function handleDecisionsState(workspaceId: string) {
    const caseRoot = await caseRootOf(workspaceId);
    return (await withCaseLock(caseRoot, async (broker) =>
      await reviewStateInLock(broker, caseRoot, workspaceId))).decision;
  }

  /** 一致快照：两个读数在同一次取锁内取到，调用方不需要、也不应该再比较它们。 */
  async function handleReviewSnapshot(input: Extract<CaseRequest, { action: 'review.snapshot' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      // A test seam for ordering, not for behaviour: it runs with the lock already held, and the
      // read that follows is the real one.
      await deps.faultInjection?.holdSnapshotInLock?.({ requestId: input.requestId,
        workspaceId: input.workspaceId });
      return await reviewStateInLock(broker, caseRoot, input.workspaceId);
    });
  }

  async function loadTrail(workspaceId: string, code: CaseErrorCode, store = journals): Promise<unknown> {
    try { return await store.load(workspaceId); }
    catch (error) { if (error instanceof SidecarError) throw new CaseRefusal(code); throw error; }
  }

  async function loadBatches(workspaceId: string, code: CaseErrorCode): Promise<unknown> {
    try { return await batchJournals.load(workspaceId); }
    catch (error) { if (error instanceof SidecarError) throw new CaseRefusal(code); throw error; }
  }

  async function reviewSaltFor(workspaceId: string, caseRoot: string, trail: unknown): Promise<string> {
    const record = await readReviewSalt(caseRoot);
    if (record.kind === 'damaged') throw new CaseRefusal('SENSITIVE_DECISION_JOURNAL_TAMPERED');
    if (record.kind === 'absent' && trail !== null) throw new CaseRefusal('SENSITIVE_DECISION_JOURNAL_TAMPERED');
    const ensured = await ensureReviewSalt(caseRoot, { hasTrail: trail !== null });
    if (ensured.kind === 'refused') throw new CaseRefusal('SENSITIVE_DECISION_JOURNAL_TAMPERED');
    return reviewSaltValue(ensured.record);
  }

  async function handleReviewDecide(input: Extract<CaseRequest, { action: 'review.decide' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const scopeFields = input.scope ? { scope: input.scope } : {};
    let journal: unknown = null;
    const outcome = await commitAppendFiles({
      caseRoot, action: 'review.decide', trail: DECISION_TRAIL, workspaceId: input.workspaceId,
      completableFromPartial: true,
      token: input.clientToken, requestId: input.requestId,
      requestDigest: requestDigest('review.decide', { kind: input.kind, rowId: input.rowId, ...scopeFields,
        token: input.token ?? null, revokes: input.revokes ?? null,
        expectedDecisionDigest: input.expectedDecisionDigest,
        reviewContextDigest: input.reviewContextDigest, actor: input.actor },
        { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      trailProblemCode: 'SENSITIVE_DECISION_JOURNAL_TAMPERED',
      writeTrail: async () => {
        if (journal === null) throw new Error('review.decide: the trail was never assembled');
        await journals.commit(input.workspaceId, journal);
      },
      body: async (broker, act) => {
        const trail = await loadTrail(input.workspaceId, 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
        const salt = await reviewSaltFor(input.workspaceId, caseRoot, trail);
        if (!act.reconciling) await verifyReviewAuditInLock(broker, caseRoot);
        const listing = await reviewListInLock(broker, caseRoot);
        let base = trail ?? newDecisionJournal(listing.resolutionVersion, salt);
        if (act.reconciling && input.scope === 'matching' && trail) {
          // Some peer records may already be on disk. Rebuild from the head
          // the click named; append-store independently requires the complete
          // recomputation and every surviving byte to match the accepted intent.
          const stored = parseDecisionJournal(trail);
          const count = input.expectedDecisionDigest === decisionTrailDigest({ records: [] })
            ? 0 : stored.records.findIndex(record => record.digest === input.expectedDecisionDigest) + 1;
          base = { ...stored, records: stored.records.slice(0, count) };
        }
        try {
          // Read-before-write, in the order the design fixes: the state the caller
          // says it read is compared against the state that is there *now*, and
          // then the act is appended.  A mismatch is a stale click, not a conflict
          // to reconcile.
          const current = replayDecisions(base, listing, salt);
          if (await reviewContextDigest(listing) !== input.reviewContextDigest)
            throw new CaseRefusal('SENSITIVE_REVIEW_CONTEXT_STALE');
          if (decisionTrailDigest(current) !== input.expectedDecisionDigest)
            throw new CaseRefusal('SENSITIVE_DECISION_STALE');
          // The record's time is the **act's** time, taken from the ledger, not the
          // clock: the record's digest covers it, so a wall-clock reading would make
          // the same act produce different bytes on every retry - and then a
          // half-written act could never be proved to be this act's.
          const batches = await loadBatches(input.workspaceId, 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
          const merges = batches ? replayBatches(batches, base).merges : undefined;
          journal = appendDecision(base, listing, salt, {
            rowId: input.rowId, kind: input.kind, actor: input.actor, at: act.startedAt,
            token: input.token ?? null, revokes: input.revokes ?? null,
          }, merges, input.scope);
          const view = replayDecisions(journal, listing, salt);
          await checkManualTokenUse(broker, caseRoot, input.workspaceId, salt, listing, current, view);
          return {
            // `inputDigest` is what this act actually read, so the listing travels in
            // it: a moved resolution must disqualify a later recomputation from
            // standing in for this act (see `provesOriginalIntent`).
            inputDigest: intentDigest('review.decide', { rowId: input.rowId, kind: input.kind, ...scopeFields,
              token: input.token ?? null, revokes: input.revokes ?? null,
              expectedDecisionDigest: input.expectedDecisionDigest,
              reviewContextDigest: input.reviewContextDigest,
              listing: sha256(canonical(listing.documents)) }),
            stableDigest: sha256(canonical(view)), resultPayload: view as unknown as Record<string, unknown>,
            files: decisionTrailFiles(journal),
          };
        } catch (error) {
          if (error instanceof SensitiveDecisionError) throw new CaseRefusal(error.code);
          throw error;
        }
      },
    });
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return sensitiveDecisionViewSchema.parse(outcome.payload);
  }

  async function handleBatchPlan(input: Extract<CaseRequest, { action: 'batch.plan' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const trail = await loadTrail(input.workspaceId, 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
    const salt = await reviewSaltFor(input.workspaceId, caseRoot, trail);
    const batches = await loadBatches(input.workspaceId, 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
    const listing = await withCaseLock(caseRoot, async (broker) => await reviewListInLock(broker, caseRoot));
    // A plan writes nothing, so it is a read with a bigger answer: the same listing
    // the write would be admitted against, and both trails.  `planBatch` refuses a
    // selection that names nothing, which is why a plan can be used as a probe
    // without the case having to be decided first.
    const decisions = trail ?? newDecisionJournal(listing.resolutionVersion, salt);
    const ledger = batches ?? newBatchJournal(listing.resolutionVersion, salt);
    try {
      return sensitiveBatchPlanSchema.parse(planBatch(listing, decisions, ledger, {
        kind: input.kind, method: input.method, axis: input.axis, values: input.values,
        token: input.token ?? null,
      }, salt));
    } catch (error) {
      if (error instanceof SensitiveBatchError) throw new CaseRefusal(error.code);
      throw error;
    }
  }

  async function handleBatchApply(input: Extract<CaseRequest, { action: 'batch.apply' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    let nextDecisions: unknown = null;
    let nextBatches: unknown = null;
    const outcome = await commitAppendFiles({
      caseRoot, action: 'batch.apply', trail: BATCH_TRAIL, workspaceId: input.workspaceId,
      completableFromPartial: false,
      token: input.clientToken, requestId: input.requestId,
      requestDigest: requestDigest('batch.apply', { kind: input.kind, method: input.method,
        axis: input.axis, values: input.values, token: input.token ?? null,
        scopeDigest: input.scopeDigest, expectedDecisionDigest: input.expectedDecisionDigest,
        reviewContextDigest: input.reviewContextDigest, actor: input.actor },
        { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      trailProblemCode: 'SENSITIVE_BATCH_JOURNAL_TAMPERED',
      writeTrail: async () => {
        if (nextDecisions === null || nextBatches === null)
          throw new Error('batch.apply: the trails were never assembled');
        // The decisions first, then the batch record that claims them: the batch's
        // window names the decision records it drove, and a batch written first
        // would name records the directory does not have yet.
        await journals.commit(input.workspaceId, nextDecisions);
        await batchJournals.commit(input.workspaceId, nextBatches);
      },
      body: async (broker, act) => {
        await verifyReviewAuditInLock(broker, caseRoot);
        const listing = await reviewListInLock(broker, caseRoot);
        const trail = await loadTrail(input.workspaceId, 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
        const salt = await reviewSaltFor(input.workspaceId, caseRoot, trail);
        const batches = await loadBatches(input.workspaceId, 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
        const decisions = trail ?? newDecisionJournal(listing.resolutionVersion, salt);
        const ledger = batches ?? newBatchJournal(listing.resolutionVersion, salt);
        try {
          const current = replayDecisions(decisions, listing, salt);
          if (await reviewContextDigest(listing) !== input.reviewContextDigest)
            throw new CaseRefusal('SENSITIVE_REVIEW_CONTEXT_STALE');
          if (decisionTrailDigest(current) !== input.expectedDecisionDigest)
            throw new CaseRefusal('SENSITIVE_DECISION_STALE');
          // Same reason as `review.decide`: the records this act writes carry the
          // act's time, and the act's time comes from the ledger so that the same
          // act is the same bytes however long after the crash it is resumed.
          const applied = confirmBatch(listing, decisions, ledger, {
            kind: input.kind, method: input.method, axis: input.axis, values: input.values,
            token: input.token ?? null,
          }, input.scopeDigest, { actor: input.actor, at: act.startedAt }, salt);
          nextDecisions = applied.decisions;
          nextBatches = applied.batches;
          const view = replayDecisions(applied.decisions, listing, salt);
          await checkManualTokenUse(broker, caseRoot, input.workspaceId, salt, listing, current, view);
          return {
            inputDigest: intentDigest('batch.apply', { kind: input.kind, method: input.method,
              axis: input.axis, values: input.values, token: input.token ?? null,
              scopeDigest: input.scopeDigest, reviewContextDigest: input.reviewContextDigest,
              listing: sha256(canonical(listing.documents)) }),
            stableDigest: sha256(canonical(view)), resultPayload: view as unknown as Record<string, unknown>,
            files: [...decisionTrailFiles(applied.decisions), ...batchTrailFiles(applied.batches)],
          };
        } catch (error) {
          if (error instanceof SensitiveDecisionError) throw new CaseRefusal(error.code);
          if (error instanceof SensitiveBatchError) throw new CaseRefusal(error.code);
          throw error;
        }
      },
    });
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return sensitiveDecisionViewSchema.parse(outcome.payload);
  }

  async function loadManual(workspaceId: string) {
    try { return await manualJournals.load(workspaceId); }
    catch (error) {
      if (error instanceof SidecarError) throw new CaseRefusal('SENSITIVE_MANUAL_JOURNAL_TAMPERED');
      throw error;
    }
  }

  async function checkManualTokenUse(broker: NativePathBroker, caseRoot: string, workspaceId: string,
    salt: string, listing: ReturnType<typeof buildSensitiveReviewList>,
    before: ReturnType<typeof replayDecisions>, after: ReturnType<typeof replayDecisions>) {
    const prior = new Map(before.entries.map(entry => [entry.rowId, entry.token]));
    const changed = after.entries.filter(entry => entry.token && entry.token !== prior.get(entry.rowId));
    if (!changed.length) return;
    await verifyManualAuditInLock(broker, caseRoot);
    const journal = await loadManual(workspaceId);
    if (!journal) return;
    // A kept rule still owns its token: restoring it must remain unambiguous.
    const reserved = new Map<string, { token: string; categoryId: string; valueDigest: string }>();
    for (const record of sensitiveManualJournalSchema.parse(journal).records) {
      if (record.kind === 'add' && record.token && record.categoryId)
        reserved.set(record.ruleId, { token: record.token, categoryId: record.categoryId,
          valueDigest: record.valueDigest });
      if (record.kind === 'revoke') reserved.delete(record.ruleId);
    }
    const values = new Map(listing.rows.map(row => [row.rowId, row]));
    const rules = [...reserved.values()];
    for (const entry of changed) {
      const row = values.get(entry.rowId)!;
      if (rules.some(rule => rule.token === entry.token && !manualOwnsReviewValue(rule, row, salt)))
        throw new CaseRefusal('SENSITIVE_MANUAL_TOKEN_TAKEN');
    }
  }

  async function listingForManualPlan(broker: NativePathBroker, caseRoot: string, workspaceId: string,
    listing: ReturnType<typeof buildSensitiveReviewList>) {
    const { decision } = await reviewStateInLock(broker, caseRoot, workspaceId, listing);
    const tokens = new Map(decision.entries.map(entry => [entry.rowId, entry.token]));
    return { ...listing, rows: listing.rows.map(row => ({ ...row, reviewToken: tokens.get(row.rowId) ?? null })) };
  }

  async function manualSaltFor(caseRoot: string, journal: unknown): Promise<string> {
    const salt = await readReviewSalt(caseRoot);
    if (salt.kind === 'damaged' || (salt.kind === 'absent' && journal !== null))
      throw new CaseRefusal('SENSITIVE_MANUAL_JOURNAL_TAMPERED');
    return salt.kind === 'absent' ? NO_DECISION_SALT : reviewSaltValue(salt.record);
  }

  async function verifyManualAuditInLock(broker: NativePathBroker, caseRoot: string): Promise<void> {
    const ledger = await readLedger(broker, caseRoot);
    if (!ledger.ok) throw new CaseRefusal(ledger.code);
    const latest = [...ledger.rows].reverse().find((row) => row.state === 'committed'
      && (row.action === 'manual.apply' || row.action === 'manual.revoke'));
    if (!latest) return;
    const observed = await readTree(broker, caseRoot, MANUAL_TRAIL);
    if (observed.kind !== 'tree' || observed.digest !== latest.artifactDigest)
      throw new CaseRefusal('SENSITIVE_MANUAL_JOURNAL_TAMPERED');
  }

  async function runManual(action: 'manual.plan' | 'manual.apply' | 'manual.revoke' | 'manual.state',
    caseRoot: string, workspaceId: string, payload: Record<string, unknown>) {
    const engine = await runCaseJob(engineDeps(deps.scanTimeoutMs), {
      action, caseRoot, caseId: workspaceId, input: payload,
      sourceSha256: sha256(canonical({ payload })), secret: null,
    });
    return engine.receipt;
  }

  async function manualSnapshotInLock(broker: NativePathBroker, caseRoot: string,
    workspaceId: string) {
    await verifyManualAuditInLock(broker, caseRoot);
    const listing = await reviewListInLock(broker, caseRoot);
    const journal = await loadManual(workspaceId);
    const salt = await manualSaltFor(caseRoot, journal);
    return { listing, journal, salt };
  }

  async function handleManualPlan(input: Extract<CaseRequest, { action: 'manual.plan' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const documents = await caseDocuments(deps.store, input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const { listing, journal, salt } = await manualSnapshotInLock(broker, caseRoot, input.workspaceId);
      const request = { documentId: input.documentId, start: input.start, end: input.end,
        categoryId: input.categoryId, scope: input.scope, token: input.token };
      const receipt = await runManual('manual.plan', caseRoot, input.workspaceId, {
        operation: 'plan', documents, listing: await listingForManualPlan(broker, caseRoot, input.workspaceId, listing),
        journal, salt, request, actor: null, at: null,
      });
      return sensitiveManualPlanSchema.parse(receipt.plan);
    });
  }

  async function handleManualState(input: Extract<CaseRequest, { action: 'manual.state' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const documents = await caseDocuments(deps.store, input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const { listing, journal, salt } = await manualSnapshotInLock(broker, caseRoot, input.workspaceId);
      const receipt = await runManual('manual.state', caseRoot, input.workspaceId, {
        operation: 'state', documents, listing, journal, salt, request: null, actor: null, at: null,
      });
      return sensitiveManualDraftSchema.parse(receipt.draft);
    });
  }

  async function handleManualWrite(input: Extract<CaseRequest, { action: 'manual.apply' | 'manual.revoke' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const documents = await caseDocuments(deps.store, input.workspaceId);
    const prior = await loadManual(input.workspaceId);
    const decisionTrail = await loadTrail(input.workspaceId, 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
    const salt = await reviewSaltFor(input.workspaceId, caseRoot, prior ?? decisionTrail);
    let next: unknown = null;
    const request = input.action === 'manual.apply'
      ? { documentId: input.documentId, start: input.start, end: input.end,
        categoryId: input.categoryId, scope: input.scope, token: input.token }
      : input.mode ? { ruleId: input.ruleId, mode: input.mode } : input.ruleId;
    const outcome = await commitAppendFiles({
      caseRoot, action: input.action, trail: MANUAL_TRAIL, workspaceId: input.workspaceId,
      completableFromPartial: false, token: input.clientToken, requestId: input.requestId,
      requestDigest: requestDigest(input.action, { request,
        scopeDigest: input.action === 'manual.apply' ? input.scopeDigest : null,
        actor: input.actor }, { manualVersion: SENSITIVE_MANUAL_VERSION }),
      trailProblemCode: 'SENSITIVE_MANUAL_JOURNAL_TAMPERED',
      writeTrail: async () => {
        if (next === null) throw new Error('manual trail was never assembled');
        await manualJournals.commit(input.workspaceId, next);
      },
      body: async (broker, act) => {
        await verifyManualAuditInLock(broker, caseRoot);
        const listing = await reviewListInLock(broker, caseRoot);
        const journal = await loadManual(input.workspaceId);
        const receipt = await runManual(input.action, caseRoot, input.workspaceId, {
          operation: input.action === 'manual.apply' ? 'apply' : 'revoke',
          documents, listing: input.action === 'manual.apply'
            ? await listingForManualPlan(broker, caseRoot, input.workspaceId, listing) : listing,
          journal, salt, request, actor: input.actor, at: act.startedAt,
        });
        if (input.action === 'manual.apply'
          && sensitiveManualPlanSchema.parse(receipt.plan).planDigest !== input.scopeDigest)
          throw new CaseRefusal('SENSITIVE_MANUAL_RULE_STALE');
        next = sensitiveManualJournalSchema.parse(receipt.journal);
        const draft = sensitiveManualDraftSchema.parse(receipt.draft);
        return {
          inputDigest: intentDigest(input.action, { request, listing: sha256(canonical(listing.documents)),
            scopeDigest: input.action === 'manual.apply' ? input.scopeDigest : null }),
          stableDigest: sha256(canonical(draft)), resultPayload: draft as unknown as Record<string, unknown>,
          files: manualTrailFiles(next),
        };
      },
    });
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return sensitiveManualDraftSchema.parse(outcome.payload);
  }

  async function regionSourceInput(workspaceId: string,
    receipt: ReturnType<typeof sensitiveResolutionReceiptSchema.parse>) {
    const imported = await routes.inputs(workspaceId);
    const boundIds = new Set(receipt.documents.map(item => item.documentId));
    if (boundIds.size === 0 || boundIds.size !== receipt.documents.length || imported.length !== boundIds.size
        || new Set(imported.map(item => item.materialId)).size !== imported.length
        || imported.some(item => !boundIds.has(item.materialId)))
      throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    const materials: RegionStagePayload['materials'] = [];
    const caseDocuments: RegionStagePayload['caseDocuments'] = [];
    const sources: RegionSourceFile[] = [];
    const textInspections: RegionTextInspection[] = [];
    for (const bound of receipt.documents) {
      let source: Awaited<ReturnType<RouteRecordStore['parsedTextSource']>>;
      let textLength: number | undefined;
      try {
        source = await routes.parsedTextSource(workspaceId, bound.documentId, { forRegion: true });
        if (source) textLength = unicodeCodePointLength(source.material.text);
      }
      catch (error) {
        if (error instanceof SidecarError || error instanceof TypeError)
          throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
        throw error;
      }
      if (!source || source.material.documentId !== bound.documentId
          || !['ocr', 'verified-text'].includes(source.sourceKind)
          || textLength !== bound.textLength
          || sha256(source.material.text) !== bound.textSha256)
        throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
      caseDocuments.push({ documentId: bound.documentId, text: source.material.text,
        sourceKind: source.sourceKind, sourceSha256: source.sourceSha256,
        jobId: source.jobId, routeJobId: source.routeJobId });
      if (source.sourceKind === 'ocr') {
        materials.push(source.material);
        sources.push(...source.imageFiles.map(file => ({ documentId: bound.documentId, ...file })));
      } else if ('textInspection' in source && source.textInspection) {
        textInspections.push(source.textInspection);
      }
    }
    return { caseDocuments, materials, sources, textInspections };
  }

  async function handleRegionPlan(input: Extract<CaseRequest, { action: 'region.plan' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const resolved = await readCommitted(broker, caseRoot, 'resolve.run');
      if (resolved.kind === 'refused') throw new CaseRefusal(resolved.code);
      if (resolved.kind === 'none') throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
      const receipt = sensitiveResolutionReceiptSchema.parse(resolved.container.payload);
      const { materials, caseDocuments, sources, textInspections } = await regionSourceInput(input.workspaceId, receipt);
      const payload = { materials, caseDocuments, receipt, sourceKind: 'ocr-verified' as const };
      const engine = await runCaseJob(engineDeps(deps.scanTimeoutMs), {
        action: 'region.plan', caseRoot, caseId: input.workspaceId, input: payload,
        regionStage: { payload: { ...payload, decision: null, manualDraft: null },
          sources, textInspections },
        sourceSha256: sha256(canonical({ payload })), secret: null,
      });
      return sensitiveRegionPlanSchema.parse(engine.receipt);
    });
  }

  async function regionFinalInputInLock(broker: NativePathBroker, caseRoot: string,
    workspaceId: string): Promise<{ payload: RegionStagePayload;
      sources: RegionSourceFile[]; textInspections: RegionTextInspection[] }> {
    const policy = await readPolicyInLock(broker, caseRoot, null);
    const currentPolicyDigest = sha256(canonical(policy));
    const scanned = await readCommitted(broker, caseRoot, 'scan.run');
    if (scanned.kind === 'refused') throw new CaseRefusal(scanned.code);
    if (scanned.kind === 'none') throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    if (scanned.container.resultPayload.policyDigest !== currentPolicyDigest)
      throw new CaseRefusal('SENSITIVE_POLICY_STALE');
    const resolved = await readCommitted(broker, caseRoot, 'resolve.run');
    if (resolved.kind === 'refused') throw new CaseRefusal(resolved.code);
    if (resolved.kind === 'none') throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    const receipt = sensitiveResolutionReceiptSchema.parse(resolved.container.payload);
    const scan = caseScanReceiptSchema.parse(scanned.container.payload);
    const { decision } = await reviewStateInLock(broker, caseRoot, workspaceId);
    const { materials, caseDocuments, sources, textInspections } = await regionSourceInput(workspaceId, receipt);
    if (!regionSourceMatchesScan(policy, scan, receipt))
      throw new CaseRefusal('SENSITIVE_RESOLUTION_STALE');
    const { listing, journal, salt } = await manualSnapshotInLock(broker, caseRoot,
      workspaceId);
    // These are all the exact parsed texts just sealed above. Reading caseDocuments here
    // would open the same route a second time and could leak its storage error as
    // an unrelated INTERNAL_ERROR before the region boundary names the refusal.
    const documents = caseDocuments.map((material) => ({ documentId: material.documentId,
      text: material.text }));
    const manual = await runManual('manual.state', caseRoot, workspaceId,
      { operation: 'state', documents, listing, journal, salt,
        request: null, actor: null, at: null });
    const manualDraft = sensitiveManualDraftSchema.parse(manual.draft);
    return { payload: { sourceKind: 'ocr-verified', materials, caseDocuments, receipt, decision,
      manualDraft }, sources, textInspections };
  }

  type LockedPlanCache = Map<string, FinalRegionPlan>;

  async function finalPlanInLock(broker: NativePathBroker, caseRoot: string,
    workspaceId: string, staged?: Awaited<ReturnType<typeof regionFinalInputInLock>>,
    planCache?: LockedPlanCache): Promise<FinalRegionPlan> {
    const region = staged ?? await regionFinalInputInLock(broker, caseRoot, workspaceId);
    const sourceSha256 = sha256(canonical(region.payload));
    const hit = planCache?.get(sourceSha256);
    if (hit) return hit;
    const engine = await runCaseJob(engineDeps(Math.min(840_000, Math.max(deps.scanTimeoutMs, 120_000))), {
      action: 'region.final-plan', caseRoot, caseId: workspaceId, input: {},
      regionStage: region, sourceSha256, secret: null,
    });
    const plan = finalRegionPlanSchema.parse(engine.receipt);
    // A worker cannot turn an OCR source into a text-only plan by omitting
    // its pages. Compare the verified projection as well as the plan hashes.
    if (!await verifyFinalRegionPlanDigests(plan)
        || plan.materials.length !== region.payload.materials.length
        || plan.materials.some((material, index) => {
          const source = region.payload.materials[index];
          return material.documentId !== source.documentId || material.pages.length !== source.pages.length
            || material.pages.some((page, i) => page.imageSha256 !== source.pages[i].imageSha256
              || page.width !== source.pages[i].width || page.height !== source.pages[i].height);
        }))
      throw new CaseRefusal('SENSITIVE_REGION_OUTPUT_INVALID');
    planCache?.set(sourceSha256, plan);
    return plan;
  }

  async function handleRegionFinalPlan(input: Extract<CaseRequest,
    { action: 'region.final-plan' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) =>
      await finalPlanInLock(broker, caseRoot, input.workspaceId));
  }

  async function handleRegionRender(input: Extract<CaseRequest,
    { action: 'region.render' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const outcome = await withCaseLock(caseRoot, async (broker) => {
      const committed = await commitReplace(broker, {
      caseRoot, action: 'region.render', workspaceId: input.workspaceId,
      token: input.clientToken, requestId: input.requestId,
      requestDigest: requestDigest('region.render', {
        workspaceId: input.workspaceId, planDigest: input.planDigest,
      }, { finalRegionVersion: FINAL_REGIONS_VERSION }),
      body: async () => {
        const region = await regionFinalInputInLock(broker, caseRoot, input.workspaceId);
        const plan = await finalPlanInLock(broker, caseRoot, input.workspaceId, region);
        if (plan.planDigest !== input.planDigest) throw new CaseRefusal('SENSITIVE_REGION_STALE');
        if (!plan.publishable) throw new CaseRefusal('SENSITIVE_REGION_AGENT_UNPUBLISHABLE');
        const pages = region.sources.length;
        const timeoutMs = Math.min(840_000, Math.max(deps.scanTimeoutMs, 60_000 + pages * 4_000));
        const engine = await runCaseJob(engineDeps(timeoutMs), {
          action: 'region.render', caseRoot, caseId: input.workspaceId, input: {},
          regionStage: { ...region, planDigest: input.planDigest },
          sourceSha256: sha256(canonical(region.payload)), secret: null,
        });
        const manifest = await stageRegionProduct(broker, caseRoot, input.workspaceId,
          engine.outputDirectory, engine.outputIdentity, plan, engine.receipt);
        const resultPayload = regionRenderResultSchema.parse({
          planDigest: manifest.planDigest, contextDigest: manifest.contextDigest,
          pages: manifest.pages, renderDigest: manifest.renderDigest,
        });
        return { inputDigest: intentDigest('region.render', {
          planDigest: input.planDigest, contextDigest: plan.contextDigest }),
          stableDigest: sha256(canonical(resultPayload)), resultPayload,
          payload: manifest as unknown as Record<string, unknown> };
      },
      });
      if (committed.kind === 'committed') {
        const current = await readCommitted(broker, caseRoot, 'region.render');
        if (current.kind === 'refused') throw new CaseRefusal(current.code);
        if (current.kind === 'none') throw new CaseRefusal('IDEMPOTENCY_RESULT_UNAVAILABLE');
        const manifest = await verifyRegionManifest(broker, caseRoot,
          current.container.payload);
        if (manifest.renderDigest !== committed.payload.renderDigest)
          throw new CaseRefusal('IDEMPOTENCY_DIVERGENCE');
        const plan = await finalPlanInLock(broker, caseRoot, input.workspaceId);
        if (plan.planDigest !== manifest.planDigest
          || plan.contextDigest !== manifest.contextDigest)
          throw new CaseRefusal('SENSITIVE_REGION_STALE');
      }
      return committed;
    });
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return regionRenderResultSchema.parse(outcome.payload);
  }

  async function handleRegionPage(input: Extract<CaseRequest, { action: 'region.page' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const current = await readCommitted(broker, caseRoot, 'region.render');
      if (current.kind === 'refused') throw new CaseRefusal(current.code);
      if (current.kind === 'none') throw new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
      const manifest = regionManifestSchema.parse(current.container.payload);
      if (manifest.workspaceId !== input.workspaceId || manifest.renderDigest !== input.renderDigest)
        throw new CaseRefusal('SENSITIVE_REGION_STALE');
      const plan = await finalPlanInLock(broker, caseRoot, input.workspaceId);
      if (plan.planDigest !== manifest.planDigest || plan.contextDigest !== manifest.contextDigest)
        throw new CaseRefusal('SENSITIVE_REGION_STALE');
      await verifyRegionManifest(broker, caseRoot, manifest);
      const bytes = await readRegionPage(broker, caseRoot, manifest,
        input.documentId, input.page);
      const metadata = manifest.pages.find((page) => page.documentId === input.documentId
        && page.page === input.page);
      if (!metadata) throw new CaseRefusal('SENSITIVE_REGION_MANIFEST_TAMPERED');
      return regionPageResultSchema.parse({ documentId: input.documentId,
        page: input.page, renderDigest: manifest.renderDigest, sha256: metadata.sha256,
        bytes: bytes.length, image: bytes.toString('base64') });
    });
  }

  async function reviewReadinessInLock(broker: NativePathBroker, caseRoot: string,
    workspaceId: string, expectedPreviewDigest: string | null, planCache?: LockedPlanCache) {
      const policy = await readPolicyInLock(broker, caseRoot, null);
      const scanned = await readCommitted(broker, caseRoot, 'scan.run');
      if (scanned.kind === 'refused') throw new CaseRefusal(scanned.code);
      const resolved = await readCommitted(broker, caseRoot, 'resolve.run');
      if (resolved.kind === 'refused') throw new CaseRefusal(resolved.code);
      const current = await readCommitted(broker, caseRoot, 'region.render');
      if (current.kind === 'refused') throw new CaseRefusal(current.code);
      const declaredManifest = current.kind === 'ok'
        ? parseRegionManifest(current.container.payload) : null;
      if (declaredManifest && declaredManifest.workspaceId !== workspaceId)
        throw new CaseRefusal('SENSITIVE_REGION_MANIFEST_TAMPERED');
      let manifest: Awaited<ReturnType<typeof verifyRegionManifest>> | null = null;
      let imageArtifactInvalid = false;
      if (declaredManifest) {
        try { manifest = await verifyRegionManifest(broker, caseRoot, declaredManifest); }
        catch (error) {
          if (!(error instanceof RegionArtifactError)
              || error.code !== 'SENSITIVE_REGION_MANIFEST_TAMPERED') throw error;
          imageArtifactInvalid = true;
        }
      }
      const policyDigest = sha256(canonical(policy));
      const scanDigest = scanned.kind === 'ok' ? sha256(canonical(scanned.container.payload)) : null;
      const resolutionDigest = resolved.kind === 'ok'
        ? sha256(canonical(resolved.container.payload)) : null;
      let sourceProblem: ReadinessFacts['sourceProblem'] = null;
      let plan: Awaited<ReturnType<typeof finalPlanInLock>> | null = null;
      let previewDigest: string;
      try {
        const region = await regionFinalInputInLock(broker, caseRoot, workspaceId);
        plan = await finalPlanInLock(broker, caseRoot, workspaceId, region, planCache);
        const documents = region.payload.caseDocuments.map((material) =>
          ({ documentId: material.documentId, text: material.text }));
        const preview = buildSensitivePreview(documents, region.payload.receipt);
        previewDigest = await readinessPreviewDigest(preview, plan.contextDigest);
      } catch (error) {
        const code = error instanceof CaseRefusal ? error.code
          : error instanceof EngineRefusal ? error.code : null;
        sourceProblem = readinessSourceProblem(code);
        if (sourceProblem === null) throw error;
        previewDigest = sha256(canonical({ unavailable: sourceProblem,
          policyDigest, scanDigest, resolutionDigest }));
      }
      const textOnly = plan && textOnlyPageBinding(plan);
      const imageState: ReadinessFacts['imageState'] = imageArtifactInvalid ? 'stale'
        : textOnly ? 'not-required'
        : manifest === null ? 'missing'
        : plan !== null && plan.planDigest === manifest.planDigest
          && plan.contextDigest === manifest.contextDigest ? 'current' : 'stale';
      return await deriveReadiness({ policyDigest, scanDigest, resolutionDigest,
        finalContextDigest: plan?.contextDigest ?? null, previewDigest,
        renderDigest: imageArtifactInvalid ? null : (textOnly ?? manifest)?.renderDigest ?? null,
        expectedPreviewDigest,
        imageState, sourceProblem, planBlockers: plan?.blockers ?? [] });
  }

  async function handleReviewReadiness(input: Extract<CaseRequest,
    { action: 'review.readiness' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    return await withCaseLock(caseRoot, async (broker) => {
      const witness = await committedPreviewWitnessInLock(broker, caseRoot, input.workspaceId);
      const reading = await reviewReadinessInLock(broker, caseRoot,
        input.workspaceId, input.expectedPreviewDigest ?? witness?.previewDigest ?? null);
      return bindCommittedPreview(reading, witness);
    });
  }

  async function committedPreviewWitnessInLock(broker: NativePathBroker, caseRoot: string,
    workspaceId: string) {
    const stored = await readCommitted(broker, caseRoot, 'review.confirm-preview');
    if (stored.kind === 'refused') throw new CaseRefusal(stored.code);
    const ledger = await readCaseLedger(broker, caseRoot);
    if (!ledger.ok) throw new CaseRefusal(ledger.code);
    try { return verifyPreviewWitnessRecord(stored, ledger.rows, workspaceId); }
    catch (error) {
      if (error instanceof PublicationLockError && error.blockers.length === 1
        && error.blockers[0] === 'PREVIEW_NOT_CONFIRMED') return null;
      throw error;
    }
  }

  async function previewWitnessInLock(broker: NativePathBroker, caseRoot: string,
    workspaceId: string): Promise<{ expectedPreviewDigest: string }> {
    const witness = await committedPreviewWitnessInLock(broker, caseRoot, workspaceId);
    if (witness === null) throw new PublicationLockError(['PREVIEW_NOT_CONFIRMED']);
    const current = await reviewReadinessInLock(broker, caseRoot, workspaceId,
      witness.previewDigest);
    if (current.contextDigest !== witness.contextDigest
      || current.renderDigest !== witness.renderDigest
      || current.previewDigest !== witness.previewDigest)
      throw new PublicationLockError(REVIEW_READINESS_BLOCKERS.filter((blocker) =>
        blocker === 'PREVIEW_STALE' || current.blockers.includes(blocker)));
    return { expectedPreviewDigest: witness.previewDigest };
  }

  async function handleConfirmPreview(input: Extract<CaseRequest,
    { action: 'review.confirm-preview' }>) {
    const caseRoot = await caseRootOf(input.workspaceId);
    const outcome = await withCaseLock(caseRoot, async (broker) => await commitReplace(broker, {
      caseRoot, action: 'review.confirm-preview', workspaceId: input.workspaceId,
      token: input.clientToken, requestId: input.requestId,
      requestDigest: requestDigest('review.confirm-preview', {
        expectedPreviewDigest: input.expectedPreviewDigest, workspaceId: input.workspaceId,
      }, { policyVersion: catalogue.policyVersion, ruleSetVersion: catalogue.ruleSetVersion }),
      body: async () => {
        const reading = await reviewReadinessInLock(broker, caseRoot,
          input.workspaceId, input.expectedPreviewDigest);
        if (reading.previewDigest !== input.expectedPreviewDigest)
          throw new CaseRefusal('SENSITIVE_REVIEW_CONTEXT_STALE');
        if (reading.renderDigest === null || reading.blockers.includes('IMAGE_NOT_RENDERED')
          || reading.blockers.includes('IMAGE_STALE'))
          throw new CaseRefusal('SENSITIVE_REGION_STALE');
        if (reading.blockers.some((blocker) => blocker === 'OCR_SOURCE_CHANGED'
          || blocker === 'POLICY_SCAN_STALE' || blocker === 'SCAN_RESOLUTION_STALE'
          || blocker === 'MANUAL_SPAN_SPLIT'))
          throw new CaseRefusal('SENSITIVE_REVIEW_CONTEXT_STALE');
        const witness = previewConfirmationSchema.parse({
          previewDigest: reading.previewDigest, contextDigest: reading.contextDigest,
          renderDigest: reading.renderDigest,
        });
        return { inputDigest: intentDigest('review.confirm-preview', {
          expectedPreviewDigest: input.expectedPreviewDigest,
          contextDigest: reading.contextDigest, renderDigest: reading.renderDigest,
        }), stableDigest: sha256(canonical(witness)), resultPayload: witness,
        payload: witness };
      },
    }));
    if (outcome.kind !== 'committed') throw new CaseRefusal(outcome.code, 'operationId' in outcome && typeof outcome.operationId === 'string' ? outcome.operationId : undefined);
    return previewConfirmationSchema.parse(outcome.payload);
  }

  function engineDeps(timeoutMs: number): CaseEngineDeps {
    return { store: deps.store, installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot,
      timeoutMs, sendSecret: deps.sendSecret, onScanDiagnostic: deps.onScanDiagnostic };
  }

  type SafeTextPreparation = { workspaceId: string; releaseId: string;
    expectedContextDigest: string };

  async function preparePublishSafeTextInLock(broker: NativePathBroker, caseRoot: string,
    input: SafeTextPreparation, signal: AbortSignal, planCache?: LockedPlanCache) {
    if (signal.aborted) throw new EngineRefusal('CANCELLED');
    const region = await regionFinalInputInLock(broker, caseRoot, input.workspaceId);
    const plan = await finalPlanInLock(broker, caseRoot, input.workspaceId, region, planCache);
    if (!plan.publishable) throw new CaseRefusal('SENSITIVE_REGION_AGENT_UNPUBLISHABLE');
    if (plan.contextDigest !== input.expectedContextDigest)
      throw new EngineRefusal('SENSITIVE_RELEASE_PLAN_STALE');
    const current = await readCommitted(broker, caseRoot, 'region.render');
    if (current.kind === 'refused') throw new CaseRefusal(current.code);
    const stored = current.kind === 'ok' ? await verifyRegionManifest(broker, caseRoot, current.container.payload) : null;
    const manifest = textOnlyPageBinding(plan) ?? stored;
    if (!manifest) throw new CaseRefusal('SENSITIVE_REGION_OUTPUT_INVALID');
    if ((stored && stored.workspaceId !== input.workspaceId) ||
        manifest.contextDigest !== plan.contextDigest || manifest.planDigest !== plan.planDigest)
      throw new EngineRefusal('SENSITIVE_RELEASE_PLAN_STALE');
    const engine = await runCaseJob(engineDeps(deps.scanTimeoutMs), {
      action: 'publish.safe-text', caseRoot, caseId: input.workspaceId,
      input: {}, regionStage: { ...region,
        releaseId: input.releaseId, expectedContextDigest: plan.contextDigest },
      sourceSha256: sha256(canonical(region.payload)), secret: null, signal,
    });
    return await verifyReleasePlanJob(broker, caseRoot, engine, async () => {
      const safeText = await verifySafeTextPackage(broker, engine.outputDirectory,
        engine.outputIdentity, { releaseId: input.releaseId,
          contextDigest: input.expectedContextDigest }, engine.raw);
      if (safeText.files.length !== region.payload.caseDocuments.length + 1)
        throw new CaseRefusal('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
      // The case lock excludes Main writers. This second read also catches
      // out-of-band OCR, decision and image drift during the case job.
      const after = await finalPlanInLock(broker, caseRoot, input.workspaceId);
      if (!after.publishable || after.planDigest !== plan.planDigest ||
          after.contextDigest !== plan.contextDigest)
        throw new EngineRefusal('SENSITIVE_RELEASE_PLAN_STALE');
      if (current.kind === 'ok') await verifyRegionManifest(broker, caseRoot, current.container.payload);
      await recheckSafeTextPackage(broker, safeText);
      return { safeText, manifest };
    });
  }

  async function readArtifactMapping(broker: NativePathBroker, caseRoot: string, workspaceId: string, summaryOnly: boolean) {
    const reader = { transaction: deps.store.inspectTransaction.bind(deps.store) };
    const resolution = await readCommitted(broker, caseRoot, 'resolve.run');
    if (resolution.kind === 'refused') throw new ArtifactRestoreError('MAPPING_INVALID');
    if (resolution.kind === 'ok') {
      const listing = await reviewListInLock(broker, caseRoot);
      const { decision } = await reviewStateInLock(broker, caseRoot, workspaceId, listing, new DecisionJournalStore(reader));
      const raw = new Map(listing.rows.map(row => [row.rowId, row.text]));
      const pairs: MappingPair[] = [];
      for (const entry of decision.entries) {
        if (entry.token !== null) {
          const original = raw.get(entry.rowId);
          if (!original) throw new ArtifactRestoreError('MAPPING_INVALID');
          pairs.push([entry.token, original]);
        }
      }
      await verifyManualAuditInLock(broker, caseRoot);
      const journal = await new ManualJournalStore(reader).load(workspaceId);
      const tokens = new Set(pairs.map(([token]) => token));
      if (journal !== null && summaryOnly) {
        // Only the selected case runs the worker to replay manual occurrences.
        const salt = await manualSaltFor(caseRoot, journal);
        for (const token of activeManualTokens(journal, listing.reviewVersion, salt)) tokens.add(token);
      } else if (journal !== null) {
        const documents = await caseDocuments(deps.store, workspaceId);
        const salt = await manualSaltFor(caseRoot, journal);
        const result = await runManual('manual.state', caseRoot, workspaceId,
          { operation: 'state', documents, listing, journal, salt, request: null, actor: null, at: null });
        const draft = sensitiveManualDraftSchema.parse(result.draft);
        const rules = new Map(draft.rules.filter(rule => rule.inForce).map(rule => [rule.ruleId, rule.token]));
        for (const hit of draft.hits) {
          const token = rules.get(hit.ruleId);
          if (!token) throw new ArtifactRestoreError('MAPPING_INVALID');
          pairs.push([token, hit.text]);
        }
      }
      // A revoked/kept decision takes precedence over any older sealed mapping.
      if (decision.stats.recordCount || journal !== null) return { pairs, tokenCount: tokens.size };
    }
    const vault = await readVaultStatusInLock(broker, caseRoot, workspaceId, null);
    if (vault.state === 'missing') throw new ArtifactRestoreError('REVIEW_REQUIRED');
    if (vault.state !== 'ready') throw new ArtifactRestoreError('MAPPING_INVALID');
    const facts = await encryptedFacts(broker, caseRoot, workspaceId);
    const ledger = await readCaseLedger(broker, caseRoot);
    if (!ledger.ok) throw new ArtifactRestoreError('MAPPING_INVALID');
    const pairs = await verifiedRecoveredPairs(broker, caseRoot, workspaceId, facts.inputDigest, ledger.rows);
    return { pairs, tokenCount: new Set(pairs.map(([token]) => token)).size };
  }

  // This capability is restricted to restoration. It never issues a publication
  // scope or changes the active workspace of the other IPC channels.
  async function withRestoreSnapshot<T>(workspaceId: string,
    operation: (broker: NativePathBroker, root: string, signal: AbortSignal) => Promise<T>) {
    const start = deps.session.snapshot();
    if (!deps.session.permits({ writes: true, startsWork: true })) throw new ArtifactRestoreError('BUSY');
    const controller = new AbortController();
    running.add(controller);
    try {
      const context = await deps.store.restoreContext(workspaceId);
      if (context.legacy) throw new ArtifactRestoreError('MIGRATION_REQUIRED');
      const root = context.storage.caseRoot;
      return await withStorageLock(root, async broker => {
        if (controller.signal.aborted || !deps.session.sameEpoch(start)) throw new ArtifactRestoreError('CASE_CHANGED');
        return operation(broker, root, controller.signal);
      }, context.storage).catch(storageFailure);
    } finally { running.delete(controller); }
  }

  return {
    async readArtifactRestoreState(workspaceId: string) {
      try {
        return await withRestoreSnapshot(workspaceId, async (broker, root) => {
          const { tokenCount } = await readArtifactMapping(broker, root, workspaceId, true);
          return { tokenCount, status: tokenCount ? 'ready' as const : 'empty' as const };
        });
      } catch (error) {
        if (error instanceof ArtifactRestoreError) {
          if (error.code === 'MIGRATION_REQUIRED') return { tokenCount: 0, status: 'needs-migration' as const };
          if (error.code === 'UNLOCK_REQUIRED') return { tokenCount: 0, status: 'needs-unlock' as const };
          if (error.code === 'REVIEW_REQUIRED') return { tokenCount: 0, status: 'empty' as const };
        }
        throw error;
      }
    },
    async withArtifactRestoreMapping<T>(workspaceId: string, use: (pairs: MappingPair[], signal: AbortSignal) => Promise<T>) {
      return withRestoreSnapshot(workspaceId, async (broker, root, signal) => {
        const { pairs } = await readArtifactMapping(broker, root, workspaceId, false);
        if (!pairs.length) throw new ArtifactRestoreError('REVIEW_REQUIRED');
        if (signal.aborted) throw new ArtifactRestoreError('CASE_CHANGED');
        return use(pairs, signal);
      });
    },
    async artifactRestorePairs(scope: ReleasePointerScope): Promise<MappingPair[]> {
      if (!publicationScopes.has(scope) || scope.signal.aborted) throw new ArtifactRestoreError('CASE_CHANGED');
      const root = await caseRootOf(scope.workspaceId);
      return (await readArtifactMapping(scope.broker, root, scope.workspaceId, false)).pairs;
    },
    /** Trusted Main-only lock reuse. Scope ownership expires when this callback
     * returns; no IPC branch accepts a broker, a scope or a lock bypass. */
    async withReleasePointerScope<T>(workspaceId: string,
      operation: (scope: ReleasePointerScope) => Promise<T>): Promise<T> {
      if (!deps.session.permits({ writes: true, startsWork: true }))
        throw new CaseRefusal('WORKSPACE_DRAINING');
      const start = deps.session.snapshot();
      if (start.workspaceId !== workspaceId) throw new CaseRefusal('WORKSPACE_CONFLICT');
      const controller = new AbortController();
      running.add(controller);
      try {
        const caseRoot = await caseRootOf(workspaceId);
        return await withCaseLock(caseRoot, async broker => {
          if (controller.signal.aborted || !deps.session.sameEpoch(start))
            throw new EngineRefusal('CANCELLED');
          const scope = Object.freeze({ broker, workspaceId, signal: controller.signal });
          publicationScopes.add(scope);
          try { return await operation(scope); }
          finally { publicationScopes.delete(scope); }
        });
      } finally { running.delete(controller); }
    },
    /** Internal planning reads a durable lawyer witness, then derives safe inputs
     * under one case lock. The callback receives only verified safe package/page
     * references; no original OCR text is sent to the publication worker. */
    async withReleasePlanSnapshot<T>(input: { workspaceId: string; releaseId: string },
      plan: (snapshot: { readiness: ReviewReadiness;
        safeText: SafeTextPackageReference; safePages: BoundSafePage[];
        renderDigest: string; finalContextDigest: string;caseHeadsDigest?:string;
        recognitionVersion: 'sensitive-rules-v4' | 'sensitive-rules-v5' }, signal: AbortSignal) => Promise<T>,
      beforeReadinessInLock?: (broker: NativePathBroker) => Promise<void>, scope?: ReleasePointerScope): Promise<T> {
      if (!uuidSchema.safeParse(input.releaseId).success)
        throw new EngineRefusal('INVALID_REQUEST');
      if (!deps.session.permits({ writes: true, startsWork: true }))
        throw new CaseRefusal('WORKSPACE_DRAINING');
      const start = deps.session.snapshot();
      if (start.workspaceId !== input.workspaceId) throw new CaseRefusal('WORKSPACE_CONFLICT');
      const controller = new AbortController();
      running.add(controller);
      // One request only. Witness verification and the post-job drift check
      // intentionally omit this cache and always recompute the final plan.
      const planCache: LockedPlanCache = new Map();
      try {
        const caseRoot = await caseRootOf(input.workspaceId);
        let finalContextDigest: string | null = null;
        let recognitionVersion: 'sensitive-rules-v4' | 'sensitive-rules-v5' | null = null;
        return await runPublicationInLock({
          beforeReadinessInLock,
          withLock: async <R>(operation: (broker: NativePathBroker) => Promise<R>): Promise<R> =>
            await publicationScopeLock(caseRoot, input.workspaceId, scope, async (broker) => {
              if (controller.signal.aborted || !deps.session.sameEpoch(start))
                throw new EngineRefusal('CANCELLED');
              return await operation(broker);
            }),
          verifyPreviewWitnessInLock: async (broker: NativePathBroker) =>
            await (deps.verifyPreviewWitnessInLock
              ? deps.verifyPreviewWitnessInLock(broker, caseRoot, input.workspaceId)
              : previewWitnessInLock(broker, caseRoot, input.workspaceId)),
          readinessInLock: async (broker: NativePathBroker, expectedPreviewDigest: string) =>
            await reviewReadinessInLock(broker, caseRoot,
              input.workspaceId, expectedPreviewDigest, planCache),
          prepareInLock: async (broker: NativePathBroker) => {
            recognitionVersion = (await readFreshResolutionInLock(broker, caseRoot, input.workspaceId)).ruleSetVersion;
            const final = await finalPlanInLock(broker, caseRoot, input.workspaceId, undefined, planCache);
            finalContextDigest = final.contextDigest;
            return await preparePublishSafeTextInLock(broker, caseRoot, {
              workspaceId: input.workspaceId, releaseId: input.releaseId,
              expectedContextDigest: final.contextDigest,
            }, controller.signal, planCache);
          },
          cleanupPreparedInLock: async (broker: NativePathBroker,
            prepared: Awaited<ReturnType<typeof preparePublishSafeTextInLock>>) =>
            await cleanupReleasePlanJob(broker, caseRoot, prepared.safeText),
          bindPagesInLock: async (broker: NativePathBroker,
            prepared: Awaited<ReturnType<typeof preparePublishSafeTextInLock>>) =>
            await bindSafePages(broker, caseRoot, prepared.manifest.pages,
              prepared.safeText.files.length),
          beforePublishInLock: async (broker,snapshot) => {
            snapshot.caseHeadsDigest=registeredCaseStorage(broker,caseRoot)?.store.snapshotDependencyDigest();
            if (controller.signal.aborted || !deps.session.sameEpoch(start))
              throw new EngineRefusal('CANCELLED');
          },
        }, async (snapshot) => {
          if (finalContextDigest === null || recognitionVersion === null) throw new PublicationLockError();
          return await plan({ ...snapshot, finalContextDigest, recognitionVersion }, controller.signal);
        });
      } finally { running.delete(controller); }
    },
    /** The release planner and explicit adoption read the same durable witness.
     * No caller may supply a recomputed preview digest as confirmation. */
    async readPublicationPreviewWitness(workspaceId: string): Promise<{
      expectedPreviewDigest: string }> {
      const caseRoot = await caseRootOf(workspaceId);
      return await withCaseLock(caseRoot, async (broker) =>
        await previewWitnessInLock(broker, caseRoot, workspaceId));
    },
    /** The future release.publish callback runs before this case lock is
     * released. A preview digest is never accepted from the caller: the only
     * source is the trusted, lock-scoped disk verifier.
     * This bound snapshot is not a release.plan authorization: the callback
     * must still rederive its plan/provenance and consume its plan credential
     * within this lock before any external write. Its pointer observer must
     * independently read the current pointer, not echo the worker receipt. */
    async withPublicationLock<T extends PublicationReceiptFact>(input: SafeTextPreparation,
      publish: (snapshot: { readiness: ReviewReadiness;
        safeText: SafeTextPackageReference; safePages: BoundSafePage[];
        renderDigest: string;caseHeadsDigest?:string }, signal: AbortSignal) => Promise<T>,
      observeCurrentPointerInLock: (broker: NativePathBroker) =>
        Promise<PublicationPointerFact | null>,
      preflightInLock?: (snapshot: { readiness: ReviewReadiness;
        safeText: SafeTextPackageReference; safePages: BoundSafePage[];
        renderDigest: string;caseHeadsDigest?:string }, signal: AbortSignal) => Promise<void>, scope?: ReleasePointerScope):
        Promise<PublicationLockOutcome<T>> {
      if (!uuidSchema.safeParse(input.releaseId).success ||
          !/^[a-f0-9]{64}$/u.test(input.expectedContextDigest))
        throw new EngineRefusal('INVALID_REQUEST');
      if (!deps.session.permits({ writes: true, startsWork: true }))
        throw new CaseRefusal('WORKSPACE_DRAINING');
      const start = deps.session.snapshot();
      if (start.workspaceId !== input.workspaceId) throw new CaseRefusal('WORKSPACE_CONFLICT');
      const controller = new AbortController();
      running.add(controller);
      // Do not share results with a release.plan request or either witness read.
      const planCache: LockedPlanCache = new Map();
      try {
        const caseRoot = await caseRootOf(input.workspaceId);
        return await runPublicationWithOutcome({
          withLock: async <R>(operation: (broker: NativePathBroker) => Promise<R>): Promise<R> =>
            await publicationScopeLock(caseRoot, input.workspaceId, scope, async (broker) => {
              if (controller.signal.aborted || !deps.session.sameEpoch(start))
                throw new EngineRefusal('CANCELLED');
              return await operation(broker);
            }),
          verifyPreviewWitnessInLock: async (broker: NativePathBroker) =>
            await (deps.verifyPreviewWitnessInLock
              ? deps.verifyPreviewWitnessInLock(broker, caseRoot, input.workspaceId)
              : previewWitnessInLock(broker, caseRoot, input.workspaceId)),
          readinessInLock: async (broker: NativePathBroker, expectedPreviewDigest: string) =>
            await reviewReadinessInLock(broker, caseRoot,
              input.workspaceId, expectedPreviewDigest, planCache),
          prepareInLock: async (broker: NativePathBroker) =>
            await preparePublishSafeTextInLock(broker, caseRoot, input, controller.signal, planCache),
          cleanupPreparedInLock: async (broker: NativePathBroker,
            prepared: Awaited<ReturnType<typeof preparePublishSafeTextInLock>>) =>
            await cleanupReleasePlanJob(broker, caseRoot, prepared.safeText),
          bindPagesInLock: async (broker: NativePathBroker,
            prepared: Awaited<ReturnType<typeof preparePublishSafeTextInLock>>) =>
            await bindSafePages(broker, caseRoot, prepared.manifest.pages,
              prepared.safeText.files.length),
          beforePublishInLock: async (_broker, snapshot) => {
            snapshot.caseHeadsDigest=registeredCaseStorage(_broker,caseRoot)?.store.snapshotDependencyDigest();
            if (controller.signal.aborted || !deps.session.sameEpoch(start))
              throw new EngineRefusal('CANCELLED');
            await preflightInLock?.(snapshot, controller.signal);
            if (controller.signal.aborted || !deps.session.sameEpoch(start))
              throw new EngineRefusal('CANCELLED');
          },
        }, { releaseId: input.releaseId,
          isSessionCurrent: () => !controller.signal.aborted && deps.session.sameEpoch(start),
          observeCurrentPointerInLock },
        async (snapshot) => await publish(snapshot, controller.signal));
      } finally { running.delete(controller); }
    },
    /** Trusted Main-only preparation. This is deliberately absent from
     * `caseRequestSchema`: a Renderer cannot select a source tree or ask the
     * case worker to publish. The caller still needs a separate, current
     * preview-confirmation witness and release plan before any external write. */
    async preparePublishSafeText(input: { workspaceId: string; releaseId: string;
      expectedContextDigest: string }) {
      if (!uuidSchema.safeParse(input.releaseId).success ||
          !/^[a-f0-9]{64}$/u.test(input.expectedContextDigest))
        throw new EngineRefusal('INVALID_REQUEST');
      if (!deps.session.permits({ writes: true, startsWork: true }))
        throw new CaseRefusal('WORKSPACE_DRAINING');
      const start = deps.session.snapshot();
      if (start.workspaceId !== input.workspaceId) throw new CaseRefusal('WORKSPACE_CONFLICT');
      const controller = new AbortController();
      running.add(controller);
      try {
        const caseRoot = await caseRootOf(input.workspaceId);
        const prepared = await withCaseLock(caseRoot, async (broker) => {
          if (controller.signal.aborted || !deps.session.sameEpoch(start))
            throw new EngineRefusal('CANCELLED');
          return (await preparePublishSafeTextInLock(broker, caseRoot,
            input, controller.signal)).safeText;
        });
        if (controller.signal.aborted || !deps.session.sameEpoch(start))
          throw new EngineRefusal('CANCELLED');
        return prepared;
      } finally { running.delete(controller); }
    },
    /** §4.11 step 1: cancelling reaches the engine work each channel started.  A
     *  cancellation that has not reclaimed the tree is not a cancellation, and the
     *  registry is told so rather than told "done". */
    cancelActive(): void {
      for (const controller of running) controller.abort();
    },
    async reclaim(): Promise<boolean> {
      const stopping = [...running];
      if (!stopping.length) return true;
      const deadline = Date.now() + 30_000;
      while (running.size && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
      return running.size === 0;
    },
    async handle(raw: unknown, alive: () => boolean): Promise<CaseResponse> {
      const parsed = caseRequestSchema.safeParse(raw);
      if (!parsed.success) return caseRequestFailure(raw, parsed.error);
      const input = parsed.data;
      if (seen.has(input.requestId)) return caseFailure(input.requestId, 'RESOURCE_LIMIT');
      if (seen.size >= 4096) {
        const oldest = seen.values().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      seen.add(input.requestId);

      // The envelope's case is read **before** the first record, so every record of a request
      // carries the case it was about.  Attribution is not decoration: a scenario that reads two
      // cases in turn cannot use "the records since the phase started" to tell whose request it
      // saw, because that slice assumes a single active case.
      const envelopeWorkspace = 'workspaceId' in input ? input.workspaceId : undefined;
      try { failureRecorder(input.action, null, input.requestId, 'received', envelopeWorkspace ?? null); } catch { /* observe only */ }
      // The contract's own list, not a second copy of it: the same four names
      // appear below when the task record is opened, and two spellings of "which
      // actions write" is how a newly wired write action ends up not being gated.
      const writes = CASE_WRITE_ACTIONS.includes(input.action as never);
      // Step 0's gate comes first: "a switch is under way" outranks "the identity
      // does not match", because during a switch neither answer is about the case
      // the lawyer thinks they are acting on.
      const start = deps.session.snapshot();
      if (!deps.session.permits({ writes, startsWork: writes })) return caseFailure(input.requestId, 'WORKSPACE_DRAINING');
      if (envelopeWorkspace !== undefined && input.action !== 'task.status'
        && start.workspaceId !== envelopeWorkspace) {
        return caseFailure(input.requestId, 'WORKSPACE_CONFLICT');
      }
      if (input.action === 'task.status') {
        try { return { protocolVersion: 1, requestId: input.requestId, ok: true, result: readTask(input) }; }
        catch (error) { return caseFailure(input.requestId, error instanceof CaseRefusal ? error.code : 'INTERNAL_ERROR'); }
      }
      if (!alive()) return caseFailure(input.requestId, 'FORBIDDEN');
      if(deps.enforceLegacyReadOnly&&envelopeWorkspace){
        try{if(await deps.store.storageFormat(envelopeWorkspace)!=='activation-v2')return caseFailure(input.requestId,'WORKSPACE_READ_ONLY');}
        catch(error){return caseFailure(input.requestId,error instanceof WorkspaceError?error.code:'WORKSPACE_INVALID');}
        const current = deps.session.snapshot();
        if (!deps.session.permits({ writes, startsWork: writes }) || current.epoch !== start.epoch) {
          return caseFailure(input.requestId, 'WORKSPACE_DRAINING');
        }
        if (current.workspaceId !== envelopeWorkspace) {
          return caseFailure(input.requestId, 'WORKSPACE_CONFLICT');
        }
      }
      // Every write action runs long enough to be polled, so every one of them
      // opens a task record; the read actions do not.
      const task = CASE_WRITE_ACTIONS.includes(input.action as never)
        ? startTask(input, 'workspaceId' in input ? input.workspaceId : null) : null;
      let cancelledByNavigation = false;

      try {
        let result: unknown;
        switch (input.action) {
          case 'policy.catalog': result = catalogue; break;
          case 'policy.get': result = await handlePolicyGet(input.workspaceId); break;
          case 'policy.set': result = await handlePolicySet(input); break;
          case 'scan.receipt': result = await handleScanReceipt(input.workspaceId); break;
          case 'scan.run': result = await handleScanRun(input); break;
          case 'resolve.run': result = await handleResolveRun(input); break;
          case 'resolve.receipt': result = await handleResolveReceipt(input.workspaceId); break;
          case 'resolve.decide': result = await handleResolveDecide(input); break;
          case 'vault.seal': result = await handleVaultSeal(input); break;
          case 'vault.status': result = await handleVaultStatus(input); break;
          case 'review.list': result = await handleReviewList(input); break;
          case 'review.preview': result = await handleReviewPreview(input); break;
          case 'decisions.state': result = await handleDecisionsState(input.workspaceId); break;
          case 'review.snapshot': result = await handleReviewSnapshot(input); break;
          case 'review.decide': result = await handleReviewDecide(input); break;
          case 'batch.plan': result = await handleBatchPlan(input); break;
          case 'batch.apply': result = await handleBatchApply(input); break;
          case 'manual.plan': result = await handleManualPlan(input); break;
          case 'manual.apply': result = await handleManualWrite(input); break;
          case 'manual.revoke': result = await handleManualWrite(input); break;
          case 'manual.state': result = await handleManualState(input); break;
          case 'region.plan': result = await handleRegionPlan(input); break;
          case 'region.final-plan': result = await handleRegionFinalPlan(input); break;
          case 'region.render': result = await handleRegionRender(input); break;
          case 'region.page': result = await handleRegionPage(input); break;
          case 'review.readiness': result = await handleReviewReadiness(input); break;
          case 'review.confirm-preview': result = await handleConfirmPreview(input); break;
          default:
            // The channel table declares more actions than this step answers, and
            // the contract says which: `CASE_WIRED_ACTIONS`.  A name outside it is
            // refused the way the workspace channel refuses a method it does not
            // carry, rather than answered with something invented.
            //
            // `input` is `never` here by construction - the schema enumerates every
            // action above - so the id is taken from the parsed request instead of
            // the narrowed binding.
            return caseFailure(parsed.data.requestId, 'UNKNOWN_METHOD');
        }
        // §4.11: the result is re-checked against the navigation generation, the
        // session epoch and the case identity before it is handed back.  A write
        // that expired here has already landed on disk - that is what the ledger is
        // for, and the next arrival of the token resolves it instead of redoing it.
        if (!alive() || !deps.session.sameEpoch(start)) {
          if (task) { finishTask(task, 'cancelled', 'CANCELLED'); cancelledByNavigation = true; }
          // Thrown rather than returned so that the refusal goes through the same recording as every
          // other one.  Returned here, a request that was received and then refused because the page
          // reloaded or the case changed left **no terminal record at all** - so "the request ended"
          // was unanswerable, and a scenario watching a read that was in flight across a switch could
          // not tell "it finally answered" from "it was never recorded".  The answer is unchanged:
          // the catch below turns `CaseRefusal` back into the same code.
          throw new CaseRefusal('FORBIDDEN');
        }
        if (task) finishTask(task, 'succeeded', null);
        // The response is validated on the way out as well as on the way in: an
        // action whose payload stopped matching its own schema must not reach the
        // renderer looking like a success.
        const response = caseResponseSchema.safeParse({ protocolVersion: 1, requestId: input.requestId, ok: true, result });
        if (!response.success)
          try { failureRecorder(input.action, response.error, input.requestId, 'out-bound', envelopeWorkspace ?? null); } catch { /* observe only */ }
        else try { failureRecorder(input.action, null, input.requestId, 'answered', envelopeWorkspace ?? null); } catch { /* observe only */ }
        return response.success ? response.data : caseFailure(input.requestId, 'INVALID_RESPONSE');
      } catch (caught) {
        let error = caught;
        // The success path checks the epoch before answering. A read can also fail
        // after the switch (for example, an inner broker returns BUSY); that late
        // failure must not be reported as though it still belonged to the old
        // on-screen case. Keep the same final identity rule on both paths.
        if (!alive() || !deps.session.sameEpoch(start)) {
          if (task) { finishTask(task, 'cancelled', 'CANCELLED'); cancelledByNavigation = true; }
          error = new CaseRefusal('FORBIDDEN');
        }
        // Before any translation: the name, the original code and the call site are what
        // tells one `INVALID_RESPONSE` from another, and the mapping below is exactly where
        // that distinction is lost.  See `recordFailure`.
        //
        // Wrapped: recording is an observation, and an observation that can change the
        // answer it observes is not one.  A recorder that throws must leave the refusal
        // below exactly as it would have been.
        try { failureRecorder(input.action, error, input.requestId, 'thrown', envelopeWorkspace ?? null); } catch { /* observe only */ }
        // An engine refusal is a named answer the engine already gave, not an
        // internal fault, and the whole point of translating it at the engine
        // boundary is that it survives to here.  Without this branch every
        // `SENSITIVE_*` refusal - "this category is not implemented", "the
        // resolution is incomplete" - reached the lawyer as `INTERNAL_ERROR`.
        //
        // The code is re-checked against the channel's own closed set before it
        // is sent.  It does not need to reject anything today: the three case ops'
        // reachable codes were measured against that set and every one of them is
        // admitted (`tests/product/case-engine-refusal-contract.test.mjs` pins the
        // measurement by set equality rather than by a count, because the count is
        // a property of the engine's word lists and moves when they do).  It is
        // here so that a code the engine grows *later* degrades into
        // `INTERNAL_ERROR` - which is honest - instead of travelling as a public
        // code no client schema accepts, which is not.
        if (error instanceof EngineRefusal && caseErrorCodeSchema.safeParse(error.code).success) {
          if (task) finishTask(task, refusalTaskState(error.code), error.code as CaseErrorCode);
          return caseFailure(input.requestId, error.code as CaseErrorCode);
        }
        if (error instanceof RegionArtifactError) {
          if (task) finishTask(task, 'failed', error.code);
          return caseFailure(input.requestId, error.code);
        }
        if (task && !cancelledByNavigation)
          finishTask(task, error instanceof CaseRefusal && error.code === 'IDEMPOTENCY_INDETERMINATE' ? 'unknown' : 'failed',
            error instanceof CaseRefusal || error instanceof WorkspaceError ? error.code : 'INTERNAL_ERROR',
            error instanceof CaseRefusal ? error.operationId : undefined);
        if (error instanceof CaseRefusal) return caseFailure(input.requestId, error.code, undefined, error.operationId);
        // Same closed-set discipline as the engine branch above, and for the same reason: a
        // code this channel's clients do not accept would travel as a *different* code (the
        // bridge substitutes INVALID_RESPONSE for an answer it cannot parse), which is how a
        // busy workspace became "响应格式不符合约定".  A future workspace code degrades to
        // INTERNAL_ERROR - honestly - instead of reaching a lawyer under a false name.
        if (error instanceof WorkspaceError)
          return caseFailure(input.requestId,
            caseErrorCodeSchema.safeParse(error.code).success ? error.code : 'INTERNAL_ERROR');
        return caseFailure(input.requestId, 'INTERNAL_ERROR');
      }
    },
    /** The session's `prepare` step: the new case's facts are recomputed from
     *  disk, and nothing is inherited from the case before it. */
    async refresh(workspaceId: string): Promise<void> { await caseRootOf(workspaceId); },
    taskCount(): number { return [...tasks.values()].reduce((total, bucket) => total + bucket.size, 0); },
    /** The one place a task record is written from outside, so a test can drive the
     *  retention and terminal-state rules without waiting on real engine work. */
    recordTask: putTask,
  };
}

/** A named refusal that is part of the case channel's own vocabulary.  Carrying
 *  it as an exception keeps the handler bodies linear; `handle` is the single
 *  place that turns it back into a response. */
/** WB-03.  The error the channel caught, **before** it is turned into a code.
 *
 *  Why.  `scan.run` on the case the interface created answered `INVALID_RESPONSE`, and that
 *  code is reachable from several places: an engine refusal carrying it, the out-bound
 *  response check, and `supervisor.ts`'s mapping of a `PATH_*`/`IMPORT_*` failure onto it.
 *  The reply does not say which of them spoke, and the reply is all a caller sees.  So the
 *  original is kept here - its name, its own code if it has one, and the frame that threw
 *  it - for a caller inside this process to read.  The acceptance board reads it into its
 *  failure artifact; the wire contract is untouched, because the answer a client gets must
 *  not start carrying internals to satisfy a test.
 *
 *  Bounded, and deliberately without messages: an error message here can carry a path or a
 *  fragment of case text, and this record must never become a second copy of either. */
export interface CaseFailureDiagnostic {
  /** Monotonic in this process and never reset: a gap in these numbers is a record that was
   *  dropped, so "was anything lost" is answerable from the records themselves. */
  seq: number;
  requestId: string;
  /** WB-03.  The case the request was **about**, taken from its envelope.  Without it a record
   *  cannot be attributed to a case, and a scenario that reads two cases in turn cannot tell
   *  whose request it was looking at - the phase slice alone assumes one active case, which is
   *  false the moment a scenario switches.  `null` means the envelope did not carry one (a
   *  malformed or pre-parse request), and a caller that needs attribution must treat that as
   *  incomplete evidence rather than as "not this case". */
  workspaceId: string | null;
  action: string; kind: 'received' | 'thrown' | 'out-bound' | 'answered';
  name: string; code: string | null; path: string | null; at: string;
}
const failureDiagnostics: CaseFailureDiagnostic[] = [];
/** How many records the bound has evicted.  The bound is a reading, not a promise: a phase that
 *  needs to be sure nothing was lost has to check this, because "there was room when it started"
 *  says nothing about the middle of it. */
let failureDiagnosticsDropped = 0;
export function readCaseFailureDiagnostics(): CaseFailureDiagnostic[] { return failureDiagnostics; }
export function readCaseFailureDiagnosticsDropped(): number { return failureDiagnosticsDropped; }
let failureDiagnosticsSeq = 0;

/** Test seam, in the same spirit as `recordTask`: the recording must be observable as
 *  "did not happen" without arranging for the producer to be unreachable. */
export function setFailureRecorderForTest(next?: (action: string, error: unknown, requestId: string,
  kind: 'received' | 'thrown' | 'out-bound' | 'answered', workspaceId?: string | null) => void): void {
  failureRecorder = next ?? recordFailure;
}

function recordFailure(action: string, error: unknown, requestId: string,
  kind: 'received' | 'thrown' | 'out-bound' | 'answered', workspaceId: string | null = null): void {
  if (kind === 'received' || kind === 'answered') {
    // The two ends of a request's life in this process.  Without them, "nothing was recorded"
    // cannot be told from "it never arrived" - and that distinction is the whole question
    // when a client answers `INVALID_RESPONSE` for a request the channel may never have seen.
    failureDiagnosticsSeq += 1;
    failureDiagnostics.push({ seq: failureDiagnosticsSeq, requestId, workspaceId, action, kind, name: 'ok',
      code: null, path: null, at: 'ok' });
    if (failureDiagnostics.length > 32) { failureDiagnostics.shift(); failureDiagnosticsDropped += 1; }
    return;
  }
  const name = error instanceof Error ? error.name : typeof error;
  const raw = (error as { code?: unknown } | null)?.code;
  let path: string | null = null;
  let at = 'ok';
  if (kind === 'out-bound') {
    // Field paths and types only.  A Zod issue carries the path it failed at and the two
    // type names; it never carries the value, so a receipt cannot arrive here in pieces.
    const issue = (error as { issues?: Array<{ path?: unknown[]; expected?: unknown; received?: unknown }> })
      .issues?.[0];
    path = Array.isArray(issue?.path) ? issue.path.join('.') : null;
    at = `expected ${String(issue?.expected ?? '?')}, received ${String(issue?.received ?? '?')}`;
  } else {
    const frames = (error instanceof Error ? (error.stack ?? '') : '').split('\n').slice(1);
    const frame = frames.find((line) => /desktop[\\/]/u.test(line)) ?? frames[0] ?? '';
    at = /([^\\/()\s]+:\d+:\d+)/u.exec(frame)?.[1] ?? '(no frame)';
  }
  failureDiagnosticsSeq += 1;
  failureDiagnostics.push({ seq: failureDiagnosticsSeq, requestId, workspaceId, action, kind, name,
    code: typeof raw === 'string' ? raw : null, path, at });
  if (failureDiagnostics.length > 32) { failureDiagnostics.shift(); failureDiagnosticsDropped += 1; }
}

/** Swapped by `setFailureRecorderForTest`; everything else goes through it. */
let failureRecorder = recordFailure;

export class CaseRefusal extends Error {
  readonly code: CaseErrorCode;
  readonly operationId?: string;
  constructor(code: CaseErrorCode, operationId?: string) {
    super(code); this.code = code; this.operationId = operationId;
  }
}

/** A committed confirmation needs both sides: the verified replace container
 * and the settled row that identifies its exact operation and result. A fresh
 * preview digest, or one surviving side, cannot manufacture a lawyer click. */
export function verifyPreviewWitnessRecord(
  stored: { kind: 'none' } | { kind: 'ok'; container: {
    action: string; operationId: string; payload: Record<string, unknown> } },
  ledgerRows: LedgerRow[], workspaceId: string) {
  const rows = ledgerRows.filter((row) => row.workspaceId === workspaceId
    && row.action === 'review.confirm-preview');
  if (stored.kind === 'none' && rows.length === 0)
    throw new PublicationLockError(['PREVIEW_NOT_CONFIRMED']);
  if (stored.kind === 'none' || rows.length === 0)
    throw new CaseRefusal('IDEMPOTENCY_RESULT_UNAVAILABLE');
  const latest = rows.at(-1)!;
  const settled = foldLedger(ledgerRows).settled.get(latest.operationId);
  if (latest.state !== 'committed' || !settled || settled.seq !== latest.seq
    || stored.container.action !== 'review.confirm-preview'
    || stored.container.operationId !== latest.operationId)
    throw new CaseRefusal('IDEMPOTENCY_LEDGER_INVALID');
  const witness = previewConfirmationSchema.safeParse(stored.container.payload);
  if (!witness.success || settled.stableDigest !== sha256(canonical(witness.data))
    || sha256(canonical(settled.resultPayload)) !== settled.stableDigest)
    throw new CaseRefusal('IDEMPOTENCY_DIVERGENCE');
  return witness.data;
}

/** Which terminal state an engine refusal leaves on the task record.
 *
 *  §598 fixes the timeout reading: an interrupted action is `failed` with
 *  `TIMEOUT`, not `cancelled`, because something may have happened and the
 *  action's on-disk effects are exactly what has to be checked afterwards.  A
 *  cancellation is the one case where nothing was asked for and the caller knows
 *  it, so it keeps the `cancelled` state the session-switch path already uses.
 *
 *  Named rather than inlined because it is a rule, not a condition: two call
 *  sites disagreeing about whether a timeout is a failure is the kind of drift
 *  that reads as a UI bug for a long time before anyone looks here. */
export function refusalTaskState(code: string): 'failed' | 'cancelled' {
  return code === 'CANCELLED' ? 'cancelled' : 'failed';
}

export type CaseController = ReturnType<typeof createCaseController>;
