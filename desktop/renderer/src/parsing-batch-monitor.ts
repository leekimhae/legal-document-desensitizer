import { PDF_OCR_TIMEOUT_MS } from '../../shared/pdf-ocr-limits.ts';
import {matchesWorkspaceResponse,workspaceFailure,workspaceResponseSchema,type WorkspaceRequest,type WorkspaceResponse} from '../../shared/workspace-contract.ts';
import {parsingErrorMessage} from './route-failure-message.ts';
import type {ParsingBatchSnapshot} from '../../shared/parsing-batch-contract.ts';

type RouteMode='auto'|'force-mineru';
import {noteWorkspaceRequestFinished,noteWorkspaceRequestStarted} from './workspace-inflight.ts';

type Request=(input:WorkspaceRequest)=>Promise<unknown>;
export interface ParsingMonitorState {batch:ParsingBatchSnapshot|null;busy:boolean;error:string}
const terminal=(batch:ParsingBatchSnapshot)=>!['running','cancelling'].includes(batch.state);

/** Owns polling and the workspace busy lease independently of React mounting.
 * A lost reply never authorizes a new batch: start's request UUID also names its
 * Main batch, so only readback/cancellation is retried. */
export class ParsingBatchMonitor {
 private state:ParsingMonitorState={batch:null,busy:false,error:''};
 private readonly listeners=new Set<()=>void>();
 private batchId:string|null=null;
 private generation=0;
 private timer:ReturnType<typeof setTimeout>|null=null;
 private statusPending:{generation:number;promise:Promise<void>}|null=null;
 private cancelling=false;
 private readonly workspaceId:string; private readonly request:Request; private readonly intervalMs:number;
 constructor(workspaceId:string,request:Request,intervalMs=500){this.workspaceId=workspaceId;this.request=request;this.intervalMs=intervalMs;}
 getSnapshot=():ParsingMonitorState=>this.state;
 subscribe=(listener:()=>void):(()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 private change(update:Partial<ParsingMonitorState>){this.state={...this.state,...update};for(const listener of this.listeners)listener();}
 private current(batchId:string,generation:number){return this.batchId===batchId&&this.generation===generation;}
 private async send(input:WorkspaceRequest):Promise<WorkspaceResponse>{
  try{const parsed=workspaceResponseSchema.safeParse(await this.request(input));
   return parsed.success&&matchesWorkspaceResponse(input,parsed.data)?parsed.data:workspaceFailure(input.requestId,'INVALID_RESPONSE');
  }catch{return workspaceFailure(input.requestId,'WORKSPACE_IO');}
 }
 private message(response:Extract<WorkspaceResponse,{ok:false}>){return parsingErrorMessage(response.error.code);}
 private finish(batchId:string,generation:number,update:Partial<ParsingMonitorState>){
  if(!this.current(batchId,generation)||!this.state.busy)return;
  if(this.timer)clearTimeout(this.timer);this.timer=null;
  // Release the captured lease before notifying listeners, which may start B.
  noteWorkspaceRequestFinished(batchId);this.change({...update,busy:false});
 }
 private accept(batch:ParsingBatchSnapshot,batchId:string,generation:number){
  if(!this.current(batchId,generation)||!this.state.busy||batch.batchId!==batchId||batch.workspaceId!==this.workspaceId)return;
  if(this.state.batch&&terminal(this.state.batch))return;
  if(this.cancelling&&batch.state==='running')batch={...batch,state:'cancelling'};
  if(terminal(batch)){this.finish(batchId,generation,{batch,error:''});return;}
  this.change({batch,busy:true,error:''});
 }
 private schedule(batchId:string,generation:number){
  if(!this.current(batchId,generation)||!this.state.busy||this.state.error||this.timer)return;
  const timer=setTimeout(()=>{
   if(this.timer===timer)this.timer=null;
   if(this.current(batchId,generation))void this.refresh();
  },this.intervalMs);this.timer=timer;
 }
 async start(materialIds:string[],mode:RouteMode):Promise<void>{
  if(this.state.busy||!materialIds.length)return;
  const batchId=crypto.randomUUID();const generation=++this.generation;
  this.batchId=batchId;this.statusPending=null;this.cancelling=false;
  noteWorkspaceRequestStarted(batchId);this.change({batch:null,busy:true,error:''});
  const response=await this.send({protocolVersion:1,requestId:batchId,action:'route-batch',
   workspaceId:this.workspaceId,materialIds,mode,timeoutMs:PDF_OCR_TIMEOUT_MS});
  if(!this.current(batchId,generation)||!this.state.busy)return;
  if(response.ok&&response.parsingBatch){this.accept(response.parsingBatch,batchId,generation);this.schedule(batchId,generation);return;}
  const failure=!response.ok?response:workspaceFailure(batchId,'INVALID_RESPONSE');
  if(['WORKSPACE_IO','INVALID_RESPONSE','TRANSPORT_ERROR'].includes(failure.error.code)){
   this.change({error:this.message(failure)});
   if(this.current(batchId,generation))await this.refresh();return;
  }
  this.finish(batchId,generation,{error:this.message(failure)});
 }
 refresh():Promise<void>{
  if(!this.batchId||!this.state.busy)return Promise.resolve();
  const batchId=this.batchId;const generation=this.generation;
  if(this.statusPending?.generation===generation)return this.statusPending.promise;
  const promise=(async()=>{
   const response=await this.send({protocolVersion:1,requestId:crypto.randomUUID(),action:'route-batch-status',workspaceId:this.workspaceId,batchId});
   if(!this.current(batchId,generation)||!this.state.busy)return;
   if(response.ok&&response.parsingBatch)this.accept(response.parsingBatch,batchId,generation);
   else this.change({error:this.message(!response.ok?response:workspaceFailure(null,'INVALID_RESPONSE'))});
  })().finally(()=>{
   if(!this.current(batchId,generation)||this.statusPending?.promise!==promise)return;
   this.statusPending=null;this.schedule(batchId,generation);
  });
  this.statusPending={generation,promise};return promise;
 }
 async cancel():Promise<void>{
  if(!this.batchId||!this.state.busy)return;
  const batchId=this.batchId;const generation=this.generation;
  this.cancelling=true;
  if(this.state.batch)this.change({batch:{...this.state.batch,state:'cancelling'}});
  const response=await this.send({protocolVersion:1,requestId:crypto.randomUUID(),action:'route-batch-cancel',workspaceId:this.workspaceId,batchId});
  if(!this.current(batchId,generation)||!this.state.busy)return;
  if(response.ok&&response.parsingBatch){this.accept(response.parsingBatch,batchId,generation);this.schedule(batchId,generation);}
  else this.change({error:this.message(!response.ok?response:workspaceFailure(null,'INVALID_RESPONSE'))});
 }
}
const monitors=new Map<string,ParsingBatchMonitor>();
export function parsingMonitor(workspaceId:string):ParsingBatchMonitor{
 let monitor=monitors.get(workspaceId);
 if(!monitor){monitor=new ParsingBatchMonitor(workspaceId,input=>window.caseWorkspace.request(input));monitors.set(workspaceId,monitor);}
 return monitor;
}
