import { createHash, randomUUID } from 'node:crypto';
import { agentAccessMaterialSchema } from '../../shared/agent-access-contract.ts';
import { accessReadBoundarySchema } from '../../shared/release-actions-contract.ts';
import { releaseErrorCodeSchema, releaseFailure, type ReleaseRequest,
  type ReleaseResponse } from '../../shared/release-contract.ts';

type GrantRequest = Extract<ReleaseRequest, { action: 'access.grant' }>;
type ReadRequest = Extract<ReleaseRequest, { action: 'access.read' }>;
type RevokeRequest = Extract<ReleaseRequest, { action: 'access.revoke' }>;
type Binding = { releaseId: string; manifestSha256: string; privateSessionId?:string };
type ReadBinding = Binding & { workspaceId: string; path: string };

export interface ReleaseAccessDeps {
  issue: (workspaceId: string, signal: AbortSignal,ttlMs?:number) => Promise<Binding>;
  read: (input: ReadBinding, signal: AbortSignal) => Promise<unknown>;
  readBoundary: (input: ReadBinding & { path: 'AGENTS.md' | 'current.json' },
    signal: AbortSignal) => Promise<Buffer>;
  now?: () => number;
  release?: (input:Binding&{workspaceId:string})=>Promise<void>;
}

type Lease = Binding & { workspaceId: string; expires: number;
  controller: AbortController; pending: Set<Promise<unknown>>;
  timer?:ReturnType<typeof setTimeout>;cleanup?:Promise<void> };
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
  const changed=new Map<string,string>();
  const missing=(id:string,workspaceId:string)=>changed.get(id)===workspaceId?'PUBLICATION_CHANGED' as const:'PATH_REVOKED' as const;
  const now = deps.now ?? Date.now;
  const draining=new Set<Promise<void>>();let cleanupFailed=false,creating=0,epoch=0;
  const fields=(binding:Binding):Binding=>({releaseId:binding.releaseId,manifestSha256:binding.manifestSha256,
    ...(binding.privateSessionId?{privateSessionId:binding.privateSessionId}:{})});
  function retire(id:string,lease:Lease):Promise<void>{
    if(lease.cleanup)return lease.cleanup;
    lease.controller.abort();leases.delete(id);if(lease.timer)clearTimeout(lease.timer);
    const cleanup=(async()=>{
      const settled=await Promise.allSettled([...lease.pending]);
      let failed=settled.some(item=>item.status==='rejected'&&['ISOLATION_REQUIRED','PATH_RECOVERY','INTERNAL_ERROR'].includes(codeOf(item.reason)));
      try{await deps.release?.({...fields(lease),workspaceId:lease.workspaceId});}catch{failed=true;}
      if(failed){cleanupFailed=true;throw Error('Protected access cleanup failed');}
    })();lease.cleanup=cleanup;draining.add(cleanup);
    void cleanup.then(()=>draining.delete(cleanup),()=>{cleanupFailed=true;draining.delete(cleanup);});return cleanup;
  }
  return {
    invalidateAll(): void {
      epoch++;changed.clear();
      for(const [id,lease]of leases)void retire(id,lease).catch(()=>{});
    },
    publicationChanged():void{
      epoch++;
      for(const [id,lease]of leases){if(changed.size>=MAX_LEASES)changed.delete(changed.keys().next().value!);
        changed.set(id,lease.workspaceId);void retire(id,lease).catch(()=>{});}
    },
    async reclaim():Promise<boolean>{
      epoch++;
      for(const [id,lease]of leases)void retire(id,lease).catch(()=>{});
      await Promise.allSettled([...draining]);return !cleanupFailed&&leases.size===0&&creating===0;
    },
    async grant(input: GrantRequest, signal: AbortSignal): Promise<ReleaseResponse> {
      if(cleanupFailed)return releaseFailure(input.requestId,'PATH_RECOVERY');
      if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
      if (leases.size+creating >= MAX_LEASES) return releaseFailure(input.requestId, 'RESOURCE_LIMIT');
      creating++;const issuedEpoch=epoch;
      try {
        const binding = await deps.issue(input.workspaceId, signal,input.ttlMs);
        if(signal.aborted||cleanupFailed||epoch!==issuedEpoch){try{await deps.release?.({...fields(binding),workspaceId:input.workspaceId});}
          catch{cleanupFailed=true;return releaseFailure(input.requestId,'PATH_RECOVERY');}
          return releaseFailure(input.requestId,cleanupFailed?'PATH_RECOVERY':epoch!==issuedEpoch?'PATH_REVOKED':'CANCELLED');}
        const id = randomUUID();
        const lease:Lease={ ...fields(binding), workspaceId: input.workspaceId,
          expires: now() + input.ttlMs, controller: new AbortController(),
          pending: new Set() };leases.set(id,lease);
        if(deps.release){lease.timer=setTimeout(()=>{void retire(id,lease).catch(()=>{});},input.ttlMs);lease.timer.unref();}
        return { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: { grantId: id, releaseId:binding.releaseId,manifestSha256:binding.manifestSha256, ttlMs: input.ttlMs } };
      } catch (error) { return releaseFailure(input.requestId, codeOf(error)); }
      finally{creating--;}
    },
    async read(input: ReadRequest, signal: AbortSignal): Promise<ReleaseResponse> {
      if(cleanupFailed)return releaseFailure(input.requestId,'PATH_RECOVERY');
      const lease = leases.get(input.grantId);
      if (!lease) return releaseFailure(input.requestId, missing(input.grantId,input.workspaceId));
      if (lease.workspaceId !== input.workspaceId)
        return releaseFailure(input.requestId, 'PATH_DENIED');
      if (now() >= lease.expires) {
        try{await retire(input.grantId,lease);}catch{return releaseFailure(input.requestId,'PATH_RECOVERY');}
        return releaseFailure(input.requestId, 'PATH_EXPIRED');
      }
      const physicalSignal = AbortSignal.any([signal, lease.controller.signal]);
      if (input.path === 'AGENTS.md' || input.path === 'current.json') {
        if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        try {
          const operation = deps.readBoundary({ workspaceId: lease.workspaceId,
            ...fields(lease),
            path: input.path }, physicalSignal);
          lease.pending.add(operation);
          let bytes: Buffer;
          try { bytes = await operation; }
          finally { lease.pending.delete(operation); }
          if (leases.get(input.grantId) !== lease)
            return releaseFailure(input.requestId, missing(input.grantId,input.workspaceId));
          if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
          if (now() >= lease.expires) {
            try{await retire(input.grantId,lease);}catch{return releaseFailure(input.requestId,'PATH_RECOVERY');}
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
        } catch (error) { const code=codeOf(error);return releaseFailure(input.requestId,
          leases.get(input.grantId)!==lease&&!['PATH_RECOVERY','ISOLATION_REQUIRED'].includes(code)?missing(input.grantId,input.workspaceId):code); }
      }
      const material = MATERIAL.exec(input.path);
      if (!material) return releaseFailure(input.requestId,
        'SENSITIVE_ACCESS_NOT_A_MATERIAL');
      if (material[1].toLowerCase() !== lease.releaseId.toLowerCase())
        return releaseFailure(input.requestId, 'PATH_CHANGED');
      if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
      try {
        const operation = deps.read({ workspaceId: lease.workspaceId,
          ...fields(lease),
          path: input.path }, physicalSignal);
        lease.pending.add(operation);
        let raw: unknown;
        try { raw = await operation; }
        finally { lease.pending.delete(operation); }
        if (leases.get(input.grantId) !== lease)
          return releaseFailure(input.requestId, missing(input.grantId,input.workspaceId));
        if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        if (now() >= lease.expires) {
          try{await retire(input.grantId,lease);}catch{return releaseFailure(input.requestId,'PATH_RECOVERY');}
          return releaseFailure(input.requestId, 'PATH_EXPIRED');
        }
        const result = agentAccessMaterialSchema.safeParse(raw);
        if (!result.success || result.data.path !== `documents/${material[2]}.md`)
          return releaseFailure(input.requestId, 'INVALID_RESPONSE');
        return { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: result.data };
      } catch (error) { const code=codeOf(error);return releaseFailure(input.requestId,
        leases.get(input.grantId)!==lease&&!['PATH_RECOVERY','ISOLATION_REQUIRED'].includes(code)?missing(input.grantId,input.workspaceId):code); }
    },
    async revoke(input: RevokeRequest): Promise<ReleaseResponse> {
      const lease = leases.get(input.grantId);
      if (!lease) return releaseFailure(input.requestId, 'PATH_REVOKED');
      if (lease.workspaceId !== input.workspaceId)
        return releaseFailure(input.requestId, 'PATH_DENIED');
      try{await retire(input.grantId,lease);}catch{return releaseFailure(input.requestId,'PATH_RECOVERY');}
      return { protocolVersion: 1, requestId: input.requestId, ok: true,
        result: { revoked: true } };
    },
  };
}
