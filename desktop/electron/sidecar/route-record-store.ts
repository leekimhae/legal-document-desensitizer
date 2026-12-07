import { opendir,readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, dirname, extname, join } from 'node:path';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { ocrResultSchema } from '../../shared/ocr-contract.ts';
import { pdfSampleResultSchema } from '../../shared/pdf-routing-contract.ts';
import { compareRouteSummaries,routeRecordSchema,routeSummary,type RouteRecord } from '../../shared/routing-contract.ts';
import { SENSITIVE_MAX_TEXT_CHARS } from '../../shared/sensitive-contract.ts';
import { importedInputs, importedInputsInTransaction } from '../import/import-store.ts';
import { recoverRegionInputs } from '../case/region-input-stage.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { validateMineruHandoff } from './mineru-handoff.ts';
import { validateOcrArtifacts } from './mineru-ocr-service.ts';
import { SidecarError } from './supervisor.ts';
import {assertParsingSource,type ParsingSource} from './parsing-source.ts';

const receiptSchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:uuidSchema,materialId:uuidSchema,jobId:uuidSchema,result:ocrResultSchema});
const json=(bytes:Buffer)=>strictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
// Key order must never decide whether two identical reports match.
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,item)=>
 item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.entries(item as Record<string,unknown>).sort(([a],[b])=>a<b?-1:a>b?1:0))
  :item);
