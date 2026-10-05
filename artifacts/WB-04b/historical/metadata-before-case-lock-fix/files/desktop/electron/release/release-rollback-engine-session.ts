import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { releaseRollbackViewSchema } from '../../shared/release-actions-contract.ts';
import { publishEngineResultSchema, sidecarRequestSchema }
  from '../../shared/sidecar-contract.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { publicationLogPaths } from '../paths/publisher-paths.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { inspectorGrantTtl } from './release-engine-session.ts';

export async function runReleaseRollbackJob(deps: {
  store: WorkspaceStore; installRoot: string; recoveryRoot: string; timeoutMs?: number;
}, input: { workspaceId: string; releaseId: string }, signal: AbortSignal) {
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
    const grant = await grants.grantRollback(binding, input.releaseId, grantTtlMs);
    grantId = grant.id;
    if (signal.aborted) throw new SidecarError('CANCELLED');
    const frame = sidecarRequestSchema.parse({
      protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
      caseId: input.workspaceId, method: 'publish.rollback',
      params: { rootPath: publishRoot, rootIdentity: root.identity, rootKey,
        releaseId: input.releaseId }, timeoutMs,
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
    if (!result.success || result.data.operation !== 'rollback' ||
        result.data.receipt.releaseId !== input.releaseId)
      throw new SidecarError('INVALID_RESPONSE');
    const view = releaseRollbackViewSchema.safeParse({
      current: result.data.receipt.current,
      previousReleaseId: result.data.receipt.previousReleaseId,
    });
    if (!view.success) throw new SidecarError('INVALID_RESPONSE');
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
