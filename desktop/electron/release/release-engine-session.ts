import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { releaseStatusViewSchema } from '../../shared/release-actions-contract.ts';
import { publishEngineResultSchema, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { publicationLogPaths } from '../paths/publisher-paths.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';

export interface ReleaseStatusEngineDeps {
  store: WorkspaceStore;
  installRoot: string;
  recoveryRoot: string;
  timeoutMs?: number;
}

/** A lease must outlive all supervisor phases, not only worker execution.
 * The path grant service caps TTL at 900 seconds; status jobs are capped at
 * 600 so the 60-second prepare, 120-second cleanup, 15-second termination and
 * 30-second scheduling margin fit inside the same authority window. */
export function inspectorGrantTtl(timeoutMs: number): number {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600_000)
    throw new RangeError('Invalid inspector timeout');
  return 60_000 + timeoutMs + SHARED_ACL_CLEANUP_TIMEOUT_MS + 15_000 + 30_000;
}

/** The only WB-04a status engine call. It gets an inspector's read grant and
 * asks the worker for its validated ledger-aware projection; Main never
 * infers `unclaimed` from a versions-minus-current shortcut. This path has no
 * recovery or publication operation, including at startup. */
export async function runReleaseStatusJob(deps: ReleaseStatusEngineDeps,
  workspaceId: string, signal: AbortSignal) {
  const timeoutMs = deps.timeoutMs ?? 60_000;
  const grantTtlMs = inspectorGrantTtl(timeoutMs);
  const jobId = randomUUID();
  const binding = { owner: randomUUID(), workspaceId, jobId };
  const broker = new NativePathBroker();
  const grants = new PathGrantService(deps.store);
  let grantId: string | undefined;
  try {
    const { publishRoot } = await deps.store.importContext(workspaceId);
    const root = await broker.inspect(publishRoot);
    if (!root.directory) throw new PathError('PATH_INVALID');
    const { rootKey } = await publicationLogPaths(publishRoot);
    const grant = await grants.grantInspector(binding, grantTtlMs);
    grantId = grant.id;
    if (signal.aborted) throw new SidecarError('CANCELLED');
    const frame = sidecarRequestSchema.parse({
      protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
      caseId: workspaceId, method: 'publish.inspect',
      params: { rootPath: publishRoot, rootIdentity: root.identity, rootKey },
      timeoutMs,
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
    if (!result.success || result.data.operation !== 'inspect')
      throw new SidecarError('INVALID_RESPONSE');
    const reading = releaseStatusViewSchema.safeParse(result.data.receipt);
    if (!reading.success) throw new SidecarError('INVALID_RESPONSE');
    return reading.data;
  } finally {
    let cleanupFailed = false;
    try { if (grantId) await grants.revoke(grantId, binding); }
    catch { cleanupFailed = true; }
    try { await grants.close(); } catch { cleanupFailed = true; }
    try { await broker.close(); } catch { cleanupFailed = true; }
    if (cleanupFailed) throw new SidecarError('ISOLATION_REQUIRED');
  }
}
