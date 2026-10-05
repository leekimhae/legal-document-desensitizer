import { createHash, randomUUID } from 'node:crypto';
import { agentAccessMaterialSchema } from '../../shared/agent-access-contract.ts';
import { accessReadBoundarySchema } from '../../shared/release-actions-contract.ts';
import { releaseErrorCodeSchema, releaseFailure, type ReleaseRequest,
  type ReleaseResponse } from '../../shared/release-contract.ts';

type GrantRequest = Extract<ReleaseRequest, { action: 'access.grant' }>;
type ReadRequest = Extract<ReleaseRequest, { action: 'access.read' }>;
type RevokeRequest = Extract<ReleaseRequest, { action: 'access.revoke' }>;
type Binding = { releaseId: string; manifestSha256: string };
type ReadBinding = Binding & { workspaceId: string; path: string };

export interface ReleaseAccessDeps {
  issue: (workspaceId: string, signal: AbortSignal) => Promise<Binding>;
  read: (input: ReadBinding, signal: AbortSignal) => Promise<unknown>;
  readBoundary: (input: ReadBinding & { path: 'AGENTS.md' | 'current.json' },
    signal: AbortSignal) => Promise<Buffer>;
  now?: () => number;
}

type Lease = Binding & { workspaceId: string; expires: number;
  controller: AbortController; pending: Set<Promise<unknown>> };
const MAX_LEASES = 4096;
const MATERIAL = /^versions\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/documents\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.md$/iu;

function codeOf(error: unknown): ReturnType<typeof releaseErrorCodeSchema.parse> {
  const code = error && typeof error === 'object' && 'code' in error
    ? (error as { code: unknown }).code : null;
  const parsed = releaseErrorCodeSchema.safeParse(code);
  return parsed.success ? parsed.data : 'INTERNAL_ERROR';
}

/** Logical leases are fixed to one published version. Each physical read job
 * obtains a fresh, per-file Agent ACL lease and checks the pointer around the
 * read; this map never contains paths or authority that the Renderer can use. */
export function createReleaseAccessController(deps: ReleaseAccessDeps) {
  const leases = new Map<string, Lease>();
  const now = deps.now ?? Date.now;
  return {
    invalidateAll(): void {
      for (const lease of leases.values()) lease.controller.abort();
      leases.clear();
    },
    async grant(input: GrantRequest, signal: AbortSignal): Promise<ReleaseResponse> {
      if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
      if (leases.size >= MAX_LEASES) return releaseFailure(input.requestId, 'RESOURCE_LIMIT');
      try {
        const binding = await deps.issue(input.workspaceId, signal);
        if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        const id = randomUUID();
        leases.set(id, { ...binding, workspaceId: input.workspaceId,
          expires: now() + input.ttlMs, controller: new AbortController(),
          pending: new Set() });
        return { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: { grantId: id, ...binding, ttlMs: input.ttlMs } };
      } catch (error) { return releaseFailure(input.requestId, codeOf(error)); }
    },
    async read(input: ReadRequest, signal: AbortSignal): Promise<ReleaseResponse> {
      const lease = leases.get(input.grantId);
      if (!lease) return releaseFailure(input.requestId, 'PATH_REVOKED');
      if (lease.workspaceId !== input.workspaceId)
        return releaseFailure(input.requestId, 'PATH_DENIED');
      if (now() >= lease.expires) {
        lease.controller.abort();
        leases.delete(input.grantId);
        return releaseFailure(input.requestId, 'PATH_EXPIRED');
      }
      const physicalSignal = AbortSignal.any([signal, lease.controller.signal]);
      if (input.path === 'AGENTS.md' || input.path === 'current.json') {
        if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        try {
          const operation = deps.readBoundary({ workspaceId: lease.workspaceId,
            releaseId: lease.releaseId, manifestSha256: lease.manifestSha256,
            path: input.path }, physicalSignal);
          lease.pending.add(operation);
          let bytes: Buffer;
          try { bytes = await operation; }
          finally { lease.pending.delete(operation); }
          if (leases.get(input.grantId) !== lease)
            return releaseFailure(input.requestId, 'PATH_REVOKED');
          if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
          if (now() >= lease.expires) {
            lease.controller.abort();
            leases.delete(input.grantId);
            return releaseFailure(input.requestId, 'PATH_EXPIRED');
          }
          if (!Buffer.isBuffer(bytes) || bytes.length > 65_536)
            return releaseFailure(input.requestId, 'RESOURCE_LIMIT');
          const result = accessReadBoundarySchema.safeParse({ path: input.path,
            text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
            sha256: createHash('sha256').update(bytes).digest('hex') });
          if (!result.success) return releaseFailure(input.requestId, 'INVALID_RESPONSE');
          return { protocolVersion: 1, requestId: input.requestId, ok: true,
            result: result.data };
        } catch (error) { return releaseFailure(input.requestId, codeOf(error)); }
      }
      const material = MATERIAL.exec(input.path);
      if (!material) return releaseFailure(input.requestId,
        'SENSITIVE_ACCESS_NOT_A_MATERIAL');
      if (material[1].toLowerCase() !== lease.releaseId.toLowerCase())
        return releaseFailure(input.requestId, 'PATH_CHANGED');
      if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
      try {
        const operation = deps.read({ workspaceId: lease.workspaceId,
          releaseId: lease.releaseId, manifestSha256: lease.manifestSha256,
          path: input.path }, physicalSignal);
        lease.pending.add(operation);
        let raw: unknown;
        try { raw = await operation; }
        finally { lease.pending.delete(operation); }
        if (leases.get(input.grantId) !== lease)
          return releaseFailure(input.requestId, 'PATH_REVOKED');
        if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        if (now() >= lease.expires) {
          lease.controller.abort();
          leases.delete(input.grantId);
          return releaseFailure(input.requestId, 'PATH_EXPIRED');
        }
        const result = agentAccessMaterialSchema.safeParse(raw);
        if (!result.success || result.data.path !== `documents/${material[2]}.md`)
          return releaseFailure(input.requestId, 'INVALID_RESPONSE');
        return { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: result.data };
      } catch (error) { return releaseFailure(input.requestId, codeOf(error)); }
    },
    async revoke(input: RevokeRequest): Promise<ReleaseResponse> {
      const lease = leases.get(input.grantId);
      if (!lease) return releaseFailure(input.requestId, 'PATH_REVOKED');
      if (lease.workspaceId !== input.workspaceId)
        return releaseFailure(input.requestId, 'PATH_DENIED');
      lease.controller.abort();
      leases.delete(input.grantId);
      const settled = await Promise.allSettled([...lease.pending]);
      if (settled.some((item) => item.status === 'rejected' &&
          (codeOf(item.reason) === 'ISOLATION_REQUIRED' ||
            codeOf(item.reason) === 'PATH_RECOVERY' ||
            codeOf(item.reason) === 'INTERNAL_ERROR')))
        return releaseFailure(input.requestId, 'PATH_RECOVERY');
      return { protocolVersion: 1, requestId: input.requestId, ok: true,
        result: { revoked: true } };
    },
  };
}
