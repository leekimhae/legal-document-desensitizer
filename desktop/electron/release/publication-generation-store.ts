import {createHash,randomUUID} from 'node:crypto';
import { PUBLISH_MAX_MANIFEST_BYTES, PUBLISH_MAX_OWNERSHIP_BYTES } from '../../shared/publication-limits.ts';
import {join,relative,isAbsolute} from 'node:path';
import {z} from 'zod';
import {NativePathBroker,type HeldFile} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {ACTIVATION_MAX_CHAIN,ACTIVATION_PROTOCOL,ActivationError,parseFormat,parseActivation,recordBytes,
  canonicalBytes,type ActivationRecord} from '../../shared/activation-contract.ts';
import {parsePublicationManifest,publicationManifestBytes} from './publication-manifest.ts';
import type {PublicationManifest} from '../../shared/publication-generation-contract.ts';
import {holdPublicationMaterials,verifyPublicationNames,type PublicationMaterials} from './publication-snapshot.ts';
import {strictJson} from '../ipc/strict-json.ts';
import {parsePublicationOwnership} from './publication-ownership.ts';
import {exists} from '../workspace/recovery-io.ts';
import {publicationManifestSchema} from '../../shared/publication-generation-contract.ts';

const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const metadataSchema=z.strictObject({operationId:z.uuid(),tokenDigest:z.string().regex(/^[a-f0-9]{64}$/),requestDigest:z.string().regex(/^[a-f0-9]{64}$/)});
type Metadata=z.infer<typeof metadataSchema>;
export interface PublicationCandidateBinding{operationId:string;releaseId:string;predecessorDigest:string;activationSha256:string;manifestSha256:string}
const candidateSchema=z.strictObject({operationId:z.uuid(),releaseId:publicationManifestSchema.shape.releaseId,
  predecessorDigest:metadataSchema.shape.tokenDigest,activationSha256:metadataSchema.shape.tokenDigest,manifestSha256:metadataSchema.shape.tokenDigest});
type PublicationObject=Extract<ActivationRecord['object'],{kind:'publication'}>;
interface History{headDigest:string;record:ActivationRecord;file:HeldFile;path:string}
interface State{leaseId:string;headDigest:string;sequence:number;epochId:string;manifest:PublicationManifest|null;
  held:string[];history:History[];materials:PublicationMaterials|null}
