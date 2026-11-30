import { chmod, lstat, mkdir, readdir, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { caseLabelSchema, workspaceSummarySchema, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { restoreCaseLabelSchema } from '../../shared/artifact-restore-contract.ts';
import { atomicWrite } from './atomic-file.ts';
import {
  PUBLISH_POINTER_NAME, PUBLISH_ROOT_INSTRUCTIONS_NAME, PUBLISH_ROOT_STRAYS,
  PUBLISH_VERSIONS_DIRECTORY, publishPointerSchema,
} from '../../shared/atomic-release-contract.ts';
import { assertDisjoint, internalDirectories, invalid, plainDirectory, readPlainFile, WorkspaceError } from './layout.ts';
import { cleanAtomicTemps, exclusively, exists, readRecord, recoveryFailed, removeOwned, writeRecord } from './recovery-io.ts';
import { NativePathBroker, PathError, withNativePaths } from '../paths/native-broker.ts';
import { recoverImport } from '../import/import-recovery.ts';
import { recoverPathLease } from '../paths/path-recovery.ts';
import { createV2Workspace, recoverV2Workspaces, verifyV2Registration, v2ManifestSchema, isPendingV2Migration, registeredV2PublishRoot,
  type V2StorageContext } from './v2-workspace.ts';
import { isDeepStrictEqual } from 'node:util';
import { LEGACY_PUBLISH_ROOT_NAME } from '../../shared/publish-root.ts';
import { isCanonicalPublishRoot, isInsidePublishRoot } from './publish-root.ts';

const revisionSchema = z.number().int().min(1).max(99999999);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const configurationManifestSchema = z.strictObject({
  schemaVersion: z.literal(1), dataVersion: z.literal(1), layoutVersion: z.literal(1),
  workspaceId: uuidSchema, revision: revisionSchema, caseLabel: caseLabelSchema,
  appVersion: z.string().regex(/^\d+\.\d+\.\d+$/), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  publishRoot: z.string().min(1).max(32767),
});
export const configurationPointerSchema = z.strictObject({
  schemaVersion: z.literal(1), workspaceId: uuidSchema, revision: revisionSchema, manifestSha256: sha256,
});
export const unpublishedPointerSchema = z.strictObject({ schemaVersion: z.literal(1), releaseId: z.null(), manifestSha256: z.null() });
const supportedManifestSchema = z.union([configurationManifestSchema, v2ManifestSchema]);
type Manifest = z.infer<typeof supportedManifestSchema>;
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const hash = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const revisionName = (revision: number) => `${String(revision).padStart(8, '0')}.json`;
const identitySchema=z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
const publicationBindingSchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:uuidSchema,
  parentIdentity:identitySchema,rootIdentity:identitySchema});
const creationSchema=z.strictObject({schemaVersion:z.literal(1),manifest:configurationManifestSchema,parentIdentity:identitySchema,stageIdentity:identitySchema.nullable()});
const transactionSchema=z.discriminatedUnion('kind',[
  z.strictObject({schemaVersion:z.literal(1),kind:z.literal('configuration'),workspaceId:uuidSchema,previous:revisionSchema,next:supportedManifestSchema}),
  z.strictObject({schemaVersion:z.literal(1),kind:z.literal('import'),workspaceId:uuidSchema,batchId:uuidSchema,batchIdentity:identitySchema.nullable()}),
]);
function decode<T>(bytes: Buffer, schema: z.ZodType<T>): T {
  const raw = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  for (const field of ['schemaVersion', 'dataVersion', 'layoutVersion']) {
    if (raw && field in raw && raw[field] !== 1) throw new WorkspaceError('WORKSPACE_VERSION');
  }
  const result = schema.safeParse(raw); if (!result.success) invalid(); return result.data;
}
function summary(manifest: Manifest): WorkspaceSummary {
  return workspaceSummarySchema.parse({ workspaceId: manifest.workspaceId, caseLabel: manifest.caseLabel, revision: manifest.revision, publication: 'unpublished',
    publishRootName: basename(manifest.publishRoot), storageFormat:manifest.schemaVersion===2?'activation-v2':'legacy-v1' });
}
function decodeManifest(bytes: Buffer): Manifest {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (![1, 2].includes(value?.schemaVersion) || value.dataVersion !== value.schemaVersion || value.layoutVersion !== value.schemaVersion)
    throw new WorkspaceError('WORKSPACE_VERSION');
  const parsed = supportedManifestSchema.safeParse(value); if (!parsed.success) invalid(); return parsed.data;
}

