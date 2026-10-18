import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,resolve,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {importSelected} from '../../desktop/electron/import/import-store.ts';
import {DocumentRoutingService} from '../../desktop/electron/sidecar/document-routing-service.ts';
import {ParsingBatchService} from '../../desktop/electron/sidecar/parsing-batch-service.ts';
import {parsingBatchSnapshotSchema} from '../../desktop/shared/parsing-batch-contract.ts';
import {withParsingSession} from '../../desktop/electron/workspace/parsing-session.ts';

test('a clean invalid PDF failure does not poison the same native worker for the next document',{timeout:180000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'batch-invalid-')),internal=join(root,'internal'),publish=join(root,'publish');
 await mkdir(internal);await mkdir(publish);
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.createV2(publish,'Synthetic invalid PDF');
 const bad=join(root,'bad.pdf'),good=join(root,'good.txt');
 await writeFile(bad,'%PDF-1.7\nThis generated fixture has no valid PDF objects.\n%%EOF');await writeFile(good,'Generated public fixture text.\n');
 const imports=await importSelected(store,workspace.workspaceId,[bad,good]);assert.equal(imports.documents.length,2);
 t.after(async()=>{const child=relative(resolve(tmpdir()),resolve(root));assert.ok(!isAbsolute(child)&&child.startsWith('batch-invalid-')&&!child.includes('..'));await rm(root,{recursive:true,force:true});});
 const preparation=new DocumentRoutingService(store);try{await preparation.recover();}finally{await preparation.close();}
 let first,second;
 await withParsingSession(store,workspace.workspaceId,async scoped=>{
  const router=new DocumentRoutingService(scoped);
  try{
   first=await router.route({workspaceId:workspace.workspaceId,materialId:imports.documents[0].materialId,mode:'auto',timeoutMs:120000});
   second=await router.route({workspaceId:workspace.workspaceId,materialId:imports.documents[1].materialId,mode:'auto',timeoutMs:120000});
  }finally{await router.close();}
 });
 assert.equal(first.errorCode,'INVALID_PDF');assert.equal(second.status,'succeeded',JSON.stringify(second));
 await store.open(workspace.workspaceId);
});

test('small real batch cancellation drains source-bound workers and releases the case',{timeout:180000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'batch-cancel-')),internal=join(root,'internal'),publish=join(root,'publish');
 await mkdir(internal);await mkdir(publish);
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.createV2(publish,'Synthetic cancellation');
 const paths=['one.txt','two.txt'].map(name=>join(root,name));
 for(const path of paths)await writeFile(path,'Generated public fixture text.\n');
 const imports=await importSelected(store,workspace.workspaceId,paths),pids=[];
 const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
 const service=new ParsingBatchService(store,{worker:(scoped,ocr)=>{
  const router=new DocumentRoutingService(scoped,{mineru:ocr});return {route:async(input,options)=>router.route(input,{...options,onStarted:pid=>{
   pids.push(pid);service.cancelActive();
  }}),close:()=>router.close()};
 }});
 t.after(async()=>{await service.close();const child=relative(resolve(tmpdir()),resolve(root));assert.ok(!isAbsolute(child)&&child.startsWith('batch-cancel-')&&!child.includes('..'));await rm(root,{recursive:true,force:true});});
 const started=service.start({workspaceId:workspace.workspaceId,materialIds:imports.documents.map(item=>item.materialId),mode:'auto',timeoutMs:120000});
 await service.drain();
 const result=parsingBatchSnapshotSchema.parse(service.status(workspace.workspaceId,started.batchId));
 t.diagnostic(JSON.stringify({state:result.state,items:result.items.map(item=>({state:item.state,errorCode:item.errorCode}))}));
 assert.ok(pids.length>0);assert.equal(result.state,'cancelled',JSON.stringify(result));
 assert.ok(result.items.every(item=>item.state==='cancelled'));assert.ok(pids.every(pid=>!alive(pid)));
 assert.equal(service.requiresRecovery,false);
 const caseRoot=join(internal,workspace.workspaceId);
 assert.equal((await readdir(join(caseRoot,'04_审计与恢复'))).filter(name=>name.startsWith('.path-lease')).length,0);
 assert.deepEqual(await readdir(join(internal,'.sidecar-runtime')),[]);assert.deepEqual(await readdir(join(internal,'.mineru-runtime')),[]);
 await store.open(workspace.workspaceId);
});

