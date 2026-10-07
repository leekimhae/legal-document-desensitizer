import { createHash } from 'node:crypto';
import { releasePointerSchema } from '../../shared/atomic-release-contract.ts';
import { releaseRecoverViewSchema } from '../../shared/release-actions-contract.ts';
import { publishPlanReceiptSchema, type PublicationHistoryWitness } from '../../shared/sidecar-contract.ts';
import type { ReleaseRequest, ReleaseResponse } from '../../shared/release-contract.ts';
import type { CaseController } from '../case/case-controller.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import { ReleaseAdoptionError, verifyAdoptionCandidate, verifyAdoptionPointer }
  from './release-adoption-gate.ts';
import { verifiedReleasePlanReceipt, type ReleasePlanJobInput }
  from './release-plan-controller.ts';
import { openReleasePointerIntent, publicationHistoryWitness, settleReleasePointerRecovery } from './release-pointer-intent.ts';
import {releaseBusinessContext,type ReleaseWorkspaceStore} from './publication-context.ts';
import {adoptPublicationV2} from './release-recover-v2.ts';

type AdoptionRequest = Extract<ReleaseRequest, { action: 'release.recover'; adopt: true }>;

export interface ReleaseAdoptionDeps {
  store: ReleaseWorkspaceStore;
  caseController: Pick<CaseController, 'withReleasePlanSnapshot' | 'withReleasePointerScope'>;
  planJob: (input: ReleasePlanJobInput, signal: AbortSignal) => Promise<unknown>;
  readFacts: (workspaceId: string, releaseId: string, signal: AbortSignal) => Promise<{
    unclaimed: string[]; manifestBytes: Buffer; reportBytes: Buffer }>;
  readPointer: (workspaceId: string) => Promise<Buffer | null>;
  recoverJob: (input: { workspaceId: string; adopt: true; releaseId: string;
    expectedPointerSha256: string | null; expectedManifestSha256: string;
    publishedWitness?: PublicationHistoryWitness },
    signal: AbortSignal) => Promise<unknown>;
}

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** The lawyer's selected ID is intent only. Every fact is rederived inside the
 * case lock, then the worker independently verifies the full candidate tree. */
