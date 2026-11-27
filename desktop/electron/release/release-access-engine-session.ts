import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { agentAccessMaterialSchema } from '../../shared/agent-access-contract.ts';
import { agentMaterialEngineResultSchema, sidecarRequestSchema }
  from '../../shared/sidecar-contract.ts';
import { withCaseLock } from '../case/commit-store.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { PathGrantService, type GrantBinding } from '../paths/path-grant-service.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { inspectorGrantTtl } from './release-engine-session.ts';
import {releaseBusinessContext} from './publication-context.ts';
import {issueProtectedReleaseAccess,withProtectedReleaseAccess} from './protected-release-access.ts';
import {renderControlledAgentInstructions} from '../../shared/agent-instructions.ts';
import {runProtectedMaterialJob} from './protected-material-job.ts';

export interface ProtectedMaterialJobPreAclSnapshot {
  jobId: string;
  workspaceId: string;
  releaseId: string;
  filePath: string;
  recoveryRoot: string;
  installRoot: string;
  phase: 'before-host-prepare';
}

export interface ReleaseAccessEngineDeps {
  store: WorkspaceStore;
  installRoot: string;
  recoveryRoot: string;
  timeoutMs?: number;
  /** Optional acceptance/B09 observation hook invoked synchronously after dynamic job/lease creation and strictly before NativeHostTransport / host.prepare / ACL application. */
  onBeforeHostPrepare?: (snapshot: ProtectedMaterialJobPreAclSnapshot) => void | Promise<void>;
}

export interface ReleaseAccessBinding {
  workspaceId: string;
  releaseId: string;
  manifestSha256: string;
  privateSessionId?:string;
}

function binding(workspaceId: string): GrantBinding {
  return { owner: randomUUID(), workspaceId };
}

function sameVersion(left: { releaseId: string; manifestSha256: string },
  right: { releaseId: string; manifestSha256: string }): void {
  if (left.releaseId !== right.releaseId ||
      left.manifestSha256 !== right.manifestSha256)
    throw new PathError('PATH_CHANGED');
}

/** Grant issuance observes a fully checked published version, then immediately
 * reclaims that probe. The caller stores only its public version/digest pair. */
export async function issueReleaseAccessBinding(deps: ReleaseAccessEngineDeps,
  workspaceId: string, signal: AbortSignal,ttlMs=60000) {
  if (signal.aborted) throw new SidecarError('CANCELLED');
  const { caseRoot,storage } = await releaseBusinessContext(deps.store,workspaceId);
  if(storage)return issueProtectedReleaseAccess(storage,ttlMs,signal);
  return await withCaseLock(caseRoot, async () => {
    const grants = new PathGrantService(deps.store);
    const owner = binding(workspaceId);
    let id: string | undefined;
    try {
      const grant = await grants.grantAgent(owner, 60_000);
      id = grant.id;
      if (signal.aborted) throw new SidecarError('CANCELLED');
      return grants.agentContext(grant.id, owner);
    } finally {
      let failed = false;
      try { if (id) await grants.revoke(id, owner); } catch { failed = true; }
      try { await grants.close(); } catch { failed = true; }
      if (failed) throw new SidecarError('ISOLATION_REQUIRED');
    }
  });
}

/** Root markers remain Main-mediated: the AppContainer has no ACL for the
 * mutable pointer or instructions. PathGrantService checks the version before
 * and after each read, including these two names. */
export async function readReleaseBoundary(deps: ReleaseAccessEngineDeps,
  input: ReleaseAccessBinding & { path: 'AGENTS.md' | 'current.json' },
  signal: AbortSignal): Promise<Buffer> {
  if (signal.aborted) throw new SidecarError('CANCELLED');
  const { caseRoot,storage } = await releaseBusinessContext(deps.store,input.workspaceId);
  if(storage)return withProtectedReleaseAccess(input,signal,async()=>Buffer.from(input.path==='AGENTS.md'
    ?renderControlledAgentInstructions():JSON.stringify({schemaVersion:1,releaseId:input.releaseId,manifestSha256:input.manifestSha256})+'\n'));
  return await withCaseLock(caseRoot, async () => {
    const grants = new PathGrantService(deps.store);
    const owner = binding(input.workspaceId);
    let id: string | undefined;
    try {
      const grant = await grants.grantAgent(owner, 60_000);
      id = grant.id;
      sameVersion(grants.agentContext(id, owner), input);
      const bytes = await grants.read(id, owner, 'publication', input.path);
      if (signal.aborted) throw new SidecarError('CANCELLED');
      return bytes;
    } finally {
      let failed = false;
      try { if (id) await grants.revoke(id, owner); } catch { failed = true; }
      try { await grants.close(); } catch { failed = true; }
      if (failed) throw new SidecarError('ISOLATION_REQUIRED');
    }
  });
}

