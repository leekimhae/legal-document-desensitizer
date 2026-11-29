import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { NativePathBroker } from '../paths/native-broker.ts';
import { caseLabelSchema } from '../../shared/workspace-contract.ts';
import { ACTIVATION_PROTOCOL, CASE_RESOURCE_KEYS, canonicalBytes, formatBytes, parseFormat } from '../../shared/activation-contract.ts';
import { assertDisjoint, internalDirectories, plainDirectory, WorkspaceError } from './layout.ts';
import { exists } from './recovery-io.ts';
import { localPublishMinute } from '../../shared/publish-root.ts';
import { isCanonicalPublishRoot, isInsidePublishRoot } from './publish-root.ts';

const id = z.uuid().refine(value => value === value.toLowerCase());
const identity = z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const rootBinding = z.strictObject({ rootIdentity: identity, epochId: id, formatSha256: digest });
export const v2ManifestSchema = z.strictObject({
  schemaVersion: z.literal(2), dataVersion: z.literal(2), layoutVersion: z.literal(2),
  workspaceId: id, revision: z.number().int().min(1).max(99999999), caseLabel: caseLabelSchema,
  appVersion: z.string().regex(/^\d+\.\d+\.\d+$/), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  publishRoot: z.string().min(1).max(32767),
  storage: z.strictObject({ protocol: z.literal(ACTIVATION_PROTOCOL), case: rootBinding.extend({appendLedgerIdentity:identity}),
    publication: rootBinding.extend({ parentIdentity: identity }) }),
}).refine(value => value.storage.case.epochId !== value.storage.publication.epochId);
export type V2Manifest = z.infer<typeof v2ManifestSchema>;
export interface V2StorageContext {
  caseRoot: string; publishRoot: string; workspaceId: string;
  case: V2Manifest['storage']['case']; publication: V2Manifest['storage']['publication'];
}
type Checkpoint = (point: string) => Promise<void>;
const intentSchema = z.strictObject({ schemaVersion: z.literal(2), protocol: z.literal(ACTIVATION_PROTOCOL),
  workspaceId: id, caseLabel: caseLabelSchema, appVersion: v2ManifestSchema.shape.appVersion,
  createdAt: z.iso.datetime(), publishRoot: v2ManifestSchema.shape.publishRoot, internalIdentity: identity,
  parentIdentity: identity, caseEpochId: id, publicationEpochId: id,
  migrationOperationId:id.optional(),
}).refine(value => value.caseEpochId !== value.publicationEpochId);
const rootRecordSchema = z.strictObject({ schemaVersion: z.literal(2), workspaceId: id,
  predecessorDigest: digest, rootIdentity: identity });
const completeSchema = z.strictObject({ schemaVersion: z.literal(2), workspaceId: id,
  predecessorDigest: digest, manifestSha256: digest });
const sha = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
const bytesOf = (value: unknown): Buffer => Buffer.from(canonicalBytes(value));
const manifestBytes = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, null, 2) + '\n');
function recovery(): never { throw new WorkspaceError('WORKSPACE_RECOVERY'); }
function invalid(): never { throw new WorkspaceError('WORKSPACE_INVALID'); }
const journalPath = (internal: string, workspaceId: string): string => join(internal, `.v2-creation-${workspaceId}`);
const journalNames = ['intent.json', 'root.json', 'publication.json', 'complete.json'];
const migrationCompletionSchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:id,operationId:id,sourceWorkspaceId:id,
  provenanceSha256:digest,mappingHeadDigest:digest.nullable(),policyHeadDigest:digest.nullable(),verified:z.literal(true)})
  .refine(value=>value.workspaceId!==value.sourceWorkspaceId);
const migrationReadySchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:id,operationId:id,completionSha256:digest});
function parse<T>(bytes: Buffer, schema: z.ZodType<T>): T {
  if (bytes.length > 4096) recovery();
  try {
    const value = schema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)));
    if (!bytes.equals(bytesOf(value))) recovery();
    return value;
  } catch { recovery(); }
}
function formats(intent: z.infer<typeof intentSchema>) {
  const common = { schemaVersion: 2, protocol: ACTIVATION_PROTOCOL, workspaceId: intent.workspaceId };
  return {
    case: Buffer.from(formatBytes({ ...common, epochId: intent.caseEpochId, rootRole: 'case', resourceKeys: [...CASE_RESOURCE_KEYS] })),
    publication: Buffer.from(formatBytes({ ...common, epochId: intent.publicationEpochId, rootRole: 'publication', resourceKeys: ['publication'] })),
  };
}

/** Keeps checked immutable metadata open while later creation stages are written. */
class CreationFiles {
  private broker: NativePathBroker;
  private leases: string[] = [];
  constructor(broker: NativePathBroker) { this.broker = broker; }
  async read(path: string, anchor: string, anchorIdentity: string): Promise<Buffer | null> {
    const result = await this.broker.tryReadHeldFile(path, { anchor, anchorIdentity });
    if (!result.present) return null;
    this.leases.push(result.file.leaseId);
    if (sha(result.data) !== result.file.sha256) recovery();
    return result.data;
  }
  async ensure(path: string, bytes: Buffer, anchor: string, anchorIdentity: string): Promise<void> {
    let observed = await this.read(path, anchor, anchorIdentity);
    if (observed === null) {
      const made = await this.broker.createHeldFile(path, bytes, { anchor, anchorIdentity });
      try { if (made.sha256 !== sha(bytes) || made.bytes !== bytes.length) recovery(); }
      finally { await this.broker.releaseHeld(made.leaseId); }
      // The producer is RW. Reopen only after releasing it, then verify the exact
      // expected bytes before any dependent metadata is written.
      observed = await this.read(path, anchor, anchorIdentity);
    }
    if (observed === null || !observed.equals(bytes)) recovery();
  }
  async close(): Promise<void> {
    let failure: unknown;
    for (const lease of this.leases.reverse()) {
      try { await this.broker.releaseHeld(lease); } catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
  }
}
async function ensureDirectory(broker: NativePathBroker, path: string, root: string, rootIdentity: string): Promise<void> {
  const check = { anchor: root, anchorIdentity: rootIdentity };
  const info = await exists(path) ? await broker.inspect(path, check) : await broker.mkdir(path, check);
  if (!info.directory) recovery();
}
async function allowedNames(path: string, allowed: readonly string[]): Promise<void> {
  if ((await readdir(path)).some(name => !allowed.includes(name))) recovery();
}
async function emptyDirectory(path: string): Promise<void> { if ((await readdir(path)).length) recovery(); }

async function finish(broker: NativePathBroker, internal: string, journal: string, checkpoint: Checkpoint): Promise<V2Manifest> {
  const files = new CreationFiles(broker);
  try {
    const internalInfo = await broker.inspect(internal), grant = { anchor: internal, anchorIdentity: internalInfo.identity };
    await broker.inspect(journal, grant); await allowedNames(journal, journalNames);
    const intentBytes = await files.read(join(journal, 'intent.json'), internal, internalInfo.identity);
    if (!intentBytes) recovery();
    const intent = parse(intentBytes, intentSchema), workspaceId = intent.workspaceId;
    if (journal !== journalPath(internal, workspaceId) || intent.internalIdentity !== internalInfo.identity) recovery();
    const parent = dirname(intent.publishRoot), root = join(internal, workspaceId);
    if (!isCanonicalPublishRoot(intent.publishRoot) || await isInsidePublishRoot(parent)) recovery();
    assertDisjoint(internal, parent);
    await broker.inspect(parent, { identity: intent.parentIdentity });
    const completeBytes = await files.read(join(journal, 'complete.json'), internal, internalInfo.identity);
    if (completeBytes !== null) {
      const firstBytes = await files.read(join(root, '00_任务配置/versions/00000001.json'), internal, internalInfo.identity);
      if (!firstBytes) recovery();
      const first = v2ManifestSchema.parse(JSON.parse(firstBytes.toString('utf8')));
      await verifyRegistration(broker, root, first,!!intent.migrationOperationId);
      return first;
    }
    let rootBytes = await files.read(join(journal, 'root.json'), internal, internalInfo.identity);
    if (rootBytes === null) {
      if (await exists(root)) recovery(); // A name alone is not durable ownership proof.
      const made = await broker.mkdir(root, grant); await checkpoint('v2:root-created');
      rootBytes = bytesOf({ schemaVersion: 2, workspaceId, predecessorDigest: sha(intentBytes), rootIdentity: made.identity });
      await files.ensure(join(journal, 'root.json'), rootBytes, internal, internalInfo.identity);
    }
    const rootRecord = parse(rootBytes, rootRecordSchema);
    if (rootRecord.workspaceId !== workspaceId || rootRecord.predecessorDigest !== sha(intentBytes)) recovery();
    await broker.inspect(root, { ...grant, identity: rootRecord.rootIdentity }); await checkpoint('v2:root-bound');
    const format = formats(intent);
    await allowedNames(root, [...internalDirectories, 'storage-format.v2.json']);
    for (const directory of internalDirectories) await ensureDirectory(broker, join(root, directory), root, rootRecord.rootIdentity);
    const state = join(root, '04_审计与恢复/state-v2');
    await allowedNames(join(root, '04_审计与恢复'), ['state-v2']);
    await ensureDirectory(broker, state, root, rootRecord.rootIdentity);
    await allowedNames(state, ['operations', '.idempotency.append.v2.jsonl', '.idempotency.v2.jsonl', ...CASE_RESOURCE_KEYS]);
    const appendPath=join(state,'.idempotency.append.v2.jsonl');
    await files.ensure(appendPath,Buffer.alloc(0),root,rootRecord.rootIdentity);
    await files.ensure(join(state,'.idempotency.v2.jsonl'),Buffer.alloc(0),root,rootRecord.rootIdentity);
    const appendInfo=await broker.inspect(appendPath,{anchor:root,anchorIdentity:rootRecord.rootIdentity});
    await ensureDirectory(broker, join(state, 'operations'), root, rootRecord.rootIdentity); await emptyDirectory(join(state, 'operations'));
    for (const resource of CASE_RESOURCE_KEYS) {
      const path = join(state, resource); await ensureDirectory(broker, path, root, rootRecord.rootIdentity);
      await allowedNames(path, ['objects', 'successors']);
      for (const name of ['objects', 'successors']) {
        await ensureDirectory(broker, join(path, name), root, rootRecord.rootIdentity); await emptyDirectory(join(path, name));
      }
    }
    const config = join(root, '00_任务配置');
    await allowedNames(config, ['versions', 'current.json', 'publication-root.json']);
    await ensureDirectory(broker, join(config, 'versions'), root, rootRecord.rootIdentity);
    await allowedNames(join(config, 'versions'), ['00000001.json']);
    for (const directory of internalDirectories.filter(name => !['00_任务配置', '04_审计与恢复'].includes(name)))
      await emptyDirectory(join(root, directory));
    await files.ensure(join(root, 'storage-format.v2.json'), format.case, root, rootRecord.rootIdentity);

    let publicationBytes = await files.read(join(journal, 'publication.json'), internal, internalInfo.identity);
    if (publicationBytes === null) {
      if (await exists(intent.publishRoot)) recovery();
      const made = await broker.mkdir(intent.publishRoot, { anchor: parent, anchorIdentity: intent.parentIdentity });
      await checkpoint('v2:publication-created');
      publicationBytes = bytesOf({ schemaVersion: 2, workspaceId, predecessorDigest: sha(rootBytes), rootIdentity: made.identity });
      await files.ensure(join(journal, 'publication.json'), publicationBytes, internal, internalInfo.identity);
    }
    const publication = parse(publicationBytes, rootRecordSchema);
    if (publication.workspaceId !== workspaceId || publication.predecessorDigest !== sha(rootBytes)) recovery();
    await broker.inspect(intent.publishRoot, { identity: publication.rootIdentity, anchor: parent, anchorIdentity: intent.parentIdentity });
    await checkpoint('v2:publication-bound');
    await allowedNames(intent.publishRoot, ['versions', 'activation-v2', 'publication-format.v2.json']);
    await ensureDirectory(broker, join(intent.publishRoot, 'versions'), intent.publishRoot, publication.rootIdentity);
    await emptyDirectory(join(intent.publishRoot, 'versions'));
    const activation = join(intent.publishRoot, 'activation-v2');
    await ensureDirectory(broker, activation, intent.publishRoot, publication.rootIdentity); await allowedNames(activation, ['successors', 'operations']);
    for (const name of ['successors', 'operations']) {
      await ensureDirectory(broker, join(activation, name), intent.publishRoot, publication.rootIdentity); await emptyDirectory(join(activation, name));
    }
    await files.ensure(join(intent.publishRoot, 'publication-format.v2.json'), format.publication, intent.publishRoot, publication.rootIdentity);
    const manifest = v2ManifestSchema.parse({ schemaVersion: 2, dataVersion: 2, layoutVersion: 2,
      workspaceId, revision: 1, caseLabel: intent.caseLabel, appVersion: intent.appVersion,
      createdAt: intent.createdAt, updatedAt: intent.createdAt, publishRoot: intent.publishRoot,
      storage: { protocol: ACTIVATION_PROTOCOL,
        case: { rootIdentity: rootRecord.rootIdentity, epochId: intent.caseEpochId, formatSha256: sha(format.case),appendLedgerIdentity:appendInfo.identity },
        publication: { rootIdentity: publication.rootIdentity, parentIdentity: intent.parentIdentity,
          epochId: intent.publicationEpochId, formatSha256: sha(format.publication) } } });
    const encoded = manifestBytes(manifest);
    await files.ensure(join(config, 'versions/00000001.json'), encoded, root, rootRecord.rootIdentity);
    await files.ensure(join(config, 'current.json'), manifestBytes({ schemaVersion: 1, workspaceId, revision: 1,
      manifestSha256: sha(encoded) }), root, rootRecord.rootIdentity);
    const binding = { schemaVersion: 1, workspaceId, parentIdentity: intent.parentIdentity, rootIdentity: publication.rootIdentity };
    await files.ensure(join(config, 'publication-root.json'), manifestBytes({ payload: binding, sha256: sha(JSON.stringify(binding)) }), root, rootRecord.rootIdentity);
    await checkpoint('v2:registration');
    await files.ensure(join(journal, 'complete.json'), bytesOf({ schemaVersion: 2, workspaceId,
      predecessorDigest: sha(publicationBytes), manifestSha256: sha(encoded) }), internal, internalInfo.identity);
    await verifyRegistration(broker, root, manifest,!!intent.migrationOperationId); await checkpoint('v2:complete');
    return manifest;
  } finally { await files.close(); }
}

export async function createV2Workspace(broker: NativePathBroker, internal: string, publishParent: string,
  label: string, appVersion: string, checkpoint: Checkpoint,migrationOperationId?:string,migrationWorkspaceId?:string): Promise<V2Manifest> {
  if(migrationWorkspaceId&&(!migrationOperationId||!id.safeParse(migrationWorkspaceId).success))invalid();
  const caseLabel = caseLabelSchema.parse(label), parent = await plainDirectory(publishParent);
  if (await isInsidePublishRoot(parent)) invalid();
  assertDisjoint(internal, parent);
  const internalInfo = await broker.inspect(internal), parentInfo = await broker.inspect(parent);
  const createdAt = new Date();
  const publishRoot = join(parent, localPublishMinute(createdAt));
  if (await exists(publishRoot)) throw new WorkspaceError('WORKSPACE_COLLISION');
  const workspaceId = migrationWorkspaceId??randomUUID(), journal = journalPath(internal, workspaceId);
  const intent = intentSchema.parse({ schemaVersion: 2, protocol: ACTIVATION_PROTOCOL, workspaceId, caseLabel, appVersion,
    createdAt: createdAt.toISOString(), publishRoot, internalIdentity: internalInfo.identity,
    parentIdentity: parentInfo.identity, caseEpochId: randomUUID(), publicationEpochId: randomUUID(),
    ...(migrationOperationId?{migrationOperationId}:{} ) });
  const info = await broker.mkdir(journal, { anchor: internal, anchorIdentity: internalInfo.identity });
  await broker.atomicWrite(join(journal, 'intent.json'), bytesOf(intent), { mode: 'create', anchor: journal, anchorIdentity: info.identity });
  await checkpoint('v2:intent');
  return finish(broker, internal, journal, checkpoint);
}

export async function recoverV2Workspaces(broker: NativePathBroker, internal: string, checkpoint: Checkpoint, signal?: AbortSignal): Promise<number> {
  let recovered = 0;
  for (const name of await readdir(internal)) {
    signal?.throwIfAborted();
    const match = /^\.v2-creation-([0-9a-f-]{36})$/.exec(name);
    if (!match || !id.safeParse(match[1]).success) continue;
    const journal = join(internal, name);
    // Completed origins are retained for the target's read-time verification.
    // They are not recovery jobs, nor dependencies of unrelated workspaces.
    if (await exists(join(journal, 'complete.json'))) continue;
    signal?.throwIfAborted();
    try { await finish(broker, internal, journal, checkpoint); }
    catch { recovery(); }
    recovered++;
  }
  return recovered;
}

export async function createV2MigrationCandidate(broker:NativePathBroker,internal:string,publishParent:string,label:string,
  appVersion:string,operationId:string,checkpoint:Checkpoint,workspaceId?:string):Promise<V2Manifest>{
  id.parse(operationId);if(workspaceId)id.parse(workspaceId);
  return createV2Workspace(broker,internal,publishParent,label,appVersion,checkpoint,operationId,workspaceId);
}
export async function verifyV2Registration(broker: NativePathBroker, caseRoot: string, supplied: V2Manifest): Promise<V2StorageContext> {
  return verifyRegistration(broker,caseRoot,supplied,false);
}

/** Read the original binding without requiring the external volume or its format marker. */
export async function registeredV2PublishRoot(broker: NativePathBroker, internal: string, workspaceId: string): Promise<string> {
  const anchor = await broker.inspect(internal), journal = journalPath(internal, workspaceId);
  const files = new CreationFiles(broker);
  try {
    const records = [];
    for (const name of journalNames) records.push(await files.read(join(journal, name), internal, anchor.identity));
    const [intentBytes, rootBytes, publicationBytes, completeBytes] = records;
    if (!intentBytes) invalid();
    const intent = parse(intentBytes, intentSchema);
    if (intent.workspaceId !== workspaceId || intent.internalIdentity !== anchor.identity || !isCanonicalPublishRoot(intent.publishRoot)) invalid();
    const root = rootBytes && parse(rootBytes, rootRecordSchema);
    const publication = publicationBytes && parse(publicationBytes, rootRecordSchema);
    const complete = completeBytes && parse(completeBytes, completeSchema);
    for (const [link, previous] of [[root, intentBytes], [publication, rootBytes], [complete, publicationBytes]] as const) {
      if (link && (!previous || link.workspaceId !== workspaceId || link.predecessorDigest !== sha(previous))) invalid();
    }
    // Before completion, also reserve the intended path. Once the initial manifest
    // exists, it must agree with the journal even if an interrupted run has no seal yet.
    const firstPath = join(internal, workspaceId, '00_任务配置/versions/00000001.json');
    if (complete || await exists(firstPath)) {
      if (!root || !publication) invalid();
      const bytes = await files.read(firstPath, internal, anchor.identity);
      if (!bytes || (complete && complete.manifestSha256 !== sha(bytes))) invalid();
      const first = v2ManifestSchema.parse(JSON.parse(bytes.toString('utf8')));
      if (first.revision !== 1 || first.workspaceId !== workspaceId || first.publishRoot !== intent.publishRoot ||
          first.storage.case.rootIdentity !== root.rootIdentity || first.storage.publication.rootIdentity !== publication.rootIdentity ||
          first.storage.publication.parentIdentity !== intent.parentIdentity || first.storage.case.epochId !== intent.caseEpochId ||
          first.storage.publication.epochId !== intent.publicationEpochId) invalid();
    }
    return intent.publishRoot;
  } finally { await files.close(); }
}
export async function isPendingV2Migration(broker:NativePathBroker,internal:string,workspaceId:string):Promise<boolean>{
  const journal=journalPath(internal,workspaceId);
  if(!await exists(join(journal,'intent.json')))return false;
  const anchor=await broker.inspect(internal),intent=parse(await broker.read(join(journal,'intent.json'),
    {anchor:internal,anchorIdentity:anchor.identity}),intentSchema);
  if(intent.workspaceId!==workspaceId||intent.internalIdentity!==anchor.identity)invalid();
  return !!intent.migrationOperationId&&!await exists(join(journal,'migration-ready.json'));
}
async function verifyRegistration(broker: NativePathBroker, caseRoot: string, supplied: V2Manifest,allowPendingMigration:boolean): Promise<V2StorageContext> {
  const files = new CreationFiles(broker);
  try {
    const manifest = v2ManifestSchema.parse(supplied), internal = dirname(caseRoot);
    if (join(internal, manifest.workspaceId) !== caseRoot || !isCanonicalPublishRoot(manifest.publishRoot)) invalid();
    const internalInfo = await broker.inspect(internal), journal = journalPath(internal, manifest.workspaceId);
    await broker.inspect(journal, { anchor: internal, anchorIdentity: internalInfo.identity }); await allowedNames(journal, [...journalNames,'migration-complete.json','migration-ready.json']);
    const data: Buffer[] = [];
    for (const name of journalNames) {
      const bytes = await files.read(join(journal, name), internal, internalInfo.identity); if (!bytes) invalid(); data.push(bytes);
    }
    const intent = parse(data[0], intentSchema), root = parse(data[1], rootRecordSchema), publication = parse(data[2], rootRecordSchema), complete = parse(data[3], completeSchema);
    const migration=await files.read(join(journal,'migration-complete.json'),internal,internalInfo.identity);
    const ready=await files.read(join(journal,'migration-ready.json'),internal,internalInfo.identity);
    if(!intent.migrationOperationId&&(migration||ready))invalid();
    if(intent.migrationOperationId){
      if((!migration||!ready)&&!allowPendingMigration)invalid();
      if(ready){const value=parse(ready,migrationReadySchema);if(!migration||value.workspaceId!==manifest.workspaceId||
        value.operationId!==intent.migrationOperationId||value.completionSha256!==sha(migration))invalid();}
      if(migration){const proof=parse(migration,migrationCompletionSchema);
        if(proof.workspaceId!==manifest.workspaceId||proof.operationId!==intent.migrationOperationId)invalid();
        const provenance=await files.read(join(caseRoot,'04_审计与恢复/migration/provenance.json'),caseRoot,manifest.storage.case.rootIdentity);
        if(!provenance||sha(provenance)!==proof.provenanceSha256)invalid();}
    }
    if ([intent, root, publication, complete].some(value => value.workspaceId !== manifest.workspaceId) ||
        intent.internalIdentity !== internalInfo.identity || root.predecessorDigest !== sha(data[0]) ||
        publication.predecessorDigest !== sha(data[1]) || complete.predecessorDigest !== sha(data[2]) ||
        root.rootIdentity !== manifest.storage.case.rootIdentity || publication.rootIdentity !== manifest.storage.publication.rootIdentity ||
        intent.parentIdentity !== manifest.storage.publication.parentIdentity || intent.publishRoot !== manifest.publishRoot ||
        intent.caseEpochId !== manifest.storage.case.epochId || intent.publicationEpochId !== manifest.storage.publication.epochId) invalid();
    const firstBytes = await files.read(join(caseRoot, '00_任务配置/versions/00000001.json'), internal, internalInfo.identity);
    if (!firstBytes || sha(firstBytes) !== complete.manifestSha256) invalid();
    const first = v2ManifestSchema.parse(JSON.parse(firstBytes.toString('utf8')));
    if (first.revision !== 1 || first.workspaceId !== manifest.workspaceId || !isDeepStrictEqual(first.storage, manifest.storage)) invalid();
    await broker.inspect(caseRoot, { identity: root.rootIdentity, anchor: internal, anchorIdentity: internalInfo.identity });
    const parent = dirname(manifest.publishRoot); assertDisjoint(internal, parent);
    await broker.inspect(parent, { identity: intent.parentIdentity });
    await broker.inspect(manifest.publishRoot, { identity: publication.rootIdentity, anchor: parent, anchorIdentity: intent.parentIdentity });
    for (const [rootPath, name, bound, role] of [[caseRoot, 'storage-format.v2.json', manifest.storage.case, 'case'],
      [manifest.publishRoot, 'publication-format.v2.json', manifest.storage.publication, 'publication']] as const) {
      const bytes = await files.read(join(rootPath, name), rootPath, bound.rootIdentity);
      if (!bytes || sha(bytes) !== bound.formatSha256) invalid();
      const format = parseFormat(bytes);
      if (format.workspaceId !== manifest.workspaceId || format.epochId !== bound.epochId || format.rootRole !== role) invalid();
    }
    return { caseRoot, publishRoot: manifest.publishRoot, workspaceId: manifest.workspaceId,
      case: structuredClone(manifest.storage.case), publication: structuredClone(manifest.storage.publication) };
  } catch { invalid(); }
  finally { await files.close(); }
}

/** The only migration registration step. Called after both target authentication
 * and source/target byte verification; interrupted candidates stay unusable. */
export async function completeV2Migration(broker:NativePathBroker,caseRoot:string,manifest:V2Manifest,raw:z.infer<typeof migrationCompletionSchema>,leases:string[]=[],finalize:()=>Promise<void>=async()=>{}):Promise<void>{
  const proof=migrationCompletionSchema.parse(raw),context=await verifyRegistration(broker,caseRoot,manifest,true);
  const internal=dirname(caseRoot),info=await broker.inspect(internal),journal=journalPath(internal,manifest.workspaceId);
  const intent=parse(await broker.read(join(journal,'intent.json'),{anchor:internal,anchorIdentity:info.identity}),intentSchema);
  if(!intent.migrationOperationId||intent.migrationOperationId!==proof.operationId||proof.workspaceId!==context.workspaceId)invalid();
  const provenance=await broker.tryReadHeldFile(join(caseRoot,'04_审计与恢复/migration/provenance.json'),{anchor:caseRoot,anchorIdentity:context.case.rootIdentity});
  if(!provenance.present)invalid();
  try{if(sha(provenance.data)!==proof.provenanceSha256)invalid();
    const complete=await broker.activateHeld(join(journal,'migration-complete.json'),bytesOf(proof),
      {anchor:internal,anchorIdentity:info.identity,leases:[...leases,provenance.file.leaseId]});
    await broker.releaseHeld(complete.leaseId);
    await finalize();
    const ready=await broker.activateHeld(join(journal,'migration-ready.json'),bytesOf({schemaVersion:1,workspaceId:manifest.workspaceId,
      operationId:proof.operationId,completionSha256:sha(bytesOf(proof))}),{anchor:internal,anchorIdentity:info.identity,leases:[provenance.file.leaseId]});
    await broker.releaseHeld(ready.leaseId);
  }finally{await broker.releaseHeld(provenance.file.leaseId);}
  await verifyV2Registration(broker,caseRoot,manifest);
}