export function createReleaseAdoptionController(deps: ReleaseAdoptionDeps) {
  const applied = new WeakSet<ReleaseResponse>();
  return {
    wasApplied(response: ReleaseResponse): boolean { return applied.has(response); },
    async adopt(input: AdoptionRequest, outerSignal: AbortSignal): Promise<ReleaseResponse> {
      if (outerSignal.aborted) throw new SidecarError('CANCELLED');
      const context=await releaseBusinessContext(deps.store,input.workspaceId);
      if(context.storage)return adoptPublicationV2(deps,context.storage,input,outerSignal,applied);
      let writerStarted = false;
      try { return await deps.caseController.withReleasePointerScope(input.workspaceId, async scope => {
      const intent = await openReleasePointerIntent(scope.broker, deps.store, input);
      if (intent.replay !== null) return { protocolVersion: 1, requestId: input.requestId,
        ok: true, result: releaseRecoverViewSchema.parse(intent.replay) };
      let before: Buffer | null | undefined;
      let heldBroker: NativePathBroker | undefined;
      return await deps.caseController.withReleasePlanSnapshot(
        { workspaceId: input.workspaceId, releaseId: input.releaseId },
        async (snapshot, caseSignal) => {
          const signal = AbortSignal.any([caseSignal, scope.signal, outerSignal]);
          if (signal.aborted) throw new SidecarError('CANCELLED');
          const pointerBefore = before;
          if (pointerBefore === undefined) throw new SidecarError('ISOLATION_REQUIRED');
          if (snapshot.readiness.previewDigest !== input.expectedPreviewDigest)
            throw new ReleaseAdoptionError('SENSITIVE_RELEASE_PLAN_STALE');
          if (intent.resume !== null && intent.resume.inputDigest !== snapshot.safeText.contextDigest)
            throw new ReleaseAdoptionError('SENSITIVE_RELEASE_PLAN_STALE');
          const rawPlan = await deps.planJob({ workspaceId: input.workspaceId,
            releaseId: input.releaseId, safeText: snapshot.safeText,
            safePages: snapshot.safePages }, signal);
          const freshPlan = { ...verifiedReleasePlanReceipt({ releaseId: input.releaseId,
            safeText: snapshot.safeText, safePages: snapshot.safePages }, rawPlan),
          candidateContentDigest: publishPlanReceiptSchema.parse(rawPlan).candidateContentDigest };
          const facts = await deps.readFacts(input.workspaceId, input.releaseId, signal);
          const candidate = verifyAdoptionCandidate({ releaseId: input.releaseId,
            ...facts, freshPlan });
          if (signal.aborted) throw new SidecarError('CANCELLED');
          verifyAdoptionPointer(pointerBefore, await deps.readPointer(input.workspaceId));
          const publishedWitness = await publicationHistoryWitness(scope.broker, deps.store,
            input.workspaceId, pointerBefore);
          await intent.begin({ pointerRepaired: true, current: { releaseId: input.releaseId,
            manifestSha256: candidate.manifestSha256 }, actions: [], unreferenced: [] },
          snapshot.safeText.contextDigest, pointerBefore);
          if (signal.aborted) throw new SidecarError('CANCELLED');
          writerStarted = true;
          let raw: unknown;
          try {
            raw = await deps.recoverJob({ workspaceId: input.workspaceId,
              adopt: true, releaseId: input.releaseId,
              expectedPointerSha256: pointerBefore === null ? null : sha(pointerBefore),
              expectedManifestSha256: candidate.manifestSha256,
              ...(publishedWitness ? { publishedWitness } : {}) }, signal);
          } catch (error) {
            // An error after the pointer switch is an indeterminate publication;
            // only a fresh read can distinguish it from a refusal before write.
            try { verifyAdoptionPointer(pointerBefore,
              await deps.readPointer(input.workspaceId)); }
            catch { throw new SidecarError('ISOLATION_REQUIRED'); }
            throw error;
          }
          const receipt = releaseRecoverViewSchema.safeParse(raw);
          let pointer: unknown;
          try {
            const after = await deps.readPointer(input.workspaceId);
            pointer = after === null ? null : JSON.parse(
              new TextDecoder('utf-8', { fatal: true }).decode(after));
          }
          catch { throw new SidecarError('ISOLATION_REQUIRED'); }
          const observed = releasePointerSchema.safeParse(pointer);
          if (!receipt.success || !receipt.data.pointerRepaired ||
              receipt.data.current?.releaseId !== input.releaseId ||
              receipt.data.current.manifestSha256 !== candidate.manifestSha256 ||
              !observed.success || observed.data.releaseId !== input.releaseId ||
              observed.data.manifestSha256 !== candidate.manifestSha256)
            throw new SidecarError('ISOLATION_REQUIRED');
          if (heldBroker === undefined) throw new SidecarError('ISOLATION_REQUIRED');
          await intent.complete(receipt.data);
          await settleReleasePointerRecovery(heldBroker, deps.store, input.workspaceId, true);
          const response: ReleaseResponse = { protocolVersion: 1, requestId: input.requestId, ok: true,
            result: receipt.data };
          applied.add(response);
          return response;
        }, async broker => {
          // H6 starts under the same case lock, before any H1 readiness work.
          // A concurrent change during H1 must not become our baseline.
          if (outerSignal.aborted) throw new SidecarError('CANCELLED');
          if (before !== undefined) throw new SidecarError('ISOLATION_REQUIRED');
          heldBroker = broker;
          before = await deps.readPointer(input.workspaceId);
        }, scope);
      }); } catch (error) {
        if (writerStarted) throw new SidecarError('ISOLATION_REQUIRED');
        throw error;
      }
    },
  };
}
