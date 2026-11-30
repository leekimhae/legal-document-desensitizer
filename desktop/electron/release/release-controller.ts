import { correlationId } from '../../shared/ipc-contract.ts';
import { releaseStatusViewSchema } from '../../shared/release-actions-contract.ts';
import { matchesReleaseResponse, releaseErrorCodeSchema, releaseFailure,
  releaseRequestSchema, releaseResponseSchema, type ReleaseErrorCode, type ReleaseResponse }
  from '../../shared/release-contract.ts';
import { CaseRefusal, type CaseController } from '../case/case-controller.ts';
import { EngineRefusal } from '../case/engine-session.ts';
import type { CaseSessionRegistry } from '../case/session-registry.ts';
import { PathError } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { runReleasePlanJob, runReleasePublishJob, runReleaseStatusJob,runReleasePrepareJob }
  from './release-engine-session.ts';
import { runReleaseRollbackJob } from './release-rollback-engine-session.ts';
import { createReleaseRollbackController } from './release-rollback-controller.ts';
import { ReleaseAdoptionError } from './release-adoption-gate.ts';
import { createReleaseAdoptionController } from './release-adoption-controller.ts';
import { readAdoptionFacts, readAdoptionPointer } from './release-adoption-io.ts';
import { createReleaseDiscardController } from './release-discard-controller.ts';
import { runReleaseRecoverJob, type ReleaseRecoverJobInput }
  from './release-recover-engine-session.ts';
import { PublicationLockError } from './publication-lock.ts';
import { ReleasePlanCleanupError } from './plan-job-cleanup.ts';
import { createReleasePlanController, ReleasePlanCredentialError, ReleasePlanReceiptError,
  type ReleasePlanJobInput } from './release-plan-controller.ts';
import { createReleasePublishController, type ReleasePublishJobInput }
  from './release-publish-controller.ts';
import { ReleaseIntentError, releaseIntentRequestDigest } from './release-pointer-intent.ts';
import {PublicationIntentError} from './publication-intent-v2.ts';
import { createReleaseAccessController, type ReleaseAccessDeps }
  from './release-access-controller.ts';
import { issueReleaseAccessBinding, readReleaseBoundary,
  runReleaseAccessMaterialJob } from './release-access-engine-session.ts';
import {releaseProtectedReleaseAccess} from './protected-release-access.ts';
import { createReleaseSignController, type ReleaseSignDeps } from './release-sign-controller.ts';
import { runReleaseSignJob, readPublishedSigningBinding } from './release-sign-job.ts';
import { signRequestDigest } from './release-sign-intent.ts';
import { createReleaseRecoveryController, type ReleaseRecoveryDeps } from './release-recovery-controller.ts';
import { openReleaseRecoveryEngineSession, replayReleaseRecovery } from './release-recovery-engine-session.ts';
import { recoveryRequestDigest } from './release-recovery-intent.ts';
import { releaseBusinessContext, withPublicationSnapshot } from './publication-context.ts';
import { createReleaseAuditController, type ReleaseAuditDeps } from './release-audit-controller.ts';
import { runReleaseAuditRead, runReleaseAuditVerify } from './release-audit-engine-session.ts';

export interface ReleaseControllerOptions {
  enforceLegacyReadOnly?:boolean;
  store: WorkspaceStore;
  session: CaseSessionRegistry;
  installRoot: string;
  recoveryRoot: string;
  writeClipboardText?: (text: string) => Promise<void>;
  caseController: Pick<CaseController, 'handle' | 'withReleasePlanSnapshot' |
    'withPublicationLock' | 'withReleasePointerScope'>;
  /** Pure controller tests replace jobs; production uses narrow native grants
   * and the real SidecarHost transport for each read. */
  statusJob?: (workspaceId: string, signal: AbortSignal) => Promise<unknown>;
  planJob?: (input: ReleasePlanJobInput, signal: AbortSignal) => Promise<unknown>;
  publishJob?: (input: ReleasePublishJobInput, signal: AbortSignal) => Promise<unknown>;
  prepareJob?:(input:ReleasePublishJobInput,signal:AbortSignal)=>ReturnType<typeof runReleasePrepareJob>;
  rollbackJob?: (input: { workspaceId: string; releaseId: string },
    signal: AbortSignal) => Promise<unknown>;
  recoverJob?: (input: ReleaseRecoverJobInput, signal: AbortSignal) => Promise<unknown>;
  accessIssue?: ReleaseAccessDeps['issue'];
  accessRead?: ReleaseAccessDeps['read'];
  accessBoundary?: ReleaseAccessDeps['readBoundary'];
  accessRelease?:ReleaseAccessDeps['release'];
  signJob?: ReleaseSignDeps['signJob'];
  recoveryOpen?: ReleaseRecoveryDeps['open'];
  recoveryReplay?: ReleaseRecoveryDeps['replay'];
  auditRead?: ReleaseAuditDeps['read'];
  auditVerify?: ReleaseAuditDeps['verify'];
}

