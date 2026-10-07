import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import {createHash} from 'node:crypto';
import { PUBLISH_POINTER_NAME, publishPointerSchema }
  from '../../shared/atomic-release-contract.ts';
import { releasePublishedSchema } from '../../shared/release-actions-contract.ts';
import { publishPlanReceiptSchema } from '../../shared/sidecar-contract.ts';
import { releaseFailure, type ReleaseRequest, type ReleaseResponse }
  from '../../shared/release-contract.ts';
import type { CaseController } from '../case/case-controller.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { PathError } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { PublicationPointerFact } from './publication-lock.ts';
import { deriveReleasePlanDigest, ReleasePlanCredentialError, verifiedReleasePlanReceipt,
  type ReleasePlanJobInput, type createReleasePlanController }
  from './release-plan-controller.ts';
import type { BoundSafePage } from './safe-page-package.ts';
import type { SafeTextPackageReference } from './safe-text-package.ts';
import { openReleasePointerIntent } from './release-pointer-intent.ts';
import {releaseBusinessContext,type ReleaseWorkspaceStore} from './publication-context.ts';
import {PublicationGenerationStore} from './publication-generation-store.ts';
import {publishReleaseV2} from './release-publish-v2.ts';
import {publicationManifestBytes} from './publication-manifest.ts';
import type {runReleasePrepareJob} from './release-engine-session.ts';

export interface ReleasePublishJobInput {
  workspaceId: string;
  releaseId: string;
  sourcePlanDigest: string;
  indexDigest: string;
  reportDigest: string;
  safeText: SafeTextPackageReference;
  safePages: BoundSafePage[];
  publicationBinding?:{workspaceId:string;epochId:string};
}

export interface ReleasePublishControllerDeps {
  store: ReleaseWorkspaceStore;
  caseController: Pick<CaseController, 'withPublicationLock' | 'withReleasePointerScope'>;
  plan: ReturnType<typeof createReleasePlanController>;
  planJob: (input: ReleasePlanJobInput, signal: AbortSignal) => Promise<unknown>;
  publishJob: (input: ReleasePublishJobInput, signal: AbortSignal) => Promise<unknown>;
  prepareJob?:(input:ReleasePublishJobInput,signal:AbortSignal)=>ReturnType<typeof runReleasePrepareJob>;
}

type PublishRequest = Extract<ReleaseRequest, { action: 'release.publish' }>;

/** The credential lookup only chooses the context needed to enter the lock.
 * The lock-scoped preflight rederives readiness and all engine plans, consumes
 * the issued credential, then and only then starts an external writer. */
