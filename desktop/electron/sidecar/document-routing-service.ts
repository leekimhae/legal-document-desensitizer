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
import { untilRecoveryAbort, type RecoveryOptions } from './recovery.ts';

type Options={signal?:AbortSignal;onProgress?:(stage:string,percent:number)=>void;onStarted?:(pid:number)=>void;expectedSource?:ParsingSource};
type Child={convert:(input:unknown,options?:Options)=>Promise<unknown>;recover:(options?:RecoveryOptions)=>Promise<unknown>;close:()=>Promise<unknown>};
type Records=Pick<RouteRecordStore,'inputs'|'commit'|'list'|'recover'>;
type RecoveryPhase = 'startup' | 'markitdown' | 'mineru' | 'markitdown-retry' | 'mineru-retry' | 'workspace-scan' | 'route-records';
type RecoveryCode = 'TIMEOUT' | 'CANCELLED' | 'BUSY' | 'TRANSPORT_ERROR';
type RecoveryTiming = { phase: RecoveryPhase; elapsedMs: number; outcome: 'passed' | 'failed'; code: RecoveryCode | null };
type Dependencies={sidecar:Child&{samplePdf:(input:unknown,options?:Options)=>Promise<unknown>};mineru:Child;records:Records;now:()=>number;wallNow:()=>Date;
 onStartupRecovery?:(timings:readonly RecoveryTiming[])=>void|Promise<void>};
const STARTUP_RECOVERY_MS = 25_000;
const RECOVERY_SHUTDOWN_MS = 2_000;
const recoverable=new Set<ErrorCode>(['INTERNAL_ERROR','TRANSPORT_ERROR','TIMEOUT','MODEL_LOAD_FAILED','MEMORY_LIMIT']);
function code(error:unknown):ErrorCode {const parsed=errorCodeSchema.safeParse((error as {code?:unknown})?.code);return parsed.success?parsed.data:'INVALID_RESPONSE';}
function job(error:unknown):string|null {const parsed=uuidSchema.safeParse((error as {jobId?:unknown})?.jobId);return parsed.success?parsed.data:null;}
// A workspace lock held by another operation is transient contention, not a broken record
// store: the workspace contract already declares BUSY as retryable ("请稍后重试"). Relabelling
// it as a transport failure and blocking this instance forever turned one held handle into a
// permanently dead run, so the classified, path-free BUSY is rethrown unchanged. Every other
// failure keeps the generic code, so no private path from the record store reaches the surface.
function contention(error:unknown):boolean {return error instanceof WorkspaceError&&error.code==='BUSY';}
function recoveryCode(error: unknown): RecoveryCode {
 if (contention(error)) return 'BUSY';
 if (error instanceof SidecarError && (error.code === 'TIMEOUT' || error.code === 'CANCELLED')) return error.code;
 return 'TRANSPORT_ERROR';
}
export class DocumentRoutingService {
 private readonly deps:Dependencies;private active:AbortController|null=null;private pending:Promise<RouteSummary>|null=null;
 private readonly store:WorkspaceStore;
 private closed=false;private blocked=false;private startupTimedOut=false;
 private recovery:{controller:AbortController; work:Promise<void>}|null=null;
 private readonly shutdown=new AbortController();
 private closing?:Promise<void>;
 private recoveryReport?:Promise<void>;
 private readonly recoveryIO = new Set<Promise<unknown>>();
 constructor(store:WorkspaceStore,deps:Partial<Dependencies>={}){
  this.store=store;
  this.deps={sidecar:deps.sidecar??new SidecarService(store),mineru:deps.mineru??new MineruOcrService(store),records:deps.records??new RouteRecordStore(store),now:deps.now??(()=>performance.now()),wallNow:deps.wallNow??(()=>new Date()),onStartupRecovery:deps.onStartupRecovery};
 }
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
  const timer=setTimeout(()=>{expired=true;controller.abort(new SidecarError('TIMEOUT'));},input.timeoutMs);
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
      try{
       const signal=this.shutdown.signal;
       await untilRecoveryAbort(signal,()=>this.trackRecovery(()=>this.deps[engine==='markitdown'?'sidecar':'mineru'].recover({signal})));
      }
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
 recover() { return this.startRecovery(); }
 recoverStartup() { return this.startRecovery(STARTUP_RECOVERY_MS); }

 private trackRecovery(run:()=>Promise<unknown>):Promise<unknown> {
  const work = run().finally(() => { this.recoveryIO.delete(work); });
  this.recoveryIO.add(work);
  return work;
 }