type ImportedSources=Awaited<ReturnType<typeof importedInputs>>;
type RouteView=ReturnType<typeof routeSummary>;
type VerifiedMarkdown={jobId:string;directory:string;directoryIdentity:string;bytes:number;sha256:string};
function matchesSourceFormat(record:RouteRecord,path:string){
 const pdf=path.toLowerCase().endsWith('.pdf');
 const directPaddle=record.attempts.length===1&&record.attempts[0].engine==='mineru'&&record.attempts[0].engineVersion==='paddleocr-3.7.0';
 if(!pdf)return !record.sample&&record.attempts.every(a=>a.status!=='quality-rejected'&&(a.engine!=='mineru'||directPaddle));
 return record.mode!=='auto'||!record.attempts.length||record.sample!==null||directPaddle;
}
export class RouteRecordStore {
 private readonly store:WorkspaceStore;
 constructor(store:WorkspaceStore){this.store=store;}
 inputs(workspaceId:string,materialId?:string,signal?:AbortSignal){return importedInputs(this.store,workspaceId,materialId?new Set([materialId]):undefined,signal);}
 private async validate(broker:NativePathBroker,parent:string,parentIdentity:string,record:RouteRecord,sourcePath:string){
  let verified:VerifiedMarkdown|undefined;
  for(const attempt of record.attempts){
   if(!attempt.jobId)continue;
   const directory=join(parent,attempt.jobId),info=await broker.inspect(directory,{anchor:parent,anchorIdentity:parentIdentity}),check={anchor:directory,anchorIdentity:info.identity};
   if(!info.directory)throw Error();
   if(attempt.status==='failed')continue;
   const names=await readdir(directory);
   if(attempt.status==='quality-rejected'){
    if(names.length!==1||names[0]!=='mineru-request.json')throw Error();
    const handoff=validateMineruHandoff(await broker.read(join(directory,names[0]),check),{workspaceId:record.workspaceId,materialId:record.materialId,jobId:attempt.jobId,sourceSha256:record.sourceSha256});
    if(attempt.reasons&&JSON.stringify(attempt.reasons)!==JSON.stringify(handoff.quality.reasons))throw Error();
    attempt.reasons=handoff.quality.reasons;
   }else{
    const artifact=record.artifact;if(!artifact||artifact.jobId!==attempt.jobId)throw Error();
    if(attempt.engine==='markitdown'){
     if(names.length!==1||names[0]!=='document.md')throw Error();
     const path=join(directory,artifact.output),file=await broker.inspect(path,check);
     if(file.directory||file.bytes!==artifact.bytes||await broker.hash(path,{...check,identity:file.identity,maxBytes:Math.max(1,artifact.bytes)})!==artifact.sha256)throw Error();
     verified={jobId:attempt.jobId,directory,directoryIdentity:info.identity,bytes:artifact.bytes,sha256:artifact.sha256};
    }
    else{
     const receipt=receiptSchema.parse(json(await broker.read(join(directory,'ocr-complete.json'),check)));
     if(receipt.workspaceId!==record.workspaceId||receipt.materialId!==record.materialId||receipt.jobId!==attempt.jobId||receipt.result.sourceSha256!==record.sourceSha256||receipt.result.output!==artifact.output||receipt.result.sha256!==artifact.sha256||receipt.result.bytes!==artifact.bytes)throw Error();
     const doc=await validateOcrArtifacts(broker,directory,info.identity,receipt.result,{includeCompletionReceipt:true,sourcePath});
     // The report is a view of the sealed receipt, not an independent claim:
     // Main may only add the routing baseline it already holds.
     if(record.quality&&canonical({...receipt.result.quality,sampleComparison:record.quality.sampleComparison})!==canonical(record.quality))throw Error();
     if('format' in doc)verified={jobId:attempt.jobId,directory,directoryIdentity:info.identity,bytes:doc.markdown.bytes,sha256:doc.markdown.sha256};
    }
   }
  }
  return verified;
 }
 async commit(raw:unknown,expectedSource?:ParsingSource){
  const record=routeRecordSchema.parse(raw),inputs=await this.inputs(record.workspaceId,record.materialId);
  if(!inputs.some(i=>i.materialId===record.materialId&&i.sha256===record.sourceSha256))throw new SidecarError('INVALID_RESPONSE');
  const material=inputs.find(i=>i.materialId===record.materialId)!;
  assertParsingSource(material,expectedSource);
  if(!matchesSourceFormat(record,material.path))throw new SidecarError('INVALID_RESPONSE');
  return this.store.transaction(record.workspaceId,async({caseRoot})=>{
   const broker=new NativePathBroker();
   try{
    if(expectedSource){const info=await broker.inspect(material.path,{identity:expectedSource.identity});
     if(info.bytes!==expectedSource.bytes||await broker.hash(material.path,{identity:expectedSource.identity,maxBytes:expectedSource.bytes})!==expectedSource.sha256)throw new SidecarError('INVALID_RESPONSE');}
    const parent=join(caseRoot,'02_解析中间产物'),parentInfo=await broker.inspect(parent);
    if(!parentInfo.directory)throw Error();await this.validate(broker,parent,parentInfo.identity,record,material.path);
    const directory=join(parent,record.routeJobId),info=await broker.mkdir(directory,{anchor:parent,anchorIdentity:parentInfo.identity});
    await broker.inspect(directory,{identity:info.identity,anchor:parent,anchorIdentity:parentInfo.identity});
    await broker.writeNew(join(directory,'route.json'),Buffer.from(JSON.stringify(record)+'\n'),{anchor:directory,anchorIdentity:info.identity});
    return routeSummary(record);
   }finally{await broker.close();}
  });
 }
 private async routesInContext(broker:NativePathBroker,caseRoot:string,workspaceId:string,inputs:ImportedSources,
  markdown?:{materialId:string;byRoute:Map<string,VerifiedMarkdown>}){
     const parent=join(caseRoot,'02_解析中间产物'),parentInfo=await broker.inspect(parent),result=[];let count=0;
     const materials=new Map(inputs.map(input=>[input.materialId,input]));
     const entries=await opendir(parent);
     for await(const entry of entries){
      if(++count>1024||!uuidSchema.safeParse(entry.name).success)throw Error();
      const directory=join(parent,entry.name),info=await broker.inspect(directory,{anchor:parent,anchorIdentity:parentInfo.identity});if(!info.directory)throw Error();
      const names=await readdir(directory);if(!names.includes('route.json'))continue;if(names.length!==1)throw Error();
      const record=routeRecordSchema.parse(json(await broker.read(join(directory,'route.json'),{anchor:directory,anchorIdentity:info.identity})));
      const material=materials.get(record.materialId);
      if(record.workspaceId!==workspaceId||record.routeJobId!==entry.name||material?.sha256!==record.sourceSha256)throw Error();
      if(!matchesSourceFormat(record,material.path))throw Error();
      if(record.sample)pdfSampleResultSchema.parse(record.sample);
      const verified=await this.validate(broker,parent,parentInfo.identity,record,material.path);
      if(verified&&markdown?.materialId===record.materialId)markdown.byRoute.set(record.routeJobId,verified);
      result.push(routeSummary(record));
     }
     return result.sort(compareRouteSummaries);
 }
 async list(workspaceId:string,signal?:AbortSignal){
  try{
   uuidSchema.parse(workspaceId);const inputs=await this.inputs(workspaceId,undefined,signal);
   return await this.store.transaction(workspaceId,async({caseRoot})=>{
    const broker=new NativePathBroker(signal);try{
     return await this.routesInContext(broker,caseRoot,workspaceId,inputs);
    }finally{await broker.close();}
   }, signal);
  }catch(error){
   if(error instanceof WorkspaceError&&error.code==='BUSY')throw error;
   throw new SidecarError('INVALID_RESPONSE');
  }
 }
 /** Main-only scan input. A failed latest route must never revive older text. */
 async parsedTextSource(workspaceId:string,materialId:string,options:{forRegion?:boolean}={}){
  try{
   const inputs=await this.inputs(workspaceId),source=inputs.find(item=>item.materialId===materialId);
   if(!source)throw new SidecarError('INVALID_RESPONSE');
   return await this.store.transaction(workspaceId,async({caseRoot})=>{
    const broker=new NativePathBroker();try{
     const byRoute=new Map<string,VerifiedMarkdown>();
     const latest=(await this.routesInContext(broker,caseRoot,workspaceId,inputs,{materialId,byRoute})).find(item=>item.materialId===materialId);
     if(!latest){
      if(!source.path.toLowerCase().endsWith('.txt'))return null;
      // Legacy UTF8 TXT scripts have no parser receipt. Read within this same
      // route snapshot, never after releasing it and observing an intervening failure.
      const info=await broker.inspect(source.path);
      const text=await this.readVerifiedText(broker,source.path,
       {anchor:source.path,anchorIdentity:info.identity},source.bytes,source.sha256,true);
      return {sourceKind:'verified-text' as const,sourceSha256:source.sha256,jobId:null,routeJobId:null,material:{documentId:materialId,text}};
     }
     if(latest.status!=='succeeded')throw new SidecarError('SENSITIVE_TEXT_INVALID');
     if(latest.finalEngine==='mineru'&&source.path.toLowerCase().endsWith('.pdf')){
      const ocr=await this.readOcrSourceAt(broker,caseRoot,latest,source,workspaceId,materialId);
      if(ocr.routeJobId!==latest.routeJobId||ocr.sourceSha256!==source.sha256
        ||ocr.material.documentId!==materialId)throw new SidecarError('INVALID_RESPONSE');
      return {...ocr,sourceKind:'ocr' as const};
     }
     const markdown=byRoute.get(latest.routeJobId);
     if(!markdown)throw new SidecarError('INVALID_RESPONSE');
     const extension=extname(source.path).toLowerCase();
     if(options.forRegion && extension==='.pdf')
      throw new SidecarError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
     // A logical page in a text-parser receipt says nothing about images in
     // the original Word document or web page (including pre-Paddle cases).
     let textInspection;
     if(options.forRegion && extension!=='.txt'){
      if(extension!=='.docx' && extension!=='.html' && extension!=='.htm')
       throw new SidecarError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
      const batchId=uuidSchema.parse(basename(dirname(source.path)));
      const file=await broker.inspect(source.path);
      if(file.directory||file.bytes!==source.bytes)throw new SidecarError('INVALID_RESPONSE');
      textInspection={documentId:materialId,batchId,extension,identity:file.identity,
       bytes:source.bytes,sha256:source.sha256};
     }
     const text=await this.readVerifiedText(broker,join(markdown.directory,'document.md'),
      {anchor:markdown.directory,anchorIdentity:markdown.directoryIdentity},markdown.bytes,markdown.sha256);
     return {sourceKind:'verified-text' as const,sourceSha256:source.sha256,jobId:markdown.jobId,routeJobId:latest.routeJobId,
      material:{documentId:materialId,text},...(textInspection?{textInspection}:{})};
    }finally{await broker.close();}
   });
  }catch(error){
   if(error instanceof SidecarError||error instanceof WorkspaceError&&error.code==='BUSY')throw error;
   throw new SidecarError('INVALID_RESPONSE');
  }
 }
 private async readVerifiedText(broker:NativePathBroker,path:string,
  anchor:{anchor:string;anchorIdentity:string},expectedBytes:number,expectedSha256:string,legacy=false){
     const file=await broker.inspect(path,anchor),check={...anchor,identity:file.identity};
     const maxBytes=4*SENSITIVE_MAX_TEXT_CHARS;
     if(file.directory||file.bytes!==expectedBytes)throw new SidecarError('INVALID_RESPONSE');
     if(expectedBytes>maxBytes)throw new SidecarError('SENSITIVE_SCAN_LIMIT_EXCEEDED');
     let bytes:Buffer;
     if(file.bytes<=1048576)bytes=await broker.read(path,check);
     else{
      const chunks:Buffer[]=[];
      for(let offset=0;offset<file.bytes;offset+=1048576)
       chunks.push(await broker.readChunk(path,offset,Math.min(1048576,file.bytes-offset),
        {...check,maxBytes}));
      bytes=Buffer.concat(chunks);
     }
     // Check the bytes actually handed to the scanner, including a read-time replacement.
     if(bytes.length!==expectedBytes||createHash('sha256').update(bytes).digest('hex')!==expectedSha256)
      throw new SidecarError('INVALID_RESPONSE');
     try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}
     catch{throw new SidecarError(legacy?'SENSITIVE_TEXT_INVALID':'INVALID_RESPONSE');}
 }
 async ocrSource(workspaceId:string,materialId:string){
  const inputs=await this.inputs(workspaceId),source=inputs.find(item=>item.materialId===materialId);
  if(!source||!source.path.toLowerCase().endsWith('.pdf'))return null;
  // The context reader validates every sealed route before one is selected. A later route
  // supersedes an earlier OCR run even when it chose a different engine.
  return await this.store.transaction(workspaceId,async({caseRoot})=>{
   const broker=new NativePathBroker();try{
    const latest=(await this.routesInContext(broker,caseRoot,workspaceId,inputs)).find(item=>item.materialId===materialId);
    if(!latest||latest.status!=='succeeded'||latest.finalEngine!=='mineru')return null;
    return await this.readOcrSourceAt(broker,caseRoot,latest,source,workspaceId,materialId);
   }finally{await broker.close();}
  });
 }
 private async readOcrSourceAt(broker:NativePathBroker,caseRoot:string,latest:RouteView,
  source:ImportedSources[number],workspaceId:string,materialId:string){
    const parent=join(caseRoot,'02_解析中间产物'),parentInfo=await broker.inspect(parent);
    const routeDirectory=join(parent,latest.routeJobId),routeInfo=await broker.inspect(routeDirectory,{anchor:parent,anchorIdentity:parentInfo.identity});
    if(!routeInfo.directory)throw new SidecarError('INVALID_RESPONSE');
    const record=routeRecordSchema.parse(json(await broker.read(join(routeDirectory,'route.json'),
     {anchor:routeDirectory,anchorIdentity:routeInfo.identity})));
    if(canonical(routeSummary(record))!==canonical(latest)||record.sourceSha256!==source.sha256
      ||record.artifact?.output!=='ocr.json')throw new SidecarError('INVALID_RESPONSE');
    await this.validate(broker,parent,parentInfo.identity,record,source.path);
    const jobId=record.artifact.jobId,directory=join(parent,jobId);
    const info=await broker.inspect(directory,{anchor:parent,anchorIdentity:parentInfo.identity});
    if(!info.directory)throw new SidecarError('INVALID_RESPONSE');
    const receipt=receiptSchema.parse(json(await broker.read(join(directory,'ocr-complete.json'),
     {anchor:directory,anchorIdentity:info.identity})));
    if(receipt.workspaceId!==workspaceId||receipt.materialId!==materialId||receipt.jobId!==jobId
      ||receipt.result.sourceSha256!==source.sha256||receipt.result.sha256!==record.artifact.sha256
      ||receipt.result.bytes!==record.artifact.bytes)throw new SidecarError('INVALID_RESPONSE');
    const doc=await validateOcrArtifacts(broker,directory,info.identity,receipt.result,
      {includeCompletionReceipt:true,sourcePath:source.path});
    if('format' in doc)throw new SidecarError('INVALID_RESPONSE');
    const pages=[];
    const imageFiles=[];
    const blocksByPage: (typeof doc.blocks)[] = doc.pages.map(()=>[]);
    for(const block of doc.blocks)blocksByPage[block.page-1].push(block);
    for(const page of doc.pages){
     const path=join(directory,page.image.path),check={anchor:directory,anchorIdentity:info.identity};
     const image=await broker.inspect(path,check);
     const header=await broker.readPrefix(path,26,{...check,identity:image.identity});
     const same=await broker.inspect(path,{...check,identity:image.identity});
     if(same.identity!==image.identity||await broker.hash(path,{...check,identity:image.identity})!==page.image.sha256
       ||header.subarray(0,16).toString('hex')!=='89504e470d0a1a0a0000000d49484452'
       ||header.readUInt32BE(16)!==page.width||header.readUInt32BE(20)!==page.height
       ||header[24]!==8||![2,6].includes(header[25]))throw new SidecarError('INVALID_RESPONSE');
     const blocks=blocksByPage[page.page-1].map(block=>({
      blockId:block.id,text:block.text,bbox:[Math.floor(block.bbox[0]),Math.floor(block.bbox[1]),
       Math.ceil(block.bbox[2]),Math.ceil(block.bbox[3])],
     }));
     pages.push({page:page.page,width:page.width,height:page.height,imageSha256:page.image.sha256,
      channels:header[25]===2?3:4,blocks});
     imageFiles.push({page:page.page,path,anchor:directory,anchorIdentity:info.identity,
      identity:image.identity,bytes:image.bytes,sha256:page.image.sha256});
    }
    return {sourceSha256:source.sha256,jobId,routeJobId:record.routeJobId,
      material:{documentId:materialId,text:pages.flatMap(page=>page.blocks.map(block=>block.text)).join('\n'),pages},
      imageFiles};
 }
 async recover(signal?:AbortSignal){
  const reader=new NativePathBroker(signal);
  try{
   const complete=await this.store.forEachMaintenanceWorkspace(1024,async(workspaceId,caseRoot,lockOwner)=>{
    await recoverRegionInputs(lockOwner,caseRoot,signal);
    try{
     const inputs=await importedInputsInTransaction(caseRoot,workspaceId,undefined,signal,reader);
     await this.routesInContext(reader,caseRoot,workspaceId,inputs);
    }catch(error){
     signal?.throwIfAborted();
     if(error instanceof WorkspaceError&&error.code==='BUSY')throw error;
     throw new SidecarError('INVALID_RESPONSE');
    }
   },signal);
   if(!complete)throw new SidecarError('RESOURCE_LIMIT');
  }finally{await reader.close();}
 }
}
