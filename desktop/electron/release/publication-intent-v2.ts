import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {canonicalJson} from '../case/commit-container.ts';
import {appendLine,readLedger} from '../case/commit-store.ts';
import {appendStorageAdmission} from '../case/case-storage.ts';
import {admit,buildRow,foldLedger,IDEMPOTENCY_MAX_ROWS,nextSeq,serializeRow,type LedgerRow} from '../case/idempotency-ledger.ts';
import type {NativePathBroker} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import type {ReleaseRequest} from '../../shared/release-contract.ts';
import {releasePublishedSchema,releaseRollbackViewSchema,releaseRecoverViewSchema} from '../../shared/release-actions-contract.ts';
import {PublicationGenerationStore,type PublicationHead,type PublicationCandidateBinding} from './publication-generation-store.ts';
import {ReleaseIntentError,releaseIntentRequestDigest} from './release-pointer-intent.ts';
import {privateCandidateOwnershipSchema,cleanupPrivatePublicationCandidate,type PrivateCandidateOwnership} from './private-publication-candidate.ts';
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const generationSchema=z.strictObject({operationId:z.uuid(),releaseId:z.uuid(),predecessorDigest:digest,activationSha256:digest,manifestSha256:digest});
const adoptionResultSchema=releaseRecoverViewSchema.refine(value=>value.pointerRepaired&&value.current!==null);
const resultSchema=z.union([releasePublishedSchema,releaseRollbackViewSchema,adoptionResultSchema]);
const acceptedSchema=z.strictObject({protocol:z.literal('wb05-publication-v2'),epochId:z.uuid(),generation:generationSchema,result:resultSchema,
 privateCandidate:privateCandidateOwnershipSchema.optional(),adoptedFrom:generationSchema.optional()});
const discardAcceptedSchema=z.strictObject({protocol:z.literal('wb05-publication-discard-v2'),epochId:z.uuid(),operationId:z.uuid(),
 targets:z.array(z.uuid()).max(512),result:releaseRecoverViewSchema.refine(v=>!v.pointerRepaired)});
type Input=Extract<ReleaseRequest,{action:'release.publish'|'release.rollback'}>|Extract<ReleaseRequest,{action:'release.recover';adopt:true}>;
type Result=z.infer<typeof resultSchema>;
export class PublicationIntentError extends ReleaseIntentError{
  readonly operationId?:string;
  constructor(code:string,operationId?:string){super(code);this.operationId=operationId;}
}
const refuse=(code:string,operationId?:string):never=>{throw new PublicationIntentError(code,operationId);};
async function rows(broker:NativePathBroker,root:string){const ledger=await readLedger(broker,root);if(!ledger.ok)return refuse(ledger.code);return ledger.rows;}
function accepted(row:LedgerRow,context:V2StorageContext){
  const parsed=acceptedSchema.safeParse(row.acceptedResult);
  const schema=row.action==='release.publish'?releasePublishedSchema:row.action==='release.rollback'?releaseRollbackViewSchema:row.action==='release.recover'?adoptionResultSchema:null;
  if(!schema||!parsed.success||!schema.safeParse(parsed.data.result).success||parsed.data.epochId!==context.publication.epochId||parsed.data.generation.operationId!==row.operationId||
    !parsed.data.result.current||parsed.data.result.current.releaseId!==parsed.data.generation.releaseId||
    parsed.data.result.current.manifestSha256!==parsed.data.generation.manifestSha256||
    row.intendedWriteBytes!==64||row.intendedWriteDigest!==sha(parsed.data.generation.activationSha256))
    return refuse('IDEMPOTENCY_INDETERMINATE',row.operationId);
  if(row.action==='release.recover'&&(!parsed.data.adoptedFrom||parsed.data.adoptedFrom.releaseId!==parsed.data.generation.releaseId||
    parsed.data.adoptedFrom.manifestSha256!==parsed.data.generation.manifestSha256))return refuse('IDEMPOTENCY_INDETERMINATE',row.operationId);
  return parsed.data;
}
async function prove(storage:PublicationGenerationStore,head:PublicationHead,row:LedgerRow,context:V2StorageContext){
  const value=accepted(row,context);
  return row.action==='release.publish'?storage.recoverCandidate(head.leaseId,value.generation):storage.recoverRollback(head.leaseId,value.generation);
}
async function settle(broker:NativePathBroker,context:V2StorageContext,row:LedgerRow,committed:boolean){
  const current=await rows(broker,context.caseRoot);if(foldLedger(current).settled.has(row.operationId))return;
  if(current.length>=IDEMPOTENCY_MAX_ROWS)return refuse('IDEMPOTENCY_LIMIT',row.operationId);
  const value=accepted(row,context),result=committed?value.result:{};
  await appendLine(broker,context.caseRoot,serializeRow(buildRow({...row,seq:nextSeq(current),state:committed?'committed':'abandoned',
    artifactBytes:committed?64:null,artifactDigest:committed?row.intendedWriteDigest:null,resultPayload:result,
    stableDigest:committed?sha(canonicalJson(result)):null,settledAt:new Date().toISOString()})));
}
export async function reconcilePublicationPendingV2(broker:NativePathBroker,context:V2StorageContext,storage:PublicationGenerationStore,head:PublicationHead,preserveReleaseId?:string,onlyOperations?:readonly string[]){
 const actions:string[]=[],activated=new Set(storage.activationHistory(head.leaseId).map(item=>item.releaseId));
 for(const row of foldLedger(await rows(broker,context.caseRoot)).pending.filter(row=>row.workspaceId===context.workspaceId&&
  ['release.publish','release.rollback','release.recover'].includes(row.action)&&row.acceptedResult?.protocol!=='wb05-publication-discard-v2'&&
  (!onlyOperations||onlyOperations.includes(row.operationId)))){
  const value=accepted(row,context);
  if(row.action==='release.publish'&&value.generation.releaseId===preserveReleaseId&&!activated.has(preserveReleaseId))continue;
  let outcome;try{outcome=await prove(storage,head,row,context);}catch{return refuse('IDEMPOTENCY_INDETERMINATE',row.operationId);}
  if(value.privateCandidate)try{await cleanupPrivatePublicationCandidate(broker,context,value.privateCandidate);}catch{return refuse('IDEMPOTENCY_INDETERMINATE',row.operationId);}
  await settle(broker,context,row,outcome.state==='committed');
  if(outcome.state==='committed')actions.push(`recorded-publication:${value.generation.releaseId}`);
  else if(outcome.state==='cleaned')actions.push(`removed-stray:${value.generation.releaseId}`);
 }
 return [...new Set(actions)];
}

