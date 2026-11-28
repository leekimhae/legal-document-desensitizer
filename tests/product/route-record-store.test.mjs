import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp,mkdir,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { qualityReport } from './fixtures/ocr-quality.mjs';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
test('empty before-engine timeout is durable and its router remains available',async t=>{
 const f=await setup(t),{DocumentRoutingService}=await import('../../desktop/electron/sidecar/document-routing-service.ts');let clock=0,first=true,conversions=0;
 const jobId=randomUUID(),dir=join(f.directory,jobId);await mkdir(dir);
 const markdown=Buffer.from('文书正文');
 const doc={schemaVersion:1,engine:'mineru',productionReady:false,format:'txt',sourceSha256:f.record.sourceSha256,pageCount:1,
  markdown:{path:'document.md',bytes:markdown.length,sha256:digest(markdown)},pages:[{page:1}],blocks:[{page:1,kind:'paragraph',text:'文书正文'}]};
 const raw=Buffer.from(JSON.stringify(doc));
 const result={engine:'mineru',state:'ocr-complete',output:'ocr.json',sourceSha256:doc.sourceSha256,sha256:digest(raw),bytes:raw.length,pageCount:1,quality:qualityReport(1),productionReady:false};
 await writeFile(join(dir,'document.md'),markdown);await writeFile(join(dir,'ocr.json'),raw);
 await writeFile(join(dir,'ocr-complete.json'),JSON.stringify({schemaVersion:1,workspaceId:f.record.workspaceId,materialId:f.record.materialId,jobId,result}));
 const child={convert:async()=>{conversions++;return {...result,jobId};},recover:async()=>{},close:async()=>{}};
 const records={inputs:async id=>{const inputs=await f.records.inputs(id);if(first){clock+=1000;first=false;}return inputs;},commit:r=>f.records.commit(r),list:id=>f.records.list(id),recover:()=>f.records.recover()};
 const router=new DocumentRoutingService({}, {records,sidecar:{...child,samplePdf:async()=>{throw Error('No sampling for TXT');}},mineru:child,now:()=>clock,wallNow:()=>new Date(Date.UTC(2026,8,10,12,0,conversions))});
 const input={workspaceId:f.record.workspaceId,materialId:f.record.materialId,mode:'auto',timeoutMs:1000};
 const timeout=await router.route(input);assert.equal(timeout.errorCode,'TIMEOUT');assert.equal(timeout.failureStage,'before-engine');assert.equal(conversions,0);assert.deepEqual(timeout.attempts,[]);
 assert.deepEqual(await f.records.list(input.workspaceId),[timeout]);
 assert.equal((await router.route(input)).status,'succeeded');assert.equal(conversions,1);assert.equal((await f.records.list(input.workspaceId)).length,2);
 const reads={manifest:0,receipt:0,manifestHashes:0};
 const originalRead=NativePathBroker.prototype.read,originalHash=NativePathBroker.prototype.hash;
 const read=t.mock.method(NativePathBroker.prototype,'read',function(path,...args){
  if(path===join(dir,'ocr.json'))reads.manifest++;
  if(path===join(dir,'ocr-complete.json'))reads.receipt++;
  return originalRead.call(this,path,...args);
 });
 const hash=t.mock.method(NativePathBroker.prototype,'hash',function(path,...args){
  if(path===join(dir,'ocr.json'))reads.manifestHashes++;
  return originalHash.call(this,path,...args);
 });
 const parsed=await f.records.parsedTextSource(input.workspaceId,input.materialId);
 read.mock.restore();hash.mock.restore();
 assert.deepEqual(reads,{manifest:1,receipt:1,manifestHashes:0},'each scan must use exactly the manifest bytes verified against the current route');
 assert.equal(parsed.sourceKind,'verified-text');assert.equal(parsed.material.text,'文书正文');assert.equal(parsed.jobId,jobId);
 assert.equal(await f.records.ocrSource(input.workspaceId,input.materialId),null);
 await writeFile(join(dir,'ocr-complete.json'),JSON.stringify({schemaVersion:1,workspaceId:input.workspaceId,materialId:randomUUID(),jobId,result}));
 await assert.rejects(f.records.parsedTextSource(input.workspaceId,input.materialId),{code:'INVALID_RESPONSE'});
});
test('record and public summary admit only cancelled or timed-out empty before-engine routes',async()=>{
 const {routeRecordSchema,routeSummarySchema}=await import('../../desktop/shared/routing-contract.ts');
 const record={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:randomUUID(),materialId:randomUUID(),routeJobId:randomUUID(),sourceSha256:'a'.repeat(64),mode:'auto',sample:null,attempts:[],status:'failed',finalEngine:null,errorCode:'TIMEOUT',failureStage:'before-engine',productionReady:false,completedAt:'2026-09-10T12:00:00.000Z',durationMs:20};
 for(const [change,accepted] of [[{},true],[{status:'cancelled',errorCode:'CANCELLED'},true],[{errorCode:'INTERNAL_ERROR'},false],[{errorCode:'FORBIDDEN'},false],[{status:'cancelled'},false],[{errorCode:'CANCELLED'},false],[{failureStage:'engine'},false],[{failureStage:'sampling',errorCode:'INTERNAL_ERROR'},true]]) {
  const value={...record,...change},{sourceSha256:_source,...summary}=value;
  assert.equal(routeRecordSchema.safeParse(value).success,accepted);assert.equal(routeSummarySchema.safeParse({...summary,quality:null}).success,accepted);
 }
});
test('route provenance validates UTC time nonnegative duration and exact engine-version binding',async()=>{
 const {routeRecordSchema,routeSummarySchema}=await import('../../desktop/shared/routing-contract.ts');
 const record={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:randomUUID(),materialId:randomUUID(),routeJobId:randomUUID(),sourceSha256:'a'.repeat(64),mode:'force-markitdown',sample:null,attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:'failed',jobId:null,errorCode:'TIMEOUT'}],status:'failed',finalEngine:null,errorCode:'TIMEOUT',failureStage:'engine',productionReady:false,completedAt:'2026-09-10T12:00:00.000Z',durationMs:20};
 assert.equal(routeRecordSchema.safeParse(record).success,true);
 for(const changes of [{completedAt:'invalid'},{completedAt:'2026-09-10T12:00:00+08:00'},{durationMs:-1},{attempts:[{...record.attempts[0],engineVersion:'3.4.5'}]},{attempts:[{...record.attempts[0],durationMs:-1}]}]){
  const invalid={...record,...changes};assert.equal(routeRecordSchema.safeParse(invalid).success,false);
  const {sourceSha256:_sourceSha256,...summary}=invalid;assert.equal(routeSummarySchema.safeParse(summary).success,false);
 }
});
test('route history puts later completion before earlier random UUID and uses deterministic tie break',async t=>{
 const f=await setup(t),ids=[randomUUID(),randomUUID()].sort();
 const old={...f.record,completedAt:'2026-09-10T11:00:00.000Z',durationMs:25,routeJobId:ids[0],attempts:f.record.attempts.map(a=>({...a,engineVersion:'0.1.7',durationMs:20}))};
 const newer={...old,routeJobId:ids[1],completedAt:'2026-09-10T12:00:00.000Z'};
 await f.records.commit(old);await f.records.commit(newer);
 assert.deepEqual((await f.records.list(old.workspaceId)).map(r=>r.routeJobId),[newer.routeJobId,old.routeJobId]);
 const tied={...newer,routeJobId:randomUUID()};await f.records.commit(tied);
 assert.deepEqual((await f.records.list(old.workspaceId)).map(r=>r.routeJobId),[newer.routeJobId,tied.routeJobId].sort().concat(old.routeJobId));
});
async function setup(t,pdf=false){
 assert.ok(existsSync('desktop/shared/routing-contract.ts'),'routing schemas must exist');assert.ok(existsSync('desktop/electron/sidecar/route-record-store.ts'),'immutable route store must exist');
 const {RouteRecordStore}=await import('../../desktop/electron/sidecar/route-record-store.ts');
 const root=await mkdtemp(join(tmpdir(),'t044-route-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'internal'));await mkdir(join(root,'publish'));
 const store=new WorkspaceStore(join(root,'internal'),'0.1.0'),workspace=await store.create(join(root,'publish'),'合成路由');
 const source=pdf?join(root,'source.pdf'):join(root,'source.txt');await writeFile(source,pdf?await readFile('tests/fixtures/T03.4/text-short.pdf'):'synthetic source');const imported=await importSelected(store,workspace.workspaceId,[source]);const material=imported.documents[0];
 const directory=join(store.internalRoot,workspace.workspaceId,'02_解析中间产物');const jobId=randomUUID();await mkdir(join(directory,jobId));await writeFile(join(directory,jobId,'document.md'),'synthetic markdown');
 const record={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:workspace.workspaceId,materialId:material.materialId,routeJobId:randomUUID(),sourceSha256:material.sha256,mode:'force-markitdown',sample:null,attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:'succeeded',jobId}],status:'succeeded',finalEngine:'markitdown',artifact:{jobId,output:'document.md',sha256:digest('synthetic markdown'),bytes:18},productionReady:false,completedAt:'2026-09-10T12:00:00.000Z',durationMs:20};
 return {record,directory,records:new RouteRecordStore(store)};
}

