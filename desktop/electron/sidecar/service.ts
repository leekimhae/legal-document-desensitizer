import { randomUUID } from 'node:crypto';
import { dirname, extname, join, resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { pdfSampleResultSchema } from '../../shared/pdf-routing-contract.ts';
import { conversionResultSchema, pdfSampleFileResultSchema, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { importedInputs } from '../import/import-store.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { plainDirectory,WorkspaceError } from '../workspace/layout.ts';
import { NativeHostTransport } from './host-transport.ts';
import { recoverNativeHost, type RecoveryOptions } from './recovery.ts';
import { SidecarError, normalizeChildError, superviseConversation } from './supervisor.ts';
import { strictJson } from '../ipc/strict-json.ts';
import {isParsingSession} from '../workspace/parsing-session.ts';
import {assertParsingSource,type ParsingSource} from './parsing-source.ts';
import {cleanDocumentFailures} from './document-failures.ts';
import {batchPrepareGate,markitdownPrepareBudget} from './markitdown-prepare.ts';
import {createMarkitdownTrace} from './markitdown-diagnostics.ts';

// MinerU shares the native ACL mutex. Allow its bounded 60 s mutex wait plus
// revocation work; conversion deadlines and prompt cancellation stay unchanged.
export const SHARED_ACL_CLEANUP_TIMEOUT_MS = 120000;
import { validateMineruHandoff, pendingMineruRequests } from './mineru-handoff.ts';

export function installationRoot():string {
  const here=dirname(fileURLToPath(import.meta.url));
  return resolve(here,here.endsWith('sidecar')||here.endsWith('chunks')?'../../..':'../..');
}
const requestSchema=z.strictObject({workspaceId:uuidSchema,materialId:uuidSchema,timeoutMs:z.number().int().min(1).max(840000).default(120000)});
type Options={signal?:AbortSignal;onProgress?:(stage:string,percent:number)=>void;onStarted?:(pid:number)=>void;expectedSource?:ParsingSource};
type ConversionOutput=z.infer<typeof conversionResultSchema>&{jobId:string;materialId:string};
type SampleOutput=z.infer<typeof pdfSampleResultSchema>&{jobId:string};
function cancellation(signal:AbortSignal):SidecarError {
  return new SidecarError(signal.reason instanceof SidecarError && signal.reason.code==='TIMEOUT'?'TIMEOUT':'CANCELLED');
}

// Trusted Main API only. Renderer/Agent cannot supply paths, executable names or frames.
export class SidecarService {
  private readonly owner=randomUUID();private active:AbortController|null=null;private pending:Promise<unknown>|null=null;
  private blocked=false;private closed=false;private recovery:Promise<void>|null=null;private ready=false;private isolationFailed=false;
  private readonly dirtyGrants=new Set<PathGrantService>();
  private readonly store:WorkspaceStore;private readonly installRoot=installationRoot();
  constructor(store:WorkspaceStore){this.store=store;this.ready=isParsingSession(store);}
  async pendingMineru(workspaceId:string) {
    if(this.closed||this.blocked||this.active)throw new SidecarError('RESOURCE_LIMIT');
    if(!this.ready)await this.recover();
    if(this.closed||this.blocked||this.active)throw new SidecarError('RESOURCE_LIMIT');
    this.active=new AbortController();
    const task=pendingMineruRequests(this.store,workspaceId);this.pending=task;
    try{return await task;}finally{this.active=null;this.pending=null;}
  }
  private get recoveryRoot():string{return join(this.store.internalRoot,'.sidecar-runtime');}
  async recover(options: RecoveryOptions = {}):Promise<void> {
    if(this.active||this.closed)throw new SidecarError('RESOURCE_LIMIT');
    if(isParsingSession(this.store)){
      if(this.dirtyGrants.size||this.isolationFailed)throw new SidecarError('ISOLATION_REQUIRED');
      this.blocked=false;this.ready=true;return;
    }
    if(this.recovery)return this.recovery;
    this.recovery=this.recoverInternal(options).then(()=>{options.signal?.throwIfAborted();this.blocked=false;this.ready=true;this.isolationFailed=false;}).catch(error=>{if(error instanceof WorkspaceError&&error.code==='BUSY')throw error;this.blocked=true;this.ready=false;throw new SidecarError('TRANSPORT_ERROR');}).finally(()=>{this.recovery=null;});
    return this.recovery;
  }
  private async recoverInternal({ signal, recoverWorkspaces = true }: RecoveryOptions = {}):Promise<void> {
    // A failed lease close keeps its broker lock alive for a safe retry.
    for(const grant of this.dirtyGrants){await grant.close();this.dirtyGrants.delete(grant);}
    signal?.throwIfAborted();
    await plainDirectory(this.store.internalRoot,true,signal);
    await mkdir(this.recoveryRoot).catch((error:NodeJS.ErrnoException)=>{if(error.code!=='EEXIST')throw error;});
    const checker=new NativePathBroker(signal);try {await checker.inspect(this.recoveryRoot);}finally{await checker.close();}
    signal?.throwIfAborted();
    await recoverNativeHost(new NativeHostTransport(this.installRoot), this.installRoot, this.recoveryRoot, 60_000, signal);
    // Native has killed any abandoned Job and removed runtime/profile resources.
    // Existing recovery then validates/removes per-case SID grants from its journal.
    if (recoverWorkspaces) await this.store.recover(signal);
  }
  async convert(raw:unknown,options:Options={}):Promise<ConversionOutput> {
    const parsed=requestSchema.safeParse(raw);if(!parsed.success)throw new SidecarError('INVALID_REQUEST');
    if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');
    if(this.active)throw new SidecarError('RESOURCE_LIMIT');
    if(options.signal?.aborted)throw new SidecarError('CANCELLED');
    if(this.recovery)await this.recovery;else if(!this.ready)await this.recover();
    if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');
    if(this.active)throw new SidecarError('RESOURCE_LIMIT');
    const controller=new AbortController();this.active=controller;
    const abort=()=>controller.abort(options.signal?.reason);options.signal?.addEventListener('abort',abort,{once:true});
    if(options.signal?.aborted)abort();
    const task=this.run(parsed.data,{...options,signal:controller.signal},'document.convert');this.pending=task;
    try {return await task as ConversionOutput;}finally{options.signal?.removeEventListener('abort',abort);this.active=null;this.pending=null;}
  }
  async samplePdf(raw:unknown,options:Options={}):Promise<SampleOutput> {
    const parsed=requestSchema.safeParse(raw);if(!parsed.success)throw new SidecarError('INVALID_REQUEST');
    if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');
    if(this.active)throw new SidecarError('RESOURCE_LIMIT');
    if(options.signal?.aborted)throw new SidecarError('CANCELLED');
    if(this.recovery)await this.recovery;else if(!this.ready)await this.recover();
    if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');
    if(this.active)throw new SidecarError('RESOURCE_LIMIT');
    const controller=new AbortController();this.active=controller;
    const abort=()=>controller.abort(options.signal?.reason);options.signal?.addEventListener('abort',abort,{once:true});
    if(options.signal?.aborted)abort();
    const task=this.run(parsed.data,{...options,signal:controller.signal},'document.pdf-sample');this.pending=task;
    try {return await task as SampleOutput;}finally{options.signal?.removeEventListener('abort',abort);this.active=null;this.pending=null;}
  }
  private async run(input:z.infer<typeof requestSchema>,options:Options&{signal:AbortSignal},method:'document.convert'|'document.pdf-sample'='document.convert'):Promise<ConversionOutput|SampleOutput> {
    const jobId=randomUUID(),binding={owner:this.owner,workspaceId:input.workspaceId,jobId};
    const trace=createMarkitdownTrace(this.store.internalRoot,jobId);
    const prepareMs=markitdownPrepareBudget(input.timeoutMs), prepareDeadline=performance.now()+prepareMs;
    let releasePrepare:((safe:boolean)=>void)|undefined, finalCode:string|undefined;
    const grants=new PathGrantService(this.store),broker=new NativePathBroker();let grantId:string|undefined;
    let cleaned=false,boundJob=false,supervised=false;
    try {
      const gate=batchPrepareGate(this.store);
      if(gate){
        const waiting=new AbortController();
        const timer=setTimeout(()=>waiting.abort(new SidecarError('TIMEOUT')),prepareMs);
        try { releasePrepare=await gate.acquire(AbortSignal.any([options.signal,waiting.signal])); }
        catch(error){
          if(options.signal.aborted)throw cancellation(options.signal);
          throw error;
        } finally { clearTimeout(timer); }
      }
      if(options.signal.aborted)throw cancellation(options.signal);
      const records=await importedInputs(this.store,input.workspaceId,new Set([input.materialId]));const material=records.find(r=>r.materialId===input.materialId);
      if(!material)throw new SidecarError('FORBIDDEN');
      assertParsingSource(material,options.expectedSource);
      const format=extname(material.path).slice(1).toLowerCase().replace(/^htm$/,'html');
      if(method==='document.pdf-sample'&&format!=='pdf')throw new SidecarError('INVALID_REQUEST');
      const grant=await grants.grantModule(binding,[input.materialId],Math.max(60000,input.timeoutMs+60000));grantId=grant.id;
      const outputDirectory=join(this.store.internalRoot,input.workspaceId,'02_解析中间产物',jobId);
      const outputInfo=await broker.inspect(outputDirectory);
      boundJob=true;
      const inputInfo=await broker.inspect(material.path);
      if(options.expectedSource&&inputInfo.identity!==options.expectedSource.identity)throw new SidecarError('INVALID_RESPONSE');
      const outputName=method==='document.pdf-sample'?'pdf-sample.json':'document.md';
      const request=sidecarRequestSchema.parse({protocolVersion:1,type:'request',requestId:randomUUID(),jobId,caseId:input.workspaceId,
        method,params:{inputPath:material.path,outputPath:join(outputDirectory,outputName),inputIdentity:inputInfo.identity,outputDirectoryIdentity:outputInfo.identity,format,sourceSha256:material.sha256},timeoutMs:input.timeoutMs});
      let sample:z.infer<typeof pdfSampleResultSchema>|undefined;
      await broker.inspect(this.recoveryRoot);
      if(options.signal.aborted)throw cancellation(options.signal);
      const prepareTimeoutMs=Math.floor(prepareDeadline-performance.now());
      if(prepareTimeoutMs<1)throw new SidecarError('TIMEOUT');
      const host=new NativeHostTransport(this.installRoot);
      supervised=true;
      const resultPromise=superviseConversation(host,request,{workingDirectory:outputDirectory,signal:options.signal,onProgress:options.onProgress,
        onStarted:pid=>{releasePrepare?.(true);options.onStarted?.(pid);},
        prepareTimeoutMs,onLifecycle:trace.note,
        cleanupTimeoutMs:SHARED_ACL_CLEANUP_TIMEOUT_MS,
        onPrepared:async sid=>{await grants.applyAcl(grant.id,binding,sid);},
        onExited:async terminal=>{
          try {
            if(terminal?.type==='result') {
              const result=method==='document.pdf-sample'?pdfSampleFileResultSchema.parse(terminal.result):conversionResultSchema.parse(terminal.result);
              const path=join(outputDirectory,result.output);
              const check={anchor:outputDirectory,anchorIdentity:outputInfo.identity};const info=await broker.inspect(path,check);
              if(info.directory||info.bytes!==result.bytes||result.sourceSha256!==material.sha256 ||
                await broker.hash(path,{...check,identity:info.identity,maxBytes:32*1024*1024})!==result.sha256)throw new SidecarError('INVALID_RESPONSE');
              if(method==='document.pdf-sample') {
                const bytes=await broker.read(path,{...check,identity:info.identity});
                try {sample=pdfSampleResultSchema.parse(strictJson(bytes.toString('utf8')));}catch{throw new SidecarError('INVALID_RESPONSE');}
                if(sample.sourceSha256!==material.sha256)throw new SidecarError('INVALID_RESPONSE');
              } else if(result.output==='mineru-request.json') {
                if(format!=='pdf')throw new SidecarError('INVALID_RESPONSE');
                validateMineruHandoff(await broker.read(path,{...check,identity:info.identity}),
                  {workspaceId:input.workspaceId,materialId:input.materialId,jobId,sourceSha256:material.sha256});
              }
            }
          }finally{await grants.revoke(grant.id,binding);}
        }});
      try {host.send({protocolVersion:1,type:'host.prepare',jobId,installRoot:this.installRoot,recoveryRoot:this.recoveryRoot});}
      catch {host.terminate();}
      const terminal=await resultPromise;cleaned=true;
      if(terminal.type!=='result')throw new SidecarError('INTERNAL_ERROR');
      if(method==='document.pdf-sample') {
        pdfSampleFileResultSchema.parse(terminal.result);
        if(!sample)throw new SidecarError('INVALID_RESPONSE');
        return {...sample,jobId};
      }
      return {...conversionResultSchema.parse(terminal.result),jobId,materialId:input.materialId};
    } catch(error) {
      if(error instanceof SidecarError&&error.code==='ISOLATION_REQUIRED')this.isolationFailed=true;
      if(!cleaned && !(error instanceof SidecarError && (['CANCELLED','TIMEOUT','INVALID_REQUEST','FORBIDDEN'].includes(error.code)||isParsingSession(this.store)&&cleanDocumentFailures.has(error.code))))this.blocked=true;
      const failure=normalizeChildError(error,boundJob?jobId:undefined,'TRANSPORT_ERROR');
      finalCode=failure.code;
      if(!supervised && finalCode==='TIMEOUT')trace.note('prepare','expired','TIMEOUT');
      throw failure;
    } finally {
      try {if(grantId)await grants.revoke(grantId,binding);await grants.close();}
      // Cleanup failure deliberately overrides success/cancellation; processing stays blocked.
      // oxlint-disable-next-line no-unsafe-finally
      catch {this.dirtyGrants.add(grants);this.blocked=true;this.isolationFailed=true;finalCode='ISOLATION_REQUIRED';throw new SidecarError('ISOLATION_REQUIRED',boundJob?jobId:undefined);}
      finally{
        try{await broker.close();}
        finally{releasePrepare?.(!this.isolationFailed);trace.finish(finalCode);}
      }
    }
  }
  async close():Promise<void>{
    this.closed=true;this.active?.abort();if(this.pending)await this.pending.catch(()=>undefined);if(this.recovery)await this.recovery.catch(()=>undefined);
    const results=await Promise.allSettled([...this.dirtyGrants].map(async grant=>{await grant.close();this.dirtyGrants.delete(grant);}));
    if(results.some(result=>result.status==='rejected')||this.isolationFailed)throw new SidecarError('ISOLATION_REQUIRED');
  }
}