export function createReleasePublishController(deps: ReleasePublishControllerDeps) {
  const applied = new WeakSet<ReleaseResponse>();
  return {
    wasApplied(response: ReleaseResponse): boolean { return applied.has(response); },
    async publish(input: PublishRequest,
      outerSignal: AbortSignal): Promise<ReleaseResponse> {
      const context=await releaseBusinessContext(deps.store,input.workspaceId);
      if(context.storage)return publishReleaseV2(deps,context.storage,input,outerSignal,
        broker=>observePublishedPointer(deps.store,broker,input.workspaceId),applied);
      const credential = { workspaceId: input.workspaceId,
        releaseId: input.releaseId, planDigest: input.planDigest };
      let writerStarted = false;
      try { return await deps.caseController.withReleasePointerScope(input.workspaceId, async scope => {
      const signal = AbortSignal.any([scope.signal, outerSignal]);
      if (signal.aborted) throw new SidecarError('CANCELLED');
      const intent = await openReleasePointerIntent(scope.broker, deps.store, input);
      if (intent.replay !== null) return { protocolVersion: 1, requestId: input.requestId,
        ok: true, result: releasePublishedSchema.parse(intent.replay) };
      const expectedContextDigest = intent.resume?.inputDigest ?? deps.plan.peekFinalContextDigest(credential);
      let provenance: ReturnType<typeof verifiedReleasePlanReceipt> | null = null;
      let manifestSha256: string | null = null;
      const outcome = await deps.caseController.withPublicationLock(
        { workspaceId: input.workspaceId, releaseId: input.releaseId,
          expectedContextDigest },
        async (snapshot, caseSignal) => {
          // All validation and credential consumption happened in preflight.
          // Once this job starts, an exception may follow a pointer switch.
          if (provenance === null || manifestSha256 === null) throw new ReleasePlanCredentialError();
          const signal = AbortSignal.any([caseSignal, scope.signal, outerSignal]);
          if (signal.aborted) throw new SidecarError('CANCELLED');
          await intent.begin({ current: { releaseId: input.releaseId, manifestSha256 },
            reached: [] }, expectedContextDigest);
          if (signal.aborted) throw new SidecarError('CANCELLED');
          writerStarted = true;
          const raw = await deps.publishJob({ workspaceId: input.workspaceId,
            releaseId: input.releaseId, ...provenance,
            safeText: snapshot.safeText, safePages: snapshot.safePages }, signal);
          const receipt = releasePublishedSchema.safeParse(raw);
          if (!receipt.success || receipt.data.current.releaseId !== input.releaseId)
            throw new SidecarError('INVALID_RESPONSE');
          return receipt.data;
        },
        async (broker) => await observePublishedPointer(deps.store, broker,
          input.workspaceId),
        async (snapshot, caseSignal) => {
          const signal = AbortSignal.any([caseSignal, scope.signal, outerSignal]);
          if (signal.aborted) throw new SidecarError('CANCELLED');
          if (input.expectedPreviewDigest !== snapshot.readiness.previewDigest ||
              snapshot.safeText.releaseId !== input.releaseId ||
              snapshot.safeText.contextDigest !== expectedContextDigest)
            throw new ReleasePlanCredentialError();
          const rawPlan = await deps.planJob({ workspaceId: input.workspaceId,
            releaseId: input.releaseId, safeText: snapshot.safeText,
            safePages: snapshot.safePages }, signal);
          if (signal.aborted) throw new SidecarError('CANCELLED');
          provenance = verifiedReleasePlanReceipt({ releaseId: input.releaseId,
            safeText: snapshot.safeText, safePages: snapshot.safePages }, rawPlan);
          manifestSha256 = publishPlanReceiptSchema.parse(rawPlan).manifestDigest;
          if (intent.resume !== null) {
            if (deriveReleasePlanDigest({ ...credential, readiness: snapshot.readiness,
              provenance }) !== input.planDigest) throw new ReleasePlanCredentialError();
          } else deps.plan.consumeInLock(credential, { readiness: snapshot.readiness, provenance });
        }, scope);
      if (outcome.state !== 'complete')
        return releaseFailure(input.requestId, 'ISOLATION_REQUIRED');
      const receipt = releasePublishedSchema.safeParse(outcome.value);
      if (!receipt.success ||
          receipt.data.current.releaseId !== outcome.observedPointer.releaseId ||
          receipt.data.current.manifestSha256 !== outcome.observedPointer.manifestSha256)
        return releaseFailure(input.requestId, 'ISOLATION_REQUIRED');
      await intent.complete(receipt.data);
      const response: ReleaseResponse = { protocolVersion: 1, requestId: input.requestId, ok: true,
        result: receipt.data };
      applied.add(response);
      return response;
      }); } catch (error) {
        if (writerStarted) return releaseFailure(input.requestId, 'ISOLATION_REQUIRED');
        throw error;
      }
    },
  };
}

/** Read the authoritative pointer independently of the publisher receipt.
 * A missing or unpublished pointer means there is no proof of completion;
 * malformed or unreadable bytes are an observation error, not a rollback. */
export async function observePublishedPointer(
  store: ReleaseWorkspaceStore,
  broker: Pick<NativePathBroker, 'inspect' | 'read'>,
  workspaceId: string,
): Promise<PublicationPointerFact | null> {
  const context=await releaseBusinessContext(store,workspaceId),{publishRoot}=context;
  if(context.storage){const storage=await PublicationGenerationStore.open(broker as NativePathBroker,context.storage),head=await storage.resolveHead();
    try{return head.manifest?{releaseId:head.manifest.releaseId,
      manifestSha256:createHash('sha256').update(publicationManifestBytes(head.manifest)).digest('hex')}:null;}
    finally{await storage.releaseHead(head.leaseId);}}
  const root = await broker.inspect(publishRoot);
  if (!root.directory) throw new PathError('PATH_CHANGED');
  const path = join(publishRoot, PUBLISH_POINTER_NAME);
  try { await lstat(path); }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error &&
        error.code === 'ENOENT') return null;
    throw new PathError('PATH_CHANGED');
  }
  let bytes: Buffer;
  try { bytes = await broker.read(path, { anchor: publishRoot,
    anchorIdentity: root.identity, maxBytes: 4096 }); }
  catch { throw new PathError('PATH_CHANGED'); }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new PathError('PATH_CHANGED'); }
  const pointer = publishPointerSchema.safeParse(value);
  if (!pointer.success) throw new PathError('PATH_CHANGED');
  if (pointer.data.releaseId === null) return null;
  return { releaseId: pointer.data.releaseId,
    manifestSha256: pointer.data.manifestSha256 };
}
