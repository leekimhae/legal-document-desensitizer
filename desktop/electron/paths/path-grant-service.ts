import { randomUUID, createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { lstat, opendir, unlink } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { SENSITIVE_REGION_MAX_OUTPUT_BYTES } from '../../shared/region-contract.ts';
import { agentPointerSchema, classifyAgentPath, isAgentReadPathAllowed } from '../../shared/agent-policy.ts';
import { generatedAgentInstructionText } from '../../shared/agent-instructions.ts';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_MAX_SAFE_PAGES, releaseManifestSchema } from '../../shared/atomic-release-contract.ts';
import { PUBLISH_MAX_MANIFEST_BYTES } from '../../shared/publication-limits.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { atomicWrite } from '../workspace/atomic-file.ts';
import { importedInputs } from '../import/import-store.ts';
import { assertDisjoint } from '../workspace/layout.ts';
import { isCanonicalPublishRoot } from '../workspace/publish-root.ts';
import { NativePathBroker, PathError, type PathCheck } from './native-broker.ts';
import { SANDBOX_IDENTITY_PATTERN } from '../platform.ts';
import { publicationLogPaths, publisherPaths, type PublisherPaths } from './publisher-paths.ts';
import { serializePathLease } from './path-recovery.ts';
import {isParsingSession,parsingLeaseJournal,withParsingAcl,noteParsingGrant} from '../workspace/parsing-session.ts';
import {privateCandidateOwnershipSchema,type PrivateCandidateOwnership} from '../release/private-publication-candidate.ts';
import { recoveryArtifactNames, reclaimContainedRecoveryAcl, type ContainedRecoveryLease }
  from './contained-recovery-lease.ts';

const bindingSchema = z.strictObject({ owner: uuidSchema, workspaceId: uuidSchema, jobId: uuidSchema.optional() });
export type GrantBinding = z.infer<typeof bindingSchema>;
const publisherSafeTextFileSchema = z.strictObject({
  name: z.string().min(1).max(80), bytes: z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  identity: z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/),
});
const publisherSafeTextRefsSchema = z.strictObject({
  packagePath: z.string().min(1).max(1024),
  packageIdentity: z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/),
  releaseId: uuidSchema,
  contextDigest: z.string().regex(/^[a-f0-9]{64}$/),
  reportDigest: z.string().regex(/^[a-f0-9]{64}$/),
  files: z.array(publisherSafeTextFileSchema).min(2).max(65),
});
export type PublisherSafeTextRefs = z.infer<typeof publisherSafeTextRefsSchema>;
export interface GrantSummary { id: string; role: 'module' | 'agent' | 'publisher' | 'planner' | 'preparer' | 'inspector' | 'recovery'; inputIds: string[]; ttlMs: number }
export interface AgentMaterialReference { filePath: string; fileIdentity: string;
  relativePath: string; sourceSha256: string; sourceBytes: number; releaseId: string }
interface Resource { path: string; identity: string; anchor: string; anchorIdentity: string; sha256?: string }
/** The levels an ACL target can be granted at.  `anchor` is the directory itself
 *  and nothing under it: `read` on a directory adds inheritable rules and so
 *  reaches the whole subtree, which is the reach a module job must not have. */
type GrantAccess = 'read' | 'output' | 'anchor' | 'publish-parent' | 'publish-list' | 'publish-file' | 'publish-staging-remove';
interface SafeTextGrant { caseJobId: string; anchors: Resource[]; package: Resource; documents: Resource;
  refs: PublisherSafeTextRefs }
interface Grant { id: string; binding: GrantBinding; role: GrantSummary['role']; expires: number; caseRoot: string;
  inputs: Map<string, Resource>; output?: Resource; publication?: Resource; revoked: boolean; pending: Set<Promise<unknown>>;
  agent?: { releaseId: string; manifestSha256: string; versions: Resource; version: Resource;
    entries: Map<string, { byteSize: number; digest: string }>;
    directories: Resource[]; files: Resource[] };
  publisher?: { names: PublisherPaths; parent: Resource; root: Resource; existing: Resource[];
    recoveryStaging: Resource[]; recoveryVersions: Resource[]; recovery: boolean; versionRead?: Resource;
    safeAnchors: Resource[]; safePages: Resource[]; safeTextFiles: Resource[];
    safeText?: SafeTextGrant;
    releaseId: string };
  planner?: { releaseId: string; safeAnchors: Resource[]; safePages: Resource[];
    safeTextFiles: Resource[]; safeText: SafeTextGrant; candidate?:Resource; candidateAnchors?:Resource[]; candidateOwnership?:PrivateCandidateOwnership };
  inspector?: { rootKey: string; parent: Resource; root: Resource;
    existing: Resource[]; versions: Resource[] };
  /** The case root, granted `anchor` so a job can open it and pass through it to
   *  reach what it was separately granted. Module roles only: the agent role
   *  reaches a publication root and never the case. */
  caseAnchor?: Resource;
  /** Files a job must read that are not imported materials - today only the
   *  passphrase record, and only for a seal. Kept out of `inputs` because those
   *  are keyed by materialId and are what `read()` serves to the app layer. */
  extraReads: Resource[];
  recovery?: { directory: Resource; stage: Resource; audit: Resource; target?: Resource };
  timer?: NodeJS.Timeout; aclReserved?: boolean; cleanupFailed?: boolean; cleanup?: Promise<void>; acl?: { sid: string; journal: string; targets: Array<{ resource: Resource; access: GrantAccess }> }; }