/** Discard owns a frozen set of pending operations. A repeated token never
 * cleans candidates that appeared after the first request. */
export async function openDiscardIntentV2(broker:NativePathBroker,context:V2StorageContext,storage:PublicationGenerationStore,head:PublicationHead,
 input:Extract<ReleaseRequest,{action:'release.recover';adopt:false}>,reading:{current:z.infer<typeof releaseRecoverViewSchema>['current'];unclaimed:string[]}){
 const code=await appendStorageAdmission(broker,context.caseRoot,input.workspaceId,input.clientToken);if(code)return refuse(code);
 const requestDigest=releaseIntentRequestDigest(input);let ledger=await rows(broker,context.caseRoot);
 const matching=ledger.filter(row=>row.token===input.clientToken);
 if(matching.some(row=>row.workspaceId!==context.workspaceId||row.action!=='release.recover'||row.requestDigest!==requestDigest||
   row.acceptedResult?.protocol!=='wb05-publication-discard-v2'))return refuse('IDEMPOTENCY_TOKEN_REUSED');
 let pending=matching.find(row=>row.state==='pending'),hasPending=!!pending,operationId=pending?.operationId??randomUUID();
 const check=(row:LedgerRow)=>{const value=discardAcceptedSchema.parse(row.acceptedResult);
   if(value.epochId!==context.publication.epochId||value.operationId!==row.operationId||new Set(value.targets).size!==value.targets.length||
    row.intendedWriteDigest!==sha(canonicalJson(value.result))||row.intendedWriteBytes!==Buffer.byteLength(canonicalJson(value.result)))return refuse('IDEMPOTENCY_INDETERMINATE',row.operationId);
   return value;};
 const terminal=matching.find(row=>row.state==='committed');
 if(terminal){const value=check(terminal);if(canonicalJson(terminal.resultPayload)!==canonicalJson(value.result))return refuse('IDEMPOTENCY_INDETERMINATE',terminal.operationId);
   return {replay:value.result,targets:[],result:value.result,operationId:terminal.operationId,hasPending:()=>true,begin:async()=>{},complete:async()=>{}};}
 if(matching.length&&!pending)return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
 const foreign=foldLedger(ledger).pending.find(row=>row.operationId!==operationId&&row.acceptedResult?.protocol==='wb05-publication-discard-v2');
 if(foreign)return refuse('IDEMPOTENCY_INDETERMINATE',foreign.operationId);
 const targets=pending?check(pending).targets:foldLedger(ledger).pending.filter(row=>row.workspaceId===context.workspaceId&&
  ['release.publish','release.rollback','release.recover'].includes(row.action)&&row.acceptedResult?.protocol==='wb05-publication-v2').map(row=>row.operationId);
 const activated=new Set(storage.activationHistory(head.leaseId).map(item=>item.releaseId)),removed=new Set<string>(),actions:string[]=[];
 if(!pending)for(const operation of targets){const row=ledger.find(row=>row.operationId===operation&&row.state==='pending')!;
   const value=accepted(row,context);actions.push(`${activated.has(value.generation.releaseId)?'recorded-publication':'removed-stray'}:${value.generation.releaseId}`);
   if(!activated.has(value.generation.releaseId))removed.add(value.generation.releaseId);}
 const unreferenced=reading.unclaimed.filter(id=>!removed.has(id));actions.push(...unreferenced.map(id=>`kept-unreferenced:${id}`));
 const result=pending?check(pending).result:releaseRecoverViewSchema.parse({pointerRepaired:false,current:reading.current,
   actions:actions.length?[...new Set(actions)]:['nothing-to-do'],unreferenced});
 return {replay:null,targets,result,operationId,hasPending:()=>hasPending,
   async begin(){if(pending)return;ledger=await rows(broker,context.caseRoot);if(ledger.length+2>IDEMPOTENCY_MAX_ROWS)return refuse('IDEMPOTENCY_LIMIT');
     const payload=canonicalJson(result),digest=sha(payload);
     pending=buildRow({schemaVersion:2,seq:nextSeq(ledger),workspaceId:context.workspaceId,action:input.action,token:input.clientToken,operationId,requestDigest,
       inputDigest:sha(canonicalJson(targets)),preStateDigest:sha(head.headDigest),preStateBytes:64,commitKind:'replace',intendedWriteBytes:Buffer.byteLength(payload),intendedWriteDigest:digest,
       acceptedResult:discardAcceptedSchema.parse({protocol:'wb05-publication-discard-v2',epochId:context.publication.epochId,operationId,targets,result}),
       state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,requestId:input.requestId,startedAt:new Date().toISOString(),settledAt:null});
     hasPending=true;await appendLine(broker,context.caseRoot,serializeRow(pending));},
   async complete(){if(!pending)return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE',operationId);const current=await rows(broker,context.caseRoot);
     if(foldLedger(current).settled.has(operationId))return;if(current.length>=IDEMPOTENCY_MAX_ROWS)return refuse('IDEMPOTENCY_LIMIT',operationId);
     await appendLine(broker,context.caseRoot,serializeRow(buildRow({...pending,seq:nextSeq(current),state:'committed',artifactBytes:pending.intendedWriteBytes,
       artifactDigest:pending.intendedWriteDigest,resultPayload:result,stableDigest:sha(canonicalJson(result)),settledAt:new Date().toISOString()})));}};
}
export async function adoptionSourceIntentV2(broker:NativePathBroker,context:V2StorageContext,releaseId:string){
 const matches=foldLedger(await rows(broker,context.caseRoot)).pending.filter(row=>row.workspaceId===context.workspaceId&&row.action==='release.publish')
  .map(row=>accepted(row,context)).filter(value=>value.generation.releaseId===releaseId);
 if(matches.length!==1)return refuse('IDEMPOTENCY_INDETERMINATE');return structuredClone(matches[0].generation);
}
/** Runs inside the registered case writer scope. The journal stores the exact
 * intended successor. A preparation receipt and a directory alone cannot settle
 * it; only independently protected activation/material facts can do so. */
