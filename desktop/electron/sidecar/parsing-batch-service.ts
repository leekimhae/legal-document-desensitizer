import {randomUUID} from 'node:crypto';
import {parsingBatchInputSchema,type ParsingBatchInput,type ParsingBatchSnapshot} from '../../shared/parsing-batch-contract.ts';
import {errorCodeSchema,uuidSchema,type ErrorCode} from '../../shared/ipc-contract.ts';
import type {WorkspaceStore} from '../workspace/workspace-store.ts';
import {withParsingSession} from '../workspace/parsing-session.ts';
import {snapshotParsingInputs,type ParsingSource} from './parsing-source.ts';
import {DocumentRoutingService} from './document-routing-service.ts';
import {MineruOcrService} from './mineru-ocr-service.ts';
import {SidecarError} from './supervisor.ts';
import {cleanDocumentFailures as safeFailures} from './document-failures.ts';

type Worker=Pick<DocumentRoutingService,'route'|'close'>;
type Ocr=Pick<MineruOcrService,'convert'|'recover'|'close'>;
type Dependencies={prepare:(signal:AbortSignal)=>Promise<void>;session:<T>(id:string,operation:(scoped:WorkspaceStore)=>Promise<T>)=>Promise<T>;
 inputs:typeof snapshotParsingInputs;worker:(scoped:WorkspaceStore,ocr:Ocr)=>Worker;ocr:(scoped:WorkspaceStore)=>Ocr};
const recoverable=new Set<ErrorCode>(['INTERNAL_ERROR','TRANSPORT_ERROR','TIMEOUT','MODEL_LOAD_FAILED','MEMORY_LIMIT']);
const errorCode=(error:unknown):ErrorCode=>{const parsed=errorCodeSchema.safeParse((error as {code?:unknown})?.code);return parsed.success?parsed.data:'INVALID_RESPONSE';};