function deny(code: ConstructorParameters<typeof PathError>[0] = 'PATH_DENIED'): never { throw new PathError(code); }
function parseBinding(raw: GrantBinding): GrantBinding { const value = bindingSchema.safeParse(raw); if (!value.success) deny('PATH_INVALID'); return value.data; }
function publishedPointer(bytes: Buffer, code: ConstructorParameters<typeof PathError>[0]) {
  try {
    const pointer = agentPointerSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
    if (pointer.releaseId !== null) return pointer;
  } catch { /* malformed and unpublished pointers are both unusable here */ }
  deny(code);
}
function child(root: string, relative: string): string {
  if (typeof relative !== 'string' || !relative || relative.length > 512 || relative.includes('\\') || relative.split('/').some((part) => !part || part === '.' || part === '..' || /[:<>"|?*]|[. ]$/.test(part))) deny('PATH_INVALID');
  return join(root, ...relative.split('/'));
}
const check = (resource: Resource): PathCheck => ({ anchor: resource.anchor, anchorIdentity: resource.anchorIdentity });
async function exists(path: string): Promise<boolean> { try { await lstat(path); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; } }
const MAX_SAFE_PAGE_ACL_SCAN = 4096;
async function scanSafePageAcl(broker: NativePathBroker, directory: Resource): Promise<Resource[]> {
  const info = await broker.inspect(directory.path, { ...check(directory), identity: directory.identity });
  if (!info.directory) deny('PATH_RECOVERY');
  const files: Resource[] = [];
  const entries = await opendir(directory.path);
  for await (const entry of entries) {
    if (files.length >= MAX_SAFE_PAGE_ACL_SCAN || !entry.isFile()) deny('PATH_RECOVERY');
    const path = join(directory.path, entry.name);
    const current = await broker.inspect(path, { anchor: directory.path, anchorIdentity: directory.identity });
    if (current.directory) deny('PATH_RECOVERY');
    files.push({ path, identity: current.identity, anchor: directory.path,
      anchorIdentity: directory.identity });
  }
  return files.sort((left, right) => left.path.localeCompare(right.path));
}
const MAX_AGENT_ACL_SCAN = PUBLISH_MAX_ENTRIES + 8;
async function scanAgentAcl(broker: NativePathBroker, version: Resource): Promise<{ directories: Resource[]; files: Resource[] }> {
  const directories: Resource[] = [], files: Resource[] = [];
  async function collect(parent: Resource, depth: number): Promise<void> {
    if (depth > 1) deny('PATH_RECOVERY');
    const entries = await opendir(parent.path);
    for await (const entry of entries) {
      if (directories.length + files.length >= MAX_AGENT_ACL_SCAN) deny('PATH_RECOVERY');
      const path = join(parent.path, entry.name);
      const info = await broker.inspect(path, check(parent));
      const resource = { path, identity: info.identity, anchor: parent.path,
        anchorIdentity: parent.identity };
      if (info.directory && entry.isDirectory()) {
        directories.push(resource);
        await collect(resource, depth + 1);
      } else if (!info.directory && entry.isFile()) files.push(resource);
      else deny('PATH_RECOVERY');
    }
  }
  await collect(version, 0);
  return { directories, files };
}
async function scanPublisherRecoveryRoots(broker: NativePathBroker,
  parent: Resource, rootKey: string): Promise<Resource[]> {
  const prefix = `.CaseRedactor.publish-staging-${rootKey}-`;
  const found: Resource[] = [];
  const entries = await opendir(parent.path);
  for await (const entry of entries) {
    if (!entry.name.startsWith(prefix)) continue;
    if (found.length >= PUBLISH_MAX_ENTRIES ||
        !uuidSchema.safeParse(entry.name.slice(prefix.length)).success ||
        !entry.isDirectory()) deny('PATH_RECOVERY');
    const path = join(parent.path, entry.name);
    const info = await broker.inspect(path, check(parent));
    if (!info.directory) deny('PATH_RECOVERY');
    found.push({ path, identity: info.identity, anchor: parent.path,
      anchorIdentity: parent.identity });
  }
  return found.sort((left, right) => left.path.localeCompare(right.path));
}

// Never exposed through preload. Main creates binding identities from its own job/window context.
export class PathGrantService {
  private readonly store: WorkspaceStore; private readonly broker: NativePathBroker; private readonly now: () => number;
  private grants = new Map<string, Grant>(); private sids = new Set<string>(); private creating = 0; private closed = false;
  constructor(store: WorkspaceStore, options: { now?: () => number; broker?: NativePathBroker } = {}) {
    this.store = store; this.broker = options.broker ?? new NativePathBroker(); this.now = options.now ?? (() => performance.now());
  }
  private async context(id: string, role?: GrantSummary['role']): Promise<{ caseRoot: string; publishRoot: string; caseIdentity: string; publishIdentity: string }> {
    const business=role==='module'||role==='recovery'||role==='planner'||role==='preparer'?await this.store.businessContext(id):undefined;
    const roots = business??await this.store.importContext(id);
    if (!isCanonicalPublishRoot(roots.publishRoot)) deny('PATH_INVALID');
    assertDisjoint(this.store.internalRoot, roots.publishRoot);
    const internal = await this.broker.inspect(roots.caseRoot); const publication = await this.broker.inspect(roots.publishRoot);
    if (!internal.directory || !publication.directory) deny('PATH_INVALID');
    if(business?.storage&&(internal.identity!==business.storage.case.rootIdentity||publication.identity!==business.storage.publication.rootIdentity))deny('PATH_CHANGED');
    const journal = join(roots.caseRoot, '04_审计与恢复/.path-lease.json');
    if (await exists(journal) && ![...this.grants.values()].some((grant) => grant.acl?.journal === journal && !grant.revoked && !grant.cleanupFailed)) deny('PATH_RECOVERY');
    if(!isParsingSession(this.store)){
      for await(const entry of await opendir(join(roots.caseRoot,'04_审计与恢复')))
        if(entry.name.startsWith('.path-lease-'))deny('PATH_RECOVERY');
    }
    return { ...roots, caseIdentity: internal.identity, publishIdentity: publication.identity };
  }
  private async issue(binding: GrantBinding, ttlMs: number, role: GrantSummary['role'], materialIds: string[], extraReadPaths: string[] = [], releaseId?: string,
    safePageDigests: readonly string[] = [], safeTextRefs?: PublisherSafeTextRefs,
    allowExistingVersion = false, recovery = false): Promise<GrantSummary> {
    binding = parseBinding(binding);
    if(isParsingSession(this.store)&&role!=='module')deny();
    noteParsingGrant(this.store);
    if (this.closed || this.grants.size + this.creating >= 4096 || [...this.grants.values()].filter((g) => !g.revoked).length + this.creating >= 64) deny('PATH_LIMIT');
    if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 900000) deny('PATH_LIMIT');
    if ((role !== 'agent') !== !!binding.jobId) deny('PATH_INVALID');
    if (role === 'module' && (!materialIds.length || materialIds.length > 64 || new Set(materialIds).size !== materialIds.length || materialIds.some((id) => !uuidSchema.safeParse(id).success))) deny('PATH_INVALID');
    if ((role === 'publisher' || role === 'planner'||role==='preparer') && (materialIds.length || !uuidSchema.safeParse(releaseId).success)) deny('PATH_INVALID');
    if ((role !== 'publisher' && role !== 'planner'&&role!=='preparer' && safePageDigests.length) || safePageDigests.length > PUBLISH_MAX_SAFE_PAGES
      || new Set(safePageDigests).size !== safePageDigests.length
      || safePageDigests.some((digest) => !/^[a-f0-9]{64}$/.test(digest))) deny('PATH_INVALID');
    if (safeTextRefs && role !== 'publisher' && role !== 'planner'&&role!=='preparer') deny('PATH_INVALID');
    if ((role === 'planner'||role==='preparer') && !safeTextRefs) deny('PATH_INVALID');
    if (role !== 'module' && extraReadPaths.length) deny('PATH_INVALID');
    this.creating++;
    try {
      const context = await this.context(binding.workspaceId,role); const inputs = new Map<string,Resource>();
      const grant: Grant = { id: randomUUID(), binding, role, expires: this.now() + ttlMs, caseRoot: context.caseRoot, inputs, extraReads: [], revoked: false, pending: new Set() };
      if (role === 'recovery') {
        if (materialIds.length || !binding.jobId) deny('PATH_INVALID');
        const names = recoveryArtifactNames(context.caseRoot);
        const info = await this.broker.inspect(names.directory, { anchor: context.caseRoot, anchorIdentity: context.caseIdentity });
        if (!info.directory || await exists(names.stage)) deny('PATH_RECOVERY');
        const directory = { path: names.directory, identity: info.identity, anchor: names.directory, anchorIdentity: info.identity };
        const file = async (path: string): Promise<Resource> => {
          const opened = await this.broker.inspect(path, check(directory));
          if (opened.directory) deny('PATH_RECOVERY');
          return { path, identity: opened.identity, anchor: directory.path, anchorIdentity: directory.identity };
        };
        const target = await exists(names.target) ? await file(names.target) : undefined;
        if (!await exists(names.audit)) await this.broker.writeNew(names.audit, Buffer.alloc(0), check(directory));
        const audit = await file(names.audit);
        await this.broker.writeNew(names.stage, Buffer.alloc(0), check(directory));
        grant.recovery = { directory, stage: await file(names.stage), audit, target };
        grant.caseAnchor = { path: context.caseRoot, identity: context.caseIdentity, anchor: context.caseRoot, anchorIdentity: context.caseIdentity };
      } else if (role === 'module') {
        const records = await importedInputs(this.store, binding.workspaceId,new Set(materialIds));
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
      } else if (role === 'publisher' || role === 'planner'||role==='preparer') {
        let publisherOutput: { names: PublisherPaths; parent: Resource; root: Resource;
          existing: Resource[]; recoveryStaging: Resource[]; recoveryVersions: Resource[];
          recovery: boolean; versionRead?: Resource } | undefined;
        if (role === 'publisher') {
          const names = await publisherPaths(context.publishRoot, binding.jobId!, releaseId!);
          assertDisjoint(context.caseRoot, names.parent);
          let pinned: {parentIdentity:string;rootIdentity:string};
          try { pinned = await this.store.publicationBinding(binding.workspaceId); }
          catch { deny('PATH_RECOVERY'); }
          if (pinned.rootIdentity !== context.publishIdentity) deny('PATH_CHANGED');
          const parentInfo = await this.broker.inspect(names.parent, { identity: pinned.parentIdentity });
          if (!parentInfo.directory) deny('PATH_INVALID');
          for (const path of [...(recovery ? [] : [names.staging, names.journalNext, names.ledgerNext]),
            ...(allowExistingVersion ? [] : [names.version])])
            if (await exists(path)) deny('PATH_COLLISION');
          let versionRead: Resource | undefined;
          if (allowExistingVersion) {
            const previous = await this.broker.inspect(names.version,
              { anchor: context.publishRoot, anchorIdentity: context.publishIdentity });
            if (!previous.directory) deny('PATH_INVALID');
            versionRead = { path: names.version, identity: previous.identity,
              anchor: context.publishRoot, anchorIdentity: context.publishIdentity };
          }
          const parent: Resource = { path: names.parent, identity: parentInfo.identity,
            anchor: names.parent, anchorIdentity: parentInfo.identity };
          const root: Resource = { path: context.publishRoot, identity: context.publishIdentity,
            anchor: context.publishRoot, anchorIdentity: context.publishIdentity };
          const existing: Resource[] = [];
          for (const path of [names.journal, names.ledger,
            ...(recovery ? [names.journalNext, names.ledgerNext] : [])]) {
            if (!await exists(path)) continue;
            const info = await this.broker.inspect(path, { anchor: parent.path, anchorIdentity: parent.identity });
            if (info.directory) deny('PATH_INVALID');
            existing.push({ path, identity: info.identity, anchor: parent.path,
              anchorIdentity: parent.identity });
          }
          const recoveryStaging: Resource[] = [], recoveryVersions: Resource[] = [];
          if (recovery) {
            // Recovery lists every formed version before deciding what to keep.
            // Protected versions require their own identity-bound read grant.
            const versionsPath = join(root.path, 'versions');
            if (await exists(versionsPath)) {
              const container = await this.broker.inspect(versionsPath, check(root));
              if (!container.directory) deny('PATH_RECOVERY');
              const entries = await opendir(versionsPath);
              for await (const entry of entries) {
                if (recoveryVersions.length >= PUBLISH_MAX_ENTRIES || !entry.isDirectory() ||
                    !uuidSchema.safeParse(entry.name).success) deny('PATH_RECOVERY');
                const path = join(versionsPath, entry.name);
                const version = await this.broker.inspect(path, check(root));
                if (!version.directory) deny('PATH_RECOVERY');
                recoveryVersions.push({ path, identity: version.identity,
                  anchor: root.path, anchorIdentity: root.identity });
              }
              recoveryVersions.sort((left, right) => left.path.localeCompare(right.path));
            }
            if (versionRead && recoveryVersions.find(resource => resource.path === versionRead.path)
              ?.identity !== versionRead.identity) deny('PATH_CHANGED');
            const prefix = `.CaseRedactor.publish-staging-${names.rootKey}-`;
            const directory = await opendir(names.parent);
            for await (const entry of directory) {
              if (!entry.name.startsWith(prefix)) continue;
              if (recoveryStaging.length >= PUBLISH_MAX_ENTRIES ||
                  !uuidSchema.safeParse(entry.name.slice(prefix.length)).success ||
                  !entry.isDirectory()) deny('PATH_INVALID');
              const path = join(names.parent, entry.name);
              const info = await this.broker.inspect(path,
                { anchor: parent.path, anchorIdentity: parent.identity });
              if (!info.directory) deny('PATH_INVALID');
              recoveryStaging.push({ path, identity: info.identity,
                anchor: parent.path, anchorIdentity: parent.identity });
            }
            recoveryStaging.sort((left, right) => left.path.localeCompare(right.path));
            let scannedEntries = 0;
            for (const stage of recoveryStaging) {
              const scanned = await scanAgentAcl(this.broker, stage);
              scannedEntries += scanned.files.length + scanned.directories.length;
              if (scannedEntries > MAX_AGENT_ACL_SCAN) deny('PATH_LIMIT');
            }
          }
          publisherOutput = { names, parent, root, existing,
            recoveryStaging, recoveryVersions, recovery, ...(versionRead ? { versionRead } : {}) };
        }
        const safeAnchors: Resource[] = [], safePages: Resource[] = [], safeTextFiles: Resource[] = [];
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
        let safeText: SafeTextGrant | undefined;
        if (safeTextRefs) {
          const parsed = publisherSafeTextRefsSchema.safeParse(safeTextRefs);
          if (!parsed.success) deny('PATH_INVALID');
          const refs = parsed.data;
          const sourceRoot = join(context.caseRoot, '02_解析中间产物');
          const parts = relative(sourceRoot, refs.packagePath).split(/[\\/]/);
          if (parts.length !== 2 || !uuidSchema.safeParse(parts[0]).success
            || parts[1] !== 'publish-safe-text') deny('PATH_INVALID');
          const caseJobId = parts[0];
          const expectedPath = join(sourceRoot, caseJobId, 'publish-safe-text');
          const documents = refs.files.slice(0, -1), report = refs.files.at(-1)!;
          if (refs.packagePath !== expectedPath || refs.releaseId !== releaseId
            || report.name !== 'safety-report.json'
            || new Set(refs.files.map(file => file.name)).size !== refs.files.length
            || documents.some(file => !file.name.startsWith('documents/')
              || !file.name.endsWith('.md')
              || !uuidSchema.safeParse(file.name.slice('documents/'.length, -'.md'.length)).success)) deny('PATH_INVALID');
          if (!safeAnchors.length) safeAnchors.push({ path: context.caseRoot,
            identity: context.caseIdentity, anchor: context.caseRoot, anchorIdentity: context.caseIdentity });
          const sourceAnchors: Resource[] = [safeAnchors[0]];
          let anchor = context.caseRoot, anchorIdentity = context.caseIdentity;
          for (const part of ['02_解析中间产物', caseJobId, 'publish-safe-text', 'documents']) {
            const path = join(anchor, part);
            const info = await this.broker.inspect(path, { anchor, anchorIdentity });
            if (!info.directory) deny('PATH_INVALID');
            if (path === expectedPath && info.identity !== refs.packageIdentity) deny('PATH_CHANGED');
            const resource = { path, identity: info.identity, anchor: path, anchorIdentity: info.identity };
            safeAnchors.push(resource);
            sourceAnchors.push(resource);
            anchor = path; anchorIdentity = info.identity;
          }
          const packageResource = safeAnchors.at(-2)!, documentsResource = safeAnchors.at(-1)!;
          for (const file of refs.files) {
            const base = file.name === 'safety-report.json' ? packageResource : documentsResource;
            const path = join(base.path, file.name === 'safety-report.json' ? file.name : file.name.slice('documents/'.length));
            const info = await this.broker.inspect(path, { anchor: base.path, anchorIdentity: base.identity });
            if (info.directory || info.identity !== file.identity || info.bytes !== file.bytes
              || await this.broker.hash(path, { anchor: base.path, anchorIdentity: base.identity,
                identity: file.identity, maxBytes: PUBLISH_MAX_FILE_BYTES }) !== file.sha256) deny('PATH_CHANGED');
            safeTextFiles.push({ path, identity: file.identity, anchor: base.path,
              anchorIdentity: base.identity, sha256: file.sha256 });
          }
          safeText = { caseJobId, anchors: sourceAnchors,
            package: packageResource, documents: documentsResource, refs };
        }
        if (role === 'publisher') grant.publisher = { ...publisherOutput!, safeAnchors, safePages,
          safeTextFiles, ...(safeText ? { safeText } : {}), releaseId: releaseId! };
        else grant.planner = { releaseId: releaseId!, safeAnchors, safePages,
          safeTextFiles, safeText: safeText! };
        if(role==='preparer'){
          const trusted=await this.store.businessContext(binding.workspaceId);
          if(!trusted.storage)deny('PATH_DENIED');
          const candidateAnchors:Resource[]=[];
          let anchor=context.caseRoot,anchorIdentity=context.caseIdentity;
          for(const part of ['05_发布暂存','publication-candidates']){
            const path=join(anchor,part);
            const info=await exists(path)?await this.broker.inspect(path,{anchor,anchorIdentity}):await this.broker.mkdir(path,{anchor,anchorIdentity});
            if(!info.directory)deny('PATH_CHANGED');
            candidateAnchors.push({path,identity:info.identity,anchor:path,anchorIdentity:info.identity});
            anchor=path;anchorIdentity=info.identity;
          }
          const path=join(anchor,binding.jobId!);if(await exists(path))deny('PATH_COLLISION');
          const info=await this.broker.mkdir(path,{anchor,anchorIdentity});
          grant.planner!.candidate={path,identity:info.identity,anchor:path,anchorIdentity:info.identity};
          grant.planner!.candidateAnchors=candidateAnchors.filter(item=>!safeAnchors.some(safe=>safe.path===item.path));
        }
      } else if (role === 'inspector') {
        const names = await publicationLogPaths(context.publishRoot);
        assertDisjoint(context.caseRoot, names.parent);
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
        // A published version was renamed from a staging directory created
        // with a protected DACL. Read inheritance from the publication root
        // cannot reach through it; name each existing version as a read target.
        const versions: Resource[] = [];
        const versionsPath = join(root.path, 'versions');
        if (await exists(versionsPath)) {
          const info = await this.broker.inspect(versionsPath, check(root));
          if (!info.directory) deny('PATH_INVALID');
          const container: Resource = { path: versionsPath, identity: info.identity,
            anchor: root.path, anchorIdentity: root.identity };
          const entries = await opendir(versionsPath);
          for await (const entry of entries) {
            if (versions.length >= PUBLISH_MAX_ENTRIES || !entry.isDirectory() ||
                !uuidSchema.safeParse(entry.name).success) deny('PATH_RECOVERY');
            const path = join(versionsPath, entry.name);
            const version = await this.broker.inspect(path, check(container));
            if (!version.directory) deny('PATH_RECOVERY');
            versions.push({ path, identity: version.identity,
              anchor: container.path, anchorIdentity: container.identity });
          }
          versions.sort((left, right) => left.path.localeCompare(right.path));
        }
        grant.inspector = { rootKey: names.rootKey, parent, root, existing, versions };
      } else {
        const publication: Resource = { path: context.publishRoot, identity: context.publishIdentity,
          anchor: context.publishRoot, anchorIdentity: context.publishIdentity };
        const pointerPath = join(publication.path, 'current.json');
        let before: Buffer;
        try { before = await this.broker.read(pointerPath, check(publication)); }
        catch { deny('PATH_DENIED'); }
        const pointer = publishedPointer(before, 'PATH_DENIED');
        const versionsPath = join(publication.path, 'versions');
        const versionsInfo = await this.broker.inspect(versionsPath, check(publication));
        if (!versionsInfo.directory) deny('PATH_INVALID');
        const versions: Resource = { path: versionsPath, identity: versionsInfo.identity,
          anchor: versionsPath, anchorIdentity: versionsInfo.identity };
        const versionPath = join(versionsPath, pointer.releaseId);
        const versionInfo = await this.broker.inspect(versionPath, check(versions));
        if (!versionInfo.directory) deny('PATH_INVALID');
        const version: Resource = { path: versionPath, identity: versionInfo.identity,
          anchor: versionsPath, anchorIdentity: versionsInfo.identity };
        const manifestPath = join(versionPath, 'manifest.json');
        let manifestBytes: Buffer;
        try { manifestBytes = await this.broker.readBounded(manifestPath,
          { anchor: versionPath, anchorIdentity: versionInfo.identity, maxBytes: PUBLISH_MAX_FILE_BYTES }); }
        catch { deny('PATH_CHANGED'); }
        const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
        if (manifestDigest !== pointer.manifestSha256) deny('PATH_CHANGED');
        let entries: Map<string, { byteSize: number; digest: string }>;
        try {
          const manifest = releaseManifestSchema.parse(JSON.parse(new TextDecoder('utf-8',
            { fatal: true }).decode(manifestBytes)));
          const canonicalEntries = manifest.entries.map(entry =>
            ({ byteSize: entry.byteSize, digest: entry.digest, path: entry.path }));
          const contentDigest = createHash('sha256').update(JSON.stringify(canonicalEntries)).digest('hex');
          if (manifest.releaseId !== pointer.releaseId || manifest.entries.length > PUBLISH_MAX_ENTRIES
            || manifest.contentDigest !== contentDigest) deny('PATH_CHANGED');
          entries = new Map(manifest.entries.map(entry =>
            [entry.path, { byteSize: entry.byteSize, digest: entry.digest }]));
        } catch { deny('PATH_CHANGED'); }
        if ([...entries.keys()].some(name => !classifyAgentPath(
          `versions/${pointer.releaseId}/${name}`))) deny('PATH_DENIED');
        let after: Buffer;
        try { after = await this.broker.read(pointerPath, check(publication)); }
        catch { deny('PATH_CHANGED'); }
        if (!before.equals(after)) deny('PATH_CHANGED');
        const directories: Resource[] = [], files: Resource[] = [];
        const byPath = new Map<string, Resource>([[version.path, version]]);
        for (const name of [...entries.keys(), 'manifest.json']) {
          const parts = name.split('/');
          if (parts.length > 2) deny('PATH_CHANGED');
          let parent = version;
          if (parts.length === 2) {
            const directoryPath = join(version.path, parts[0]);
            let directory = byPath.get(directoryPath);
            if (!directory) {
              const info = await this.broker.inspect(directoryPath, check(version));
              if (!info.directory) deny('PATH_CHANGED');
              directory = { path: directoryPath, identity: info.identity,
                anchor: directoryPath, anchorIdentity: info.identity };
              byPath.set(directoryPath, directory); directories.push(directory);
            }
            parent = directory;
          }
          const path = join(parent.path, parts.at(-1)!);
          const info = await this.broker.inspect(path, check(parent));
          if (info.directory) deny('PATH_CHANGED');
          const expected = entries.get(name);
          const digest = await this.broker.hash(path, { ...check(parent), identity: info.identity,
            maxBytes: expected?.byteSize ?? PUBLISH_MAX_FILE_BYTES });
          if (expected ? info.bytes !== expected.byteSize || digest !== expected.digest
            : digest !== pointer.manifestSha256) deny('PATH_CHANGED');
          files.push({ path, identity: info.identity, anchor: parent.path,
            anchorIdentity: parent.identity, sha256: digest });
        }
        directories.sort((left, right) => left.path.localeCompare(right.path));
        grant.publication = publication;
        grant.agent = { releaseId: pointer.releaseId, manifestSha256: pointer.manifestSha256,
          versions, version, entries, directories, files };
      }
      if (this.closed) deny('PATH_REVOKED'); grant.expires = this.now() + ttlMs; this.grants.set(grant.id,grant);
      grant.timer = setTimeout(() => { void this.revoke(grant.id,grant.binding).catch(() => { grant.cleanupFailed = true; }); }, ttlMs);
      grant.timer.unref();
      return { id: grant.id, role, inputIds: [...inputs.keys()], ttlMs };
    } finally { this.creating--; }
  }
  grantModule(binding: GrantBinding, materialIds: string[], ttlMs = 300000, extraReadPaths: string[] = []): Promise<GrantSummary> { return this.issue(binding,ttlMs,'module',materialIds,extraReadPaths); }
  grantContainedRecovery(binding: GrantBinding, ttlMs = 600000): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'recovery', []);
  }
  renewModule(id: string, binding: GrantBinding, ttlMs: number): GrantSummary {
    if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 900000) deny('PATH_LIMIT');
    const grant = this.find(id,binding); if (grant.role !== 'module') deny();
    grant.expires = this.now() + ttlMs;
    if (grant.timer) clearTimeout(grant.timer);
    grant.timer = setTimeout(() => { void this.revoke(grant.id,grant.binding).catch(() => { grant.cleanupFailed = true; }); },ttlMs);
    grant.timer.unref();
    return { id: grant.id, role: grant.role, inputIds: [...grant.inputs.keys()], ttlMs };
  }
  /** Extends the same publisher lease without changing any ACL target. */
  renewPublisher(id: string, binding: GrantBinding, ttlMs: number): GrantSummary {
    if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 900000) deny('PATH_LIMIT');
    const grant = this.find(id, binding);
    if (grant.role !== 'publisher' || !grant.publisher) deny();
    grant.expires = this.now() + ttlMs;
    if (grant.timer) clearTimeout(grant.timer);
    grant.timer = setTimeout(() => {
      void this.revoke(grant.id, grant.binding).catch(() => { grant.cleanupFailed = true; });
    }, ttlMs);
    grant.timer.unref();
    return { id: grant.id, role: 'publisher', inputIds: [], ttlMs };
  }
  // Calling this is a trusted Main decision about a lawyer-selected publication root; it is not a renderer API.
  grantAgent(binding: GrantBinding, ttlMs = 300000): Promise<GrantSummary> { return this.issue(binding,ttlMs,'agent',[]); }
  agentContext(id: string, binding: GrantBinding): { releaseId: string; manifestSha256: string } {
    const grant = this.find(id, binding);
    if (!grant.agent) deny();
    return { releaseId: grant.agent.releaseId, manifestSha256: grant.agent.manifestSha256 };
  }
  /** A trusted Main call after an Agent grant. The renderer path never becomes a worker path. */
  async boundAgentMaterial(id: string, binding: GrantBinding,
    releaseRelativePath: string): Promise<AgentMaterialReference> {
    const grant = this.find(id, binding);
    if (!grant.agent || !grant.publication) deny();
    return this.operation(grant, async () => {
      const agent = grant.agent!;
      const prefix = `versions/${agent.releaseId}/`;
      if (typeof releaseRelativePath !== 'string' || !releaseRelativePath.startsWith(prefix)) deny();
      const relativePath = releaseRelativePath.slice(prefix.length);
      const match = /^documents\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.md$/.exec(relativePath);
      if (!match) deny();
      const entry = agent.entries.get(relativePath);
      if (!entry || entry.byteSize > PUBLISH_MAX_FILE_BYTES) deny();
      const filePath = join(agent.version.path, 'documents', `${match[1]}.md`);
      const file = agent.files.find(resource => resource.path === filePath);
      if (!file) deny('PATH_CHANGED');
      await this.read(id, binding, 'publication', 'current.json');
      try {
        const info = await this.broker.inspect(filePath,
          { ...check(file), identity: file.identity });
        if (info.directory || info.identity !== file.identity || info.bytes !== entry.byteSize) deny('PATH_CHANGED');
        const digest = await this.broker.hash(filePath,
          { ...check(file), identity: file.identity, maxBytes: PUBLISH_MAX_FILE_BYTES });
        if (digest !== entry.digest) deny('PATH_CHANGED');
      } catch { deny('PATH_CHANGED'); }
      await this.read(id, binding, 'publication', 'current.json');
      return { filePath, fileIdentity: file.identity, relativePath,
        sourceSha256: entry.digest, sourceBytes: entry.byteSize, releaseId: agent.releaseId };
    });
  }
  /** Trusted Main issues this only after case-lock readiness and plan checks. */
  grantPublisher(binding: GrantBinding, releaseId: string, ttlMs = 300000,
    safePageDigests: readonly string[] = [], safeTextRefs?: PublisherSafeTextRefs): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'publisher', [], [], releaseId, safePageDigests, safeTextRefs);
  }
  /** A rollback switches onto a previously published version. Its directory
   * already exists; the normal publish grant deliberately forbids that state. */
  grantRollback(binding: GrantBinding, releaseId: string, ttlMs = 300000): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'publisher', [], [], releaseId, [], undefined, true);
  }
  /** A lawyer-initiated recovery may clean only old staging belonging to this
   * exact publication root and the two scoped .next log siblings. */
  grantRecovery(binding: GrantBinding, releaseId: string, adopt = false,
    ttlMs = 300000): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'publisher', [], [], releaseId, [], undefined,
      adopt, true);
  }
  /** Trusted Main creates a read-only plan job; it never receives publication write reach. */
  grantPlanner(binding: GrantBinding, releaseId: string, ttlMs: number,
    safePageDigests: readonly string[], safeTextRefs: PublisherSafeTextRefs): Promise<GrantSummary> {
    return this.issue(binding, ttlMs, 'planner', [], [], releaseId, safePageDigests, safeTextRefs);
  }
  grantPreparer(binding:GrantBinding,releaseId:string,ttlMs:number,safePageDigests:readonly string[],safeTextRefs:PublisherSafeTextRefs){
    return this.issue(binding,ttlMs,'preparer',[],[],releaseId,safePageDigests,safeTextRefs);
  }
  preparerContext(id:string,binding:GrantBinding):{path:string;identity:string}{
    const grant=this.find(id,binding);if(grant.role!=='preparer'||!grant.planner?.candidate)deny();
    return {path:grant.planner.candidate.path,identity:grant.planner.candidate.identity};
  }
  bindPreparerOwnership(id:string,binding:GrantBinding,raw:PrivateCandidateOwnership){
    const grant=this.find(id,binding),owned=privateCandidateOwnershipSchema.parse(raw);
    if(grant.role!=='preparer'||!grant.planner?.candidate||grant.acl||owned.jobId!==binding.jobId)deny('PATH_INVALID');
    grant.planner.candidateOwnership=owned;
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
  private async verifyAgentVersion(grant: Grant): Promise<void> {
    const agent = grant.agent!;
    try {
      const versions = await this.broker.inspect(agent.versions.path,
        { ...check(grant.publication!), identity: agent.versions.identity });
      if (!versions.directory || versions.identity !== agent.versions.identity) deny('PATH_CHANGED');
      const version = await this.broker.inspect(agent.version.path,
        { ...check(agent.versions), identity: agent.version.identity });
      if (!version.directory || version.identity !== agent.version.identity) deny('PATH_CHANGED');
      const manifest = agent.files.find(resource => resource.path === join(agent.version.path, 'manifest.json'));
      if (!manifest) deny('PATH_CHANGED');
      const digest = await this.broker.hash(manifest.path,
        { ...check(manifest), identity: manifest.identity, maxBytes: PUBLISH_MAX_MANIFEST_BYTES });
      if (digest !== agent.manifestSha256) deny('PATH_CHANGED');
    } catch { deny('PATH_CHANGED'); }
  }
  async read(id: string, binding: GrantBinding, kind: 'input' | 'output' | 'publication', name: string): Promise<Buffer> {
    const grant = this.find(id,binding);
    const resource = kind === 'input' ? grant.inputs.get(name) : kind === 'output' ? grant.output : kind === 'publication' ? grant.publication : undefined;
    if (!resource) deny();
    return this.operation(grant, async () => {
      const path = kind === 'input' ? resource.path : child(resource.path,name);
      let pointerBytes: Buffer | undefined;
      if (kind === 'publication') {
        if (!grant.agent || !classifyAgentPath(name)
          || !isAgentReadPathAllowed(name,grant.agent.releaseId)) deny();
        await this.verifyAgentVersion(grant);
        try {
          pointerBytes = await this.broker.read(child(resource.path,'current.json'),check(resource));
          const pointer = publishedPointer(pointerBytes, 'PATH_CHANGED');
          if (pointer.releaseId !== grant.agent.releaseId
            || pointer.manifestSha256 !== grant.agent.manifestSha256) deny('PATH_CHANGED');
        } catch { deny('PATH_CHANGED'); }
      }
      let data: Buffer;
      if (kind === 'publication' && name === 'current.json') data = pointerBytes!;
      else if (kind === 'publication' && name !== 'AGENTS.md') {
        const agent = grant.agent!;
        const relative = name.slice(`versions/${agent.releaseId}/`.length);
        const entry = agent.entries.get(relative);
        if (relative !== 'manifest.json' && !entry) deny();
        const file = agent.files.find(resource => resource.path === path);
        if (!file) deny('PATH_CHANGED');
        try { data = await this.broker.readBounded(path, { ...check(file), identity: file.identity, maxBytes: PUBLISH_MAX_FILE_BYTES }); }
        catch { deny('PATH_CHANGED'); }
        const digest = createHash('sha256').update(data).digest('hex');
        if (relative === 'manifest.json' ? digest !== agent.manifestSha256
          : data.length !== entry!.byteSize || digest !== entry!.digest) deny('PATH_CHANGED');
      } else data = await this.broker.read(path,
        { ...check(resource), ...(kind === 'input' ? { identity: resource.identity } : {}) });
      if (pointerBytes) {
        await this.verifyAgentVersion(grant);
        let after: Buffer;
        try { after = await this.broker.read(child(resource.path,'current.json'),check(resource)); }
        catch { deny('PATH_CHANGED'); }
        if (!pointerBytes.equals(after)) deny('PATH_CHANGED');
        const pointer = publishedPointer(after, 'PATH_CHANGED');
        if (pointer.releaseId !== grant.agent!.releaseId
          || pointer.manifestSha256 !== grant.agent!.manifestSha256) deny('PATH_CHANGED');
      }
      if (kind === 'publication' && name === 'AGENTS.md') {
        const text = generatedAgentInstructionText(data.toString('utf8'));
        if (text === null) deny();
        data = Buffer.from(text!);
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
    return this.operation(grant, () => withParsingAcl(this.store,async () => {
    if (!SANDBOX_IDENTITY_PATTERN.test(sid) || this.sids.has(sid) || grant.aclReserved) deny();
    // Reserve synchronously before any filesystem await. Failed or revoked leases
    // never recycle a process SID; Main must create a fresh AppContainer identity.
    this.sids.add(sid); grant.aclReserved = true;
    // Order matters only through `removeAcl`, which walks this list in reverse:
    // the case root is granted first so that it is the last reach taken away.
    const targets: NonNullable<Grant['acl']>['targets'] = [];
    if (grant.caseAnchor) targets.push({ resource: grant.caseAnchor, access: 'anchor' });
    for (const resource of grant.inputs.values()) targets.push({ resource, access: 'read' });
    for (const resource of grant.extraReads) targets.push({ resource, access: 'read' });
    if (grant.recovery) {
      targets.push({ resource: grant.recovery.directory, access: 'publish-parent' });
      for (const resource of [grant.recovery.stage, grant.recovery.audit, ...(grant.recovery.target ? [grant.recovery.target] : [])])
        targets.push({ resource, access: 'publish-file' });
    }
    if (grant.output) targets.push({ resource: grant.output, access: 'output' });
    if (grant.agent) {
      targets.push({ resource: grant.publication!, access: 'anchor' });
      targets.push({ resource: grant.agent.versions, access: 'anchor' });
      targets.push({ resource: grant.agent.version, access: 'anchor' });
      for (const resource of grant.agent.directories) targets.push({ resource, access: 'anchor' });
      for (const resource of grant.agent.files) targets.push({ resource, access: 'read' });
    }
    if (grant.publisher) {
      for (const resource of grant.publisher.safeAnchors) targets.push({ resource, access: 'anchor' });
      for (const resource of grant.publisher.safePages) targets.push({ resource, access: 'read' });
      for (const resource of grant.publisher.safeTextFiles) targets.push({ resource, access: 'read' });
      targets.push({ resource: grant.publisher.parent, access: 'publish-parent' });
      for (const resource of grant.publisher.existing) targets.push({ resource, access: 'publish-file' });
      for (const resource of grant.publisher.recoveryStaging)
        targets.push({ resource, access: 'publish-staging-remove' });
      // Real versions retain their staging directory's protected DACL. Root
      // inheritance cannot reach them; rollback/adoption needs this named read.
      if (!grant.publisher.recovery && grant.publisher.versionRead)
        targets.push({ resource: grant.publisher.versionRead, access: 'read' });
      for (const resource of grant.publisher.recoveryVersions)
        targets.push({ resource, access: 'read' });
      targets.push({ resource: grant.publisher.root, access: 'output' });
    }
    if (grant.planner) {
      for (const resource of grant.planner.safeAnchors) targets.push({ resource, access: 'anchor' });
      for (const resource of grant.planner.safePages) targets.push({ resource, access: 'read' });
      for (const resource of grant.planner.safeTextFiles) targets.push({ resource, access: 'read' });
      for(const resource of grant.planner.candidateAnchors??[])targets.push({resource,access:'anchor'});
      if(grant.planner.candidate)targets.push({resource:grant.planner.candidate,access:'output'});
    }
    if (grant.inspector) {
      targets.push({ resource: grant.inspector.parent, access: 'publish-list' });
      for (const resource of grant.inspector.existing) targets.push({ resource, access: 'read' });
      // Apply direct version reads before the root inheritance rule so both
      // protected and older inheriting version directories are admissible.
      for (const resource of grant.inspector.versions) targets.push({ resource, access: 'read' });
      targets.push({ resource: grant.inspector.root, access: 'read' });
    }
    const sessionJournal=parsingLeaseJournal(this.store,binding.workspaceId,grant.caseRoot,id);
    const journal = sessionJournal??join(grant.caseRoot,'04_审计与恢复/.path-lease.json');
    if(!sessionJournal)await this.broker.lock(grant.caseRoot,'acl');
    try {
    if (await exists(journal)) deny('PATH_BUSY');
    for(const target of targets)await this.broker.checkAclAbsent(target.resource.path,sid,{...check(target.resource),identity:target.resource.identity});
     const payload = grant.recovery
       ? { schemaVersion:10, role:'contained-recovery', grantId:id, binding:grant.binding, sid,
           caseRootIdentity:grant.caseAnchor!.identity, recoveryDirectoryIdentity:grant.recovery.directory.identity,
           stageIdentity:grant.recovery.stage.identity, auditIdentity:grant.recovery.audit.identity,
           previousTargetIdentity:grant.recovery.target?.identity ?? null, targets }
       : grant.publisher
       ? { schemaVersion:grant.publisher.recovery ? 9 : grant.publisher.safeText ? 6 : 3,
           role:grant.publisher.recovery ? 'publisher-recovery' :
             grant.publisher.safeText ? 'publisher-safe-text' : 'publisher',
           grantId:id, binding:grant.binding,
           sid, releaseId:grant.publisher.releaseId, rootKey:grant.publisher.names.rootKey,
           targets: targets.filter((target) => !grant.publisher!.safePages.includes(target.resource)
             && !grant.publisher!.safeTextFiles.includes(target.resource)),
           ...(grant.publisher.safePages.length ? { safePages: grant.publisher.safePages.map((resource) =>
             ({ sha256: resource.sha256, identity: resource.identity })) } : {}),
           ...(grant.publisher.safeText ? { safeText: {
             contextDigest: grant.publisher.safeText.refs.contextDigest,
             reportDigest: grant.publisher.safeText.refs.reportDigest,
             files: grant.publisher.safeText.refs.files,
           },
             caseJobId: grant.publisher.safeText.caseJobId,
             safeTextAnchorIdentities: grant.publisher.safeText.anchors.map(resource => resource.identity),
             safeTextFileIdentities: grant.publisher.safeTextFiles.map(resource => resource.identity),
           } : {}) }
      : grant.planner
        ? { schemaVersion:grant.planner.candidate?(grant.planner.candidateOwnership?12:11):8, role:grant.planner.candidate?'preparer-safe-text':'planner-safe-text', grantId:id, binding:grant.binding,
            ...(grant.planner.candidate?{candidateIdentity:grant.planner.candidate.identity}:{}),
            ...(grant.planner.candidateOwnership?{privateCandidate:grant.planner.candidateOwnership}:{}),
            sid, releaseId:grant.planner.releaseId,
            caseJobId:grant.planner.safeText.caseJobId,
            safeTextAnchorIdentities:grant.planner.safeText.anchors.map(resource => resource.identity),
            safeTextFileIdentities:grant.planner.safeTextFiles.map(resource => resource.identity),
            safeText:{ contextDigest:grant.planner.safeText.refs.contextDigest,
              reportDigest:grant.planner.safeText.refs.reportDigest,
              files:grant.planner.safeText.refs.files },
            ...(grant.planner.safePages.length ? {safePages:grant.planner.safePages.map(resource =>
              ({sha256:resource.sha256,identity:resource.identity}))}:{}),
            targets:targets.filter(target => !grant.planner!.safePages.includes(target.resource)
              && !grant.planner!.safeTextFiles.includes(target.resource)) }
      : grant.inspector
        ? { schemaVersion:4, role:'inspector', grantId:id, binding:grant.binding,
            sid, rootKey:grant.inspector.rootKey, targets }
        : grant.agent
          ? { schemaVersion:7, role:'agent-files', grantId:id, binding:grant.binding,
              sid, releaseId:grant.agent.releaseId, manifestSha256:grant.agent.manifestSha256,
              directoryIdentities:grant.agent.directories.map(resource => ({
                name:resource.path.slice(grant.agent!.version.path.length + 1), identity:resource.identity })),
              fileIdentities:grant.agent.files.map(resource => resource.identity),
              targets:targets.filter(target => !grant.agent!.files.includes(target.resource)) }
        : { schemaVersion:2, grantId:id, binding:grant.binding, sid, targets };
    await atomicWrite(journal,serializePathLease(payload),'create');
    grant.acl = { sid,journal,targets };
    } catch(error) {if(!sessionJournal)await this.broker.lock(grant.caseRoot,'acl',true);throw error;}
    await this.store.checkpoint('acl:journal');
    try { for (const target of targets) { this.find(id,binding); await this.broker.acl(target.resource.path,sid,target.access,false,{ ...check(target.resource),identity:target.resource.identity }); } }
    catch { grant.revoked = true; try { await this.removeAclInternal(grant); } catch { deny('PATH_RECOVERY'); } deny('PATH_IO'); }
    await this.store.checkpoint('acl:applied');
    }));
  }
  private async removeAcl(grant: Grant): Promise<void> {
    return withParsingAcl(this.store,()=>this.removeAclInternal(grant));
  }
  private async removeAclInternal(grant: Grant): Promise<void> {
    if (!grant.acl) {
      if (grant.recovery && await exists(grant.recovery.stage.path))
        await this.broker.remove(grant.recovery.stage.path, grant.recovery.stage);
      return;
    }
    if (grant.recovery) {
      await reclaimContainedRecoveryAcl(this.broker, grant.caseRoot, {
        schemaVersion:10, role:'contained-recovery', grantId:grant.id,
        binding:grant.binding, sid:grant.acl.sid, caseRootIdentity:grant.caseAnchor!.identity,
        recoveryDirectoryIdentity:grant.recovery.directory.identity, stageIdentity:grant.recovery.stage.identity,
        auditIdentity:grant.recovery.audit.identity, previousTargetIdentity:grant.recovery.target?.identity ?? null,
        targets:grant.acl.targets,
      } as ContainedRecoveryLease);
      await unlink(grant.acl.journal); grant.acl = undefined;
      await this.broker.lock(grant.caseRoot, 'acl', true);
      return;
    }
    let failed = false;
    if (grant.agent) {
      try {
        const scanned = await scanAgentAcl(this.broker, grant.agent.version);
        if (grant.agent.files.some(resource => !scanned.files.some(file =>
          file.path === resource.path && file.identity === resource.identity))
          || grant.agent.directories.some(resource => !scanned.directories.some(directory =>
            directory.path === resource.path && directory.identity === resource.identity))) failed = true;
        for (const file of scanned.files) {
          try {
            await this.broker.recoverAcl(file.path, grant.acl.sid,
              { ...check(file), identity: file.identity });
            await this.broker.checkAclAbsent(file.path, grant.acl.sid,
              { ...check(file), identity: file.identity });
          } catch { failed = true; }
        }
        for (const directory of [...scanned.directories].reverse()) {
          try {
            await this.broker.recoverAcl(directory.path, grant.acl.sid,
              { ...check(directory), identity: directory.identity });
            await this.broker.checkAclAbsent(directory.path, grant.acl.sid,
              { ...check(directory), identity: directory.identity });
          } catch { failed = true; }
        }
      } catch { failed = true; }
    }
    const safeGrant = grant.publisher ?? grant.planner;
    if(grant.planner?.candidate){
      try{const candidate=grant.planner.candidate,scanned=await scanAgentAcl(this.broker,candidate);
        // Remove the inheritance source before checking descendant ACEs.
        await this.broker.recoverAcl(candidate.path,grant.acl.sid,{...check(candidate),identity:candidate.identity});
        for(const resource of [...scanned.files,...scanned.directories.reverse()]){
          await this.broker.recoverAcl(resource.path,grant.acl.sid,{...check(resource),identity:resource.identity});
          await this.broker.checkAclAbsent(resource.path,grant.acl.sid,{...check(resource),identity:resource.identity});
        }
      }catch{failed=true;}
    }
    if (safeGrant) {
      if (safeGrant.safeText) {
        for (const resource of safeGrant.safeTextFiles) {
          try {
            const info = await this.broker.inspect(resource.path, check(resource));
            if (info.directory || info.identity !== resource.identity) deny('PATH_RECOVERY');
            await this.broker.recoverAcl(resource.path, grant.acl.sid,
              { ...check(resource), identity: resource.identity });
          } catch { failed = true; }
        }
      }
      const actualPageDirectory = safeGrant.safePages.length
        ? safeGrant.safeAnchors.find(resource => resource.path === join(grant.caseRoot,
          '05_发布暂存', 'regions', 'pages'))
        : undefined;
      if (safeGrant.safePages.length && !actualPageDirectory) failed = true;
      if (actualPageDirectory) {
        try {
          const before = await scanSafePageAcl(this.broker, actualPageDirectory);
          const byPath = new Map(before.map(page => [page.path, page.identity]));
          if (safeGrant.safePages.some(page => byPath.get(page.path) !== page.identity))
            failed = true; // Drift is reported even after its reachable SID ACE is removed.
          for (const page of before) await this.broker.recoverAcl(page.path, grant.acl.sid,
            { ...check(page), identity: page.identity });
          const after = await scanSafePageAcl(this.broker, actualPageDirectory);
          if (after.length !== before.length || after.some((page, index) =>
            page.path !== before[index].path || page.identity !== before[index].identity))
            deny('PATH_RECOVERY');
          for (const page of after) await this.broker.checkAclAbsent(page.path, grant.acl.sid,
            { ...check(page), identity: page.identity });
        } catch { failed = true; }
      }
    }
    if (grant.publisher) {
      const { names, parent, root } = grant.publisher;
      if (grant.publisher.recovery) {
        try {
          const roots = await scanPublisherRecoveryRoots(this.broker, parent, names.rootKey);
          const granted = new Map(grant.publisher.recoveryStaging.map(item =>
            [item.path, item.identity]));
          for (const stage of roots) {
            if (granted.has(stage.path) && granted.get(stage.path) !== stage.identity)
              failed = true;
            const scanned = await scanAgentAcl(this.broker, stage);
            for (const child of [...scanned.files, ...scanned.directories.reverse(), stage]) {
              await this.broker.recoverAcl(child.path, grant.acl.sid,
                { ...check(child), identity: child.identity });
              await this.broker.checkAclAbsent(child.path, grant.acl.sid,
                { ...check(child), identity: child.identity });
            }
          }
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
      if (grant.publisher?.safeTextFiles.includes(target.resource)) continue; // removed by exact identity above
      if (grant.planner?.safePages.includes(target.resource)) continue;
      if (grant.planner?.safeTextFiles.includes(target.resource)) continue;
      if (grant.agent?.files.includes(target.resource)) continue; // scanned by native identity above
      if (grant.agent?.directories.includes(target.resource)) continue;
      if (grant.publisher?.recoveryStaging.includes(target.resource)) continue;
      if (grant.inspector?.existing.includes(target.resource)) continue; // exact logs can be atomically replaced
      try { await this.broker.acl(target.resource.path,grant.acl.sid,target.access,true,{ ...check(target.resource), identity:target.resource.identity }); }
      catch { failed = true; }
    }
    if (failed) { grant.cleanupFailed = true; deny('PATH_RECOVERY'); }
    // Journal removal occurs only after every ACE has been removed successfully.
    await unlink(grant.acl.journal); grant.acl = undefined;
    if(!isParsingSession(this.store))await this.broker.lock(grant.caseRoot,'acl',true);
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