/** Each material read creates a fresh physical Agent grant. Only the bound
 * document gets a file ACL; the worker cannot open mutable root markers.
 * Main reissues a checking grant after the worker exits before returning text. */
export async function runReleaseAccessMaterialJob(deps: ReleaseAccessEngineDeps,
  input: ReleaseAccessBinding & { path: string }, signal: AbortSignal) {
  const context=await releaseBusinessContext(deps.store,input.workspaceId);
  if(context.storage)return runProtectedMaterialJob(deps,input,signal);
  const timeoutMs = deps.timeoutMs ?? 60_000;
  const ttlMs = inspectorGrantTtl(timeoutMs);
  const { caseRoot, publishRoot } = context;
  return await withCaseLock(caseRoot, async () => {
    const grants = new PathGrantService(deps.store);
    const owner = binding(input.workspaceId);
    const afterOwner = binding(input.workspaceId);
    const jobId = randomUUID();
    let id: string | undefined;
    let afterId: string | undefined;
    try {
      const grant = await grants.grantAgent(owner, ttlMs);
      id = grant.id;
      sameVersion(grants.agentContext(id, owner), input);
      const pointerBefore = await grants.read(id, owner, 'publication', 'current.json');
      const reference = await grants.boundAgentMaterial(id, owner, input.path);
      if (signal.aborted) throw new SidecarError('CANCELLED');
      const frame = sidecarRequestSchema.parse({
        protocolVersion: 1, type: 'request', requestId: randomUUID(),
        jobId, caseId: input.workspaceId, method: 'agent.read-material',
        params: reference, timeoutMs,
      });
      await mkdir(deps.recoveryRoot, { recursive: true });
      const broker = new NativePathBroker();
      try { await broker.inspect(deps.recoveryRoot); }
      finally { await broker.close(); }
      const host = new NativeHostTransport(deps.installRoot);
      const answer = superviseConversation(host, frame, {
        workingDirectory: publishRoot, signal,
        cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
        onPrepared: async (sid) => { await grants.applyAcl(grant.id, owner, sid); },
        onExited: async () => { await grants.revoke(grant.id, owner); },
      });
      try {
        host.send({ protocolVersion: 1, type: 'host.prepare', jobId,
          installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot });
      } catch { host.terminate(); }
      const terminal = await answer;
      if (terminal.type !== 'result') throw new SidecarError('INVALID_RESPONSE');
      const result = agentMaterialEngineResultSchema.safeParse(terminal.result);
      if (!result.success) throw new SidecarError('INVALID_RESPONSE');
      const material = agentAccessMaterialSchema.safeParse(result.data.material);
      if (!material.success || material.data.path !== reference.relativePath ||
          material.data.digest !== reference.sourceSha256 ||
          material.data.byteSize !== reference.sourceBytes)
        throw new SidecarError('INVALID_RESPONSE');
      const after = await grants.grantAgent(afterOwner, 60_000);
      afterId = after.id;
      sameVersion(grants.agentContext(afterId, afterOwner), input);
      const pointerAfter = await grants.read(afterId, afterOwner,
        'publication', 'current.json');
      if (!pointerBefore.equals(pointerAfter)) throw new PathError('PATH_CHANGED');
      if (signal.aborted) throw new SidecarError('CANCELLED');
      return { material: material.data, headingOrigin: result.data.headingOrigin };
    } finally {
      let failed = false;
      try { if (id) await grants.revoke(id, owner); } catch { failed = true; }
      try { if (afterId) await grants.revoke(afterId, afterOwner); } catch { failed = true; }
      try { await grants.close(); } catch { failed = true; }
      if (failed) throw new SidecarError('ISOLATION_REQUIRED');
    }
  });
}
