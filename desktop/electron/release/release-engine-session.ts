import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { releaseStatusViewSchema } from '../../shared/release-actions-contract.ts';
import { publishEngineResultSchema, publishPlanReceiptSchema, sidecarRequestSchema }
  from '../../shared/sidecar-contract.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { publicationLogPaths } from '../paths/publisher-paths.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import type { ReleasePlanJobInput } from './release-plan-controller.ts';
import { publisherGrantSafeTextReference, publisherSafeTextReference }
  from './safe-text-package.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import {readPublicationStatusV2} from './publication-status-v2.ts';
import {createPrivatePublicationCandidate,cleanupPrivatePublicationCandidate,type PrivateCandidateOwnership} from './private-publication-candidate.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {releaseBusinessContext} from './publication-context.ts';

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
    const context=await releaseBusinessContext(deps.store,workspaceId);
    if(context.storage){if(signal.aborted)throw new SidecarError('CANCELLED');return await readPublicationStatusV2(broker,context.storage);}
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

/** A plan worker sees only the named internal safe package and PNG files. Its
 * grant has no ACL entry for the publication root or its parent. The worker
 * repeats identity/hash checks and runs the same pure plan functions as publish. */
export async function runReleasePlanJob(deps: ReleaseStatusEngineDeps,
  input: ReleasePlanJobInput, signal: AbortSignal) {
  return (await runReleaseCandidateJob(deps,input,signal,false)).receipt;
}
export async function runReleasePrepareJob(deps:ReleaseStatusEngineDeps,
  input:ReleasePublishJobInput,signal:AbortSignal){
  const result=await runReleaseCandidateJob(deps,input,signal,true);
  if(!result.candidate||!result.ownership)throw new SidecarError('INVALID_RESPONSE');
  return {receipt:result.receipt,candidate:result.candidate,jobId:result.jobId,ownership:result.ownership};
}
async function runReleaseCandidateJob(deps:ReleaseStatusEngineDeps,
  input:ReleasePlanJobInput|ReleasePublishJobInput,signal:AbortSignal,prepare:boolean){
  const timeoutMs = deps.timeoutMs ?? 600_000;
  const grantTtlMs = inspectorGrantTtl(timeoutMs);
  const jobId = randomUUID();
  const binding = { owner: randomUUID(), workspaceId: input.workspaceId, jobId };
  const broker = new NativePathBroker();
  const grants = new PathGrantService(deps.store);
  let grantId: string | undefined;
  let ownership:PrivateCandidateOwnership|undefined,storage:V2StorageContext|undefined,handedOff=false;
  try {
    const context=await deps.store.businessContext(input.workspaceId);
    storage=context.storage;
    const {caseRoot}=context;
    const publicationBinding=context.storage?{workspaceId:input.workspaceId,epochId:context.storage.publication.epochId}:undefined;
    if(prepare&&!publicationBinding||input.publicationBinding&&(!publicationBinding||
      input.publicationBinding.workspaceId!==publicationBinding.workspaceId||input.publicationBinding.epochId!==publicationBinding.epochId))
      throw new SidecarError('SENSITIVE_RELEASE_PLAN_STALE');
    const root = await broker.inspect(caseRoot);
    if (!root.directory) throw new PathError('PATH_INVALID');
    const safeText = input.safeText;
    if (safeText.releaseId !== input.releaseId) throw new SidecarError('SENSITIVE_RELEASE_PLAN_STALE');
    const grant = await (prepare?grants.grantPreparer.bind(grants):grants.grantPlanner.bind(grants))(binding, input.releaseId, grantTtlMs,
      input.safePages.map((page) => page.sha256),
      publisherGrantSafeTextReference(safeText));
    grantId = grant.id;
    const owned=prepare&&storage?await createPrivatePublicationCandidate(broker,storage,jobId,grants.preparerContext(grant.id,binding),input):undefined;
    ownership=owned?.ownership;
    if(ownership)grants.bindPreparerOwnership(grant.id,binding,ownership);
    const candidate=owned?.candidate;
    if (signal.aborted) throw new SidecarError('CANCELLED');
    const frame = sidecarRequestSchema.parse({
      protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
      caseId: input.workspaceId, method: prepare?'publish.prepare':'publish.plan',
      params: { releaseId: input.releaseId,
        ...(publicationBinding?{publicationBinding}:{}),
        ...(prepare?{candidate,sourcePlanDigest:(input as ReleasePublishJobInput).sourcePlanDigest,
          indexDigest:(input as ReleasePublishJobInput).indexDigest,reportDigest:(input as ReleasePublishJobInput).reportDigest}:{}),
        safeText: { packagePath: safeText.packagePath,
          packageIdentity: safeText.packageIdentity,
          contextDigest: safeText.contextDigest, files: safeText.files },
        safePages: input.safePages.map((page) => ({ sha256: page.sha256,
          bytes: page.bytes, identity: page.identity })) }, timeoutMs,
    });
    await mkdir(deps.recoveryRoot, { recursive: true });
    await broker.inspect(deps.recoveryRoot);
    const host = new NativeHostTransport(deps.installRoot);
    const answer = superviseConversation(host, frame, {
      workingDirectory: caseRoot, signal,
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
    if (!result.success || result.data.operation !== (prepare?'prepare':'plan')||
      result.data.operation!=='plan'&&result.data.operation!=='prepare')
      throw new SidecarError('INVALID_RESPONSE');
    const receipt = publishPlanReceiptSchema.safeParse(result.data.receipt);
    if (!receipt.success || receipt.data.releaseId !== input.releaseId)
      throw new SidecarError('INVALID_RESPONSE');
    handedOff=true;return {receipt:receipt.data,candidate,jobId,ownership};
  } finally {
    let cleanupFailed = false;
    try { if (grantId) await grants.revoke(grantId, binding); }
    catch { cleanupFailed = true; }
    try { await grants.close(); } catch { cleanupFailed = true; }
    if(!handedOff&&ownership&&storage&&!cleanupFailed){try{await cleanupPrivatePublicationCandidate(broker,storage,ownership);}catch{cleanupFailed=true;}}
    try { await broker.close(); } catch { cleanupFailed = true; }
    if (cleanupFailed) throw new SidecarError('ISOLATION_REQUIRED');
  }
}

export interface ReleasePublishJobInput extends ReleasePlanJobInput {
  sourcePlanDigest: string;
  indexDigest: string;
  reportDigest: string;
}

/** This is the only job in WB-04a with external publication write authority.
 * The caller must consume the one-time plan in its case-locked preflight before
 * invoking this function. The worker still rewalks all safe inputs and plans. */
export async function runReleasePublishJob(deps: ReleaseStatusEngineDeps,
  input: ReleasePublishJobInput, signal: AbortSignal) {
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
    const safeText = input.safeText;
    if (safeText.releaseId !== input.releaseId ||
        safeText.reportDigest !== input.reportDigest)
      throw new SidecarError('SENSITIVE_RELEASE_PLAN_STALE');
    const grant = await grants.grantPublisher(binding, input.releaseId,
      grantTtlMs, input.safePages.map((page) => page.sha256),
      publisherGrantSafeTextReference(safeText));
    grantId = grant.id;
    if (signal.aborted) throw new SidecarError('CANCELLED');
    const frame = sidecarRequestSchema.parse({
      protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
      caseId: input.workspaceId, method: 'publish.publish',
      params: { rootPath: publishRoot, rootIdentity: root.identity, rootKey,
        releaseId: input.releaseId,
        sourcePlanDigest: input.sourcePlanDigest,
        indexDigest: input.indexDigest, reportDigest: input.reportDigest,
        safeText: publisherSafeTextReference(safeText),
        safePages: input.safePages.map((page) => ({ sha256: page.sha256,
          bytes: page.bytes, identity: page.identity })) }, timeoutMs,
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
    if (!result.success || result.data.operation !== 'publish'
      || result.data.receipt.current.releaseId !== input.releaseId)
      throw new SidecarError('INVALID_RESPONSE');
    return result.data.receipt;
  } finally {
    let cleanupFailed = false;
    try { if (grantId) await grants.revoke(grantId, binding); }
    catch { cleanupFailed = true; }
    try { await grants.close(); } catch { cleanupFailed = true; }
    try { await broker.close(); } catch { cleanupFailed = true; }
    if (cleanupFailed) throw new SidecarError('ISOLATION_REQUIRED');
  }
}