export interface ReleaseController {
  cancelActive(): void;
  reclaim(): Promise<boolean>;
  handle(raw: unknown, alive: () => boolean): Promise<ReleaseResponse>;
}

function namedFailure(error: unknown): ReleaseErrorCode {
  if (error instanceof SidecarError || error instanceof PathError ||
      error instanceof WorkspaceError || error instanceof CaseRefusal ||
      error instanceof EngineRefusal || error instanceof PublicationLockError ||
      error instanceof ReleasePlanCredentialError ||
      error instanceof ReleasePlanReceiptError ||
      error instanceof ReleasePlanCleanupError ||
      error instanceof ReleaseAdoptionError || error instanceof ReleaseIntentError) {
    const code = releaseErrorCodeSchema.safeParse(error.code);
    return code.success ? code.data : 'INTERNAL_ERROR';
  }
  return 'INTERNAL_ERROR';
}

export function createReleaseController(deps: ReleaseControllerOptions): ReleaseController {
  const planJob = deps.planJob ?? ((input: ReleasePlanJobInput, signal: AbortSignal) =>
    runReleasePlanJob({ store: deps.store, installRoot: deps.installRoot,
      recoveryRoot: deps.recoveryRoot }, input, signal));
  const plan = createReleasePlanController({ store:deps.store,caseController: deps.caseController, planJob });
  const publishJob = deps.publishJob ?? ((input: ReleasePublishJobInput,
    signal: AbortSignal) => runReleasePublishJob({ store: deps.store,
      installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }, input, signal));
  const publish = createReleasePublishController({ store: deps.store,
    caseController: deps.caseController, plan, planJob, publishJob,
    prepareJob:deps.prepareJob??((input,signal)=>runReleasePrepareJob({store:deps.store,installRoot:deps.installRoot,recoveryRoot:deps.recoveryRoot},input,signal)) });
  const rollbackJob = deps.rollbackJob ?? ((input: { workspaceId: string; releaseId: string },
    signal: AbortSignal) => runReleaseRollbackJob({ store: deps.store,
      installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }, input, signal));
  const rollback = createReleaseRollbackController({ store: deps.store, rollbackJob });
  const nativeStatusJob = (workspaceId: string, signal: AbortSignal) =>
    runReleaseStatusJob({ store: deps.store, installRoot: deps.installRoot,
      recoveryRoot: deps.recoveryRoot }, workspaceId, signal);
  // Adoption/discard already hold the case writer lock. Their engine facts
  // must not re-enter the signing reader's case lock used for the UI view.
  const statusJob = deps.statusJob ?? nativeStatusJob;
  const statusViewJob = deps.statusJob ?? (async (workspaceId: string, signal: AbortSignal) => {
    const reading = await nativeStatusJob(workspaceId, signal);
    if((await releaseBusinessContext(deps.store,workspaceId)).storage)return reading;
    return { ...reading, signing: await readPublishedSigningBinding(deps.store, workspaceId, reading.current) };
  });
  const sign = createReleaseSignController({ signJob: deps.signJob ?? ((input, signal) =>
    runReleaseSignJob({ store: deps.store, installRoot: deps.installRoot,
      recoveryRoot: deps.recoveryRoot, caseController: deps.caseController }, input, signal)) });
  const recoveryDeps = { store: deps.store, installRoot: deps.installRoot,
    recoveryRoot: deps.recoveryRoot, caseController: deps.caseController };
  const recovery = createReleaseRecoveryController({
    open: deps.recoveryOpen ?? ((workspaceId, signal) => openReleaseRecoveryEngineSession(recoveryDeps, workspaceId, signal)),
    replay: deps.recoveryReplay ?? (input => replayReleaseRecovery(recoveryDeps, input)),
  });
  const audit = createReleaseAuditController({ read: deps.auditRead ?? ((input, signal) => runReleaseAuditRead(recoveryDeps, input, signal)),
    verify: deps.auditVerify ?? ((input, signal) => runReleaseAuditVerify(recoveryDeps, input, signal)) });
  const recoverJob = deps.recoverJob ?? ((input: ReleaseRecoverJobInput,
    signal: AbortSignal) => runReleaseRecoverJob({ store: deps.store,
      installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }, input, signal));
  const adoption = createReleaseAdoptionController({
    store: deps.store,
    caseController: deps.caseController, planJob,
    readFacts: (workspaceId, releaseId, signal) =>
      readAdoptionFacts({ store: deps.store, statusJob }, workspaceId, releaseId, signal),
    readPointer: (workspaceId) => readAdoptionPointer(deps.store, workspaceId),
    recoverJob: (input, signal) => recoverJob(input, signal),
  });
  const discard = createReleaseDiscardController({ store: deps.store, statusJob,
    readPointer: (workspaceId) => readAdoptionPointer(deps.store, workspaceId),
    recoverJob: (input, signal) => recoverJob(input, signal) });
  const access = createReleaseAccessController({
    issue: deps.accessIssue ?? ((workspaceId, signal,ttlMs) =>
      issueReleaseAccessBinding({ store: deps.store,
        installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot },
      workspaceId, signal,ttlMs)),
    read: deps.accessRead ?? ((input, signal) =>
      runReleaseAccessMaterialJob({ store: deps.store,
        installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot },
      input, signal)),
    release:deps.accessRelease??releaseProtectedReleaseAccess,
    readBoundary: deps.accessBoundary ?? ((input, signal) =>
      readReleaseBoundary({ store: deps.store,
        installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot },
      input, signal)),
  });
  const running = new Set<AbortController>();
  const completing = new Set<Promise<void>>();
  const activeIntents = new Map<string, string>();
  const seen = new Set<string>();
  // A failed ACL/host cleanup is not proof that the inspector job's authority
  // was reclaimed. Hold the session closed until restart recovery establishes
  // that fact; merely removing an AbortController from `running` cannot do it.
  let isolationFailed = false;
  const cancelActive = (): void => {
    recovery.cancelActive();
    plan.invalidateAll();
    access.invalidateAll();
    for (const controller of running) controller.abort();
  };
  const closeUnsafeSession = (): void => {
    isolationFailed = true;
    cancelActive();
  };
  return {
    cancelActive,
    async reclaim(): Promise<boolean> {
      if (!(await recovery.reclaim())) { isolationFailed = true; return false; }
      // Native supervision owns prepare/run/cleanup deadlines. A second 30s
      // timer reported legitimate measured 34-40s cleanup as failed isolation.
      await Promise.allSettled([...completing]);
      if(!(await access.reclaim())){isolationFailed=true;return false;}
      return running.size === 0 && !isolationFailed;
    },
    async handle(raw: unknown, alive: () => boolean): Promise<ReleaseResponse> {
      const id = correlationId(raw);
      const parsed = releaseRequestSchema.safeParse(raw);
      if (!parsed.success) return releaseFailure(id, 'INVALID_REQUEST');
      const input = parsed.data;
      if (seen.has(input.requestId))
        return releaseFailure(input.requestId, 'RESOURCE_LIMIT');
      if (seen.size >= 4096) {
        const oldest = seen.values().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      seen.add(input.requestId);
      // A status read starts a real AppContainer job. Starting that job during
      // draining could race the old case's already completed reclaim step.
      const start = deps.session.snapshot();
      if (start.state !== 'open') return releaseFailure(input.requestId, 'WORKSPACE_DRAINING');
      if (start.workspaceId !== input.workspaceId)
        return releaseFailure(input.requestId, 'WORKSPACE_CONFLICT');
      if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
      if(deps.enforceLegacyReadOnly){
        try{if(await deps.store.storageFormat(input.workspaceId)!=='activation-v2')return releaseFailure(input.requestId,'WORKSPACE_READ_ONLY');}
        catch(error){return releaseFailure(input.requestId,error instanceof WorkspaceError?error.code:'WORKSPACE_INVALID');}
        const current = deps.session.snapshot();
        if (current.state !== 'open' || current.epoch !== start.epoch)
          return releaseFailure(input.requestId, 'WORKSPACE_DRAINING');
        if (current.workspaceId !== input.workspaceId)
          return releaseFailure(input.requestId, 'WORKSPACE_CONFLICT');
      }
      if (isolationFailed || recovery.hasIsolationFailure()) return releaseFailure(input.requestId, 'ISOLATION_REQUIRED');
      if (recovery.hasLiveWork() && !input.action.startsWith('recovery.'))
        return releaseFailure(input.requestId, 'BUSY');
      const intentKey = input.action === 'release.publish' || input.action === 'release.rollback' || input.action === 'release.sign' || input.action === 'recovery.run'
        ? `${input.workspaceId}\0${input.clientToken}` : null;
      if (intentKey !== null &&
          (input.action === 'release.publish' || input.action === 'release.rollback' || input.action === 'release.sign' || input.action === 'recovery.run')) {
        const digest = input.action === 'release.sign' ? signRequestDigest(input)
          : input.action === 'recovery.run' ? recoveryRequestDigest(input) : releaseIntentRequestDigest(input);
        const active = activeIntents.get(intentKey);
        if (active !== undefined) return releaseFailure(input.requestId,
          active === digest ? 'DUPLICATE_IN_FLIGHT' : 'IDEMPOTENCY_TOKEN_REUSED');
        activeIntents.set(intentKey, digest);
      }
      const controller = new AbortController();
      running.add(controller);
      let settleWork!: () => void;
      const completion = new Promise<void>(resolve => { settleWork = resolve; });
      completing.add(completion);
      try {
        let result: ReleaseResponse;
        if (input.action === 'release.plan')
          result = await plan.plan(input, alive, controller.signal);
        else if (input.action === 'release.publish')
          result = await publish.publish(input, controller.signal);
        else if (input.action === 'release.rollback')
          result = await rollback.rollback(input, controller.signal);
        else if (input.action === 'release.recover')
          result = input.adopt
            ? await adoption.adopt(input, controller.signal)
            : await discard.discard(input, controller.signal);
        else if (input.action === 'access.grant')
          result = await access.grant(input, controller.signal);
        else if (input.action === 'access.read')
          result = await access.read(input, controller.signal);
        else if (input.action === 'access.revoke')
          result = await access.revoke(input);
        else if (input.action === 'release.sign')
          result = await sign.sign(input, alive, controller.signal);
        else if (input.action === 'recovery.warning')
          result = await recovery.warning(input, alive, controller.signal);
        else if (input.action === 'recovery.confirm')
          result = await recovery.confirm(input, alive, controller.signal);
        else if (input.action === 'recovery.run')
          result = await recovery.run(input, alive, controller.signal);
        else if (input.action === 'audit.read')
          result = await audit.read(input, alive, controller.signal);
        else if (input.action === 'audit.verify')
          result = await audit.verify(input, alive, controller.signal);
        else if (input.action === 'release.copy-publish-root') {
          const publishRoot = await withPublicationSnapshot(deps.store, input.workspaceId, async scope =>
            scope?.head.manifest ? scope.context.publishRoot : null);
          if (!publishRoot) return releaseFailure(id, 'SENSITIVE_ACCESS_POINTER_ABSENT');
          if (!alive() || controller.signal.aborted || !deps.session.sameEpoch(start) ||
              deps.session.snapshot().state !== 'open') return releaseFailure(id, 'FORBIDDEN');
          if (!deps.writeClipboardText) return releaseFailure(id, 'INTERNAL_ERROR');
          await deps.writeClipboardText(publishRoot);
          result = { protocolVersion: 1, requestId: input.requestId, ok: true, result: { copied: true } };
        }
        else if (input.action === 'release.status') {
          const reading = releaseStatusViewSchema.safeParse(
            await statusViewJob(input.workspaceId, controller.signal));
          if (!reading.success) return releaseFailure(input.requestId, 'INVALID_RESPONSE');
          result = { protocolVersion: 1, requestId: input.requestId, ok: true,
            result: reading.data };
        } else return releaseFailure(id, 'INVALID_REQUEST');
        const response = releaseResponseSchema.safeParse(result);
        if ((input.action === 'release.publish' && publish.wasApplied(result) ||
             input.action === 'release.rollback' && rollback.wasApplied(result) ||
             input.action === 'release.recover' && input.adopt && adoption.wasApplied(result)) &&
            response.success && response.data.ok)
          access.publicationChanged();
        if (response.success && !response.data.ok &&
          (response.data.error.code === 'ISOLATION_REQUIRED' ||
            response.data.error.code === 'PATH_RECOVERY')) {
          closeUnsafeSession();
        }
        if (!alive() || !deps.session.sameEpoch(start))
          return releaseFailure(input.requestId, 'FORBIDDEN');
        return response.success && matchesReleaseResponse(input, response.data)
          ? response.data : releaseFailure(input.requestId, 'INVALID_RESPONSE');
      } catch (error) {
        const code = namedFailure(error);
        if (code === 'ISOLATION_REQUIRED' || code === 'PATH_RECOVERY') {
          closeUnsafeSession();
        }
        if (!alive() || !deps.session.sameEpoch(start))
          return releaseFailure(input.requestId, 'FORBIDDEN');
        return releaseFailure(input.requestId, code,
          error instanceof PublicationLockError && code === 'SENSITIVE_RELEASE_PLAN_STALE'
            ? error.blockers : undefined,error instanceof PublicationIntentError?error.operationId:undefined);
      } finally { running.delete(controller); completing.delete(completion); settleWork();
        if (intentKey !== null) activeIntents.delete(intentKey); }
    },
  };
}
