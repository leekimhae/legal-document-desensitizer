import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { CASE_CONTAINER_MAX_BYTES } from '../../shared/case-storage-limits.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { verifyContainer, type CommitContainer } from './commit-container.ts';
import { generationIdSchema, recordGenerationOwnership } from './generation-recovery.ts';
import {
  ACTIVATION_MAX_CHAIN, ACTIVATION_PROTOCOL, ActivationError, CASE_RESOURCE_KEYS, actionResource,
  formatBytes, parseActivation, parseFormat, recordBytes,
  type ActivationRecord, type CaseResourceKey,
} from '../../shared/activation-contract.ts';

const sha = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
const FORMAT_NAME = 'storage-format.v2.json';
const statePath = (root: string): string => join(root, '04_审计与恢复', 'state-v2');
export const genesisDigest = (anchorBytes: Uint8Array, resource: CaseResourceKey): string =>
  sha(`WB05-GENESIS\n${sha(anchorBytes)}\n${resource}`);

export interface GenerationHead {
  leaseId: string; headDigest: string; sequence: number; epochId: string;
  bytes: Buffer | null; object: ActivationRecord['object'] | null;
}
interface HeadState extends GenerationHead {
  resource: CaseResourceKey; heldIds: string[]; objectDigest: string | null;
  history: Array<{headDigest:string;record:ActivationRecord}>;
}
export interface CommittedGeneration {
  headDigest: string; sequence: number; generationId: string; objectPath: string; activationPath: string;
}

/** Dedicated Main session. This layer does not own business idempotency or enable v2 workspaces. */
export class CaseGenerationStore {
  private heads = new Map<string, HeadState>();
  private broker: NativePathBroker;
  private root: string;
  private workspaceId: string;
  private identity: string;
  readonly formatSha256: string;
  private constructor(broker: NativePathBroker, root: string, workspaceId: string, identity: string, formatSha256: string) {
    this.broker = broker; this.root = root; this.workspaceId = workspaceId;
    this.identity = identity; this.formatSha256 = formatSha256;
  }
  private check() { return { anchor: this.root, anchorIdentity: this.identity }; }

