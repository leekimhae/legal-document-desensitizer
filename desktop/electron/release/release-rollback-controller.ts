import { releaseRollbackViewSchema } from '../../shared/release-actions-contract.ts';
import type { ReleaseRequest, ReleaseResponse } from '../../shared/release-contract.ts';
import { withCaseLock } from '../case/commit-store.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { observePublishedPointer } from './release-publish-controller.ts';
import { openReleasePointerIntent, readRollbackManifestDigest } from './release-pointer-intent.ts';
import {releaseBusinessContext,type ReleaseWorkspaceStore} from './publication-context.ts';
import {rollbackReleaseV2} from './release-rollback-v2.ts';

type RollbackRequest = Extract<ReleaseRequest, { action: 'release.rollback' }>;
type Pointer = { releaseId: string; manifestSha256: string };

export interface ReleaseRollbackDeps {
  store: ReleaseWorkspaceStore;
  rollbackJob: (input: { workspaceId: string; releaseId: string },
    signal: AbortSignal) => Promise<unknown>;
  withLock?: typeof withCaseLock;
  observePointer?: (store: Pick<WorkspaceStore, 'importContext'>,
    broker: NativePathBroker, workspaceId: string) => Promise<Pointer | null>;
}

/** Rollback uses the case lock for the whole pointer operation. The engine
 * insists on a historical published target; Main independently checks that
 * the pointer it observes after the job is the worker's reported pointer. */
export function createReleaseRollbackController(deps: ReleaseRollbackDeps) {
  const applied = new WeakSet<ReleaseResponse>();
  return {
    wasApplied(response: ReleaseResponse): boolean { return applied.has(response); },
    async rollback(input: RollbackRequest, signal: AbortSignal): Promise<ReleaseResponse> {
      const { caseRoot,storage } = await releaseBusinessContext(deps.store,input.workspaceId);
      const withLock = deps.withLock ?? withCaseLock;
      const observe = deps.observePointer ?? observePublishedPointer;
      return await withLock(caseRoot, async (broker) => {
        if (signal.aborted) throw new SidecarError('CANCELLED');
        if(storage)return rollbackReleaseV2(broker,storage,input,signal,applied);
        const intent = await openReleasePointerIntent(broker, deps.store, input);
        if (intent.replay !== null) return { protocolVersion: 1, requestId: input.requestId,
          ok: true, result: releaseRollbackViewSchema.parse(intent.replay) };
        const before = await observe(deps.store, broker, input.workspaceId);
        if (!before) throw new SidecarError('SENSITIVE_PUBLISH_NO_VERSION');
        if (before.releaseId === input.releaseId)
          throw new SidecarError('SENSITIVE_PUBLISH_ALREADY_CURRENT');
        const manifestSha256 = await readRollbackManifestDigest(broker, deps.store,
          input.workspaceId, input.releaseId);
        await intent.begin({ current: { releaseId: input.releaseId, manifestSha256 },
          previousReleaseId: before.releaseId }, manifestSha256);
        if (signal.aborted) throw new SidecarError('CANCELLED');
        let raw: unknown;
        try {
          raw = await deps.rollbackJob({ workspaceId: input.workspaceId,
            releaseId: input.releaseId }, signal);
        } catch (error) {
          let afterError: Pointer | null;
          try { afterError = await observe(deps.store, broker, input.workspaceId); }
          catch { throw new SidecarError('ISOLATION_REQUIRED'); }
          if (afterError?.releaseId !== before.releaseId ||
              afterError.manifestSha256 !== before.manifestSha256)
            throw new SidecarError('ISOLATION_REQUIRED');
          throw error;
        }
        const reading = releaseRollbackViewSchema.safeParse(raw);
        let after: Pointer | null;
        try { after = await observe(deps.store, broker, input.workspaceId); }
        catch { throw new SidecarError('ISOLATION_REQUIRED'); }
        if (!reading.success || reading.data.current.releaseId !== input.releaseId ||
            reading.data.previousReleaseId !== before.releaseId ||
            after?.releaseId !== reading.data.current.releaseId ||
            after.manifestSha256 !== reading.data.current.manifestSha256)
          throw new SidecarError('ISOLATION_REQUIRED');
        await intent.complete(reading.data);
        const response: ReleaseResponse = { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: reading.data };
        applied.add(response);
        return response;
      },storage);
    },
  };
}
