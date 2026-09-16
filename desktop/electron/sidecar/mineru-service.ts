import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { z } from 'zod';
import { plainDirectory } from '../workspace/layout.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { mineruReadySchema, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { NativeHostTransport, hostEventSchema, type HostTransport } from './host-transport.ts';
import { SidecarError, superviseConversation } from './supervisor.ts';

const inputSchema=z.strictObject({timeoutMs:z.number().int().min(1).max(840000).default(300000)});
type Options={signal?:AbortSignal;onProgress?:(stage:string,percent:number)=>void};
const cleanFailures=new Set(['CANCELLED','TIMEOUT','MODEL_LOAD_FAILED','MEMORY_LIMIT','ISOLATION_REQUIRED','RUNTIME_INTEGRITY']);

// Trusted Main-only initialization API. No case files or arbitrary model parameters.
// Readiness confirms the restricted adapter loaded; it never authorizes production OCR.
export class MineruService {
  private readonly installRoot:string;private readonly recoveryRoot:string;
  private readonly createHost:()=>HostTransport;
  private active:AbortController|null=null;private pending:Promise<unknown>|null=null;
  private recovery:Promise<void>|null=null;private ready=false;private blocked=false;private closed=false;
  constructor(installRoot:string,recoveryRoot:string,createHost?:()=>HostTransport){
    this.installRoot=installRoot;this.recoveryRoot=recoveryRoot;
    this.createHost=createHost??(()=>new NativeHostTransport(installRoot,'mineru'));
  }
  async recover():Promise<void>{
    if(this.active||this.closed)throw new SidecarError('RESOURCE_LIMIT');
    if(this.recovery)return this.recovery;
    this.recovery=this.recoverInternal().then(()=>{this.ready=true;this.blocked=false;})
      .catch(()=>{this.ready=false;this.blocked=true;throw new SidecarError('TRANSPORT_ERROR');})
      .finally(()=>{this.recovery=null;});
    return this.recovery;
  }
  private async recoverInternal():Promise<void>{
    await plainDirectory(this.recoveryRoot,true);
    const broker=new NativePathBroker();try{await broker.inspect(this.recoveryRoot);}finally{await broker.close();}
    const host=this.createHost();
    await new Promise<void>((resolve,reject)=>{
      let recovered=false,failed=false;
      const timer=setTimeout(()=>{failed=true;host.terminate();},600000);
      host.on('message',(raw:unknown)=>{const parsed=hostEventSchema.safeParse(raw);
        if(!parsed.success||parsed.data.event!=='recovered'||recovered){failed=true;host.terminate();return;}
        recovered=true;host.close();});
      host.on('fault',()=>{failed=true;host.terminate();});
      host.on('close',(code:number|null)=>{clearTimeout(timer);if(code===0&&recovered&&!failed)resolve();else reject(new SidecarError('TRANSPORT_ERROR'));});
      try{host.send({protocolVersion:1,type:'host.recover',installRoot:this.installRoot,recoveryRoot:this.recoveryRoot});}
      catch{host.terminate();}
    });
    if((await readdir(this.recoveryRoot)).length!==0)throw new SidecarError('TRANSPORT_ERROR');
  }
  async initialize(raw:unknown={},options:Options={}):Promise<z.infer<typeof mineruReadySchema>>{
    const input=inputSchema.safeParse(raw);if(!input.success)throw new SidecarError('INVALID_REQUEST');
    if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');
    if(this.active)throw new SidecarError('RESOURCE_LIMIT');
    if(options.signal?.aborted)throw new SidecarError('CANCELLED');
    if(this.recovery)await this.recovery;else if(!this.ready)await this.recover();
    if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');
    if(this.active)throw new SidecarError('RESOURCE_LIMIT');
    const controller=new AbortController();this.active=controller;
    const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});
    if(options.signal?.aborted)abort();
    const task=this.run(input.data.timeoutMs,{...options,signal:controller.signal});this.pending=task;
    try{return await task;}
    finally{options.signal?.removeEventListener('abort',abort);this.active=null;this.pending=null;}
  }
  private async run(timeoutMs:number,options:Options&{signal:AbortSignal}):Promise<z.infer<typeof mineruReadySchema>>{
    if(options.signal.aborted)throw new SidecarError('CANCELLED');
    // caseId is only a correlation identity: no workspace or material is granted.
    const request=sidecarRequestSchema.parse({protocolVersion:1,type:'request',method:'mineru.initialize',
      requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),params:{},timeoutMs});
    const host=this.createHost();
    let integrityFailed=false;
    host.on('message',(raw:unknown)=>{const event=hostEventSchema.safeParse(raw);
      if(event.success&&event.data.event==='failed'&&event.data.code==='HOST_INTEGRITY')integrityFailed=true;});
    const result=superviseConversation(host,request,{signal:options.signal,onProgress:options.onProgress,
      prepareTimeoutMs:600000,cleanupTimeoutMs:180000,onPrepared:async()=>{},onExited:async()=>{}});
    try{host.send({protocolVersion:1,type:'host.prepare',jobId:request.jobId,installRoot:this.installRoot,recoveryRoot:this.recoveryRoot});}
    catch{host.terminate();}
    try{
      const terminal=await result;if(terminal.type!=='result')throw new SidecarError('INVALID_RESPONSE');
      return mineruReadySchema.parse(terminal.result);
    }catch(error){
      if(integrityFailed){
        try{await this.recoverInternal();}catch{this.blocked=true;throw new SidecarError('TRANSPORT_ERROR');}
        throw new SidecarError('RUNTIME_INTEGRITY');
      }
      if(!(error instanceof SidecarError)||!cleanFailures.has(error.code))this.blocked=true;
      throw error instanceof SidecarError?error:new SidecarError('TRANSPORT_ERROR');
    }
  }
  async close():Promise<void>{
    this.closed=true;this.active?.abort();
    if(this.pending)await this.pending.catch(()=>undefined);
    if(this.recovery)await this.recovery.catch(()=>undefined);
  }
}
