import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { NativePathBroker } from '../paths/native-broker.ts';
import type { V2StorageContext } from '../workspace/v2-workspace.ts';
import { ActivationError, ACTIVATION_PROTOCOL, CASE_RESOURCE_KEYS, actionResource, type CaseResourceKey } from '../../shared/activation-contract.ts';
import { CASE_CONTAINER_MAX_BYTES, CASE_LEDGER_MAX_BYTES, CASE_LEDGER_MAX_LINE_BYTES } from '../../shared/case-storage-limits.ts';
import type { CaseErrorCode } from '../../shared/case-contract.ts';
import { CaseGenerationStore, type GenerationHead } from './generation-store.ts';
import { inspectOwnedCandidate, type CandidateBinding } from './generation-recovery.ts';
import { GenerationLedgerError, buildGenerationRow, generationResultDigest, legacyAdmissionRow, parseGenerationLedger, serializeGenerationRow,
  settledGenerationRow, type GenerationRow } from './generation-ledger.ts';
import { IDEMPOTENCY_MAX_ROWS, admit, foldLedger } from './idempotency-ledger.ts';
import { bytesDigest, buildContainer, canonicalJson, containerBytes, verifyContainer, type CommitContainer } from './commit-container.ts';
import { ADMISSION_CODES, type CommitBody, type CommitRequest } from './commit-store.ts';
import {recoverCaseHeadFences,type CaseFenceSnapshot} from './head-fences.ts';

export interface V2CommitRequest {
  action:CommitRequest['action'];token:string;requestId:string;requestDigest:string;
  body:(snapshot:{headDigest:string;container:CommitContainer|null})=>Promise<CommitBody>;
  checkpoint?:(phase:string)=>Promise<void>;
}
export type V2CommitOutcome={kind:'committed';payload:Record<string,unknown>;replay:boolean}|{kind:'refused';code:CaseErrorCode}|
  {kind:'uncertain';code:'IDEMPOTENCY_INDETERMINATE';operationId:string};
interface LedgerSnapshot { rows:GenerationRow[];bytes:Buffer;identity?:string;leaseId?:string }
type Activated=NonNullable<Awaited<ReturnType<CaseGenerationStore['readActivatedSuccessor']>>>;
const sha=(bytes:Uint8Array|string):string=>createHash('sha256').update(bytes).digest('hex');
function invalid():never{throw new GenerationLedgerError();}
const refusal=(code:CaseErrorCode):V2CommitOutcome=>({kind:'refused',code});
const uncertain=(operationId:string):V2CommitOutcome=>({kind:'uncertain',code:'IDEMPOTENCY_INDETERMINATE',operationId});

