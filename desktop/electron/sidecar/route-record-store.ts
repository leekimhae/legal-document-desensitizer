import { opendir,readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { ocrResultSchema } from '../../shared/ocr-contract.ts';
import { pdfSampleResultSchema } from '../../shared/pdf-routing-contract.ts';
import { compareRouteSummaries,routeRecordSchema,routeSummary,type RouteRecord } from '../../shared/routing-contract.ts';
import { importedInputs } from '../import/import-store.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { validateMineruHandoff } from './mineru-handoff.ts';
import { validateOcrArtifacts } from './mineru-ocr-service.ts';
import { SidecarError } from './supervisor.ts';

const receiptSchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:uuidSchema,materialId:uuidSchema,jobId:uuidSchema,result:ocrResultSchema});
const json=(bytes:Buffer)=>strictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
// Key order must never decide whether two identical reports match.
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,item)=>
 item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.entries(item as Record<string,unknown>).sort(([a],[b])=>a<b?-1:a>b?1:0))
  :item);
export class RouteRecordStore {
 private readonly store:WorkspaceStore;
 constructor(store:WorkspaceStore){this.store=store;}
 inputs(workspaceId:string){return importedInputs(this.store,workspaceId);}
 private async validate(broker:NativePathBroker,parent:string,parentIdentity:string,record:RouteRecord){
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
    const path=join(directory,artifact.output),file=await broker.inspect(path,check);
    if(file.directory||file.bytes!==artifact.bytes||await broker.hash(path,{...check,identity:file.identity})!==artifact.sha256)throw Error();
    if(attempt.engine==='markitdown'){if(names.length!==1||names[0]!=='document.md')throw Error();}
    else{
     const receipt=receiptSchema.parse(json(await broker.read(join(directory,'ocr-complete.json'),check)));
     if(receipt.workspaceId!==record.workspaceId||receipt.materialId!==record.materialId||receipt.jobId!==attempt.jobId||receipt.result.sourceSha256!==record.sourceSha256||receipt.result.output!==artifact.output||receipt.result.sha256!==artifact.sha256||receipt.result.bytes!==artifact.bytes)throw Error();
     await validateOcrArtifacts(broker,directory,info.identity,receipt.result,{includeCompletionReceipt:true});
     // The report is a view of the sealed receipt, not an independent claim:
     // Main may only add the routing baseline it already holds.
     if(record.quality&&canonical({...receipt.result.quality,sampleComparison:record.quality.sampleComparison})!==canonical(record.quality))throw Error();
    }
   }
  }
 }
 async commit(raw:unknown){
  const record=routeRecordSchema.parse(raw),inputs=await this.inputs(record.workspaceId);
  if(!inputs.some(i=>i.materialId===record.materialId&&i.sha256===record.sourceSha256))throw new SidecarError('INVALID_RESPONSE');
  const material=inputs.find(i=>i.materialId===record.materialId)!;
  if(!material.path.toLowerCase().endsWith('.pdf')&&(record.sample||record.attempts.some(a=>a.engine==='mineru'||a.status==='quality-rejected')))throw new SidecarError('INVALID_RESPONSE');
  if(material.path.toLowerCase().endsWith('.pdf')&&record.mode==='auto'&&record.attempts.length&&!record.sample)throw new SidecarError('INVALID_RESPONSE');
  return this.store.transaction(record.workspaceId,async({caseRoot})=>{
   const broker=new NativePathBroker();
   try{
    const parent=join(caseRoot,'02_解析中间产物'),parentInfo=await broker.inspect(parent);
    if(!parentInfo.directory)throw Error();await this.validate(broker,parent,parentInfo.identity,record);
    const directory=join(parent,record.routeJobId),info=await broker.mkdir(directory,{anchor:parent,anchorIdentity:parentInfo.identity});
    await broker.inspect(directory,{identity:info.identity,anchor:parent,anchorIdentity:parentInfo.identity});
    await broker.writeNew(join(directory,'route.json'),Buffer.from(JSON.stringify(record)+'\n'),{anchor:directory,anchorIdentity:info.identity});
    return routeSummary(record);
   }finally{await broker.close();}
  });
 }
 async list(workspaceId:string){
  try{
   uuidSchema.parse(workspaceId);const inputs=await this.inputs(workspaceId);
   return await this.store.transaction(workspaceId,async({caseRoot})=>{
    const broker=new NativePathBroker();try{
     const parent=join(caseRoot,'02_解析中间产物'),parentInfo=await broker.inspect(parent),result=[];let count=0;
     const entries=await opendir(parent);
     for await(const entry of entries){
      if(++count>1024||!uuidSchema.safeParse(entry.name).success)throw Error();
      const directory=join(parent,entry.name),info=await broker.inspect(directory,{anchor:parent,anchorIdentity:parentInfo.identity});if(!info.directory)throw Error();
      const names=await readdir(directory);if(!names.includes('route.json'))continue;if(names.length!==1)throw Error();
      const record=routeRecordSchema.parse(json(await broker.read(join(directory,'route.json'),{anchor:directory,anchorIdentity:info.identity})));
      if(record.workspaceId!==workspaceId||record.routeJobId!==entry.name||!inputs.some(i=>i.materialId===record.materialId&&i.sha256===record.sourceSha256))throw Error();
      const material=inputs.find(i=>i.materialId===record.materialId)!;
      if(!material.path.toLowerCase().endsWith('.pdf')&&(record.sample||record.attempts.some(a=>a.engine==='mineru'||a.status==='quality-rejected')))throw Error();
      if(material.path.toLowerCase().endsWith('.pdf')&&record.mode==='auto'&&record.attempts.length&&!record.sample)throw Error();
      if(record.sample)pdfSampleResultSchema.parse(record.sample);
      await this.validate(broker,parent,parentInfo.identity,record);result.push(routeSummary(record));
     }
     return result.sort(compareRouteSummaries);
    }finally{await broker.close();}
   });
  }catch{throw new SidecarError('INVALID_RESPONSE');}
 }
 async recover(){
  const entries=await opendir(this.store.internalRoot);let count=0;
  for await(const entry of entries){if(uuidSchema.safeParse(entry.name).success){if(++count>1024)throw new SidecarError('RESOURCE_LIMIT');await this.list(entry.name);}}
 }
}
