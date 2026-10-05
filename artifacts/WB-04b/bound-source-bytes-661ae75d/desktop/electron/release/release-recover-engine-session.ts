import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { releaseRecoverViewSchema } from '../../shared/release-actions-contract.ts';
import { publishEngineResultSchema, sidecarRequestSchema, type PublicationHistoryWitness }
  from '../../shared/sidecar-contract.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { publicationLogPaths } from '../paths/publisher-paths.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { inspectorGrantTtl } from './release-engine-session.ts';

export type ReleaseRecoverJobInput =
  { workspaceId: string; adopt: true; releaseId: string;
    expectedPointerSha256: string | null; expectedManifestSha256: string;
    publishedWitness?: PublicationHistoryWitness } |
  { workspaceId: string; adopt: false; publishedWitness?: PublicationHistoryWitness };

/** A recovery grant names old staging and .next files by identity. The worker
 * gets no case source or mapping path and checks the pointer witness itself
 * before any cleanup when adopting. */
export async function runReleaseRecoverJob(deps: {
  store: WorkspaceStore; installRoot: string; recoveryRoot: string; timeoutMs?: number;
}, input: ReleaseRecoverJobInput, signal: AbortSignal) {
  const timeoutMs = deps.timeoutMs ?? 600_000;
  const grantTtlMs = inspectorGrantTtl(timeoutMs);
  const jobId = randomUUID();
  const binding = { owner: randomUUID(), workspaceId: input.workspaceId, jobId };
  const broker = new NativePathBroker();
  const grants = new PathGrantService(deps.store);
  let grantId: string | undefined;
  try {
    const { publishRoot } = await deps.store.importContext(input.workspaceId);
    const root = await broker.inspect(publishRoot);
    if (!root.directory) throw new PathError('PATH_INVALID');
    const { rootKey } = await publicationLogPaths(publishRoot);
    const grant = await grants.grantRecovery(binding,
      input.adopt ? input.releaseId : randomUUID(), input.adopt, grantTtlMs);
    grantId = grant.id;
    if (signal.aborted) throw new SidecarError('CANCELLED');
    const frame = sidecarRequestSchema.parse({
      protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
      caseId: input.workspaceId, method: 'publish.recover',
      params: { rootPath: publishRoot, rootIdentity: root.identity, rootKey,
        adopt: input.adopt, ...(input.adopt ? { releaseId: input.releaseId,
          expectedPointerSha256: input.expectedPointerSha256,
          expectedManifestSha256: input.expectedManifestSha256 } : {}),
        ...(input.publishedWitness ? { publishedWitness: input.publishedWitness } : {}) }, timeoutMs,
    });
    await mkdir(deps.recoveryRoot, { recursive: true });
    await broker.inspect(deps.recoveryRoot);
    const host = new NativeHostTransport(deps.installRoot);
    const answer = superviseConversation(host, frame, {
      workingDirectory: publishRoot, signal,
      cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
      onPrepared: async (sid) => { await grants.applyAcl(grant.id, binding, sid); },
      onExited: async () => { await grants.revoke(grant.id, binding); },
    });
    try {
      host.send({ protocolVersion: 1, type: 'host.prepare', jobId,
        installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot });
    } catch { host.terminate(); }
    const terminal = await answer;
    if (terminal.type !== 'result') throw new SidecarError('INVALID_RESPONSE');
    const result = publishEngineResultSchema.safeParse(terminal.result);
    if (!result.success || result.data.operation !== 'recover')
      throw new SidecarError('INVALID_RESPONSE');
    const view = releaseRecoverViewSchema.safeParse(result.data.receipt);
    if (!view.success || input.adopt && view.data.current?.releaseId !== input.releaseId)
      throw new SidecarError('INVALID_RESPONSE');
    return view.data;
  } finally {
    let cleanupFailed = false;
    try { if (grantId) await grants.revoke(grantId, binding); }
    catch { cleanupFailed = true; }
    try { await grants.close(); } catch { cleanupFailed = true; }
    try { await broker.close(); } catch { cleanupFailed = true; }
    if (cleanupFailed) throw new SidecarError('ISOLATION_REQUIRED');
  }
}