test('startup recovery removes abandoned region input but preserves completed job files',async t=>{
 const f=await setup(t),job=join(f.directory,f.record.attempts[0].jobId),raw=join(job,'region-input');
 await mkdir(raw);await writeFile(join(raw,'page-0001.png'),'private source copy');
 await f.records.recover();
 assert.equal(existsSync(raw),false);
 assert.equal((await readFile(join(job,'document.md'),'utf8')),'synthetic markdown');
});
test('strict route schemas reject impossible states, paths, unknown fields and duplicate engines',async()=>{
 assert.ok(existsSync('desktop/shared/routing-contract.ts'),'routing schemas must exist');const {routeRecordSchema}=await import('../../desktop/shared/routing-contract.ts');
 const record={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:randomUUID(),materialId:randomUUID(),routeJobId:randomUUID(),sourceSha256:'a'.repeat(64),mode:'auto',sample:null,attempts:[],status:'failed',finalEngine:null,errorCode:'INTERNAL_ERROR',failureStage:'sampling',productionReady:false,completedAt:'2026-09-10T12:00:00.000Z',durationMs:20};assert.equal(routeRecordSchema.safeParse(record).success,true);
 for(const change of [{...record,status:'succeeded'},{...record,output:'C:/secret'},{...record,productionReady:true},{...record,failureStage:'engine'},{...record,attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:'failed',jobId:null,errorCode:'TIMEOUT'},{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:'failed',jobId:null,errorCode:'TIMEOUT'}]}])assert.equal(routeRecordSchema.safeParse(change).success,false);
});
test('write-new record persistence lists safe summaries and refuses overwrite or tampered artifacts',async t=>{
 const f=await setup(t);await f.records.commit(f.record);const path=join(f.directory,f.record.routeJobId,'route.json'),before=await readFile(path);assert.equal((await f.records.list(f.record.workspaceId)).length,1);assert.doesNotMatch(JSON.stringify(await f.records.list(f.record.workspaceId)),/document\.md|output|sha256|internal/);
 await assert.rejects(f.records.commit(f.record));assert.deepEqual(await readFile(path),before);
 await f.records.recover();await f.records.recover();assert.deepEqual(await readFile(path),before);
 await writeFile(join(f.directory,f.record.artifact.jobId,'document.md'),'tamper');await assert.rejects(f.records.list(f.record.workspaceId),{code:'INVALID_RESPONSE'});
});
test('record reads reject cross material/source, missing child jobs and extra files',async t=>{
 const f=await setup(t);await f.records.commit(f.record);const path=join(f.directory,f.record.routeJobId,'route.json');
 for(const mutate of [r=>r.materialId=randomUUID(),r=>r.sourceSha256='b'.repeat(64),r=>{r.artifact.jobId=randomUUID();r.attempts[0].jobId=r.artifact.jobId;}]){const r=structuredClone(f.record);mutate(r);await writeFile(path,JSON.stringify(r));await assert.rejects(f.records.list(f.record.workspaceId),{code:'INVALID_RESPONSE'});}
 await writeFile(path,JSON.stringify(f.record));await writeFile(join(f.directory,f.record.routeJobId,'extra.txt'),'private');await assert.rejects(f.records.list(f.record.workspaceId),{code:'INVALID_RESPONSE'});
});
test('failed records may omit preflight identities but reject missing non-null child directories',async t=>{
 const f=await setup(t),failure={...f.record,routeJobId:randomUUID(),status:'failed',finalEngine:null,errorCode:'FORBIDDEN',failureStage:'engine',attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:'failed',jobId:null,errorCode:'FORBIDDEN'}]};delete failure.artifact;
 await f.records.commit(failure);assert.equal((await f.records.list(failure.workspaceId))[0].status,'failed');
 await assert.rejects(f.records.commit({...failure,routeJobId:randomUUID(),attempts:[{...failure.attempts[0],jobId:randomUUID()}]}));
 const valid={...failure,routeJobId:randomUUID(),attempts:[{...failure.attempts[0],jobId:f.record.attempts[0].jobId}]};await f.records.commit(valid);assert.equal((await f.records.list(failure.workspaceId)).length,2);
});
test('completed OCR requires a bound Main receipt and revalidates every asset hash',async t=>{
 const f=await setup(t,true),jobId=randomUUID(),directory=join(f.directory,jobId);await mkdir(directory);await mkdir(join(directory,'pages'));
 const markdown=Buffer.from('synthetic OCR'),png=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(png);png.writeUInt32BE(200,16);png.writeUInt32BE(200,20);
 const doc={schemaVersion:1,engine:'mineru',productionReady:false,sourceSha256:f.record.sourceSha256,pageCount:1,markdown:{path:'document.md',sha256:digest(markdown),bytes:markdown.length},pages:[{page:1,width:200,height:200,pdfWidth:200,pdfHeight:200,rotation:0,cropBox:[0,0,200,200],pixelToPdf:[1,0,0,-1,0,200],image:{path:'pages/page-0001.png',sha256:digest(png),bytes:png.length}}],blocks:[]};
 const raw=Buffer.from(JSON.stringify(doc));await writeFile(join(directory,'ocr.json'),raw);await writeFile(join(directory,'document.md'),markdown);await writeFile(join(directory,'pages/page-0001.png'),png);
 const result={engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:digest(raw),bytes:raw.length,sourceSha256:f.record.sourceSha256,pageCount:1,quality:qualityReport(1),productionReady:false},receipt={schemaVersion:1,workspaceId:f.record.workspaceId,materialId:f.record.materialId,jobId,result};
 const record={...f.record,mode:'force-mineru',attempts:[{engine:'mineru',engineVersion:'3.4.5',durationMs:10,status:'succeeded',jobId}],finalEngine:'mineru',quality:{...qualityReport(1),sampleComparison:null},artifact:{jobId,output:'ocr.json',sha256:digest(raw),bytes:raw.length}};
 await assert.rejects(f.records.commit(record));await writeFile(join(directory,'ocr-complete.json'),JSON.stringify(receipt));await f.records.commit(record);assert.equal((await f.records.list(record.workspaceId))[0].finalEngine,'mineru');
 await writeFile(join(directory,'ocr-complete.json'),JSON.stringify({...receipt,materialId:randomUUID()}));await assert.rejects(f.records.list(record.workspaceId),{code:'INVALID_RESPONSE'});
 await writeFile(join(directory,'ocr-complete.json'),JSON.stringify(receipt));await writeFile(join(directory,'pages/page-0001.png'),Buffer.alloc(33));await assert.rejects(f.records.list(record.workspaceId),{code:'INVALID_RESPONSE'});
});
test('forced MarkItDown preserves validated handoff quality reasons without an artifact',async t=>{
 const f=await setup(t,true),jobId=randomUUID(),directory=join(f.directory,jobId);await mkdir(directory);
 const handoff={schemaVersion:1,engine:'mineru',state:'pending-runtime',workspaceId:f.record.workspaceId,materialId:f.record.materialId,jobId,sourceSha256:f.record.sourceSha256,quality:{policyVersion:'pdf-text-v1',pageCount:1,totalChars:0,reasons:['NO_TEXT_LAYER'],pages:[{page:1,chars:0,badChars:0,imageCoveragePermille:1000,reasons:['NO_TEXT_LAYER']}]}};
 await writeFile(join(directory,'mineru-request.json'),JSON.stringify(handoff));const record={...f.record,status:'failed',errorCode:'INVALID_RESPONSE',failureStage:'engine',finalEngine:null,attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:'quality-rejected',jobId,errorCode:'INVALID_RESPONSE'}]};delete record.artifact;
 const summary=await f.records.commit(record);assert.deepEqual(summary.attempts[0].reasons,['NO_TEXT_LAYER']);assert.deepEqual((await f.records.list(record.workspaceId))[0].attempts[0].reasons,['NO_TEXT_LAYER']);assert.doesNotMatch(JSON.stringify(summary),/mineru-request|output|quality\.pages/);
});