// One global admission slot across windows, plus two document workers and one OCR
// permit inside it. The native services still own one process tree per worker.
let activeBatch:symbol|null=null;
export class ParsingBatchService{
 private readonly deps:Dependencies;private snapshot:ParsingBatchSnapshot|null=null;
 private controller:AbortController|null=null;private pending:Promise<void>|null=null;private blocked=false;private closed=false;
 private readonly admission=Symbol('parsing-batch');
 constructor(store:WorkspaceStore,deps:Partial<Dependencies>={}){
  this.deps={prepare:deps.prepare??(async signal=>{
   signal.throwIfAborted();
   const router=new DocumentRoutingService(store);
   const cancel=()=>{void router.close().catch(()=>{});};
   signal.addEventListener('abort',cancel,{once:true});
   try{await router.recover();}finally{signal.removeEventListener('abort',cancel);await router.close();}
  }),
   session:deps.session??((id,run)=>withParsingSession(store,id,run)),inputs:deps.inputs??snapshotParsingInputs,
   worker:deps.worker??((scoped,ocr)=>new DocumentRoutingService(scoped,{mineru:ocr})),ocr:deps.ocr??(scoped=>new MineruOcrService(scoped))};
 }
 start(raw:unknown,batchId:string=randomUUID()):ParsingBatchSnapshot{
  const parsed=parsingBatchInputSchema.safeParse(raw);if(!parsed.success)throw new SidecarError('INVALID_REQUEST');
  if(!uuidSchema.safeParse(batchId).success)throw new SidecarError('INVALID_REQUEST');
  if(this.closed||this.blocked)throw new SidecarError('ISOLATION_REQUIRED');if(activeBatch||this.pending)throw new SidecarError('RESOURCE_LIMIT');
  const input=parsed.data;this.snapshot={batchId,workspaceId:input.workspaceId,state:'running',items:input.materialIds.map(materialId=>({materialId,state:'queued'}))};
  this.controller=new AbortController();activeBatch=this.admission;
  this.pending=this.run(input,this.controller.signal).finally(()=>{this.pending=null;this.controller=null;if(activeBatch===this.admission)activeBatch=null;});
  return structuredClone(this.snapshot);
 }
 status(workspaceId:string,batchId:string):ParsingBatchSnapshot{
  if(!this.snapshot||this.snapshot.workspaceId!==workspaceId||this.snapshot.batchId!==batchId)throw new SidecarError('FORBIDDEN');
  return structuredClone(this.snapshot);
 }
 cancel(workspaceId:string,batchId:string):ParsingBatchSnapshot{
  this.status(workspaceId,batchId);if(this.pending){this.snapshot!.state='cancelling';this.controller?.abort();}return this.status(workspaceId,batchId);
 }
 cancelActive(){if(this.snapshot&&this.pending)this.cancel(this.snapshot.workspaceId,this.snapshot.batchId);}
 get busy(){return !!this.pending;}
 get requiresRecovery(){return this.blocked;}
 async drain(){await this.pending;}
 async close(){this.closed=true;this.cancelActive();await this.drain();if(this.blocked)throw new SidecarError('ISOLATION_REQUIRED');}
 private async run(input:ParsingBatchInput,signal:AbortSignal):Promise<void>{
  let unsafe=false,dispatched=false;
  try{
   await this.deps.prepare(signal);if(signal.aborted)return;
   await this.deps.session(input.workspaceId,async scoped=>{
    const sources=await this.deps.inputs(scoped,input.workspaceId,new Set(input.materialIds));
    if(input.materialIds.some(id=>!sources.some(source=>source.materialId===id)))throw new SidecarError('FORBIDDEN');
    // Both document slots use the same Paddle service implementation. Only PDF
    // loads the large OCR model, so serialize those jobs across the two slots.
    let ocrTail:Promise<unknown>=Promise.resolve();
    const services=[this.deps.ocr(scoped),this.deps.ocr(scoped)];
    const workers=services.map(service=>this.deps.worker(scoped,{
     convert:async(raw:unknown,options:Parameters<MineruOcrService['convert']>[1])=>{
      if(signal.aborted||options?.signal?.aborted)throw new SidecarError('CANCELLED');
      try{return await service.convert(raw,options);}
      catch(error){if(!signal.aborted&&recoverable.has(errorCode(error)))await service.recover({signal});throw error;}
     },
     recover:async()=>{},close:async()=>{},
    }));
    const dispatch=async(worker:Worker,item:ParsingBatchSnapshot['items'][number],source:ParsingSource)=>{
      if(signal.aborted)return;
      item.state='running';dispatched=true;
      try{const route=await worker.route({workspaceId:input.workspaceId,mode:input.mode,timeoutMs:input.timeoutMs,materialId:item.materialId},{signal,expectedSource:source,onProgress:(stage,percent)=>{
       // Native stage names are enum validated; still constrain the presentation
       // surface so dependency failures cannot leak paths or arbitrary messages.
       if(/^[a-z][a-z0-9-]{0,63}$/.test(stage))item.stage=stage;
       if(Number.isFinite(percent))item.percent=Math.max(0,Math.min(100,Math.floor(percent)));
      }});item.route=route;item.state=route.status;item.errorCode=route.errorCode;
       const policyRefusal=route.errorCode==='FORBIDDEN'&&route.attempts?.at(-1)?.engine==='mineru'&&route.attempts.at(-1)?.jobId===null;
       if(route.status==='failed'&&route.errorCode&&!safeFailures.has(route.errorCode)&&!policyRefusal){unsafe=true;this.snapshot!.errorCode=route.errorCode;this.controller?.abort();}
      }catch(error){const code=errorCode(error);item.errorCode=code;item.state=code==='CANCELLED'?'cancelled':'failed';
       if(!safeFailures.has(code)){unsafe=true;this.snapshot!.errorCode=code;this.controller?.abort();}}
    };
    let cursor=0;
    const work=async(worker:Worker)=>{
     while(!signal.aborted&&cursor<this.snapshot!.items.length){
      const item=this.snapshot!.items[cursor++],source=sources.find(source=>source.materialId===item.materialId)!;
      // Waiting for another PDF must not consume this document's route deadline.
      if(/\.pdf$/i.test(source.path)){
       const task=ocrTail.then(()=>dispatch(worker,item,source));
       ocrTail=task.catch(()=>undefined);await task;
      }else await dispatch(worker,item,source);
     }
    };
    try{await Promise.all(workers.map(work));}
    finally{await ocrTail;const results=await Promise.allSettled(workers.map(worker=>worker.close()));
     const ocrResult=await Promise.allSettled(services.map(service=>service.close()));
     // oxlint-disable-next-line no-unsafe-finally -- Cleanup uncertainty overrides any processing result.
     if([...results,...ocrResult].some(result=>result.status==='rejected'))throw new SidecarError('ISOLATION_REQUIRED');}
   });
  }catch(error){if(signal.aborted&&!dispatched&&errorCode(error)==='CANCELLED')return;
   unsafe=true;const rawCode=(error as {code?:unknown})?.code,code=rawCode==='BUSY'||rawCode==='PATH_BUSY'?'RESOURCE_LIMIT':errorCode(error);
   this.blocked=dispatched||!['FORBIDDEN','INVALID_REQUEST','RESOURCE_LIMIT'].includes(code);this.snapshot!.errorCode=code;
   const item=this.snapshot!.items.find(item=>item.state==='queued'||item.state==='running');
   if(item){item.state='failed';item.errorCode=code;}
  }
  finally{
   for(const item of this.snapshot!.items)if(item.state==='queued'||item.state==='running')item.state='cancelled';
   this.snapshot!.state=unsafe?'failed':signal.aborted?'cancelled':'completed';
  }
 }
}