export async function openPublicationIntentV2(broker:NativePathBroker,context:V2StorageContext,
  storage:PublicationGenerationStore,head:PublicationHead,input:Input){
  if(input.workspaceId!==context.workspaceId)return refuse('FORBIDDEN');
  const storageCode=await appendStorageAdmission(broker,context.caseRoot,input.workspaceId,input.clientToken);
  if(storageCode)return refuse(storageCode);
  const requestDigest=releaseIntentRequestDigest(input);
  let ledger=await rows(broker,context.caseRoot);
  if(ledger.some(row=>row.token===input.clientToken&&(row.workspaceId!==input.workspaceId||row.action!==input.action||row.requestDigest!==requestDigest)))
    return refuse('IDEMPOTENCY_TOKEN_REUSED');
  await reconcilePublicationPendingV2(broker,context,storage,head,input.action==='release.recover'?input.releaseId:undefined);
  ledger=await rows(broker,context.caseRoot);
  const decision=admit(foldLedger(ledger),{workspaceId:input.workspaceId,action:input.action,token:input.clientToken,requestDigest});
  if(decision.kind==='limit')return refuse('IDEMPOTENCY_LIMIT');
  if(decision.kind==='token-reused')return refuse('IDEMPOTENCY_TOKEN_REUSED');
  if(decision.kind==='replay'){
    const value=accepted(decision.row,context);
    if(decision.row.stableDigest!==sha(canonicalJson(decision.row.resultPayload))||
      canonicalJson(decision.row.resultPayload)!==canonicalJson(value.result))return refuse('IDEMPOTENCY_DIVERGENCE',decision.row.operationId);
    try{if((await prove(storage,head,decision.row,context)).state!=='committed')return refuse('IDEMPOTENCY_DIVERGENCE',decision.row.operationId);}
    catch{return refuse('IDEMPOTENCY_INDETERMINATE',decision.row.operationId);}
    return {replay:value.result,resume:null,metadata:{operationId:decision.row.operationId,tokenDigest:sha(input.clientToken),requestDigest},
      begin:async(_binding:PublicationCandidateBinding,_result:Result,_inputDigest:string,_ownership?:PrivateCandidateOwnership,_adoptedFrom?:PublicationCandidateBinding)=>{refuse('IDEMPOTENCY_DIVERGENCE');},
      complete:async(_result:Result)=>{refuse('IDEMPOTENCY_DIVERGENCE');}};
  }
  if(decision.kind!=='proceed')return refuse('IDEMPOTENCY_INDETERMINATE');
  const resume=[...ledger].reverse().find(row=>row.token===input.clientToken&&row.state==='abandoned')??null;
  const metadata={operationId:randomUUID(),tokenDigest:sha(input.clientToken),requestDigest};let pending:LedgerRow|null=null;
  return {replay:null,resume,metadata,
    async begin(raw:PublicationCandidateBinding,result:Result,inputDigest:string,ownership?:PrivateCandidateOwnership,adoptedFrom?:PublicationCandidateBinding){
      if(pending)return refuse('DUPLICATE_IN_FLIGHT',pending.operationId);
      const generation=generationSchema.parse(raw),parsed=(input.action==='release.publish'?releasePublishedSchema:input.action==='release.rollback'?releaseRollbackViewSchema:adoptionResultSchema).parse(result);
      if(generation.operationId!==metadata.operationId||generation.releaseId!==input.releaseId||generation.predecessorDigest!==head.headDigest||
        !parsed.current||parsed.current.releaseId!==generation.releaseId||parsed.current.manifestSha256!==generation.manifestSha256)
        return refuse('IDEMPOTENCY_DIVERGENCE',metadata.operationId);
      ledger=await rows(broker,context.caseRoot);if(ledger.length+2>IDEMPOTENCY_MAX_ROWS)return refuse('IDEMPOTENCY_LIMIT');
      pending=buildRow({schemaVersion:2,seq:nextSeq(ledger),workspaceId:input.workspaceId,action:input.action,token:input.clientToken,
        operationId:metadata.operationId,requestDigest:metadata.requestDigest,inputDigest,preStateDigest:sha(head.headDigest),preStateBytes:64,commitKind:'replace',intendedWriteBytes:64,
        intendedWriteDigest:sha(generation.activationSha256),acceptedResult:{protocol:'wb05-publication-v2',epochId:context.publication.epochId,generation,result:parsed,
          ...(ownership?{privateCandidate:privateCandidateOwnershipSchema.parse(ownership)}:{}),...(adoptedFrom?{adoptedFrom:generationSchema.parse(adoptedFrom)}:{})},
        state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,requestId:input.requestId,
        startedAt:new Date().toISOString(),settledAt:null});
      accepted(pending,context);await appendLine(broker,context.caseRoot,serializeRow(pending));
    },
    async complete(result:Result){
      if(!pending)return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');const value=accepted(pending,context),parsed=(input.action==='release.publish'?releasePublishedSchema:input.action==='release.rollback'?releaseRollbackViewSchema:adoptionResultSchema).parse(result);
      const observed=await storage.resolveHead();try{
        if(observed.headDigest!==value.generation.activationSha256||observed.manifest?.releaseId!==value.generation.releaseId||
          canonicalJson(parsed)!==canonicalJson(value.result))return refuse('IDEMPOTENCY_INDETERMINATE',pending.operationId);
      }finally{await storage.releaseHead(observed.leaseId);}
      await settle(broker,context,pending,true);
    }};
}