test('real batch starts two isolated Python workers simultaneously and cancellation drains without rewriting prior results',{timeout:360000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'batch-python-')),internal=join(root,'internal'),publish=join(root,'publish');
 await mkdir(internal);await mkdir(publish);
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.createV2(publish,'Synthetic batch concurrency');
 const paths=['one.html','two.html'].map(name=>join(root,name));
 // Parsing enough independent nodes keeps the first child alive while the
 // second sandbox is prepared; these inputs contain only generated fixture text.
 const html='<html><body>'+('<p>synthetic ordinary public text</p>'.repeat(550000))+'</body></html>';
 for(const path of paths)await writeFile(path,html);
 const imports=await importSelected(store,workspace.workspaceId,paths),pids=[],live=new Set();let overlap=false,cancelOnStart=false;
 const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
 const service=new ParsingBatchService(store,{worker:(scoped,ocr)=>{
  const router=new DocumentRoutingService(scoped,{mineru:ocr});return {route:async(input,options)=>router.route(input,{...options,onStarted:pid=>{
   for(const previous of live)if(alive(previous))overlap=true;
   pids.push(pid);live.add(pid);if(cancelOnStart)service.cancelActive();
  }}),close:()=>router.close()};
 }});
 t.after(async()=>{await service.close();const child=relative(resolve(tmpdir()),resolve(root));assert.ok(!isAbsolute(child)&&child.startsWith('batch-python-')&&!child.includes('..'));await rm(root,{recursive:true,force:true});});
 const input={workspaceId:workspace.workspaceId,materialIds:imports.documents.map(item=>item.materialId),mode:'auto',timeoutMs:180000};
 const first=service.start(input);await service.drain();const completed=parsingBatchSnapshotSchema.parse(service.status(workspace.workspaceId,first.batchId));
 t.diagnostic(JSON.stringify({phase:'completed',overlap,pids,state:completed.state,items:completed.items.map(item=>({state:item.state,errorCode:item.errorCode}))}));
 assert.equal(completed.state,'completed');assert.ok(completed.items.every(item=>item.state==='succeeded'),JSON.stringify(completed));
 assert.equal(pids.length,2);assert.equal(overlap,true,'two real Python processes must overlap');assert.ok(pids.every(pid=>!alive(pid)));
 const caseRoot=join(internal,workspace.workspaceId),outputs=join(caseRoot,'02_解析中间产物'),before=new Map();
 for(const directory of await readdir(outputs))for(const name of await readdir(join(outputs,directory))){const path=join(outputs,directory,name);before.set(path,createHash('sha256').update(await readFile(path)).digest('hex'));}
 cancelOnStart=true;live.clear();const cancelled=service.start(input);await service.drain();
 const final=parsingBatchSnapshotSchema.parse(service.status(workspace.workspaceId,cancelled.batchId));
 t.diagnostic(JSON.stringify({phase:'cancel-result',state:final.state,items:final.items.map(item=>({state:item.state,errorCode:item.errorCode}))}));
 assert.equal(final.state,'cancelled');assert.ok(final.items.every(item=>item.state==='cancelled'));assert.ok(pids.every(pid=>!alive(pid)));
 for(const [path,digest]of before)assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),digest,'old output/route bytes must never be overwritten');
 assert.equal((await readdir(join(caseRoot,'04_审计与恢复'))).filter(name=>name.startsWith('.path-lease')).length,0);
 assert.deepEqual(await readdir(join(internal,'.sidecar-runtime')),[]);assert.deepEqual(await readdir(join(internal,'.mineru-runtime')),[]);
 await store.open(workspace.workspaceId);
 t.diagnostic(JSON.stringify({phase:'cancelled',allPythonExited:pids.every(pid=>!alive(pid)),state:final.state,oldArtifactsUnchanged:before.size}));
});