export interface V2CommitLimits {
  containerBytes?: number;
  ledgerBytes?: number;
  ledgerLineBytes?: number;
}
/** Main-only session. The caller obtains context from trusted workspace registration. */
export class V2CaseCommitStore {
  private broker:NativePathBroker;
  private context:V2StorageContext;
  private generations:CaseGenerationStore;
  private readonly containerMaxBytes:number;
  private readonly ledgerMaxBytes:number;
  private readonly ledgerMaxLineBytes:number;
  private running:Promise<V2CommitOutcome>|null=null;
  private readings=new Set<Promise<CommitContainer|null>>();
  private closing?:Promise<void>;
  private brokerClosing?:Promise<void>;
  private retainedHeads?:Map<CaseResourceKey,GenerationHead>;
  private retainedRows?:GenerationRow[];
  private snapshotHeads?:Map<CaseResourceKey,GenerationHead>;
  private snapshotLedger?:LedgerSnapshot;
  private closed=false;
  private constructor(broker:NativePathBroker,context:V2StorageContext,generations:CaseGenerationStore,limits?:V2CommitLimits){
    this.broker=broker;this.context=context;this.generations=generations;
    this.containerMaxBytes=Math.min(limits?.containerBytes??CASE_CONTAINER_MAX_BYTES,CASE_CONTAINER_MAX_BYTES);
    this.ledgerMaxBytes=Math.min(limits?.ledgerBytes??CASE_LEDGER_MAX_BYTES,CASE_LEDGER_MAX_BYTES);
    this.ledgerMaxLineBytes=Math.min(limits?.ledgerLineBytes??CASE_LEDGER_MAX_LINE_BYTES,CASE_LEDGER_MAX_LINE_BYTES);
  }
  static async open(supplied:V2StorageContext,limits?:V2CommitLimits):Promise<V2CaseCommitStore>{
    const context=structuredClone(supplied),broker=new NativePathBroker();
    try{await broker.lock(context.caseRoot,'workspace');
      return await V2CaseCommitStore.attach(context,broker,limits);
    }catch(error){await broker.close();throw error;}
  }
  /** The Main caller already owns this broker's case lock. */
  static async attach(supplied:V2StorageContext,broker:NativePathBroker,limits?:V2CommitLimits):Promise<V2CaseCommitStore>{
    const context=structuredClone(supplied);
    await recoverCaseHeadFences(broker,context);
    const generations=await CaseGenerationStore.open(broker,context.caseRoot,context.workspaceId,context.case.rootIdentity,context.case.formatSha256);
    return new V2CaseCommitStore(broker,context,generations,limits);
  }
  private check(){return {anchor:this.context.caseRoot,anchorIdentity:this.context.case.rootIdentity};}
  private ledgerPath(){return join(this.context.caseRoot,'04_审计与恢复/state-v2/.idempotency.v2.jsonl');}
  private async releaseLedger(snapshot:LedgerSnapshot|undefined):Promise<void>{
    if(snapshot?.leaseId){await this.broker.releaseHeld(snapshot.leaseId);snapshot.leaseId=undefined;}
  }
  private async ledger():Promise<LedgerSnapshot>{
    const read=await this.broker.tryReadHeldFile(this.ledgerPath(),{...this.check(),maxBytes:CASE_LEDGER_MAX_BYTES});
    if(!read.present)return {rows:[],bytes:Buffer.alloc(0)};
    try{if(sha(read.data)!==read.file.sha256)invalid();
      return {rows:parseGenerationLedger(read.data),bytes:read.data,identity:read.file.identity,leaseId:read.file.leaseId};
    }catch(error){await this.broker.releaseHeld(read.file.leaseId);throw error;}
  }
  private async append(snapshot:LedgerSnapshot,row:GenerationRow):Promise<LedgerSnapshot>{
    const line=Buffer.from(serializeGenerationRow(row)),expected=Buffer.concat([snapshot.bytes,line]);
    parseGenerationLedger(expected);await this.releaseLedger(snapshot);
    if(snapshot.identity)await this.broker.append(this.ledgerPath(),line,{...this.check(),identity:snapshot.identity,
      expectedBytes:snapshot.bytes.length,expectedDigest:sha(snapshot.bytes)});
    else await this.broker.writeNew(this.ledgerPath(),line,this.check());
    const observed=await this.ledger();
    if(!observed.bytes.equals(expected)){await this.releaseLedger(observed);invalid();}
    return observed;
  }
  private async head(resource:CaseResourceKey):Promise<GenerationHead>{
    const head=await this.generations.resolveHead(resource);
    if(head.epochId!==this.context.case.epochId){await this.generations.releaseHead(head.leaseId);throw new ActivationError('FORMAT_UNSUPPORTED');}
    return head;
  }
  read(action:V2CommitRequest['action']):Promise<CommitContainer|null>{
    if(this.closed||this.running)return Promise.reject(new ActivationError('STATE_CONFLICT'));
    const reading=this.readCurrent(action).finally(()=>{this.readings.delete(reading);});
    this.readings.add(reading);return reading;
  }
  private async readCurrent(action:V2CommitRequest['action']):Promise<CommitContainer|null>{
    const head=await this.head(actionResource(action));
    try{if(head.bytes===null)return null;const verified=verifyContainer(head.bytes);if(!verified.ok)invalid();return structuredClone(verified.container);}
    finally{await this.generations.releaseHead(head.leaseId);}
  }
  /** Internal bound-broker reader. During a body, use its retained resource set
   * instead of opening a second transaction or mixing a newly elected head. */
  async readForScope(action:V2CommitRequest['action']):Promise<CommitContainer|null>{
    const bytes=await this.readBytesForScope(action);if(bytes===null)return null;
    const result=verifyContainer(bytes);if(!result.ok)invalid();return structuredClone(result.container);
  }
  async readBytesForScope(action:V2CommitRequest['action']):Promise<Buffer|null>{
    if(this.closed)throw new ActivationError('STATE_CONFLICT');
    if(!this.running&&!this.snapshotHeads)await this.beginReadSnapshot();
    const head=(this.running?this.retainedHeads:this.snapshotHeads)?.get(actionResource(action));
    if(!head)throw new ActivationError('STATE_CONFLICT');return head.bytes===null?null:Buffer.from(head.bytes);
  }
  async beginReadSnapshot():Promise<void>{
    if(this.snapshotHeads)return;
    const result=await this.run({action:'policy.set',token:randomUUID(),requestId:randomUUID(),requestDigest:sha('protected business snapshot'),
      body:async()=>{throw new GenerationLedgerError();}},'snapshot');
    if(result.kind!=='committed')throw new GenerationLedgerError();
  }
  snapshotDependencyDigest():string{
    const heads=this.running?this.retainedHeads:this.snapshotHeads;
    if(this.closed||!heads||heads.size!==CASE_RESOURCE_KEYS.length)throw new ActivationError('STATE_CONFLICT');
    return sha(JSON.stringify([this.context.workspaceId,this.context.case.epochId,
      ...CASE_RESOURCE_KEYS.map(key=>[key,heads.get(key)!.headDigest])]));
  }
  async assertSnapshotCurrent():Promise<void>{
    const heads=this.running?this.retainedHeads:this.snapshotHeads;
    if(this.closed||!heads||heads.size!==CASE_RESOURCE_KEYS.length)throw new ActivationError('STATE_CONFLICT');
    for(const key of CASE_RESOURCE_KEYS){const actual=await this.head(key);
      try{if(actual.headDigest!==heads.get(key)!.headDigest)throw new ActivationError('STATE_CONFLICT');}
      finally{await this.generations.releaseHead(actual.leaseId);}}
  }
  finalSnapshotFacts(append:Buffer):CaseFenceSnapshot{
    if(this.closed||this.running||!this.snapshotHeads||!this.snapshotLedger)throw new ActivationError('STATE_CONFLICT');
    return {heads:Object.fromEntries(CASE_RESOURCE_KEYS.map(key=>[key,this.snapshotHeads!.get(key)!.headDigest])) as Record<CaseResourceKey,string>,
      ledgerSha256:sha(this.snapshotLedger.bytes),appendSha256:sha(append)};
  }
  private async releaseReadSnapshot():Promise<void>{
    const ledger=this.snapshotLedger,heads=this.snapshotHeads;this.snapshotLedger=undefined;this.snapshotHeads=undefined;
    const results=await Promise.allSettled([this.releaseLedger(ledger),...[...(heads?.values()??[])].map(head=>this.generations.releaseHead(head.leaseId))]);
    const failure=results.find(result=>result.status==='rejected');if(failure?.status==='rejected')throw failure.reason;
  }
  async inspectLedger(reconcile=false):Promise<GenerationRow[]>{
    if(!reconcile&&this.running&&this.retainedRows)return structuredClone(this.retainedRows);
    if(!reconcile&&this.snapshotLedger)return structuredClone(this.snapshotLedger.rows);
    const result=await this.run({action:'policy.set',token:randomUUID(),requestId:randomUUID(),requestDigest:sha('ledger inspection'),
      body:async()=>{throw new GenerationLedgerError();}},reconcile?'reconcile':'inspect');
    if(result.kind!=='committed')throw new GenerationLedgerError();
    return result.payload.rows as GenerationRow[];
  }
  commit(request:V2CommitRequest):Promise<V2CommitOutcome>{
    return this.run(request,'commit');
  }
  private run(request:V2CommitRequest,mode:'commit'|'inspect'|'reconcile'|'snapshot'):Promise<V2CommitOutcome>{
    if(this.closed)return Promise.resolve(refusal('IDEMPOTENCY_INDETERMINATE'));
    if(this.running||this.readings.size)return Promise.resolve(refusal('DUPLICATE_IN_FLIGHT'));
    this.running=(async()=>{await this.releaseReadSnapshot();return this.perform(request,mode);})().finally(()=>{this.running=null;});return this.running;
  }
  private closeBroker():Promise<void>{return this.brokerClosing??=this.broker.close();}
  close():Promise<void>{
    if(this.closing)return this.closing;this.closed=true;
    this.closing=(async()=>{await Promise.allSettled([...(this.running?[this.running]:[]),...this.readings]);
      try{await this.releaseReadSnapshot();}finally{await this.closeBroker();}})();
    return this.closing;
  }
  private verifyActivation(row:GenerationRow,activation:Activated):CommitContainer{
    const record=activation.record,object=record.object,binding=row.binding;
    const {container}=activation;
    if(object.kind!=='container'||record.operationId!==binding.operationId||record.requestDigest!==binding.requestDigest||
      record.tokenDigest!==sha(row.token)||record.predecessorDigest!==binding.predecessorDigest||object.generationId!==binding.generationId||
      object.bytes!==binding.objectBytes||object.sha256!==binding.objectSha256||object.containerAction!==row.action||
      container.inputDigest!==row.inputDigest||container.preStateDigest!==row.preStateDigest||
      row.preStateBytes!==activation.predecessorBytes||object.sha256!==row.intendedWriteDigest)invalid();
    if(row.state==='committed'){
      const resultMatches=row.resultPayloadSha256===undefined?isDeepStrictEqual(row.resultPayload,container.resultPayload):
        row.resultPayloadSha256===generationResultDigest(canonicalJson(container.resultPayload));
      if(row.activationDigest!==activation.headDigest||row.stableDigest!==container.stableDigest||!resultMatches)invalid();
    }
    return container;
  }
  private async perform(request:V2CommitRequest,mode:'commit'|'inspect'|'reconcile'|'snapshot'):Promise<V2CommitOutcome>{
    let ledger:LedgerSnapshot|undefined,operationId:string|undefined,durableOperationId:string|undefined;
    const heads=new Map<CaseResourceKey,GenerationHead>();
    const execute=async():Promise<V2CommitOutcome>=>{
    try{
      if(!z.uuid().safeParse(request.token).success||!z.uuid().safeParse(request.requestId).success||!/^([0-9a-f]{64})$/.test(request.requestDigest))return refusal('INVALID_REQUEST');
      const resource=actionResource(request.action);ledger=await this.ledger();
      for(const key of CASE_RESOURCE_KEYS)heads.set(key,await this.head(key));
      const applied=new Set<string>(),pendingByOperation=new Map<string,GenerationRow>(),terminalByOperation=new Map<string,GenerationRow>();
      for(const row of ledger.rows){
        if(row.workspaceId!==this.context.workspaceId||row.binding.epochId!==this.context.case.epochId||row.binding.tokenDigest!==sha(row.token))invalid();
        (row.state==='pending'?pendingByOperation:terminalByOperation).set(row.operationId,row);
      }
      for(const [key,head] of heads)for(const entry of this.generations.activationHistory(head.leaseId)){
        const row=pendingByOperation.get(entry.record.operationId);
        if(!row||row.binding.resourceKey!==key)invalid();
        const activation=await this.generations.readActivatedSuccessor(head.leaseId,entry.record.predecessorDigest);if(!activation)invalid();
        this.verifyActivation(terminalByOperation.get(row.operationId)??row,activation);applied.add(row.operationId);
      }
      for(const row of terminalByOperation.values())if(applied.has(row.operationId)!==(row.state==='committed'))invalid();
      if(mode==='inspect'||mode==='snapshot')return {kind:'committed',payload:{rows:structuredClone(ledger.rows)},replay:false};
      for(const row of [...ledger.rows].filter(row=>row.state==='abandoned')){
        durableOperationId=operationId=row.operationId;const owned=await inspectOwnedCandidate(this.broker,this.context.caseRoot,this.context.case.rootIdentity,row.binding);
        if(owned)try{await owned.cleanup();}finally{await owned.close();}operationId=undefined;
      }
      for(const row of pendingByOperation.values())if(!terminalByOperation.has(row.operationId)){
        durableOperationId=operationId=row.operationId;
        if(applied.has(row.operationId)){
          const activation=await this.generations.readActivatedSuccessor(heads.get(row.binding.resourceKey)!.leaseId,row.binding.predecessorDigest);
          if(!activation)invalid();
          ledger=await this.append(ledger,settledGenerationRow(row,ledger.rows.length+1,activation));
        }
        else{
          // A bound slot either is empty at the retained head or has a checked
          // competing successor. Unknown predecessors never become abandonment.
          await this.generations.readActivatedSuccessor(heads.get(row.binding.resourceKey)!.leaseId,row.binding.predecessorDigest);
          const owned=await inspectOwnedCandidate(this.broker,this.context.caseRoot,this.context.case.rootIdentity,row.binding);
          try{ledger=await this.append(ledger,settledGenerationRow(row,ledger.rows.length+1,null));if(owned)await owned.cleanup();}
          finally{await owned?.close();}
        }
        operationId=undefined;
      }
      if(mode==='reconcile')return {kind:'committed',payload:{rows:structuredClone(ledger.rows)},replay:false};
      const admission=admit(foldLedger(ledger.rows.map(legacyAdmissionRow)),{...request,workspaceId:this.context.workspaceId});
      if(admission.kind==='replay'){
        durableOperationId=admission.row.operationId;
        const row=ledger.rows.find(row=>row.state==='committed'&&row.operationId===admission.row.operationId);if(!row)invalid();
        const head=heads.get(row.binding.resourceKey)!,activation=await this.generations.readActivatedSuccessor(head.leaseId,row.binding.predecessorDigest);
        if(!activation)invalid();
        return {kind:'committed',payload:structuredClone(this.verifyActivation(row,activation).resultPayload),replay:true};
      }
      if(admission.kind!=='proceed')return refusal(ADMISSION_CODES[admission.kind]??'IDEMPOTENCY_INDETERMINATE');
      if(ledger.rows.length>IDEMPOTENCY_MAX_ROWS-2)return refusal('IDEMPOTENCY_LIMIT');
      const head=heads.get(resource)!,old=head.bytes===null?null:verifyContainer(head.bytes);
      if(old!==null&&!old.ok)invalid();
      this.retainedHeads=heads;this.retainedRows=ledger.rows;
      const body=await request.body({headDigest:head.headDigest,container:old?.ok?structuredClone(old.container):null});
      const plannedOperationId=randomUUID(),generationId=randomUUID();
      const plannedContainer=buildContainer({...body,action:request.action,operationId:plannedOperationId,requestDigest:request.requestDigest,
        preStateDigest:head.bytes===null?null:bytesDigest(head.bytes)});
      const bytes=containerBytes(plannedContainer);
      if(bytes.length>this.containerMaxBytes)return refusal('IDEMPOTENCY_LIMIT');
      const binding:CandidateBinding={workspaceId:this.context.workspaceId,epochId:head.epochId,resourceKey:resource,
        predecessorDigest:head.headDigest,operationId:plannedOperationId,generationId,tokenDigest:sha(request.token),requestDigest:request.requestDigest,
        objectSha256:sha(bytes),objectBytes:bytes.length};
      const pending=buildGenerationRow({schemaVersion:3,protocol:ACTIVATION_PROTOCOL,seq:ledger.rows.length+1,token:request.token,
        workspaceId:this.context.workspaceId,action:request.action,operationId:plannedOperationId,requestDigest:request.requestDigest,inputDigest:body.inputDigest,
        preStateDigest:head.bytes===null?null:sha(head.bytes),preStateBytes:head.bytes?.length??null,commitKind:'replace',intendedWriteBytes:bytes.length,
        intendedWriteDigest:sha(bytes),acceptedResult:{},state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,
        requestId:request.requestId,startedAt:new Date().toISOString(),settledAt:null,binding,activationDigest:null});
      // Reserve the full terminal row before pending or activation. The digest
      // has fixed width; both terminal paths have fixed-width ISO timestamps.
      const terminal=settledGenerationRow(pending,ledger.rows.length+2,{headDigest:'0'.repeat(64),bytes,container:plannedContainer});
      const pendingBytes=Buffer.byteLength(serializeGenerationRow(pending)),terminalBytes=Buffer.byteLength(serializeGenerationRow(terminal));
      if(terminalBytes>this.ledgerMaxLineBytes||ledger.bytes.length+pendingBytes+terminalBytes>this.ledgerMaxBytes)
        return refusal('IDEMPOTENCY_LIMIT');
      durableOperationId=operationId=plannedOperationId;ledger=await this.append(ledger,pending);await request.checkpoint?.('commit:pending');
      await this.generations.commitContainerGeneration(head.leaseId,bytes,{tokenDigest:binding.tokenDigest,generationId,checkpoint:request.checkpoint});
      const actualHead=await this.head(resource);heads.set(resource,actualHead);
      const actual=await this.generations.readActivatedSuccessor(actualHead.leaseId,binding.predecessorDigest);if(!actual)invalid();
      const container=this.verifyActivation(pending,actual);
      ledger=await this.append(ledger,settledGenerationRow(pending,ledger.rows.length+1,actual));await request.checkpoint?.('commit:settled');
      operationId=undefined;return {kind:'committed',payload:structuredClone(container.resultPayload),replay:false};
    }catch(error){if(operationId)return uncertain(operationId);
      if(error instanceof GenerationLedgerError||error instanceof ActivationError)return refusal('IDEMPOTENCY_LEDGER_INVALID');throw error;
    }};
    let outcome:V2CommitOutcome|undefined,failure:unknown,releaseFailed=false;
    try{outcome=await execute();}catch(error){failure=error;}
    this.retainedHeads=undefined;this.retainedRows=undefined;
    if(mode==='snapshot'&&outcome?.kind==='committed'){
      this.snapshotHeads=heads;this.snapshotLedger=ledger;return outcome;
    }
    try{await this.releaseLedger(ledger);}catch{releaseFailed=true;}
    for(const head of heads.values())try{await this.generations.releaseHead(head.leaseId);}catch{releaseFailed=true;}
    if(releaseFailed){
      // Complete all release attempts, then dispose the owning Native session.
      // Cleanup cannot erase a durable operation's identity or allow reuse of
      // a session whose remaining handles can no longer be accounted for.
      this.closed=true;await this.closeBroker();
      return durableOperationId?uncertain(durableOperationId):refusal('IDEMPOTENCY_INDETERMINATE');
    }
    if(failure)throw failure;return outcome!;
  }
}
