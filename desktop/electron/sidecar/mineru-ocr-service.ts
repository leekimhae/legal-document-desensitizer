import { createHash,randomUUID } from 'node:crypto';
import { extname,join } from 'node:path';
import { open,readFile,readdir } from 'node:fs/promises';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { ocrArtifacts,paddleDocumentSchema,ocrResultSchema } from '../../shared/ocr-contract.ts';
import { sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { importedInputs } from '../import/import-store.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { MineruService } from './mineru-service.ts';
import { installationRoot } from './service.ts';
import { NativeHostTransport } from './host-transport.ts';
import { SidecarError,normalizeChildError,superviseConversation } from './supervisor.ts';
import {isParsingSession} from '../workspace/parsing-session.ts';
import {WorkspaceError} from '../workspace/layout.ts';
import {assertParsingSource,type ParsingSource} from './parsing-source.ts';
import {createMineruDiagnosticTrace,diagnosticPayload,mineruDiagnosticPayloadSchema} from './mineru-diagnostics.ts';
import { recoverNativeHost,type RecoveryOptions } from './recovery.ts';
import {cleanDocumentFailures} from './document-failures.ts';

function safeDiagnosticCode(code:unknown){const parsed=mineruDiagnosticPayloadSchema.shape.code.safeParse(code);return parsed.success?parsed.data:'UNKNOWN_CODE' as const;}

const inputSchema=z.strictObject({workspaceId:uuidSchema,materialId:uuidSchema,timeoutMs:z.number().int().min(1).max(840000).default(840000)});
const policySchema=z.discriminatedUnion('scope',[
 z.strictObject({schemaVersion:z.literal(1),scope:z.literal('synthetic-ocr-only'),productionReady:z.literal(false),allowedSourceSha256:z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(100)}),
 z.strictObject({schemaVersion:z.literal(1),scope:z.literal('production-offline-ocr'),productionReady:z.literal(true),allowedSourceSha256:z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(0)}),
]);
type Options={signal?:AbortSignal;onProgress?:(stage:string,percent:number)=>void;onStarted?:(pid:number)=>void;expectedSource?:ParsingSource};
type Result=z.infer<typeof ocrResultSchema>;
type ReceiptBinding={workspaceId:string;materialId:string;jobId:string};

function materialFormat(path:string){
 const extension=extname(path).toLowerCase().slice(1);
 return extension==='htm'?'html':extension;
}

export async function validateOcrArtifacts(broker:NativePathBroker,directory:string,identity:string,raw:unknown,options:{includeCompletionReceipt?:boolean;sourcePath?:string}={}){
 const result=ocrResultSchema.parse(raw),check={anchor:directory,anchorIdentity:identity};
 const format=options.sourcePath?materialFormat(options.sourcePath):undefined;
 const maxBytes=format==='pdf'?1048576:64*1024*1024;
 const path=join(directory,'ocr.json'),info=await broker.inspect(path,check);
 if(info.directory||info.bytes!==result.bytes||result.bytes>maxBytes)throw new SidecarError('INVALID_RESPONSE');
 const pinned={...check,identity:info.identity};
 let bytes:Buffer;
 if(info.bytes<=1048576)bytes=await broker.read(path,pinned);
 else{
  const chunks=[];
  for(let offset=0;offset<info.bytes;offset+=1048576)
   chunks.push(await broker.readChunk(path,offset,Math.min(1048576,info.bytes-offset),{...pinned,maxBytes}));
  bytes=Buffer.concat(chunks);
 }
 if(bytes.length!==result.bytes||createHash('sha256').update(bytes).digest('hex')!==result.sha256)throw new SidecarError('INVALID_RESPONSE');
 const doc=paddleDocumentSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
 if(doc.sourceSha256!==result.sourceSha256||doc.pageCount!==result.pageCount||
    (format!==undefined&&format!==('format' in doc?doc.format:'pdf'))||(!('format' in doc)&&result.bytes>1048576))
  throw new SidecarError('INVALID_RESPONSE');
 if(!('format' in doc)&&(result.quality.totalChars>20_000_000||result.quality.pages.some(page=>page.chars>1_000_000)))throw new SidecarError('INVALID_RESPONSE');
 const assets='format' in doc?[doc.markdown]:ocrArtifacts(doc);
 if(assets.reduce((total,asset)=>total+asset.bytes,result.bytes)>256*1024**2)throw new SidecarError('INVALID_RESPONSE');
 const expected=options.includeCompletionReceipt?['ocr.json','ocr-complete.json']:['ocr.json'];
 for(const asset of assets){
  const file=join(directory,asset.path),item=await broker.inspect(file,check);
  if(item.directory||item.bytes!==asset.bytes||await broker.hash(file,{...check,identity:item.identity})!==asset.sha256)throw new SidecarError('INVALID_RESPONSE');
  if(!('format' in doc)&&asset.path.endsWith('.png')){
   const handle=await open(file,'r'),header=Buffer.alloc(24);
   try{if((await handle.read(header,0,24,0)).bytesRead!==24)throw new SidecarError('INVALID_RESPONSE');}finally{await handle.close();}
   if(header.subarray(0,16).toString('hex')!=='89504e470d0a1a0a0000000d49484452')throw new SidecarError('INVALID_RESPONSE');
   const width=header.readUInt32BE(16),height=header.readUInt32BE(20),page=doc.pages.find(p=>p.image.path===asset.path),block=doc.blocks.find(b=>b.crop?.path===asset.path);
   const crop=block&&[Math.ceil(block.bbox[2])-Math.floor(block.bbox[0]),Math.ceil(block.bbox[3])-Math.floor(block.bbox[1])];
   if(!width||!height||width>2400||height>2400||(page&&(width!==page.width||height!==page.height))||(crop&&(width!==crop[0]||height!==crop[1])))throw new SidecarError('INVALID_RESPONSE');
  }
  expected.push(asset.path);
 }
 const actual:string[]=[];
 for(const name of await readdir(directory)){
  const item=await broker.inspect(join(directory,name),check);
  if(item.directory){if('format' in doc||name!=='pages'&&name!=='crops')throw new SidecarError('INVALID_RESPONSE');
   for(const child of await readdir(join(directory,name)))actual.push(`${name}/${child}`);
  }else actual.push(name);
 }
 if(JSON.stringify(actual.sort())!==JSON.stringify(expected.sort()))throw new SidecarError('INVALID_RESPONSE');
 return doc;
}

export async function completeOcrConversation(conversation:Promise<unknown>,signal:AbortSignal,broker:NativePathBroker,directory:string,identity:string,binding:ReceiptBinding){
 const terminal=await conversation;
 if(signal.aborted)throw new SidecarError('CANCELLED');
 if(!terminal||typeof terminal!=='object'||!('type' in terminal)||(terminal as {type:unknown}).type!=='result'||!('result' in terminal))throw new SidecarError('INVALID_RESPONSE');
 const result=ocrResultSchema.parse((terminal as {result:unknown}).result);
 await broker.writeNew(join(directory,'ocr-complete.json'),Buffer.from(JSON.stringify({schemaVersion:1,...binding,result})+'\n'),{anchor:directory,anchorIdentity:identity});
 return result;
}

// Main-only, hash-allowlisted synthetic OCR. No Renderer/Agent path API.
export class MineruOcrService {
 private readonly owner=randomUUID();private readonly store:WorkspaceStore;private readonly install:string;
 private readonly runtime:MineruService;private readonly recoveryRoot:string;
 private active:AbortController|null=null;private pending:Promise<unknown>|null=null;private closed=false;private blocked=false;private isolationFailed=false;
 private readonly dirtyGrants=new Set<PathGrantService>();
 constructor(store:WorkspaceStore,install=installationRoot()){this.store=store;this.install=install;this.recoveryRoot=join(store.internalRoot,'.mineru-runtime');this.runtime=new MineruService(this.install,this.recoveryRoot);}
 async recover({ signal, recoverWorkspaces = true }: RecoveryOptions = {}){
  if(this.active||this.closed)throw new SidecarError('RESOURCE_LIMIT');
  if(isParsingSession(this.store)){if(this.dirtyGrants.size||this.isolationFailed)throw new SidecarError('ISOLATION_REQUIRED');this.blocked=false;return;}
  try{
   for(const grant of this.dirtyGrants){signal?.throwIfAborted();await grant.close();this.dirtyGrants.delete(grant);}
   // Previous versions recorded their ordinary document leases here. The
   // stdio host only removes existing journals; a clean installation skips it.
   const previous=join(this.store.internalRoot,'.sidecar-runtime');
   const entries=await readdir(previous).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return [];
    throw error;
   });
   if(entries.some(name=>name.endsWith('.sidecar.json'))){
    const checker=new NativePathBroker(signal);
    try{await checker.inspect(previous);}finally{await checker.close();}
    signal?.throwIfAborted();
    await recoverNativeHost(new NativeHostTransport(this.install,'stdio'),this.install,previous,60000,signal);
   }
   await this.runtime.recover(signal);
   if (recoverWorkspaces) await this.store.recover(signal);
   signal?.throwIfAborted();this.blocked=false;this.isolationFailed=false;
  }
  catch(error){if(error instanceof WorkspaceError&&error.code==='BUSY')throw error;this.blocked=true;throw new SidecarError('TRANSPORT_ERROR');}
 }
 async convert(raw:unknown,options:Options={}):Promise<Result&{jobId:string;materialId:string}>{
  const parsed=inputSchema.safeParse(raw);if(!parsed.success)throw new SidecarError('INVALID_REQUEST');
  if(this.closed||this.blocked)throw new SidecarError('TRANSPORT_ERROR');if(this.active)throw new SidecarError('RESOURCE_LIMIT');
  if(options.signal?.aborted)throw new SidecarError('CANCELLED');
  const controller=new AbortController();this.active=controller;const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});
  if(options.signal?.aborted)abort();
  const task=this.run(parsed.data,{...options,signal:controller.signal});this.pending=task;
  try{return await task;}finally{options.signal?.removeEventListener('abort',abort);this.active=null;this.pending=null;}
 }
 private async run(input:z.infer<typeof inputSchema>,options:Options&{signal:AbortSignal}):Promise<Result&{jobId:string;materialId:string}>{
  const broker=new NativePathBroker(),grants=new PathGrantService(this.store),jobId=randomUUID(),binding={owner:this.owner,workspaceId:input.workspaceId,jobId};let grantId:string|undefined,boundJob=false;
  const trace=createMineruDiagnosticTrace({internalRoot:this.store.internalRoot,workspaceId:input.workspaceId,jobId});
  let finalCode:string|null=null,diagnosticPhase:Parameters<typeof diagnosticPayload>[0]='main-start';
  const note=(phase:Parameters<typeof diagnosticPayload>[0],outcome:Parameters<typeof diagnosticPayload>[1],code?:string)=>{try{trace.note('main',diagnosticPayload(phase,outcome,{code:safeDiagnosticCode(code??null)}));}catch{/* Diagnostics never alter business results. */}};
  note('main-start','started');
  try{
  try{
   if(!isParsingSession(this.store))await this.runtime.recover();
   const material=(await importedInputs(this.store,input.workspaceId,new Set([input.materialId]))).find(m=>m.materialId===input.materialId);
   if(!material)throw new SidecarError('FORBIDDEN');
   const format=materialFormat(material.path);
   if(!['pdf','docx','txt','html'].includes(format))throw new SidecarError('FORBIDDEN');
   assertParsingSource(material,options.expectedSource);
   const policy=policySchema.parse(JSON.parse(await readFile(join(this.install,'references/paddle/ocr-policy.json'),'utf8')));
   if(policy.scope==='synthetic-ocr-only'&&!policy.allowedSourceSha256.includes(material.sha256))throw new SidecarError('FORBIDDEN');
   if(options.signal.aborted)throw new SidecarError('CANCELLED');
   diagnosticPhase='main-grant';note('main-grant','started');
   const grant=await grants.grantModule(binding,[input.materialId],660000);grantId=grant.id;note('main-grant','passed');diagnosticPhase='main-bind-output';note('main-bind-output','started');
   const directory=join(this.store.internalRoot,input.workspaceId,'02_解析中间产物',jobId),out=await broker.inspect(directory);boundJob=true;note('main-bind-output','passed');
   const source=await broker.inspect(material.path);
   if(options.expectedSource&&source.identity!==options.expectedSource.identity)throw new SidecarError('INVALID_RESPONSE');
   const request=sidecarRequestSchema.parse({protocolVersion:1,type:'request',method:'mineru.ocr',requestId:randomUUID(),jobId,caseId:input.workspaceId,timeoutMs:input.timeoutMs,
    params:{inputPath:material.path,outputPath:join(directory,'ocr.json'),inputIdentity:source.identity,outputDirectoryIdentity:out.identity,format,sourceSha256:material.sha256}});
   const host=new NativeHostTransport(this.install,'mineru');
   const conversation=superviseConversation(host,request,{signal:options.signal,onProgress:options.onProgress,onStarted:options.onStarted,prepareTimeoutMs:600000,cleanupTimeoutMs:180000,
    onDiagnostic:(source,payload)=>{diagnosticPhase=payload.phase;trace.note(source,payload);},
    onPrepared:async sid=>{grants.renewModule(grant.id,binding,Math.min(900000,input.timeoutMs+60000));await grants.applyAcl(grant.id,binding,sid);},
    onExited:async terminal=>{
     try{if(terminal?.type==='result'){
      const result=ocrResultSchema.parse(terminal.result);if(result.sourceSha256!==material.sha256)throw new SidecarError('INVALID_RESPONSE');
      await validateOcrArtifacts(broker,directory,out.identity,result,{sourcePath:material.path});
     }}finally{
      note('revoke','started');
      try{await grants.revoke(grant.id,binding);note('revoke','passed');}
      catch(error){
       note('revoke','failed',(error as {code?:string})?.code??'UNKNOWN_CODE');
       // Preserve the original finally-revoke error precedence.
       // oxlint-disable-next-line no-unsafe-finally
       throw error;
      }
     }
    }});
   diagnosticPhase='prepare-sent';note('prepare-sent','started');
   try{host.send({protocolVersion:1,type:'host.prepare',jobId,installRoot:this.install,recoveryRoot:this.recoveryRoot,
    ...(format==='pdf'?{}:{structuredText:true})});}catch{host.terminate();}
   // This Main-owned receipt is written only after child exit, validation and ACL/profile cleanup.
   const result=await completeOcrConversation(conversation,options.signal,broker,directory,out.identity,{workspaceId:input.workspaceId,materialId:input.materialId,jobId});
   return {...result,jobId,materialId:input.materialId};
  }catch(error){
   finalCode=(error as {code?:string})?.code??'UNKNOWN_CODE';note(diagnosticPhase,'failed',finalCode);
   if(error instanceof SidecarError&&error.code==='ISOLATION_REQUIRED')this.isolationFailed=true;
   if(!(error instanceof SidecarError)||!(['CANCELLED','TIMEOUT','FORBIDDEN','INVALID_REQUEST'].includes(error.code)||isParsingSession(this.store)&&cleanDocumentFailures.has(error.code)))this.blocked=true;
   const failure=normalizeChildError(error,boundJob?jobId:undefined,'INVALID_RESPONSE');finalCode=failure.code;throw failure;
  }finally{
   try{note('revoke','started');if(grantId)await grants.revoke(grantId,binding);await grants.close();note('revoke','passed');}
   // oxlint-disable-next-line no-unsafe-finally
   catch{finalCode='ISOLATION_REQUIRED';note('revoke','failed',finalCode);this.dirtyGrants.add(grants);this.blocked=true;this.isolationFailed=true;throw new SidecarError('ISOLATION_REQUIRED',boundJob?jobId:undefined);}
   finally{
    try{await broker.close();}catch(error){
     finalCode=(error as {code?:string})?.code??'UNKNOWN_CODE';note('revoke','failed',finalCode);
     // Preserve the original broker-close error precedence.
     // oxlint-disable-next-line no-unsafe-finally
     throw error;
    }
   }
  }
  }finally{trace.finish(finalCode?'failed':'passed',finalCode??undefined);}
 }
 async close(){this.closed=true;this.active?.abort();if(this.pending)await this.pending.catch(()=>undefined);await this.runtime.close();for(const grant of this.dirtyGrants)await grant.close();this.dirtyGrants.clear();if(this.isolationFailed)throw new SidecarError('ISOLATION_REQUIRED');}
}