  static async createEmpty(broker: NativePathBroker, root: string, workspaceId: string): Promise<CaseGenerationStore> {
    const bytes = Buffer.from(formatBytes({ schemaVersion: 2, protocol: ACTIVATION_PROTOCOL,
      workspaceId, epochId: randomUUID(), rootRole: 'case', resourceKeys: [...CASE_RESOURCE_KEYS] }));
    const info = await broker.inspect(root);
    if (!info.directory || (await readdir(root)).length !== 0) throw new ActivationError('FORMAT_UNSUPPORTED');
    const check = { anchor: root, anchorIdentity: info.identity };
    await broker.mkdir(join(root, '04_审计与恢复'), check);
    await broker.mkdir(statePath(root), check);
    await broker.mkdir(join(statePath(root), 'operations'), check);
    for (const resource of CASE_RESOURCE_KEYS) {
      const path = join(statePath(root), resource);
      await broker.mkdir(path, check);
      await broker.mkdir(join(path, 'objects'), check);
      await broker.mkdir(join(path, 'successors'), check);
    }
    await broker.atomicWrite(join(root, FORMAT_NAME), bytes, { ...check, mode: 'create' });
    return new CaseGenerationStore(broker, root, workspaceId, info.identity, sha(bytes));
  }
  static async open(broker: NativePathBroker, root: string, workspaceId: string,
    identity: string, expectedFormatSha256: string): Promise<CaseGenerationStore> {
    const info = await broker.inspect(root, { identity });
    if (!info.directory || !/^[0-9a-f]{64}$/.test(expectedFormatSha256)) throw new ActivationError('FORMAT_UNSUPPORTED');
    // The caller must retain this binding in its workspace registration; do not derive it from an untrusted new anchor.
    return new CaseGenerationStore(broker, root, workspaceId, identity, expectedFormatSha256);
  }
  private async release(ids: string[]): Promise<void> {
    let error: unknown;
    for (const id of [...ids].reverse()) {
      try { await this.broker.releaseHeld(id); } catch (failure) { error ??= failure; }
    }
    if (error) throw error;
  }
  async releaseHead(leaseId: string): Promise<void> {
    const state = this.heads.get(leaseId); if (!state) return;
    this.heads.delete(leaseId); await this.release(state.heldIds);
  }
  async resolveHead(resource: CaseResourceKey): Promise<GenerationHead> {
    if (!(CASE_RESOURCE_KEYS as readonly string[]).includes(resource)) throw new ActivationError('ACTIVATION_INVALID');
    const heldIds: string[] = [];
    try {
      const anchor = await this.broker.tryReadHeldFile(join(this.root, FORMAT_NAME), this.check());
      if (!anchor.present) throw new ActivationError('FORMAT_UNSUPPORTED');
      heldIds.push(anchor.file.leaseId);
      if (anchor.file.sha256 !== this.formatSha256 || sha(anchor.data) !== anchor.file.sha256)
        throw new ActivationError('FORMAT_UNSUPPORTED');
      const format = parseFormat(anchor.data);
      if (format.rootRole !== 'case' || format.workspaceId !== this.workspaceId) throw new ActivationError('FORMAT_UNSUPPORTED');
      let headDigest = genesisDigest(anchor.data, resource), sequence = 0;
      const history:HeadState['history']=[];
      let current: ActivationRecord | null = null, previousObjectDigest: string | null = null;
      for (;;) {
        const path = join(statePath(this.root), resource, 'successors', `next-${headDigest}.json`);
        const next = await this.broker.tryReadHeldFile(path, this.check());
        if (!next.present) break;
        heldIds.push(next.file.leaseId);
        if (sha(next.data) !== next.file.sha256) throw new ActivationError('ACTIVATION_INVALID');
        if (sequence >= ACTIVATION_MAX_CHAIN) throw new ActivationError('CHAIN_LIMIT');
        const record = parseActivation(next.data);
        if (record.workspaceId !== format.workspaceId || record.epochId !== format.epochId ||
            record.resourceKey !== resource || record.predecessorDigest !== headDigest || record.sequence !== sequence + 1 ||
            record.object.kind !== 'container') throw new ActivationError('ACTIVATION_INVALID');
        previousObjectDigest = current?.object.kind === 'container' ? current.object.sha256 : null;
        current = record; headDigest = next.file.sha256; sequence = record.sequence;
        history.push({headDigest,record});
      }
      let bytes: Buffer | null = null, objectDigest: string | null = null;
      if (current) {
        if (current.object.kind !== 'container') throw new ActivationError('ACTIVATION_INVALID');
        const path = join(statePath(this.root), resource, 'objects', current.object.generationId, 'container.json');
        const object = await this.broker.tryReadHeldFile(path, { ...this.check(), maxBytes: CASE_CONTAINER_MAX_BYTES });
        if (!object.present) throw new ActivationError('OBJECT_INCOMPLETE');
        heldIds.push(object.file.leaseId);
        if (object.file.sha256 !== current.object.sha256 || sha(object.data) !== object.file.sha256 || object.file.bytes !== current.object.bytes)
          throw new ActivationError('OBJECT_INCOMPLETE');
        const verified = verifyContainer(object.data);
        if (!verified.ok || verified.container.action !== current.object.containerAction ||
            verified.container.operationId !== current.operationId || verified.container.requestDigest !== current.requestDigest ||
            verified.container.preStateDigest !== previousObjectDigest) throw new ActivationError('OBJECT_INCOMPLETE');
        bytes = object.data; objectDigest = object.file.sha256;
      }
      const leaseId = randomUUID();
      const state: HeadState = { leaseId, headDigest, sequence, epochId: format.epochId,
        bytes, object: current?.object ?? null, heldIds, resource, objectDigest, history };
      this.heads.set(leaseId, state);
      return { leaseId, headDigest, sequence, epochId: state.epochId,
        bytes: bytes === null ? null : Buffer.from(bytes), object: state.object ? structuredClone(state.object) : null };
    } catch (error) {
      await this.release(heldIds); throw error;
    }
  }
  activationHistory(leaseId:string):HeadState['history'] {
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    return structuredClone(state.history);
  }
  retainedLeaseIds(leaseId:string):string[]{
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');return [...state.heldIds];
  }
  async readActivatedSuccessor(leaseId:string,predecessorDigest:string):Promise<
    {record:ActivationRecord;headDigest:string;bytes:Buffer;container:CommitContainer;predecessorBytes:number|null}|null> {
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    const index=state.history.findIndex(entry=>entry.record.predecessorDigest===predecessorDigest);
    if(index<0){if(state.headDigest===predecessorDigest)return null;throw new ActivationError('ACTIVATION_INVALID');}
    const entry=state.history[index],object=entry.record.object;
    if(object.kind!=='container')throw new ActivationError('ACTIVATION_INVALID');
    const path=join(statePath(this.root),state.resource,'objects',object.generationId,'container.json');
    const read=await this.broker.tryReadHeldFile(path,{...this.check(),maxBytes:CASE_CONTAINER_MAX_BYTES});
    if(!read.present)throw new ActivationError('OBJECT_INCOMPLETE');state.heldIds.push(read.file.leaseId);
    if(read.file.sha256!==object.sha256)throw new ActivationError('OBJECT_INCOMPLETE');
    const bytes=read.data;
    const prior=index?state.history[index-1].record.object:null;
    const verified=verifyContainer(bytes);
    if(bytes.length!==object.bytes||!verified.ok||verified.artifactDigest!==object.sha256||
      verified.container.action!==object.containerAction||verified.container.operationId!==entry.record.operationId||
      verified.container.requestDigest!==entry.record.requestDigest||verified.container.preStateDigest!==(prior?.kind==='container'?prior.sha256:null))
      throw new ActivationError('OBJECT_INCOMPLETE');
    return {...structuredClone(entry),bytes,container:verified.container,predecessorBytes:prior?.kind==='container'?prior.bytes:null};
  }
  async commitContainerGeneration(leaseId: string, supplied: Buffer, metadata: { tokenDigest: string;generationId?:string;
    checkpoint?:(phase:string)=>Promise<void> }): Promise<CommittedGeneration> {
    const state = this.heads.get(leaseId);
    if (!state) throw new ActivationError('STATE_CONFLICT');
    // Claim before the first await: neither a duplicate commit nor releaseHead
    // may dispose protection owned by this in-flight operation.
    this.heads.delete(leaseId);
    let activationStarted = false;
    let candidate: { directory: string; directoryIdentity: string; path: string;
      identity?: string; leaseId?: string;ownership?:Awaited<ReturnType<typeof recordGenerationOwnership>> } | undefined;
    try {
      const bytes = Buffer.from(supplied), verdict = verifyContainer(bytes);
      if (!verdict.ok || actionResource(verdict.container.action) !== state.resource || !/^[0-9a-f]{64}$/.test(metadata.tokenDigest))
        throw new ActivationError('ACTIVATION_INVALID');
      if (verdict.container.preStateDigest !== state.objectDigest) throw new ActivationError('STATE_CONFLICT');
      if(metadata.generationId!==undefined&&!generationIdSchema.safeParse(metadata.generationId).success)throw new ActivationError('ACTIVATION_INVALID');
      if (state.sequence >= ACTIVATION_MAX_CHAIN) throw new ActivationError('CHAIN_LIMIT');
      const generationId = metadata.generationId ?? randomUUID();
      const objectDirectory = join(statePath(this.root), state.resource, 'objects', generationId);
      const directory = await this.broker.mkdir(objectDirectory, this.check());
      const objectPath = join(objectDirectory, 'container.json');
      candidate = { directory: objectDirectory, directoryIdentity: directory.identity, path: objectPath };
      const object = await this.broker.createHeldFile(objectPath, bytes, {
        anchor: objectDirectory, anchorIdentity: directory.identity, maxBytes: CASE_CONTAINER_MAX_BYTES,
      });
      state.heldIds.push(object.leaseId);
      candidate.identity = object.identity; candidate.leaseId = object.leaseId;
      if (object.sha256 !== sha(bytes)) throw new ActivationError('OBJECT_INCOMPLETE');
      await metadata.checkpoint?.('generation:object');
      // Explicit planned generations carry durable cleanup provenance. Old
      // low-level callers retain their existing random-generation behavior.
      if(metadata.generationId!==undefined){
        candidate.ownership=await recordGenerationOwnership(this.broker,this.root,this.identity,{
          workspaceId:this.workspaceId,epochId:state.epochId,resourceKey:state.resource,predecessorDigest:state.headDigest,
          operationId:verdict.container.operationId,generationId,tokenDigest:metadata.tokenDigest,
          requestDigest:verdict.container.requestDigest,objectSha256:object.sha256,objectBytes:object.bytes,
        },directory.identity,object.identity);
        state.heldIds.push(candidate.ownership.leaseId);
      }
      await metadata.checkpoint?.('generation:ownership');
      const record = Buffer.from(recordBytes({ schemaVersion: 2, protocol: ACTIVATION_PROTOCOL,
        workspaceId: this.workspaceId, epochId: state.epochId, resourceKey: state.resource,
        sequence: state.sequence + 1, predecessorDigest: state.headDigest, operationId: verdict.container.operationId,
        tokenDigest: metadata.tokenDigest, requestDigest: verdict.container.requestDigest,
        object: { kind: 'container', generationId, bytes: object.bytes, sha256: object.sha256,
          containerAction: verdict.container.action } }));
      const activationPath = join(statePath(this.root), state.resource, 'successors', `next-${state.headDigest}.json`);
      activationStarted = true;
      const activated = await this.broker.activateHeld(activationPath, record, { ...this.check(), leases: state.heldIds });
      state.heldIds.push(activated.leaseId);
      if (activated.sha256 !== sha(record)) throw new ActivationError('OUTCOME_UNCERTAIN');
      await metadata.checkpoint?.('generation:activated');
      return { headDigest: activated.sha256, sequence: state.sequence + 1, generationId, objectPath, activationPath };
    } catch (error) {
      const collision = error instanceof PathError && error.code === 'PATH_COLLISION';
      if (candidate && (!activationStarted || collision)) {
        // Only an unactivated object this call created can be removed. An uncertain
        // rename may have committed, so that path is deliberately retained.
        if (candidate.leaseId) {
          state.heldIds = state.heldIds.filter(id => id !== candidate!.leaseId);
          await this.broker.releaseHeld(candidate.leaseId);
        }
        if (candidate.identity) await this.broker.remove(candidate.path, {
          identity: candidate.identity, anchor: candidate.directory, anchorIdentity: candidate.directoryIdentity,
        });
        await this.broker.remove(candidate.directory, { ...this.check(), identity: candidate.directoryIdentity }, true);
        if(candidate.ownership){const owner=candidate.ownership;
          state.heldIds=state.heldIds.filter(id=>id!==owner.leaseId);await this.broker.releaseHeld(owner.leaseId);
          await this.broker.remove(owner.path,{...this.check(),identity:owner.identity});
          await this.broker.remove(owner.directory,{...this.check(),identity:owner.directoryIdentity},true);}
      }
      if (collision) throw new ActivationError('STATE_CONFLICT');
      if (activationStarted && !(error instanceof ActivationError)) throw new ActivationError('OUTCOME_UNCERTAIN');
      throw error;
    } finally { await this.release(state.heldIds); }
  }
}