export class WorkspaceStore {
  private productStoragePolicy=false;
  /** Enabled by every native product channel. Compatibility writers remain
   * available only to low-level legacy tooling, outside the product entry. */
  activateProductStoragePolicy():void{this.productStoragePolicy=true;}
  async storageFormat(id:string):Promise<'legacy-v1'|'activation-v2'>{return (await this.read(id)).schemaVersion===2?'activation-v2':'legacy-v1';}
  // Main-only maintenance holds the workspace lock until journal recovery and the
  // caller's checks finish. The lock owner also brokers all registration reads.
  async forEachMaintenanceWorkspace(
    maximum:number, operation:(id:string,caseRoot:string,broker:NativePathBroker)=>Promise<void>, signal?:AbortSignal,
  ):Promise<boolean>{
    return exclusively(await plainDirectory(this.internalRoot,false,signal),async broker=>{
      const ids=await this.maintenanceIds(broker,signal);
      if(ids.length>maximum)return false;
      for(const id of ids){
        signal?.throwIfAborted();
        await this.recoverCase(broker,id);
        signal?.throwIfAborted();
        const {caseRoot}=await this.businessContext(id,broker);
        signal?.throwIfAborted();
        await operation(id,caseRoot,broker);
      }
      return true;
    },signal);
  }
  private async hasActiveLeasesOrLocks(root: string): Promise<boolean> {
    for (const marker of ['04_审计与恢复/.transaction.json', '04_审计与恢复/.path-lease.json', '00_任务配置/.write-lock', '00_任务配置/.import-lock']) {
      if (await exists(join(root, ...marker.split('/')))) return true;
    }
    const auditDir = join(root, '04_审计与恢复');
    if (await exists(auditDir)) {
      try {
        for (const name of await readdir(auditDir)) {
          if (name.startsWith('.path-lease') && name.endsWith('.json')) return true;
        }
      } catch { return true; }
    }
    return false;
  }
  private async isQuiescentDetachedPublishRoot(broker: NativePathBroker, id: string): Promise<boolean> {
    const root = join(this.internalRoot, id);
    if (await this.hasActiveLeasesOrLocks(root)) return false;
    try {
      const config = join(root, internalDirectories[0]);
      const pointer = decode(await readPlainFile(join(config, 'current.json'), broker), configurationPointerSchema);
      if (pointer.workspaceId !== id) return false;
      const bytes = await readPlainFile(join(config, 'versions', revisionName(pointer.revision)), broker);
      if (hash(bytes) !== pointer.manifestSha256) return false;
      const manifest = decodeManifest(bytes);
      if (manifest.workspaceId !== id || manifest.revision !== pointer.revision) return false;
      if (!(await exists(manifest.publishRoot))) return true;
      if (manifest.schemaVersion === 2) {
        const pubInfo = await broker.inspect(manifest.publishRoot);
        if (pubInfo.identity !== manifest.storage.publication.rootIdentity) return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  private async maintenanceIds(broker:NativePathBroker, signal?: AbortSignal):Promise<string[]>{
    const ids:string[]=[];
    for(const id of await readdir(this.internalRoot))if(uuidSchema.safeParse(id).success){
      signal?.throwIfAborted();
      if(await isPendingV2Migration(broker,this.internalRoot,id))continue;
      if(await this.isQuiescentDetachedPublishRoot(broker,id))continue;
      if(this.productStoragePolicy&&(await this.read(id,false,broker)).schemaVersion===1)continue;
      ids.push(id);
    }return ids;
  }
  readonly internalRoot: string;
  readonly appVersion: string;
  readonly checkpoint: (point:string)=>Promise<void>;
  constructor(internalRoot: string, appVersion: string, options: {checkpoint?:(point:string)=>Promise<void>} = {}) {
    this.internalRoot = internalRoot; this.appVersion = appVersion; this.checkpoint=options.checkpoint??(async()=>{});
  }

  /** Read registrations without opening a workspace or replaying its recovery journal. */
  async listRestoreRegistrations() {
    if (!await exists(this.internalRoot)) return [];
    const broker = new NativePathBroker();
    try {
      const root = await plainDirectory(this.internalRoot, false, undefined, broker);
      const ids = await readdir(root);
      const registrations = [];
      for (const id of ids) {
        if (!uuidSchema.safeParse(id).success) continue;
        try {
          const { caseLabel, createdAt, updatedAt } = await this.restoreManifest(id, broker);
          registrations.push({ workspaceId: id, caseLabel: restoreCaseLabelSchema.safeParse(caseLabel).success
            ? caseLabel : `案件 ${id.slice(0, 8)}`, createdAt, updatedAt });
        } catch { /* An unreadable registration does not hide other cases. */ }
      }
      return registrations.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) ||
        left.workspaceId.localeCompare(right.workspaceId));
    } finally { await broker.close(); }
  }

  /** List valid local projects for the Task Board sidebar without exposing host paths. */
  async listProjects(): Promise<Array<{ workspaceId: string; caseLabel: string; publishRootName: string; status: 'exported' | 'in-progress' | 'needs-migration' }>> {
    if (!await exists(this.internalRoot)) return [];
    const broker = new NativePathBroker();
    try {
      const root = await plainDirectory(this.internalRoot, false, undefined, broker);
      const ids = await readdir(root);
      const rows: Array<{ workspaceId: string; caseLabel: string; publishRootName: string; status: 'exported' | 'in-progress' | 'needs-migration'; updatedAt: string }> = [];
      for (const id of ids) {
        if (!uuidSchema.safeParse(id).success) continue;
        try {
          const manifest = await this.restoreManifest(id, broker);
          const caseLabel = restoreCaseLabelSchema.safeParse(manifest.caseLabel).success
            ? manifest.caseLabel : `案件 ${id.slice(0, 8)}`;
          let status: 'exported' | 'in-progress' | 'needs-migration' = manifest.schemaVersion === 1 ? 'needs-migration' : 'in-progress';
          if (manifest.schemaVersion === 2) {
            const successors = join(manifest.publishRoot, 'activation-v2', 'successors');
            if (await exists(successors)) {
              const names = await readdir(successors);
              if (names.some(name => /^next-[a-f0-9]{64}\.json$/u.test(name))) status = 'exported';
            }
          }
          rows.push({ workspaceId: id, caseLabel, publishRootName: basename(manifest.publishRoot), status, updatedAt: manifest.updatedAt });
        } catch { /* Skip unreadable or detached workspaces without hiding healthy projects. */ }
      }
      return rows
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.workspaceId.localeCompare(right.workspaceId))
        .map(({ updatedAt: _updatedAt, ...item }) => item);
    } finally { await broker.close(); }
  }