export interface PublicationHead{leaseId:string;headDigest:string;sequence:number;epochId:string;manifest:PublicationManifest|null}
export class PublicationGenerationStore{
  private heads=new Map<string,State>();
  private candidates=new Map<string,{manifest:PublicationManifest;held:string[]}>();
  private broker:NativePathBroker;
  private context:V2StorageContext;
  private constructor(broker:NativePathBroker,context:V2StorageContext){this.broker=broker;this.context=structuredClone(context);}
  private check(){return {anchor:this.context.publishRoot,anchorIdentity:this.context.publication.rootIdentity};}
  private successors(){return join(this.context.publishRoot,'activation-v2/successors');}
  private operations(){return join(this.context.publishRoot,'activation-v2/operations');}
  static async open(broker:NativePathBroker,context:V2StorageContext):Promise<PublicationGenerationStore>{
    await broker.inspect(context.publishRoot,{identity:context.publication.rootIdentity});
    await broker.inspect(context.caseRoot,{identity:context.case.rootIdentity});
    return new PublicationGenerationStore(broker,context);
  }
  private async release(ids:string[]){let failure:unknown;
    for(const id of [...ids].reverse()){try{await this.broker.releaseHeld(id);}catch(error){failure??=error;}}
    if(failure)throw failure;
  }
  async releaseHead(id:string){const head=this.heads.get(id);if(!head)return;this.heads.delete(id);await this.release(head.held);}
  private async material(record:ActivationRecord,held:string[]):Promise<{manifest:PublicationManifest;materials:PublicationMaterials}>{
    if(record.object.kind!=='publication')throw new ActivationError('ACTIVATION_INVALID');const object=record.object;
    const root=join(this.context.publishRoot,'versions',object.releaseId),file=await this.broker.tryReadHeldFile(join(root,'manifest.json'),{...this.check(),maxBytes:PUBLISH_MAX_MANIFEST_BYTES});
    if(!file.present)throw new ActivationError('OBJECT_INCOMPLETE');held.push(file.file.leaseId);
    const manifest=parsePublicationManifest(file.data);
    if(file.file.sha256!==object.manifestSha256||sha(file.data)!==object.manifestSha256||manifest.workspaceId!==this.context.workspaceId||
      manifest.epochId!==this.context.publication.epochId||manifest.releaseId!==object.releaseId||manifest.contentDigest!==object.contentDigest||
      manifest.counts.entryCount!==object.entryCount||manifest.counts.byteCount!==object.byteCount||manifest.provenance.sourcePlanDigest!==object.sourcePlanDigest)
      throw new ActivationError('OBJECT_INCOMPLETE');
    const materials=await holdPublicationMaterials(this.broker,root,manifest,this.check());held.push(...materials.held.map(f=>f.leaseId));return {manifest,materials};
  }
  private async checkJournals(history:History[]):Promise<void>{
    const names=await this.broker.listNames(this.operations(),this.check());
    for(const name of names){
      if(!/^[a-f0-9-]{36}\.jsonl$/u.test(name)&&! /^(rollback|adoption)-[a-f0-9-]{36}\.json$/u.test(name))throw new ActivationError('OUTCOME_UNCERTAIN');
      const read=await this.broker.tryReadHeldFile(join(this.operations(),name),{...this.check(),maxBytes:PUBLISH_MAX_OWNERSHIP_BYTES});
      if(!read.present)throw new ActivationError('OUTCOME_UNCERTAIN');
      try{
      if(sha(read.data)!==read.file.sha256)throw new ActivationError('OUTCOME_UNCERTAIN');
      if(name.startsWith('rollback-')||name.startsWith('adoption-')){const receipt=z.strictObject({headDigest:z.string().regex(/^[a-f0-9]{64}$/u),activationPath:z.string()}).parse(strictJson(read.data.toString('utf8')));
        if(!read.data.equals(Buffer.from(canonicalBytes(receipt))))throw new ActivationError('ACTIVATION_INVALID');
        if(!history.some(h=>h.headDigest===receipt.headDigest&&h.path===receipt.activationPath))throw new ActivationError('ACTIVATION_INVALID');continue;}
      const ownership=parsePublicationOwnership(read.data,this.context.publishRoot,this.context.publication.rootIdentity),activated=ownership.activated;
      if(activated&&!history.some(h=>h.path===activated.path&&h.headDigest===activated.sha256&&h.file.identity===activated.identity))
        throw new ActivationError('ACTIVATION_INVALID');
      }finally{await this.broker.releaseHeld(read.file.leaseId);}
    }
  }
  async resolveHead():Promise<PublicationHead>{
    const held:string[]=[];
    try{
      const anchor=await this.broker.tryReadHeldFile(join(this.context.publishRoot,'publication-format.v2.json'),this.check());
      if(!anchor.present)throw new ActivationError('FORMAT_UNSUPPORTED');held.push(anchor.file.leaseId);
      if(anchor.file.sha256!==this.context.publication.formatSha256||sha(anchor.data)!==anchor.file.sha256)throw new ActivationError('FORMAT_UNSUPPORTED');
      const format=parseFormat(anchor.data);
      if(format.rootRole!=='publication'||format.workspaceId!==this.context.workspaceId||format.epochId!==this.context.publication.epochId)throw new ActivationError('FORMAT_UNSUPPORTED');
      let headDigest=sha(`WB05-GENESIS\n${anchor.file.sha256}\npublication`),sequence=0;const history:History[]=[];
      for(;;){const path=join(this.successors(),`next-${headDigest}.json`),next=await this.broker.tryReadHeldFile(path,this.check());
        if(!next.present)break;held.push(next.file.leaseId);if(sequence>=ACTIVATION_MAX_CHAIN)throw new ActivationError('CHAIN_LIMIT');
        const record=parseActivation(next.data);if(sha(next.data)!==next.file.sha256||record.workspaceId!==this.context.workspaceId||record.epochId!==format.epochId||
          record.resourceKey!=='publication'||record.object.kind!=='publication'||record.predecessorDigest!==headDigest||record.sequence!==sequence+1)throw new ActivationError('ACTIVATION_INVALID');
        headDigest=next.file.sha256;sequence++;history.push({headDigest,record,file:next.file,path});
      }
      const actual=await this.broker.listNames(this.successors(),this.check()),expected=new Set(history.map(h=>`next-${h.record.predecessorDigest}.json`));
      if(actual.length!==expected.size||actual.some(name=>!expected.has(name)))throw new ActivationError('ACTIVATION_INVALID');
      await this.checkJournals(history);
      const selected=history.length?await this.material(history.at(-1)!.record,held):null;
      const state:State={leaseId:randomUUID(),headDigest,sequence,epochId:format.epochId,manifest:selected?.manifest??null,held,history,materials:selected?.materials??null};
      this.heads.set(state.leaseId,state);return {leaseId:state.leaseId,headDigest,sequence,epochId:state.epochId,manifest:state.manifest?structuredClone(state.manifest):null};
    }catch(error){await this.release(held);throw error;}
  }
  async read(leaseId:string,path:string):Promise<Buffer>{const state=this.heads.get(leaseId),file=state?.materials?.files.get(path);
    if(!file)throw new ActivationError('OBJECT_INCOMPLETE');const bytes=await this.broker.readHeldFile(file.leaseId,file);
    if(bytes.length!==file.bytes||sha(bytes)!==file.sha256)throw new ActivationError('OBJECT_INCOMPLETE');return bytes;}
  private record(state:State,object:PublicationObject,metadata:Metadata){
    if(state.sequence>=ACTIVATION_MAX_CHAIN)throw new ActivationError('CHAIN_LIMIT');
    return Buffer.from(recordBytes({schemaVersion:2,protocol:ACTIVATION_PROTOCOL,workspaceId:this.context.workspaceId,epochId:state.epochId,
      resourceKey:'publication',sequence:state.sequence+1,predecessorDigest:state.headDigest,...metadata,object}));
  }
  candidateBinding(leaseId:string,manifest:PublicationManifest,supplied:Metadata):PublicationCandidateBinding{
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    const metadata=metadataSchema.parse(supplied),bytes=publicationManifestBytes(manifest),object:PublicationObject={kind:'publication',
      releaseId:manifest.releaseId,manifestSha256:sha(bytes),contentDigest:manifest.contentDigest,entryCount:manifest.counts.entryCount,
      byteCount:manifest.counts.byteCount,sourcePlanDigest:manifest.provenance.sourcePlanDigest};
    return {operationId:metadata.operationId,releaseId:manifest.releaseId,predecessorDigest:state.headDigest,manifestSha256:sha(bytes),activationSha256:sha(this.record(state,object,metadata))};
  }
  activationHistory(leaseId:string){
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    return state.history.map(item=>{if(item.record.object.kind!=='publication')throw new ActivationError('ACTIVATION_INVALID');
      return {headDigest:item.headDigest,sequence:item.record.sequence,operationId:item.record.operationId,
        predecessorDigest:item.record.predecessorDigest,releaseId:item.record.object.releaseId,manifestSha256:item.record.object.manifestSha256};});
  }
  rollbackBinding(leaseId:string,historicalHead:string,supplied:Metadata):PublicationCandidateBinding{
    const state=this.heads.get(leaseId),previous=state?.history.find(item=>item.headDigest===historicalHead);
    if(!state||!previous||previous.record.object.kind!=='publication')throw new ActivationError('STATE_CONFLICT');
    const metadata=metadataSchema.parse(supplied),object=previous.record.object;
    return {operationId:metadata.operationId,releaseId:object.releaseId,predecessorDigest:state.headDigest,
      manifestSha256:object.manifestSha256,activationSha256:sha(this.record(state,object,metadata))};
  }
  async recoverRollback(leaseId:string,supplied:PublicationCandidateBinding):Promise<{state:'committed'|'absent';headDigest?:string}>{
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    const binding=candidateSchema.parse(supplied),own=state.history.find(item=>item.record.operationId===binding.operationId);
    if(own){
      if(own.record.object.kind!=='publication'||own.headDigest!==binding.activationSha256||own.record.predecessorDigest!==binding.predecessorDigest||
        own.record.object.releaseId!==binding.releaseId||own.record.object.manifestSha256!==binding.manifestSha256)throw new ActivationError('OUTCOME_UNCERTAIN');
      const held:string[]=[];try{await this.material(own.record,held);return {state:'committed',headDigest:own.headDigest};}finally{await this.release(held);}
    }
    // The held, canonical chain must contain the intended predecessor. An
    // unrelated or missing chain is never evidence of an abandoned operation.
    if(state.headDigest!==binding.predecessorDigest&&!state.history.some(item=>item.headDigest===binding.predecessorDigest||item.record.predecessorDigest===binding.predecessorDigest))
      throw new ActivationError('OUTCOME_UNCERTAIN');
    return {state:'absent'};
  }
  async recoverCandidate(leaseId:string,binding:PublicationCandidateBinding):Promise<{state:'committed'|'cleaned'|'absent'|'superseded';headDigest?:string}>{
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    binding=candidateSchema.parse(binding);const target=join(this.context.publishRoot,'versions',binding.releaseId);
    const path=join(this.operations(),binding.operationId+'.jsonl'),read=await this.broker.tryReadHeldFile(path,{...this.check(),maxBytes:PUBLISH_MAX_OWNERSHIP_BYTES});
    if(!read.present){if(!await exists(target))return {state:'absent'};throw new ActivationError('OUTCOME_UNCERTAIN');}
    const held=[read.file.leaseId];
    try{
      const owner=parsePublicationOwnership(read.data,this.context.publishRoot,this.context.publication.rootIdentity),intent=owner.intent;
      if(intent.target!==target||intent.activationPath!==join(this.successors(),`next-${binding.predecessorDigest}.json`)||
        intent.activationSha256!==binding.activationSha256||intent.manifestSha256!==binding.manifestSha256)throw new ActivationError('OUTCOME_UNCERTAIN');
      const activated=state.history.find(h=>h.record.object.kind==='publication'&&h.record.object.releaseId===binding.releaseId);
      if(activated){if(activated.record.object.kind!=='publication'||activated.record.object.manifestSha256!==binding.manifestSha256)throw new ActivationError('OUTCOME_UNCERTAIN');
        if(activated.headDigest===binding.activationSha256&&activated.record.operationId!==binding.operationId)throw new ActivationError('OUTCOME_UNCERTAIN');
        await this.material(activated.record,held);return {state:activated.headDigest===binding.activationSha256?'committed':'superseded',headDigest:activated.headDigest};}
      if(owner.activated)throw new ActivationError('ACTIVATION_INVALID');
      const directoryMap=new Map(owner.directories.map(row=>[row.path,row.identity]));
      for(const row of owner.directories)await this.broker.inspect(row.path,{...this.check(),identity:row.identity});
      for(const row of owner.files){const file=await this.broker.tryOpenHeldFile(row.path,{...this.check(),maxBytes:Math.max(1,row.bytes)});if(!file.present)throw new ActivationError('OUTCOME_UNCERTAIN');
        held.push(file.file.leaseId);if(file.file.identity!==row.identity||file.file.bytes!==row.bytes||file.file.sha256!==row.sha256)throw new ActivationError('OUTCOME_UNCERTAIN');}
      const expected=new Map<string,Set<string>>();for(const row of owner.directories)expected.set(row.path,new Set());
      for(const row of [...owner.directories.slice(1),...owner.files]){const parent=join(row.path,'..');if(!directoryMap.has(parent))throw new ActivationError('OUTCOME_UNCERTAIN');expected.get(parent)!.add(relative(parent,row.path));}
      for(const [directory,names] of expected){const actual=await this.broker.listNames(directory,{...this.check(),identity:directoryMap.get(directory)});
        if(actual.length!==names.size||actual.some(name=>!names.has(name)))throw new ActivationError('OUTCOME_UNCERTAIN');}
      await this.release(held.splice(0));
      for(const row of [...owner.files].reverse())await this.broker.remove(row.path,{...this.check(),identity:row.identity});
      for(const row of [...owner.directories].reverse())await this.broker.remove(row.path,{...this.check(),identity:row.identity},true);
      await this.broker.remove(path,{...this.check(),identity:read.file.identity});return {state:'cleaned'};
    }finally{await this.release(held);}
  }
  async releaseCandidate(leaseId:string){const candidate=this.candidates.get(leaseId);if(!candidate)return;this.candidates.delete(leaseId);await this.release(candidate.held);}
  async holdAdoptionCandidate(leaseId:string,supplied:PublicationCandidateBinding){
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');const binding=candidateSchema.parse(supplied);
    if(state.history.some(item=>item.record.object.kind==='publication'&&item.record.object.releaseId===binding.releaseId))throw new ActivationError('STATE_CONFLICT');
    const target=join(this.context.publishRoot,'versions',binding.releaseId),held:string[]=[];
    try{
      const read=await this.broker.tryReadHeldFile(join(this.operations(),binding.operationId+'.jsonl'),{...this.check(),maxBytes:PUBLISH_MAX_OWNERSHIP_BYTES});
      if(!read.present)throw new ActivationError('OUTCOME_UNCERTAIN');held.push(read.file.leaseId);
      const owner=parsePublicationOwnership(read.data,this.context.publishRoot,this.context.publication.rootIdentity),intent=owner.intent;
      if(owner.activated||intent.target!==target||intent.activationPath!==join(this.successors(),`next-${binding.predecessorDigest}.json`)||
        intent.activationSha256!==binding.activationSha256||intent.manifestSha256!==binding.manifestSha256)throw new ActivationError('OUTCOME_UNCERTAIN');
      for(const row of owner.directories)await this.broker.inspect(row.path,{...this.check(),identity:row.identity});
      let manifest:PublicationManifest|undefined;const files=new Map<string,{bytes:number;sha256:string}>();
      for(const row of owner.files){const file=await this.broker.tryOpenHeldFile(row.path,{...this.check(),maxBytes:Math.max(1,row.bytes)});if(!file.present)throw new ActivationError('OUTCOME_UNCERTAIN');held.push(file.file.leaseId);
        if(file.file.identity!==row.identity||file.file.bytes!==row.bytes||file.file.sha256!==row.sha256)throw new ActivationError('OUTCOME_UNCERTAIN');
        const name=relative(target,row.path).replaceAll('\\','/');files.set(name,file.file);
        if(name==='manifest.json'){
          const raw=await this.broker.readBounded(row.path,{...this.check(),identity:row.identity,maxBytes:PUBLISH_MAX_MANIFEST_BYTES});
          manifest=parsePublicationManifest(raw);
          if(sha(raw)!==row.sha256||row.sha256!==binding.manifestSha256)throw new ActivationError('OBJECT_INCOMPLETE');
        }}
      if(!manifest||manifest.workspaceId!==this.context.workspaceId||manifest.epochId!==state.epochId||manifest.releaseId!==binding.releaseId||
        files.size!==manifest.entries.length+1||manifest.entries.some(entry=>{const file=files.get(entry.path);return !file||file.bytes!==entry.byteSize||file.sha256!==entry.digest;}))throw new ActivationError('OBJECT_INCOMPLETE');
      await verifyPublicationNames(this.broker,target,[...manifest.entries.map(entry=>entry.path),'manifest.json'],this.check());
      // Every held leaf also pins its actual ancestors. Recheck the recorded
      // directory IDs once those native ancestor handles are retained.
      for(const row of owner.directories)await this.broker.inspect(row.path,{...this.check(),identity:row.identity});
      const id=randomUUID();this.candidates.set(id,{manifest,held});return {leaseId:id,manifest:structuredClone(manifest)};
    }catch(error){await this.release(held);throw error;}
  }
  adoptionBinding(leaseId:string,candidateId:string,metadata:Metadata){
    const candidate=this.candidates.get(candidateId);if(!candidate)throw new ActivationError('STATE_CONFLICT');
    return this.candidateBinding(leaseId,candidate.manifest,metadata);
  }
  async adopt(leaseId:string,candidateId:string,supplied:Metadata,caseLeases:string[]=[]){
    const state=this.heads.get(leaseId),candidate=this.candidates.get(candidateId);
    if(!state||!candidate)throw new ActivationError('STATE_CONFLICT');this.heads.delete(leaseId);this.candidates.delete(candidateId);
    const held=[...state.held,...candidate.held];let started=false;
    try{
      const metadata=metadataSchema.parse(supplied),manifest=candidate.manifest,binding=this.candidateBindingForState(state,manifest,metadata);
      const bytes=this.record(state,binding.object,metadata),path=join(this.successors(),`next-${state.headDigest}.json`);
      started=true;const activated=await this.broker.activateHeld(path,bytes,{...this.check(),leases:[...held,...caseLeases]});held.push(activated.leaseId);
      await this.broker.writeNew(join(this.operations(),`adoption-${metadata.operationId}.json`),Buffer.from(canonicalBytes({headDigest:sha(bytes),activationPath:path})),this.check());
      return {headDigest:sha(bytes),sequence:state.sequence+1,releaseId:manifest.releaseId,activationPath:path};
    }catch(error){if(started)throw new ActivationError('OUTCOME_UNCERTAIN');throw error;}
    finally{await this.release(held);}
  }
  private candidateBindingForState(state:State,manifest:PublicationManifest,metadata:Metadata){
    const object:PublicationObject={kind:'publication',releaseId:manifest.releaseId,manifestSha256:sha(publicationManifestBytes(manifest)),
      contentDigest:manifest.contentDigest,entryCount:manifest.counts.entryCount,byteCount:manifest.counts.byteCount,sourcePlanDigest:manifest.provenance.sourcePlanDigest};
    return {object,activationSha256:sha(this.record(state,object,metadata))};
  }
  async commit(leaseId:string,input:Metadata&{sourceRoot:string;manifest:PublicationManifest},caseLeases:string[]=[]){
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');this.heads.delete(leaseId);
    let started=false;const created:string[]=[];
    try{
      const metadata=metadataSchema.parse({operationId:input.operationId,tokenDigest:input.tokenDigest,requestDigest:input.requestDigest});
      const manifestBytes=Buffer.from(publicationManifestBytes(input.manifest)),manifest=parsePublicationManifest(manifestBytes);
      if(manifest.workspaceId!==this.context.workspaceId||manifest.epochId!==state.epochId)throw new ActivationError('FORMAT_UNSUPPORTED');
      const part=relative(join(this.context.caseRoot,'05_发布暂存'),input.sourceRoot);
      if(!part||isAbsolute(part)||part==='..'||part.startsWith('..\\')||part.startsWith('../'))throw new ActivationError('OBJECT_INCOMPLETE');
      const source=await this.broker.inspect(input.sourceRoot,{anchor:this.context.caseRoot,anchorIdentity:this.context.case.rootIdentity});
      if(!source.directory)throw new ActivationError('OBJECT_INCOMPLETE');
      await verifyPublicationNames(this.broker,input.sourceRoot,manifest.entries.map(e=>e.path),{anchor:input.sourceRoot,anchorIdentity:source.identity});
      const files=[];for(const entry of manifest.entries){const path=join(input.sourceRoot,entry.path),info=await this.broker.inspect(path,{anchor:input.sourceRoot,anchorIdentity:source.identity});
        if(info.directory||info.bytes!==entry.byteSize)throw new ActivationError('OBJECT_INCOMPLETE');files.push({relative:entry.path,path,identity:info.identity,bytes:entry.byteSize,sha256:entry.digest});}
      const object:PublicationObject={kind:'publication',releaseId:manifest.releaseId,manifestSha256:sha(manifestBytes),contentDigest:manifest.contentDigest,
        entryCount:manifest.counts.entryCount,byteCount:manifest.counts.byteCount,sourcePlanDigest:manifest.provenance.sourcePlanDigest};
      const record=this.record(state,object,metadata),activationPath=join(this.successors(),`next-${state.headDigest}.json`);
      started=true;const result=await this.broker.commitPublicationHeld(join(this.context.publishRoot,'versions',manifest.releaseId),{
        ...this.check(),sourceAnchor:input.sourceRoot,sourceAnchorIdentity:source.identity,files,manifest:manifestBytes,activation:record,
        activationPath,operationPath:join(this.operations(),metadata.operationId+'.jsonl'),leases:[...state.held,...caseLeases]});created.push(...result.leases);
      if(result.activation.sha256!==sha(record)||result.manifest.sha256!==object.manifestSha256)throw new ActivationError('OUTCOME_UNCERTAIN');
      await this.release(created.splice(0));await this.release(state.held.splice(0));
      const observed=await this.resolveHead();try{if(observed.headDigest!==sha(record)||observed.manifest?.releaseId!==manifest.releaseId)throw new ActivationError('OUTCOME_UNCERTAIN');}
      finally{await this.releaseHead(observed.leaseId);}
      return {headDigest:sha(record),sequence:state.sequence+1,releaseId:manifest.releaseId,activationPath,resources:result.resources};
    }catch(error){if(started)throw new ActivationError('OUTCOME_UNCERTAIN');throw error;}
    finally{await this.release([...created,...state.held]);}
  }
  async rollback(leaseId:string,historicalHead:string,supplied:Metadata){
    const state=this.heads.get(leaseId);if(!state)throw new ActivationError('STATE_CONFLICT');
    const previous=state.history.find(h=>h.headDigest===historicalHead);if(!previous||previous.record.object.kind!=='publication')throw new ActivationError('STATE_CONFLICT');
    this.heads.delete(leaseId);const held=[...state.held];let started=false;
    try{const metadata=metadataSchema.parse(supplied);await this.material(previous.record,held);
      const bytes=this.record(state,previous.record.object,metadata),path=join(this.successors(),`next-${state.headDigest}.json`);
      started=true;const result=await this.broker.activateHeld(path,bytes,{...this.check(),leases:held});held.push(result.leaseId);
      await this.broker.writeNew(join(this.operations(),`rollback-${metadata.operationId}.json`),Buffer.from(canonicalBytes({headDigest:sha(bytes),activationPath:path})),this.check());
      return {headDigest:sha(bytes),sequence:state.sequence+1,releaseId:previous.record.object.releaseId,activationPath:path};
    }catch(error){if(started)throw new ActivationError('OUTCOME_UNCERTAIN');throw error;}
    finally{await this.release(held);}
  }
}
