import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { errorCodeSchema,uuidSchema,type ErrorCode } from '../../shared/ipc-contract.ts';
import { pdfSampleResultSchema } from '../../shared/pdf-routing-contract.ts';
import { conversionResultSchema } from '../../shared/sidecar-contract.ts';
import { ocrResultSchema } from '../../shared/ocr-contract.ts';
import { routeEngineVersions,routeInputSchema,routeSummarySchema,type RouteRecord,type RouteSummary } from '../../shared/routing-contract.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { ocrQualityReport } from './ocr-quality-report.ts';
import { RouteRecordStore } from './route-record-store.ts';
import { SidecarService } from './service.ts';
import { MineruOcrService } from './mineru-ocr-service.ts';
import { SidecarError } from './supervisor.ts';
import {assertParsingSource,type ParsingSource} from './parsing-source.ts';

type Options={signal?:AbortSignal;onProgress?:(stage:string,percent:number)=>void;onStarted?:(pid:number)=>void;expectedSource?:ParsingSource};
type Child={convert:(input:unknown,options?:Options)=>Promise<unknown>;recover:()=>Promise<unknown>;close:()=>Promise<unknown>};
type Records=Pick<RouteRecordStore,'inputs'|'commit'|'list'|'recover'>;
type Dependencies={sidecar:Child&{samplePdf:(input:unknown,options?:Options)=>Promise<unknown>};mineru:Child;records:Records;now:()=>number;wallNow:()=>Date};
const recoverable=new Set<ErrorCode>(['INTERNAL_ERROR','TRANSPORT_ERROR','TIMEOUT','MODEL_LOAD_FAILED','MEMORY_LIMIT']);
function code(error:unknown):ErrorCode {const parsed=errorCodeSchema.safeParse((error as {code?:unknown})?.code);return parsed.success?parsed.data:'INVALID_RESPONSE';}
function job(error:unknown):string|null {const parsed=uuidSchema.safeParse((error as {jobId?:unknown})?.jobId);return parsed.success?parsed.data:null;}
// A workspace lock held by another operation is transient contention, not a broken record
// store: the workspace contract already declares BUSY as retryable ("请稍后重试"). Relabelling
// it as a transport failure and blocking this instance forever turned one held handle into a
// permanently dead run, so the classified, path-free BUSY is rethrown unchanged. Every other
// failure keeps the generic code, so no private path from the record store reaches the surface.
function contention(error:unknown):boolean {return error instanceof WorkspaceError&&error.code==='BUSY';}
export class DocumentRoutingService {
 private readonly deps:Dependencies;private active:AbortController|null=null;private pending:Promise<RouteSummary>|null=null;
 private closed=false;private blocked=false;private recovery:Promise<void>|null=null;
 constructor(store:WorkspaceStore,deps:Partial<Dependencies>={}){this.deps={sidecar:deps.sidecar??new SidecarService(store),mineru:deps.mineru??new MineruOcrService(store),records:deps.records??new RouteRecordStore(store),now:deps.now??(()=>performance.now()),wallNow:deps.wallNow??(()=>new Date())};}
 async route(raw:unknown,options:Options={}):Promise<RouteSummary>{
  const parsed=routeInputSchema.safeParse(raw);if(!parsed.success)throw new SidecarError('INVALID_REQUEST');
  if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');if(this.active||this.recovery)throw new SidecarError('RESOURCE_LIMIT');
  const controller=new AbortController();this.active=controller;const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)abort();
  const task=this.run(parsed.data,{...options,signal:controller.signal},controller);this.pending=task;
  try{return await task;}finally{options.signal?.removeEventListener('abort',abort);this.active=null;this.pending=null;}
 }
 private async run(input:ReturnType<typeof routeInputSchema.parse>,options:Options&{signal:AbortSignal},controller:AbortController):Promise<RouteSummary>{
  const started=this.deps.now(),deadline=started+input.timeoutMs;let expired=false;
  const elapsed=(since:number)=>Math.max(0,Math.floor(this.deps.now()-since));
  const timer=setTimeout(()=>{expired=true;controller.abort();},input.timeoutMs);
  const remaining=()=>{if(options.signal.aborted)throw new SidecarError(expired?'TIMEOUT':'CANCELLED');const ms=Math.floor(deadline-this.deps.now());if(ms<1)throw new SidecarError('TIMEOUT');return ms;};
  try{
   const material=(await this.deps.records.inputs(input.workspaceId,input.materialId)).find(i=>i.materialId===input.materialId);
   if(!material)throw new SidecarError('FORBIDDEN');assertParsingSource(material,options.expectedSource);const pdf=extname(material.path).toLowerCase()==='.pdf';
   if(!pdf&&input.mode==='force-mineru')throw new SidecarError('INVALID_REQUEST');
   const record:RouteRecord={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:input.workspaceId,materialId:input.materialId,routeJobId:randomUUID(),completedAt:this.deps.wallNow().toISOString(),durationMs:0,sourceSha256:material.sha256,mode:input.mode,sample:null,attempts:[],status:'failed',finalEngine:null,productionReady:false};
   let stage:NonNullable<RouteRecord['failureStage']>='before-engine';
   try{
    if(options.signal.aborted)throw new SidecarError('CANCELLED');let engine:'markitdown'|'mineru'=input.mode==='force-mineru'?'mineru':'markitdown';
    if(pdf&&input.mode==='auto'){
     stage='sampling';const raw=await this.deps.sidecar.samplePdf({workspaceId:input.workspaceId,materialId:input.materialId,timeoutMs:remaining()},options);
     if(!raw||typeof raw!=='object')throw new SidecarError('INVALID_RESPONSE');
     const {jobId,...sample}=raw as Record<string,unknown>;uuidSchema.parse(jobId);const validatedSample=pdfSampleResultSchema.parse(sample);
     if(validatedSample.sourceSha256!==material.sha256)throw new SidecarError('INVALID_RESPONSE');record.sample=validatedSample;engine=record.sample.preferredEngine;
    }
    const attempted=new Set<string>();
    while(!attempted.has(engine)&&attempted.size<2){
     const timeoutMs=remaining();
     stage='engine';attempted.add(engine);let currentJob:string|null=null;
     const attemptStarted=this.deps.now(),engineVersion=routeEngineVersions[engine];
     try{
      const raw=await this.deps[engine==='markitdown'?'sidecar':'mineru'].convert({workspaceId:input.workspaceId,materialId:input.materialId,timeoutMs},options);
      if(!raw||typeof raw!=='object')throw new SidecarError('INVALID_RESPONSE');
      const {jobId,materialId,...child}=raw as Record<string,unknown>;currentJob=uuidSchema.parse(jobId);
      if(materialId!==undefined&&materialId!==input.materialId)throw new SidecarError('INVALID_RESPONSE');
      const result=engine==='markitdown'?conversionResultSchema.parse(child):ocrResultSchema.parse(child);
      if(result.sourceSha256!==material.sha256)throw new SidecarError('INVALID_RESPONSE');remaining();
      // Build the quality report before recording success: a report that cannot
      // be bound to the routing baseline is a failed attempt, not a silent pass.
      const quality=engine==='mineru'&&'quality' in result?ocrQualityReport(result.quality,record.sample):null;
      if(result.output==='mineru-request.json'){
       record.attempts.push({engine,engineVersion,durationMs:elapsed(attemptStarted),status:'quality-rejected',jobId:currentJob,errorCode:'INVALID_RESPONSE'});record.errorCode='INVALID_RESPONSE';
      }else{
       if(quality)record.quality=quality;
       record.attempts.push({engine,engineVersion,durationMs:elapsed(attemptStarted),status:'succeeded',jobId:currentJob});record.status='succeeded';record.finalEngine=engine;
       record.artifact={jobId:currentJob,output:result.output,sha256:result.sha256,bytes:result.bytes};delete record.errorCode;break;
      }
     }catch(error){
      const failure=code(error)==='ISOLATION_REQUIRED'?'ISOLATION_REQUIRED':options.signal.aborted?(expired?'TIMEOUT':'CANCELLED'):code(error);
      record.attempts.push({engine,engineVersion,durationMs:elapsed(attemptStarted),status:'failed',jobId:currentJob??job(error),errorCode:failure});record.errorCode=failure;
      if(!recoverable.has(failure))break;
      // This single, child-bounded recovery is safety cleanup, even after the
      // processing deadline. Only the unchanged remaining budget permits fallback.
      try{await this.deps[engine==='markitdown'?'sidecar':'mineru'].recover();}
      catch{throw new SidecarError('ISOLATION_REQUIRED');}
      remaining();
     }
     if(input.mode!=='auto'||!pdf||options.signal.aborted)break;
     engine=engine==='markitdown'?'mineru':'markitdown';
    }
   }catch(error){record.errorCode=code(error)==='ISOLATION_REQUIRED'?'ISOLATION_REQUIRED':options.signal.aborted?(expired?'TIMEOUT':'CANCELLED'):code(error);}
   if(record.status!=='succeeded'){record.errorCode??='INVALID_RESPONSE';record.status=record.errorCode==='CANCELLED'?'cancelled':'failed';record.failureStage=stage;}
   record.completedAt=this.deps.wallNow().toISOString();record.durationMs=elapsed(started);
   clearTimeout(timer);
   try{const summary=routeSummarySchema.parse(await this.deps.records.commit(record,options.expectedSource));if(record.errorCode==='ISOLATION_REQUIRED')this.blocked=true;return summary;}catch(error){if(contention(error))throw error;this.blocked=true;throw new SidecarError('TRANSPORT_ERROR');}
  }finally{clearTimeout(timer);}
 }
 async list(workspaceId:string){if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');if(this.active||this.recovery)throw new SidecarError('RESOURCE_LIMIT');return this.deps.records.list(workspaceId);}
 async recover(){
  if(this.closed||this.active)throw new SidecarError('RESOURCE_LIMIT');if(this.recovery)return this.recovery;
  this.recovery=(async()=>{
   try{
    const children=[this.deps.sidecar,this.deps.mineru];
    const first=await Promise.allSettled(children.map(async child=>child.recover()));
    // Either service may hold the shared case lock needed by the other. Let both
    // release their own retained grants before retrying only unsuccessful work.
    const failed=children.filter((_child,index)=>first[index].status==='rejected');
    const retry=await Promise.allSettled(failed.map(async child=>child.recover()));
    const rejected=retry.filter(result=>result.status==='rejected');
    if(rejected.some(result=>!contention(result.reason)))throw new SidecarError('TRANSPORT_ERROR');
    if(rejected.length)throw rejected[0].reason;
    await this.deps.records.recover();this.blocked=false;
   }catch(error){if(contention(error))throw error;this.blocked=true;throw new SidecarError('TRANSPORT_ERROR');}finally{this.recovery=null;}
  })();return this.recovery;
 }
 async close(){this.closed=true;this.active?.abort();await this.pending?.catch(()=>undefined);await this.recovery?.catch(()=>undefined);const results=await Promise.allSettled([this.deps.sidecar.close(),this.deps.mineru.close()]);if(results.some(r=>r.status==='rejected'))throw new SidecarError('TRANSPORT_ERROR');}
}