  /** Resolve a user-selected directory (publish folder, parent folder, or legacy internal UUID folder) to matching registered workspaces. */
  async findWorkspacesByDirectory(selectedDir: string): Promise<Array<{ workspaceId: string; caseLabel: string; publishRootName: string }>> {
    const directory = await plainDirectory(selectedDir);
    const norm = (value: string) => value.toLowerCase();
    const internal = await plainDirectory(this.internalRoot);
    if (norm(await plainDirectory(dirname(directory))) === norm(internal) && uuidSchema.safeParse(basename(directory)).success) {
      return [{ workspaceId: basename(directory), caseLabel: '', publishRootName: '' }];
    }
    const broker = new NativePathBroker();
    try {
      const ids = await readdir(internal);
      const exact: Array<{ workspaceId: string; caseLabel: string; publishRootName: string; updatedAt: string }> = [];
      const underParent: Array<{ workspaceId: string; caseLabel: string; publishRootName: string; updatedAt: string }> = [];
      const target = norm(directory);
      for (const id of ids) {
        if (!uuidSchema.safeParse(id).success) continue;
        try {
          const manifest = await this.restoreManifest(id, broker);
          const pub = await plainDirectory(manifest.publishRoot, false, undefined, broker);
          const caseLabel = restoreCaseLabelSchema.safeParse(manifest.caseLabel).success
            ? manifest.caseLabel : `案件 ${id.slice(0, 8)}`;
          const entry = { workspaceId: id, caseLabel, publishRootName: basename(manifest.publishRoot), updatedAt: manifest.updatedAt };
          if (norm(pub) === target) {
            exact.push(entry);
          } else if (norm(await plainDirectory(dirname(pub), false, undefined, broker)) === target) {
            underParent.push(entry);
          }
        } catch { /* Ignore detached or unreadable workspaces while resolving the chosen folder. */ }
      }
      const matches = exact.length > 0 ? exact : underParent;
      return matches
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.workspaceId.localeCompare(right.workspaceId))
        .map(({ updatedAt: _updatedAt, ...item }) => item);
    } finally { await broker.close(); }
  }

  private async clearReadOnlyTree(dir: string): Promise<void> {
    const info = await lstat(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) return;
    await chmod(dir, 0o700).catch(() => undefined);
    for (const name of await readdir(dir)) {
      const child = join(dir, name);
      const childInfo = await lstat(child);
      if (childInfo.isSymbolicLink()) continue;
      if (childInfo.isDirectory()) await this.clearReadOnlyTree(child);
      else await chmod(child, 0o600).catch(() => undefined);
    }
  }

  /** Remove only the internal workspace records under internalRoot; never deletes external publish folders or user originals. */
  async removeWorkspace(id: string): Promise<void> {
    if (!uuidSchema.safeParse(id).success) invalid();
    return exclusively(await plainDirectory(this.internalRoot), async (broker) => {
      await this.assertLegacyQuiescent(id);
      if (await isPendingV2Migration(broker, this.internalRoot, id)) throw new WorkspaceError('WORKSPACE_RECOVERY');
      const root = await plainDirectory(join(this.internalRoot, id), false, undefined, broker);
      await this.clearReadOnlyTree(root);
      await rm(root, { recursive: true, force: false });
      const journal = join(this.internalRoot, `.v2-creation-${id}`);
      if (await exists(journal)) {
        const plainJournal = await plainDirectory(journal, false, undefined, broker);
        await this.clearReadOnlyTree(plainJournal);
        await rm(plainJournal, { recursive: true, force: false });
      }
      const diagDir = join(this.internalRoot, '.mineru-diagnostics', id);
      if (await exists(diagDir)) {
        await this.clearReadOnlyTree(diagDir).catch(() => undefined);
        await rm(diagDir, { recursive: true, force: true }).catch(() => undefined);
      }
    });
  }

  private async restoreManifest(id: string, broker: NativePathBroker) {
    await this.assertLegacyQuiescent(id);
    if (await isPendingV2Migration(broker, this.internalRoot, id)) throw new WorkspaceError('WORKSPACE_RECOVERY');
    return this.read(id, false, broker);
  }

  /** Main-only restore exclusions, including detached or damaged publication trees. */
  async registeredPublishRoots(): Promise<string[]> {
    return withNativePaths(async broker => {
      const root = await plainDirectory(this.internalRoot, false, undefined, broker);
      const entries = new Set(await readdir(root));
      const roots: string[] = [];
      for (const name of entries) {
        const prefix = '.v2-creation-';
        try {
          if (name.startsWith(prefix) && uuidSchema.safeParse(name.slice(prefix.length)).success) {
            roots.push(await registeredV2PublishRoot(broker, root, name.slice(prefix.length)));
          } else if (uuidSchema.safeParse(name).success && !entries.has(prefix + name)) {
            const config = join(root, name, internalDirectories[0]);
            const pointer = decode(await readPlainFile(join(config, 'current.json'), broker), configurationPointerSchema);
            const bytes = await readPlainFile(join(config, 'versions', revisionName(pointer.revision)), broker);
            const manifest = decode(bytes, configurationManifestSchema);
            if (hash(bytes) !== pointer.manifestSha256 || pointer.workspaceId !== name || manifest.workspaceId !== name ||
                manifest.revision !== pointer.revision || !isCanonicalPublishRoot(manifest.publishRoot)) invalid();
            roots.push(manifest.publishRoot);
          }
        } catch { /* A damaged entry must not paralyze restore exclusion checks for healthy cases. */ }
      }
      return roots;
    });
  }

  async restoreContext(id: string) {
    return withNativePaths(async broker => {
      const manifest = await this.restoreManifest(id, broker);
      if (manifest.schemaVersion === 1) return { legacy: true as const };
      return { legacy: false as const, storage: await this.v2Context(id, manifest, broker) };
    });
  }

  async inspectTransaction<T>(id: string, operation: (context: {caseRoot: string; publishRoot: string}) => Promise<T>) {
    return exclusively(this.internalRoot, async broker => {
      await this.assertLegacyQuiescent(id);
      return operation(await this.businessContext(id, broker));
    });
  }

  async create(publishParent: string, label: string): Promise<WorkspaceSummary> {
    if(this.productStoragePolicy)return this.createV2(publishParent,label);
    const caseLabel = caseLabelSchema.parse(label);
    const parent = await plainDirectory(publishParent);
    // This reserved tree belongs to a single case, including all descendants.
    if (await isInsidePublishRoot(parent)) invalid();
    // Check before creating either tree, including the chosen parent's ancestry.
    assertDisjoint(this.internalRoot, parent);
    const internal = await plainDirectory(this.internalRoot, true);
    assertDisjoint(internal, parent);
    return exclusively(internal,async(broker)=>{
      await this.recoverCreations(broker);
      const publishRoot = join(parent, LEGACY_PUBLISH_ROOT_NAME);
      if (await exists(publishRoot)) throw new WorkspaceError('WORKSPACE_COLLISION');
      const workspaceId=randomUUID(),timestamp=new Date().toISOString();
      const manifest=configurationManifestSchema.parse({schemaVersion:1,dataVersion:1,layoutVersion:1,workspaceId,revision:1,caseLabel,appVersion:this.appVersion,createdAt:timestamp,updatedAt:timestamp,publishRoot});
      const record={schemaVersion:1 as const,manifest,parentIdentity:(await broker.inspect(parent)).identity,stageIdentity:null};
      await writeRecord(this.creationPath(workspaceId),record);
      await this.checkpoint('creation:journal');
      await this.finishCreation(broker,record);
      return summary(await this.read(workspaceId));
    });
  }

  async open(id: string): Promise<WorkspaceSummary> {
    if(!uuidSchema.safeParse(id).success)invalid();
    if(this.productStoragePolicy&&await this.storageFormat(id)==='legacy-v1'){
      await this.assertLegacyQuiescent(id);return summary(await this.read(id));}
    return exclusively(await plainDirectory(this.internalRoot),async(broker)=>{
      await this.recoverCreations(broker);await this.recoverCase(broker,id);return summary(await this.read(id));
    });
  }

  // Main-only v2 creation. Product entry points select this format by default;
  // low-level legacy fixtures retain their explicit compatibility writer.
  async createV2(publishParent: string, label: string): Promise<WorkspaceSummary> {
    const internal = await plainDirectory(this.internalRoot, true);
    return exclusively(internal, async broker => {
      await this.recoverCreations(broker);
      return summary(await createV2Workspace(broker, internal, publishParent, label, this.appVersion, this.checkpoint));
    });
  }

  async storageContext(id: string): Promise<V2StorageContext> {
    const manifest = await this.read(id);
    if (manifest.schemaVersion !== 2) throw new WorkspaceError('WORKSPACE_VERSION');
    return this.v2Context(id,manifest);
  }

  private async v2Context(id:string,manifest:Extract<Manifest,{schemaVersion:2}>,broker?:NativePathBroker):Promise<V2StorageContext>{
    return { caseRoot: await plainDirectory(join(this.internalRoot,id),false,undefined,broker), publishRoot: manifest.publishRoot,
      workspaceId: id, case: structuredClone(manifest.storage.case), publication: structuredClone(manifest.storage.publication) };
  }

  // Main startup and reopening are the recovery entry points; renderer receives
  // only the existing bounded summary or a fixed, path-free failure message.
  async recover(signal?: AbortSignal): Promise<{recovered:number}> {
    return exclusively(await plainDirectory(this.internalRoot,true,signal),async(broker)=>{
      // Keep the lock until this journal operation reaches a safe boundary.
      let recovered=await this.recoverCreations(broker,signal);
      for(const id of await this.maintenanceIds(broker,signal)){
        signal?.throwIfAborted();
        recovered+=await this.recoverCase(broker,id);
      }
      return {recovered};
    },signal);
  }
  async transaction<T>(id:string, operation:(context:{caseRoot:string;publishRoot:string})=>Promise<T>, signal?: AbortSignal):Promise<T> {
    signal?.throwIfAborted();
    if(!uuidSchema.safeParse(id).success)invalid();
    if(this.productStoragePolicy&&await this.storageFormat(id)==='legacy-v1')throw new WorkspaceError('WORKSPACE_READ_ONLY');
    return exclusively(await plainDirectory(this.internalRoot),async(broker)=>{
      await this.recoverCase(broker,id);
      signal?.throwIfAborted();
      return operation(await this.businessContext(id,broker));
    },signal);
  }
  async beginImport(id:string,batchId:string):Promise<void> {
    await writeRecord(this.transactionPath(id),transactionSchema.parse({schemaVersion:1,kind:'import',workspaceId:id,batchId,batchIdentity:null}));
    await this.checkpoint('import:journal');
  }
  async bindImportDirectory(id:string,batchId:string):Promise<void> {
    const record=await readRecord(this.transactionPath(id),transactionSchema);
    if(record.kind!=='import' || record.workspaceId!==id || record.batchId!==batchId || record.batchIdentity!==null)recoveryFailed();
    const broker=new NativePathBroker();
    try{const info=await broker.inspect(join(this.internalRoot,id,'01_原始材料',batchId));if(!info.directory)recoveryFailed();
      await writeRecord(this.transactionPath(id),{...record,batchIdentity:info.identity},'replace');
    }finally{await broker.close();}
    await this.checkpoint('import:directory');
  }
  async finishImport(id:string):Promise<void> {
    const broker=new NativePathBroker();try{await removeOwned(broker,this.transactionPath(id),join(this.internalRoot,id));}finally{await broker.close();}
  }

  // Main-only integration point; never returned through the renderer bridge.
  async businessContext(id: string,broker?:NativePathBroker): Promise<{caseRoot:string;publishRoot:string;storage?:V2StorageContext}> {
    const manifest=await this.read(id,false,broker);
    if(manifest.schemaVersion===2){const storage=await this.v2Context(id,manifest,broker);
      return {caseRoot:storage.caseRoot,publishRoot:storage.publishRoot,storage};}
    return {caseRoot:await plainDirectory(join(this.internalRoot,id),false,undefined,broker),publishRoot:manifest.publishRoot};
  }

  async importContext(id: string): Promise<{ caseRoot: string; publishRoot: string }> {
    const manifest = await this.read(id);
    if (manifest.schemaVersion !== 1) throw new WorkspaceError('WORKSPACE_VERSION');
    return { caseRoot: await plainDirectory(join(this.internalRoot, id)), publishRoot: manifest.publishRoot };
  }

  // A missing old-case record is not evidence of a newly approved directory.
  async publicationBinding(id: string): Promise<{parentIdentity:string;rootIdentity:string}> {
    if(!uuidSchema.safeParse(id).success)invalid();
    if (await exists(join(this.internalRoot, id, 'storage-format.v2.json')) ||
        await exists(join(this.internalRoot, `.v2-creation-${id}`))) throw new WorkspaceError('WORKSPACE_VERSION');
    const binding=await readRecord(join(this.internalRoot,id,'00_任务配置/publication-root.json'),publicationBindingSchema);
    if(binding.workspaceId!==id)invalid();
    return {parentIdentity:binding.parentIdentity,rootIdentity:binding.rootIdentity};
  }

  async saveConfiguration(id: string, expectedRevision: number, caseLabel: string): Promise<WorkspaceSummary> {
    if(!uuidSchema.safeParse(id).success)invalid();
    if(this.productStoragePolicy&&await this.storageFormat(id)==='legacy-v1')throw new WorkspaceError('WORKSPACE_READ_ONLY');
    return exclusively(await plainDirectory(this.internalRoot),async(broker)=>{
    await this.recoverCase(broker,id);
    const old = await this.read(id); const label = caseLabelSchema.parse(caseLabel);
    const config = join(this.internalRoot, id, internalDirectories[0]);
    const lock = join(config, '.write-lock');
    if(await exists(lock))throw new WorkspaceError('BUSY');
    if(old.revision!==expectedRevision)throw new WorkspaceError('WORKSPACE_CONFLICT');
    const next = supportedManifestSchema.parse({ ...old, revision: old.revision + 1, caseLabel: label,
      appVersion: this.appVersion, updatedAt: new Date().toISOString() });
    if(await exists(join(config,'versions',revisionName(next.revision))))throw new WorkspaceError('WORKSPACE_COLLISION');
    await writeRecord(this.transactionPath(id),{schemaVersion:1,kind:'configuration',workspaceId:id,previous:old.revision,next});
    await this.checkpoint('configuration:journal');
    await mkdir(lock);
    let committed=false;
    try {
      const current = await this.read(id, true);
      if (current.revision !== expectedRevision || current.revision !== old.revision) throw new WorkspaceError('WORKSPACE_CONFLICT');
      await this.commit(config, next, 'replace');
      committed=true;
      return summary(next);
    } finally { await rmdir(lock);if(committed)await this.finishImport(id); }
    });
  }

  private transactionPath(id:string):string { return join(this.internalRoot,id,'04_审计与恢复/.transaction.json'); }
  private creationPath(id:string):string { return join(this.internalRoot,`.creation-${id}.json`); }
  private async recoverCreations(broker:NativePathBroker, signal?:AbortSignal):Promise<number> {
    let count=await recoverV2Workspaces(broker,this.internalRoot,this.checkpoint,signal);
    if(this.productStoragePolicy)return count;
    for(const name of await readdir(this.internalRoot)) {
      signal?.throwIfAborted();
      const match=/^\.creation-([0-9a-f-]{36})\.json$/.exec(name);
      if(match && uuidSchema.safeParse(match[1]).success) {
        const record=await readRecord(join(this.internalRoot,name),creationSchema);
        if(record.manifest.workspaceId!==match[1])recoveryFailed();
        await this.finishCreation(broker,record);count++;
      } else if(/^\.\.creation-[0-9a-f-]{36}\.json\.[0-9a-f-]{36}\.tmp$/.test(name)) {
        // No durable intent means no external mutation was allowed yet.
        await removeOwned(broker,join(this.internalRoot,name),this.internalRoot);
      }
    }
    return count;
  }
  /** Passive legacy entry never repairs or deletes interrupted work. */
  async assertLegacyQuiescent(id:string):Promise<void>{
    if(!uuidSchema.safeParse(id).success)invalid();
    if(await this.hasActiveLeasesOrLocks(join(this.internalRoot,id)))recoveryFailed();
    if(await exists(this.creationPath(id)))recoveryFailed();
  }
  private async finishCreation(broker:NativePathBroker,record:z.infer<typeof creationSchema>):Promise<void> {
    const {manifest}=record,id=manifest.workspaceId,parent=dirname(manifest.publishRoot);
    if (manifest.revision !== 1 || !isCanonicalPublishRoot(manifest.publishRoot) || await isInsidePublishRoot(parent)) recoveryFailed();
    assertDisjoint(this.internalRoot,parent);await broker.inspect(parent,{identity:record.parentIdentity});
    const root=join(this.internalRoot,id),stage=join(parent,`.CaseRedactor.publish-staging-${id}`);
    const ensureDirectory=async(path:string)=>{if(!await exists(path))await mkdir(path,{mode:0o700});await plainDirectory(path);};
    const ensureFile=async(path:string,bytes:string)=>{
      await cleanAtomicTemps(broker,path);
      if(await exists(path)){if(!(await readPlainFile(path)).equals(Buffer.from(bytes)))recoveryFailed();}
      else await atomicWrite(path,bytes,'create');
    };
    await ensureDirectory(root);
    if((await readdir(root)).some(name=>!internalDirectories.includes(name)))recoveryFailed();
    for(const name of internalDirectories)await ensureDirectory(join(root,name));
    const config=join(root,internalDirectories[0]);await ensureDirectory(join(config,'versions'));
    const bytes=json(manifest);
    await ensureFile(join(config,'versions/00000001.json'),bytes);
    await ensureFile(join(config,'current.json'),json({schemaVersion:1,workspaceId:id,revision:1,manifestSha256:hash(bytes)}));
    await this.checkpoint('creation:configuration');
    if(await exists(manifest.publishRoot)) {
      if(!record.stageIdentity || await exists(stage))recoveryFailed();
      await broker.inspect(manifest.publishRoot,{identity:record.stageIdentity});
    } else {
      await ensureDirectory(stage);
      const info=await broker.inspect(stage,record.stageIdentity?{identity:record.stageIdentity}:{});
      if((await readdir(stage)).some(name=>!['current.json','versions'].includes(name) && !/^\.current\.json\.[0-9a-f-]{36}\.tmp$/.test(name)))recoveryFailed();
      await ensureDirectory(join(stage,'versions'));
      if((await readdir(join(stage,'versions'))).length)recoveryFailed();
      await ensureFile(join(stage,'current.json'),json({schemaVersion:1,releaseId:null,manifestSha256:null}));
      record={...record,stageIdentity:info.identity};
      await cleanAtomicTemps(broker,this.creationPath(id));await writeRecord(this.creationPath(id),record,'replace');
      await this.checkpoint('creation:staged');
      await broker.moveNew(stage,manifest.publishRoot,{identity:info.identity,anchor:parent,anchorIdentity:record.parentIdentity});
      await this.checkpoint('creation:published');
    }
    if(!record.stageIdentity)recoveryFailed();
    const publicationBinding={schemaVersion:1,workspaceId:id,
      parentIdentity:record.parentIdentity,rootIdentity:record.stageIdentity};
    await ensureFile(join(config,'publication-root.json'),json({payload:publicationBinding,
      sha256:hash(JSON.stringify(publicationBinding))}));
    await this.checkpoint('creation:publication-binding');
    await this.read(id);
    await cleanAtomicTemps(broker,this.creationPath(id));await removeOwned(broker,this.creationPath(id),this.internalRoot);
  }
  private async recoverCase(broker:NativePathBroker,id:string):Promise<number> {
    const root=await plainDirectory(join(this.internalRoot,id),false,undefined,broker);
    const journal=this.transactionPath(id);let count=0;
    await cleanAtomicTemps(broker,journal);
    if(await exists(journal)) {
      const record=await readRecord(journal,transactionSchema,path=>readPlainFile(path,broker));if(record.workspaceId!==id)recoveryFailed();
      const current=await this.read(id,true,broker),config=join(root,internalDirectories[0]);
      if(record.kind==='configuration') {
        const next=record.next;
        if(next.workspaceId!==id || next.revision!==record.previous+1 || current.publishRoot!==next.publishRoot || ![record.previous,next.revision].includes(current.revision))recoveryFailed();
        if (next.schemaVersion !== current.schemaVersion || (current.schemaVersion === 2 &&
            (next.schemaVersion !== 2 || !isDeepStrictEqual(current.storage, next.storage)))) recoveryFailed();
        const version=join(config,'versions',revisionName(next.revision));
        const versionIdentity=await exists(version)?(await broker.inspect(version)).identity:undefined;
        if(versionIdentity && hash(await readPlainFile(version,broker))!==hash(json(next)))recoveryFailed();
        if(current.revision===record.previous)await removeOwned(broker,version,root,versionIdentity);
        else if(hash(json(current))!==hash(json(next)))recoveryFailed();
        await cleanAtomicTemps(broker,version);await cleanAtomicTemps(broker,join(config,'current.json'));
        const lock=join(config,'.write-lock');
        if(await exists(lock)){await plainDirectory(lock,false,undefined,broker);if((await readdir(lock)).length)recoveryFailed();await removeOwned(broker,lock,root,undefined,true);}
      } else await recoverImport(broker,root,id,record.batchId,record.batchIdentity);
      await this.checkpoint('recovery:cleaned');
      await removeOwned(broker,journal,root);count++;
    }
    count+=await recoverPathLease(broker,root,id,async()=>{const current=await this.read(id,false,broker);return {publishRoot:current.publishRoot,
      ...(current.schemaVersion===2?{storage:{caseRoot:root,publishRoot:current.publishRoot,workspaceId:id,case:current.storage.case,publication:current.storage.publication}}:{})};});
    return count;
  }

  private async read(id: string, ownsLock = false, broker?:NativePathBroker): Promise<Manifest> {
    if (!uuidSchema.safeParse(id).success) invalid();
    const internal = await plainDirectory(this.internalRoot,false,undefined,broker);
    const root = join(internal, id); await plainDirectory(root,false,undefined,broker);
    for (const directory of internalDirectories) await plainDirectory(join(root,directory),false,undefined,broker);
    const config = join(root, internalDirectories[0]);
    if (!ownsLock && await exists(join(config, '.write-lock'))) throw new WorkspaceError('BUSY');
    const pointer = decode(await readPlainFile(join(config,'current.json'),broker), configurationPointerSchema);
    if (pointer.workspaceId !== id) invalid();
    const bytes = await readPlainFile(join(config,'versions',revisionName(pointer.revision)),broker);
    if (hash(bytes) !== pointer.manifestSha256) invalid();
    const manifest = decodeManifest(bytes);
    if (manifest.workspaceId !== id || manifest.revision !== pointer.revision) invalid();
    const publish = await plainDirectory(manifest.publishRoot,false,undefined,broker); assertDisjoint(internal, publish);
    if (manifest.schemaVersion === 2) {
      const verifier = broker ?? new NativePathBroker();
      try {
        await verifyV2Registration(verifier, root, manifest);
        const anchorIdentity = manifest.storage.publication.rootIdentity;
        const names = await verifier.listNames(publish, { identity: anchorIdentity });
        if (!names.includes('activation-v2') || !names.includes(PUBLISH_VERSIONS_DIRECTORY)) invalid();
        // WorkBuddy keeps its own state and drafts beside the release. Never traverse
        // these directories or treat their contents as published materials.
        const directories = new Set(['activation-v2', PUBLISH_VERSIONS_DIRECTORY, 'output', '.workbuddy']);
        for (const name of names) {
          if (name === 'publication-format.v2.json') continue; // already authenticated
          const directory = directories.has(name);
          if (!directory && name !== PUBLISH_ROOT_INSTRUCTIONS_NAME) invalid();
          const info = await verifier.inspect(join(publish, name), { anchor: publish, anchorIdentity });
          if (info.directory !== directory) invalid();
        }
      } catch (error) {
        if (error instanceof PathError && error.code === 'PATH_LINK') invalid();
        throw error;
      } finally { if (!broker) await verifier.close(); }
      return manifest;
    }
    if (await exists(join(root, 'storage-format.v2.json')) || await exists(join(internal, `.v2-creation-${id}`)) ||
        await exists(join(publish, 'publication-format.v2.json'))) throw new WorkspaceError('WORKSPACE_VERSION');
    // The Agent folder is the *publisher's* target, so what this layer can still
    // ask of it is that everything in it is something the publish layer writes:
    // the three names it declares and the two half-written strays a replace can
    // leave behind.  It is deliberately not "a pristine folder" any more - a case
    // that has been published holds a version, and one read that refused it would
    // make every published case unopenable.
    const allowed = new Set<string>([PUBLISH_POINTER_NAME, PUBLISH_VERSIONS_DIRECTORY,
      PUBLISH_ROOT_INSTRUCTIONS_NAME, ...PUBLISH_ROOT_STRAYS]);
    for (const name of await readdir(publish)) if (!allowed.has(name)) invalid();
    await plainDirectory(join(publish, PUBLISH_VERSIONS_DIRECTORY));
    // The pointer has two legal shapes, both declared by the contract that owns
    // the publish area: published (a number and a digest) and unpublished (the
    // same keys, both null, meaning nothing has been published here yet).  An
    // absent pointer is the third way of saying the latter, and is why its
    // absence is not tested for.  Whether the version the pointer names is whole
    // is the publisher's question and is asked there, not here: this layer reads
    // the folder, it does not adjudicate releases inside it.
    if (await exists(join(publish, PUBLISH_POINTER_NAME))) {
      decode(await readPlainFile(join(publish, PUBLISH_POINTER_NAME)), publishPointerSchema);
    }
    return manifest;
  }

  private async commit(config: string, manifest: Manifest, mode: 'create' | 'replace'): Promise<void> {
    const bytes = json(manifest);
    await atomicWrite(join(config, 'versions', revisionName(manifest.revision)), bytes, 'create',point=>this.checkpoint('configuration:version:'+point));
    await this.checkpoint('configuration:version');
    const pointer = configurationPointerSchema.parse({ schemaVersion: 1, workspaceId: manifest.workspaceId,
      revision: manifest.revision, manifestSha256: hash(bytes) });
    await atomicWrite(join(config, 'current.json'), json(pointer), mode,point=>this.checkpoint('configuration:pointer:'+point));
    await this.checkpoint('configuration:pointer');
  }
}
