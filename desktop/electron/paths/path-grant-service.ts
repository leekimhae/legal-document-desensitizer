import { randomUUID, createHash } from 'node:crypto';
import { join } from 'node:path';
import { lstat, unlink } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { SENSITIVE_REGION_MAX_DOCUMENTS, SENSITIVE_REGION_MAX_PAGES,
  SENSITIVE_REGION_MAX_OUTPUT_BYTES } from '../../shared/region-contract.ts';
import { agentPointerSchema, classifyAgentPath, isAgentReadPathAllowed } from '../../shared/agent-policy.ts';
import { renderAgentInstructions } from '../../shared/agent-instructions.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { atomicWrite } from '../workspace/atomic-file.ts';
import { importedInputs } from '../import/import-store.ts';
import { assertDisjoint } from '../workspace/layout.ts';
import { NativePathBroker, PathError, type PathCheck } from './native-broker.ts';
import { publicationLogPaths, publisherPaths, type PublisherPaths } from './publisher-paths.ts';

const bindingSchema = z.strictObject({ owner: uuidSchema, workspaceId: uuidSchema, jobId: uuidSchema.optional() });
export type GrantBinding = z.infer<typeof bindingSchema>;
export interface GrantSummary { id: string; role: 'module' | 'agent' | 'publisher' | 'inspector'; inputIds: string[]; ttlMs: number }
interface Resource { path: string; identity: string; anchor: string; anchorIdentity: string; sha256?: string }
/** The levels an ACL target can be granted at.  `anchor` is the directory itself
 *  and nothing under it: `read` on a directory adds inheritable rules and so
 *  reaches the whole subtree, which is the reach a module job must not have. */
type GrantAccess = 'read' | 'output' | 'anchor' | 'publish-parent' | 'publish-list' | 'publish-file';
interface Grant { id: string; binding: GrantBinding; role: GrantSummary['role']; expires: number; caseRoot: string;
  inputs: Map<string, Resource>; output?: Resource; publication?: Resource; revoked: boolean; pending: Set<Promise<unknown>>;
  publisher?: { names: PublisherPaths; parent: Resource; root: Resource; existing: Resource[];
    safeAnchors: Resource[]; safePages: Resource[]; releaseId: string };
  inspector?: { rootKey: string; parent: Resource; root: Resource; existing: Resource[] };
  /** The case root, granted `anchor` so a job can open it and pass through it to
   *  reach what it was separately granted. Module roles only: the agent role
   *  reaches a publication root and never the case. */
  caseAnchor?: Resource;
  /** Files a job must read that are not imported materials - today only the
   *  passphrase record, and only for a seal. Kept out of `inputs` because those
   *  are keyed by materialId and are what `read()` serves to the app layer. */
  extraReads: Resource[];
  timer?: NodeJS.Timeout; aclReserved?: boolean; cleanupFailed?: boolean; cleanup?: Promise<void>; acl?: { sid: string; journal: string; targets: Array<{ resource: Resource; access: GrantAccess }> }; }