 private async startRecovery(budgetMs?:number):Promise<void> {
  if (this.closed || this.active) throw new SidecarError('RESOURCE_LIMIT');
  // The timed-out operation may still be unwinding an admitted disk transaction.
  // This session stays sealed; another IPC cannot clear it or start overlapping recovery.
  if (this.startupTimedOut) throw new SidecarError('TIMEOUT');
  if (this.recovery) return this.recovery.work;

  const controller = new AbortController(), { signal } = controller;
  const startup = budgetMs !== undefined;
  const started = this.deps.now(), deadline = startup ? started + budgetMs : Infinity;
  const timings: RecoveryTiming[] = [];
  const note = (phase:RecoveryPhase, since:number, code:RecoveryCode|null) => {
   if (startup) timings.push({ phase, elapsedMs:Math.max(0,Math.floor(this.deps.now()-since)), outcome:code ? 'failed' : 'passed', code });
  };
  const expire = () => controller.abort(new SidecarError('TIMEOUT'));
  const check = () => {
   if (this.deps.now() >= deadline) expire();
   signal.throwIfAborted();
  };
  const runPhase = async (phase:RecoveryPhase, run:()=>Promise<unknown>) => {
   const start = this.deps.now();
   try {
    check();
    await untilRecoveryAbort(signal, () => this.trackRecovery(run));
    check();
    note(phase, start, null);
   } catch (error) {
    if (this.deps.now() >= deadline) expire();
    note(phase, start, recoveryCode(signal.aborted ? signal.reason : error));
    throw error;
   }
  };

  const timer = startup ? setTimeout(expire, budgetMs) : undefined;
  const work = Promise.resolve().then(async () => {
   let failure:RecoveryCode|null = null;
   try {
    const engines = ['markitdown', 'mineru'] as const;
    const recoverEngine = (engine:typeof engines[number], retry = false) => runPhase(retry ? `${engine}-retry` : engine,
     () => this.deps[engine === 'markitdown' ? 'sidecar' : 'mineru'].recover({ signal, recoverWorkspaces: !startup }));
    const first = await Promise.allSettled(engines.map(engine => recoverEngine(engine)));
    check();
    const failed = engines.filter((_engine,index) => first[index].status === 'rejected');
    const retry = await Promise.allSettled(failed.map(engine => recoverEngine(engine, true)));
    check();
    const rejected = retry.filter(result => result.status === 'rejected');
    if (rejected.some(result => !contention(result.reason))) throw new SidecarError('TRANSPORT_ERROR');
    if (rejected.length) throw rejected[0].reason;
    if (startup) await runPhase('workspace-scan', () => this.store.recover(signal));
    await runPhase('route-records', () => this.deps.records.recover(signal));
    check();
    this.blocked = false;
   } catch (error) {
    const reason = signal.aborted ? signal.reason : error;
    failure = recoveryCode(reason);
    if (contention(reason)) throw reason;
    this.blocked = true;
    if (startup && failure === 'TIMEOUT') this.startupTimedOut = true;
    throw new SidecarError(failure === 'BUSY' ? 'TRANSPORT_ERROR' : failure);
   } finally {
    clearTimeout(timer);
    this.recovery = null;
    note('startup', started, failure);
    if (startup && this.deps.onStartupRecovery) {
     const report = (this.recoveryReport ?? Promise.resolve())
      .then(() => this.deps.onStartupRecovery?.(timings)).catch(() => {}).finally(() => {
       if (this.recoveryReport === report) this.recoveryReport = undefined;
      });
     this.recoveryReport = report;
    }
   }
  });
  this.recovery = { controller, work };
  return work;
 }

 close():Promise<void> {
  this.closed = true;
  return this.closing ??= Promise.resolve().then(() => this.drain());
 }

 private async drain():Promise<void> {
  const recovery = this.recovery;
  const cancelled = new SidecarError('CANCELLED');
  this.active?.abort();
  this.shutdown.abort(cancelled);
  recovery?.controller.abort(cancelled);
  await this.pending?.catch(() => undefined);
  await recovery?.work.catch(() => undefined);
  const cleanup = Promise.allSettled([this.deps.sidecar.close(),this.deps.mineru.close()]).then(results => {
   if (results.some(result => result.status === 'rejected')) throw new SidecarError('TRANSPORT_ERROR');
  });
  const interrupted = recovery || this.startupTimedOut || this.recoveryIO.size > 0;
  if (!interrupted) await cleanup;
  if (!interrupted && !this.recoveryReport) return;
  // Native recovery transports have already been cancelled. Give cooperative
  // disk cleanup and the diagnostic receipt a short drain without holding quit indefinitely.
  const grace = new AbortController();
  const timer = setTimeout(() => grace.abort(new SidecarError('TIMEOUT')), RECOVERY_SHUTDOWN_MS);
  try {
   await untilRecoveryAbort(grace.signal, () => Promise.all([
    cleanup, this.recoveryReport, Promise.allSettled(this.recoveryIO),
   ]));
  } finally { clearTimeout(timer); }
 }
}
