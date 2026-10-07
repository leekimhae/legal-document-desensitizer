import { releaseRecoverViewSchema, releaseStatusViewSchema }
  from '../../shared/release-actions-contract.ts';
import type { ReleaseRequest, ReleaseResponse } from '../../shared/release-contract.ts';
import { withCaseLock } from '../case/commit-store.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { verifyAdoptionPointer } from './release-adoption-gate.ts';
import { publicationHistoryWitness, settleReleasePointerRecovery } from './release-pointer-intent.ts';
import type { PublicationHistoryWitness } from '../../shared/sidecar-contract.ts';
import {releaseBusinessContext,type ReleaseWorkspaceStore} from './publication-context.ts';
import {discardPublicationV2} from './release-recover-v2.ts';

type DiscardRequest = Extract<ReleaseRequest, { action: 'release.recover'; adopt: false }>;

export interface ReleaseDiscardDeps {
  store: ReleaseWorkspaceStore;
  withLock?: typeof withCaseLock;
  readPointer: (workspaceId: string) => Promise<Buffer | null>;
  statusJob: (workspaceId: string, signal: AbortSignal) => Promise<unknown>;
  recoverJob: (input: { workspaceId: string; adopt: false; publishedWitness?: PublicationHistoryWitness },
    signal: AbortSignal) => Promise<unknown>;
}

/** Explicit discard may clear old staging and stray siblings. It must neither
 * alter the current pointer nor delete any committed version directory. */
export function createReleaseDiscardController(deps: ReleaseDiscardDeps) {
  return {
    async discard(input: DiscardRequest, signal: AbortSignal): Promise<ReleaseResponse> {
      const { caseRoot,storage } = await releaseBusinessContext(deps.store,input.workspaceId);
      const withLock = deps.withLock ?? withCaseLock;
      return await withLock(caseRoot, async broker => {
        if (signal.aborted) throw new SidecarError('CANCELLED');
        if(storage)return discardPublicationV2(broker,storage,input.requestId,signal);
        const beforePointer = await deps.readPointer(input.workspaceId);
        const beforeStatus = releaseStatusViewSchema.safeParse(
          await deps.statusJob(input.workspaceId, signal));
        if (!beforeStatus.success) throw new SidecarError('INVALID_RESPONSE');
        const publishedWitness = await publicationHistoryWitness(broker, deps.store,
          input.workspaceId, beforePointer);
        let raw: unknown;
        try { raw = await deps.recoverJob({ workspaceId: input.workspaceId,
          adopt: false, ...(publishedWitness ? {publishedWitness} : {}) }, signal); }
        catch (error) {
          try { verifyAdoptionPointer(beforePointer,
            await deps.readPointer(input.workspaceId)); }
          catch { throw new SidecarError('ISOLATION_REQUIRED'); }
          throw error;
        }
        const receipt = releaseRecoverViewSchema.safeParse(raw);
        try { verifyAdoptionPointer(beforePointer,
          await deps.readPointer(input.workspaceId)); }
        catch { throw new SidecarError('ISOLATION_REQUIRED'); }
        const afterStatus = releaseStatusViewSchema.safeParse(
          await deps.statusJob(input.workspaceId, signal));
        if (!receipt.success || !afterStatus.success || receipt.data.pointerRepaired ||
            beforeStatus.data.versions.some((version) =>
              !afterStatus.data.versions.includes(version)))
          throw new SidecarError('ISOLATION_REQUIRED');
        await settleReleasePointerRecovery(broker, deps.store, input.workspaceId, false);
        return { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: receipt.data };
      },storage);
    },
  };
}