function deny(code: ConstructorParameters<typeof PathError>[0] = 'PATH_DENIED'): never { throw new PathError(code); }
function parseBinding(raw: GrantBinding): GrantBinding { const value = bindingSchema.safeParse(raw); if (!value.success) deny('PATH_INVALID'); return value.data; }
function child(root: string, relative: string): string {
  if (typeof relative !== 'string' || !relative || relative.length > 512 || relative.includes('\\') || relative.split('/').some((part) => !part || part === '.' || part === '..' || /[:<>"|?*]|[. ]$/.test(part))) deny('PATH_INVALID');
  return join(root, ...relative.split('/'));
}
const check = (resource: Resource): PathCheck => ({ anchor: resource.anchor, anchorIdentity: resource.anchorIdentity });
async function exists(path: string): Promise<boolean> { try { await lstat(path); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; } }

// Never exposed through preload. Main creates binding identities from its own job/window context.
export class PathGrantService {
  private readonly store: WorkspaceStore; private readonly broker: NativePathBroker; private readonly now: () => number;
  private grants = new Map<string, Grant>(); private sids = new Set<string>(); private creating = 0; private closed = false;
  constructor(store: WorkspaceStore, options: { now?: () => number; broker?: NativePathBroker } = {}) {
    this.store = store; this.broker = options.broker ?? new NativePathBroker(); this.now = options.now ?? (() => performance.now());
  }
  private async context(id: string): Promise<{ caseRoot: string; publishRoot: string; caseIdentity: string; publishIdentity: string }> {
    const roots = await this.store.importContext(id); assertDisjoint(this.store.internalRoot, roots.publishRoot);
    const internal = await this.broker.inspect(roots.caseRoot); const publication = await this.broker.inspect(roots.publishRoot);
    if (!internal.directory || !publication.directory) deny('PATH_INVALID');
    const journal = join(roots.caseRoot, '04_审计与恢复/.path-lease.json');
    if (await exists(journal) && ![...this.grants.values()].some((grant) => grant.acl?.journal === journal && !grant.revoked && !grant.cleanupFailed)) deny('PATH_RECOVERY');
    return { ...roots, caseIdentity: internal.identity, publishIdentity: publication.identity };
  }
  private async issue(binding: GrantBinding, ttlMs: number, role: GrantSummary['role'], materialIds: string[], extraReadPaths: string[] = [], releaseId?: string,
    safePageDigests: readonly string[] = []): Promise<GrantSummary> {
    binding = parseBinding(binding);
    if (this.closed || this.grants.size + this.creating >= 4096 || [...this.grants.values()].filter((g) => !g.revoked).length + this.creating >= 64) deny('PATH_LIMIT');
    if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 900000) deny('PATH_LIMIT');
    if ((role !== 'agent') !== !!binding.jobId) deny('PATH_INVALID');
    if (role === 'module' && (!materialIds.length || materialIds.length > 64 || new Set(materialIds).size !== materialIds.length || materialIds.some((id) => !uuidSchema.safeParse(id).success))) deny('PATH_INVALID');
    if (role === 'publisher' && (materialIds.length || !uuidSchema.safeParse(releaseId).success)) deny('PATH_INVALID');
    if ((role !== 'publisher' && safePageDigests.length) || safePageDigests.length > SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES
      || new Set(safePageDigests).size !== safePageDigests.length
      || safePageDigests.some((digest) => !/^[a-f0-9]{64}$/.test(digest))) deny('PATH_INVALID');
    if (role !== 'module' && extraReadPaths.length) deny('PATH_INVALID');
    this.creating++;
    try {
      const context = await this.context(binding.workspaceId); const inputs = new Map<string,Resource>();
      const grant: Grant = { id: randomUUID(), binding, role, expires: this.now() + ttlMs, caseRoot: context.caseRoot, inputs, extraReads: [], revoked: false, pending: new Set() };
      if (role === 'module') {
        const records = await importedInputs(this.store, binding.workspaceId);
        for (const id of materialIds) {
          const record = records.find((record) => record.materialId === id); if (!record) deny();
          const info = await this.broker.inspect(record.path, { anchor: context.caseRoot, anchorIdentity: context.caseIdentity });
          if (info.directory || !info.readonly || info.bytes !== record.bytes || await this.broker.hash(record.path, { identity: info.identity, anchor: context.caseRoot, anchorIdentity: context.caseIdentity, maxBytes: record.bytes }) !== record.sha256) deny('PATH_CHANGED');
          inputs.set(id, { path: record.path, identity: info.identity, anchor: context.caseRoot, anchorIdentity: context.caseIdentity, sha256: record.sha256 });
        }
        const path = join(context.caseRoot,'02_解析中间产物',binding.jobId!);
        const info = await this.broker.mkdir(path, { anchor: context.caseRoot, anchorIdentity: context.caseIdentity });
        grant.output = { path, identity: info.identity, anchor: path, anchorIdentity: info.identity };
        // The job opens the case root and passes through it to reach what it was
        // granted by name. It gets `anchor`, not `read`: `read` on the root would
        // add inheritable rules and hand the job the entire tree.
        grant.caseAnchor = { path: context.caseRoot, identity: context.caseIdentity, anchor: context.caseRoot, anchorIdentity: context.caseIdentity };
        for (const extra of extraReadPaths) {
          const extraInfo = await this.broker.inspect(extra, { anchor: context.caseRoot, anchorIdentity: context.caseIdentity });
          if (extraInfo.directory) deny('PATH_INVALID');
          grant.extraReads.push({ path: extra, identity: extraInfo.identity, anchor: context.caseRoot, anchorIdentity: context.caseIdentity });
        }
      } else if (role === 'publisher') {
        const names = await publisherPaths(context.publishRoot, binding.jobId!, releaseId!);
        assertDisjoint(context.caseRoot, names.parent);
        if (join(names.parent, '02_Agent脱敏材料') !== context.publishRoot) deny('PATH_INVALID');
        const parentInfo = await this.broker.inspect(names.parent);
        if (!parentInfo.directory) deny('PATH_INVALID');
        for (const path of [names.staging, names.version, names.journalNext, names.ledgerNext])
          if (await exists(path)) deny('PATH_COLLISION');
        const parent: Resource = { path: names.parent, identity: parentInfo.identity,
          anchor: names.parent, anchorIdentity: parentInfo.identity };
        const root: Resource = { path: context.publishRoot, identity: context.publishIdentity,
          anchor: context.publishRoot, anchorIdentity: context.publishIdentity };
        const existing: Resource[] = [];
        for (const path of [names.journal, names.ledger]) {
          if (!await exists(path)) continue;
          const info = await this.broker.inspect(path, { anchor: parent.path, anchorIdentity: parent.identity });
          if (info.directory) deny('PATH_INVALID');
          existing.push({ path, identity: info.identity, anchor: parent.path,
            anchorIdentity: parent.identity });
        }
        const safeAnchors: Resource[] = [], safePages: Resource[] = [];
        if (safePageDigests.length) {
          let anchor = context.caseRoot, anchorIdentity = context.caseIdentity;
          safeAnchors.push({ path: anchor, identity: anchorIdentity, anchor, anchorIdentity });
          for (const part of ['05_发布暂存', 'regions', 'pages']) {
            const path = join(anchor, part);
            const info = await this.broker.inspect(path, { anchor, anchorIdentity });
            if (!info.directory) deny('PATH_INVALID');
            safeAnchors.push({ path, identity: info.identity, anchor: path, anchorIdentity: info.identity });
            anchor = path; anchorIdentity = info.identity;
          }
          for (const digest of safePageDigests) {
            const path = join(anchor, `${digest}.png`);
            const info = await this.broker.inspect(path, { anchor, anchorIdentity });
            if (info.directory || info.bytes < 1 || info.bytes > SENSITIVE_REGION_MAX_OUTPUT_BYTES
              || await this.broker.hash(path, { anchor, anchorIdentity, identity: info.identity,
                maxBytes: SENSITIVE_REGION_MAX_OUTPUT_BYTES }) !== digest) deny('PATH_CHANGED');
            safePages.push({ path, identity: info.identity, anchor, anchorIdentity, sha256: digest });
          }
        }
        grant.publisher = { names, parent, root, existing, safeAnchors, safePages, releaseId: releaseId! };
      } else if (role === 'inspector') {
        const names = await publicationLogPaths(context.publishRoot);
        assertDisjoint(context.caseRoot, names.parent);
        if (join(names.parent, '02_Agent脱敏材料') !== context.publishRoot) deny('PATH_INVALID');
        const parentInfo = await this.broker.inspect(names.parent);
        if (!parentInfo.directory) deny('PATH_INVALID');
        const parent: Resource = { path: names.parent, identity: parentInfo.identity,
          anchor: names.parent, anchorIdentity: parentInfo.identity };
        const root: Resource = { path: context.publishRoot, identity: context.publishIdentity,
          anchor: context.publishRoot, anchorIdentity: context.publishIdentity };
        const existing: Resource[] = [];
        for (const path of [names.journal, names.ledger]) {
          if (!await exists(path)) continue;
          const info = await this.broker.inspect(path, { anchor: parent.path, anchorIdentity: parent.identity });
          if (info.directory) deny('PATH_INVALID');
          existing.push({ path, identity: info.identity, anchor: parent.path,
            anchorIdentity: parent.identity });
        }
        grant.inspector = { rootKey: names.rootKey, parent, root, existing };
      } else grant.publication = { path: context.publishRoot, identity: context.publishIdentity, anchor: context.publishRoot, anchorIdentity: context.publishIdentity };
      if (this.closed) deny('PATH_REVOKED'); grant.expires = this.now() + ttlMs; this.grants.set(grant.id,grant);
      grant.timer = setTimeout(() => { void this.revoke(grant.id,grant.binding).catch(() => { grant.cleanupFailed = true; }); }, ttlMs);
      grant.timer.unref();
      return { id: grant.id, role, inputIds: [...inputs.keys()], ttlMs };
    } finally { this.creating--; }
  }
  grantModule(binding: GrantBinding, materialIds: string[], ttlMs = 300000, extraReadPaths: string[] = []): Promise<GrantSummary> { return this.issue(binding,ttlMs,'module',materialIds,extraReadPaths); }
  renewModule(id: string, binding: GrantBinding, ttlMs: number): GrantSummary {
    if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 900000) deny('PATH_LIMIT');
    const grant = this.find(id,binding); if (grant.role !== 'module') deny();
    grant.expires = this.now() + ttlMs;
    if (grant.timer) clearTimeout(grant.timer);
    grant.timer = setTimeout(() => { void this.revoke(grant.id,grant.binding).catch(() => { grant.cleanupFailed = true; }); },ttlMs);
    grant.timer.unref();
    return { id: grant.id, role: grant.role, inputIds: [...grant.inputs.keys()], ttlMs };
  }
  // Calling this is a trusted Main decision about a lawyer-selected publication root; it is not a renderer API.
  grantAgent(binding: GrantBinding, ttlMs = 300000): Promise<GrantSummary> { return this.issue(binding,ttlMs,'agent',[]); }
  /** Trusted Main issues this only after case-lock readiness and plan checks. */
  grantPublisher(binding: GrantBinding, releaseId: string, ttlMs = 300000,
    safePageDigests: readonly string[] = []): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'publisher', [], [], releaseId, safePageDigests);
  }
  /** Trusted Main issues this for a read-only release status worker. */
  grantInspector(binding: GrantBinding, ttlMs = 300000): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'inspector', []);
  }
  publisherContext(id: string, binding: GrantBinding): PublisherPaths {
    const grant = this.find(id, binding);
    if (!grant.publisher) deny();
    return { ...grant.publisher.names };
  }
  private find(id: string, binding: GrantBinding, allowRevoked = false): Grant {
    binding = parseBinding(binding); const grant = this.grants.get(id);
    if (!grant || grant.binding.owner !== binding.owner || grant.binding.workspaceId !== binding.workspaceId || grant.binding.jobId !== binding.jobId) deny();
    if (!allowRevoked) { if (this.now() >= grant.expires) deny('PATH_EXPIRED'); if (grant.revoked || this.closed) deny('PATH_REVOKED'); }
    return grant;
  }
  private async operation<T>(grant: Grant, run: () => Promise<T>): Promise<T> {
    if (grant.pending.size >= 16) deny('PATH_LIMIT');
    const pending = run(); grant.pending.add(pending);
    try { const value = await pending; this.find(grant.id,grant.binding); return value; } finally { grant.pending.delete(pending); }
  }
  async read(id: string, binding: GrantBinding, kind: 'input' | 'output' | 'publication', name: string): Promise<Buffer> {
    const grant = this.find(id,binding);
    const resource = kind === 'input' ? grant.inputs.get(name) : kind === 'output' ? grant.output : kind === 'publication' ? grant.publication : undefined;
    if (!resource) deny();
    return this.operation(grant, async () => {
      const path = kind === 'input' ? resource.path : child(resource.path,name);
      let pointerBytes: Buffer | undefined;
      if (kind === 'publication') {
        if (!classifyAgentPath(name)) deny();
        if (name.startsWith('versions/')) {
          let pointer;
          try {
            pointerBytes = await this.broker.read(child(resource.path,'current.json'),check(resource));
            pointer = agentPointerSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(pointerBytes)));
          }
          catch { deny(); }
          if (!isAgentReadPathAllowed(name,pointer.releaseId)) deny();
        }
      }
      let data = await this.broker.read(path, { ...check(resource), ...(kind === 'input' ? { identity: resource.identity } : {}) });
      if (pointerBytes && !pointerBytes.equals(await this.broker.read(child(resource.path,'current.json'),check(resource)))) deny('PATH_CHANGED');
      if (kind === 'publication' && name === 'AGENTS.md') {
        if (data.toString('utf8').replace(/\r\n/g,'\n') !== renderAgentInstructions()) deny();
        data = Buffer.from(renderAgentInstructions());
      }
      if (kind === 'publication' && name === 'current.json') {
        // Rebuild only the three verified public fields. Returning the original
        // JSON would expose values hidden behind duplicate keys discarded by parse.
        try { data = Buffer.from(JSON.stringify(agentPointerSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data))))+'\n'); }
        catch { deny(); }
      }
      if (resource.sha256 && createHash('sha256').update(data).digest('hex') !== resource.sha256) deny('PATH_CHANGED'); return data;
    });
  }
  async write(id: string, binding: GrantBinding, name: string, data: Buffer): Promise<void> {
    const grant = this.find(id,binding); if (!grant.output || grant.role !== 'module') deny();
    const resource = grant.output;
    return this.operation(grant, () => this.broker.writeNew(child(resource.path,name),data,check(resource)));
  }
  async applyAcl(id: string, binding: GrantBinding, sid: string): Promise<void> {
    const grant = this.find(id,binding);
    return this.operation(grant, async () => {
    if (!/^S-1-15-2(?:-\d+){7}$/.test(sid) || this.sids.has(sid) || grant.aclReserved) deny();
    // Reserve synchronously before any filesystem await. Failed or revoked leases
    // never recycle a process SID; Main must create a fresh AppContainer identity.
    this.sids.add(sid); grant.aclReserved = true;
    // Order matters only through `removeAcl`, which walks this list in reverse:
    // the case root is granted first so that it is the last reach taken away.
    const targets: NonNullable<Grant['acl']>['targets'] = [];
    if (grant.caseAnchor) targets.push({ resource: grant.caseAnchor, access: 'anchor' });
    for (const resource of grant.inputs.values()) targets.push({ resource, access: 'read' });
    for (const resource of grant.extraReads) targets.push({ resource, access: 'read' });
    if (grant.output) targets.push({ resource: grant.output, access: 'output' });
    if (grant.publication) targets.push({ resource: grant.publication, access: 'read' });
    if (grant.publisher) {
      for (const resource of grant.publisher.safeAnchors) targets.push({ resource, access: 'anchor' });
      for (const resource of grant.publisher.safePages) targets.push({ resource, access: 'read' });
      targets.push({ resource: grant.publisher.parent, access: 'publish-parent' });
      for (const resource of grant.publisher.existing) targets.push({ resource, access: 'publish-file' });
      targets.push({ resource: grant.publisher.root, access: 'output' });
    }
    if (grant.inspector) {
      targets.push({ resource: grant.inspector.parent, access: 'publish-list' });
      for (const resource of grant.inspector.existing) targets.push({ resource, access: 'read' });
      targets.push({ resource: grant.inspector.root, access: 'read' });
    }
    const journal = join(grant.caseRoot,'04_审计与恢复/.path-lease.json');
    await this.broker.lock(grant.caseRoot,'acl');
    try {
    if (await exists(journal)) deny('PATH_BUSY');
    for(const target of targets)await this.broker.checkAclAbsent(target.resource.path,sid,{...check(target.resource),identity:target.resource.identity});
    const payload = grant.publisher
      ? { schemaVersion:3, role:'publisher', grantId:id, binding:grant.binding,
          sid, releaseId:grant.publisher.releaseId, rootKey:grant.publisher.names.rootKey,
          targets: targets.filter((target) => !grant.publisher!.safePages.includes(target.resource)),
          ...(grant.publisher.safePages.length ? { safePages: grant.publisher.safePages.map((resource) =>
            ({ sha256: resource.sha256, identity: resource.identity })) } : {}) }
      : grant.inspector
        ? { schemaVersion:4, role:'inspector', grantId:id, binding:grant.binding,
            sid, rootKey:grant.inspector.rootKey, targets }
        : { schemaVersion:2, grantId:id, binding:grant.binding, sid, targets };
    const bytes = JSON.stringify(payload); const sha256 = createHash('sha256').update(bytes).digest('hex');
    await atomicWrite(journal,JSON.stringify({ payload, sha256 }) + '\n','create');
    grant.acl = { sid,journal,targets };
    } catch(error) {await this.broker.lock(grant.caseRoot,'acl',true);throw error;}
    await this.store.checkpoint('acl:journal');
    try { for (const target of targets) { this.find(id,binding); await this.broker.acl(target.resource.path,sid,target.access,false,{ ...check(target.resource),identity:target.resource.identity }); } }
    catch { grant.revoked = true; try { await this.removeAcl(grant); } catch { deny('PATH_RECOVERY'); } deny('PATH_IO'); }
    await this.store.checkpoint('acl:applied');
    });
  }
  private async removeAcl(grant: Grant): Promise<void> {
    if (!grant.acl) return;
    let failed = false;
    if (grant.publisher) {
      const { names, parent, root } = grant.publisher;
      const pageDirectory = grant.publisher.safeAnchors.at(-1);
      if (pageDirectory) for (const page of grant.publisher.safePages) {
        try {
          if (!await exists(page.path)) continue;
          const info = await this.broker.inspect(page.path, check(pageDirectory));
          if (info.directory) deny('PATH_RECOVERY');
          await this.broker.recoverAcl(page.path, grant.acl.sid,
            { ...check(pageDirectory), identity: info.identity });
        } catch { failed = true; }
      }
      for (const path of [names.version, names.staging, names.ledgerNext,
                          names.journalNext, names.ledger, names.journal]) {
        try {
          if (!await exists(path)) continue;
          const anchor = path === names.version ? root : parent;
          const info = await this.broker.inspect(path, check(anchor));
          await this.broker.recoverAcl(path, grant.acl.sid,
            { identity: info.identity, anchor: anchor.path, anchorIdentity: anchor.identity });
        } catch { failed = true; }
      }
    }
    if (grant.inspector) for (const resource of grant.inspector.existing) {
      try {
        if (!await exists(resource.path)) continue;
        const info = await this.broker.inspect(resource.path, check(grant.inspector.parent));
        if (info.directory) deny('PATH_RECOVERY');
        await this.broker.recoverAcl(resource.path, grant.acl.sid,
          { ...check(grant.inspector.parent), identity: info.identity });
      } catch { failed = true; }
    }
    for (const target of [...grant.acl.targets].reverse()) {
      if (target.access === 'publish-file') continue; // atomic replace changed its identity; recovered above
      if (grant.publisher?.safePages.includes(target.resource)) continue; // removed by current identity above
      if (grant.inspector?.existing.includes(target.resource)) continue; // exact logs can be atomically replaced
      try { await this.broker.acl(target.resource.path,grant.acl.sid,target.access,true,{ ...check(target.resource), identity:target.resource.identity }); }
      catch { failed = true; }
    }
    if (failed) { grant.cleanupFailed = true; deny('PATH_RECOVERY'); }
    // Journal removal occurs only after every ACE has been removed successfully.
    await unlink(grant.acl.journal); grant.acl = undefined;
    await this.broker.lock(grant.caseRoot,'acl',true);
  }
  async revoke(id: string, binding: GrantBinding): Promise<void> {
    const grant = this.find(id,binding,true); grant.revoked = true;
    if (grant.timer) clearTimeout(grant.timer);
    if (!grant.cleanup) grant.cleanup = (async () => { await Promise.allSettled(grant.pending); await this.removeAcl(grant); })().finally(() => { grant.cleanup = undefined; });
    await grant.cleanup;
  }
  async close(): Promise<void> {
    this.closed = true;
    for (const grant of this.grants.values()) grant.revoked = true;
    let failed = false;
    for (const grant of this.grants.values()) {
      try { await this.revoke(grant.id,grant.binding); } catch { failed = true; }
    }
    // Keep broker ownership records alive when cleanup needs a retry. The caller
    // receives a recovery failure, never a successful close with residual rights.
    if (failed) deny('PATH_RECOVERY');
    await this.broker.close();
  }
}
