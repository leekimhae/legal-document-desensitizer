import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { qualityReport } from './fixtures/ocr-quality.mjs';
const hash='a'.repeat(64);
test('batch source snapshot rejects a coupled receipt/source change before dispatch',async()=>{
 const f=await fixture();
 await assert.rejects(f.router.route(f.input,{expectedSource:{path:'source.pdf',sha256:'b'.repeat(64),bytes:1,identity:'00000001:0000000000000001'}}),{code:'INVALID_RESPONSE'});
 assert.deepEqual(f.calls,[]);
});
async function fixture(config={}) {
 assert.ok(existsSync('desktop/electron/sidecar/document-routing-service.ts'),'routing service must exist');
 const {DocumentRoutingService}=await import('../../desktop/electron/sidecar/document-routing-service.ts');
 const {routeSummary}=await import('../../desktop/shared/routing-contract.ts');
 const {WorkspaceError}=await import('../../desktop/electron/workspace/layout.ts');
 const workspaceId=randomUUID(),materialId=randomUUID(),calls=[],records=[],timeouts=[],recoveries=[];let time=0;
 const sample={policyVersion:'pdf-route-v1',pageCount:1,totalChars:120,samplePages:[1],pages:[{page:1,chars:120,badChars:0,imageCoveragePermille:0,reasons:config.scan?['NO_TEXT_LAYER']:[]}],reasons:config.scan?['NO_TEXT_LAYER']:[],preferredEngine:config.scan?'mineru':'markitdown',sourceSha256:config.sampleHash??hash,jobId:randomUUID()};
 const run=engine=>async(input,options)=>{calls.push(engine);timeouts.push(input.timeoutMs);time+=10;if(config[engine])return config[engine](input,options);return {jobId:randomUUID(),materialId,sourceSha256:hash,output:engine==='mineru'?'ocr.json':'document.md',sha256:hash,bytes:10,...(engine==='mineru'?{engine:'mineru',state:'ocr-complete',pageCount:1,quality:qualityReport(1),productionReady:false}:{})};};
 const recovery=engine=>async()=>{recoveries.push(engine);time+=config.recoveryDuration??0;await config[`${engine}Recover`]?.();};
 const sidecar={convert:run('markitdown'),samplePdf:async(input)=>{calls.push('sample');timeouts.push(input.timeoutMs);time+=10;if(config.sample)throw config.sample;return sample;},recover:recovery('markitdown'),close:async()=>{}};
 const mineru={convert:run('mineru'),recover:recovery('mineru'),close:async()=>{}};
 const recordStore={inputs:async()=>{time+=config.inputsDuration??0;return [{materialId,path:`C:/input.${config.extension??'pdf'}`,sha256:hash}];},commit:async record=>{if(config.commit)throw Error('private path');if(config.commitBusy)throw new WorkspaceError('BUSY');records.push(record);return routeSummary(record);},list:async()=>[],recover:async()=>{recoveries.push('records');}};
 const router=new DocumentRoutingService({}, {sidecar,mineru,records:recordStore,now:()=>time,wallNow:()=>new Date('2026-09-10T12:00:00.000Z')});
 return {router,calls,records,timeouts,recoveries,input:{workspaceId,materialId,mode:'auto',timeoutMs:1000}};
}
const fail=code=>async()=>{throw {code,message:'C:/private document body'};};
test('mixed recovery failure cannot hide uncertain cleanup behind ordinary contention',async()=>{
 const {WorkspaceError}=await import('../../desktop/electron/workspace/layout.ts');
 const f=await fixture({markitdownRecover:async()=>{throw new WorkspaceError('BUSY');},mineruRecover:fail('TRANSPORT_ERROR')});
 await assert.rejects(f.router.recover(),{code:'TRANSPORT_ERROR'});
 await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});
});
test('deadline spent before the first engine persists TIMEOUT without blocking subsequent routes',async()=>{
 const config={inputsDuration:1000,extension:'txt'},f=await fixture(config);
 const result=await f.router.route(f.input);
 assert.equal(result.status,'failed');assert.equal(result.errorCode,'TIMEOUT');assert.equal(result.failureStage,'before-engine');assert.deepEqual(result.attempts,[]);assert.deepEqual(f.calls,[]);
 assert.equal(f.records.length,1);config.inputsDuration=0;
 assert.equal((await f.router.route(f.input)).status,'succeeded');assert.deepEqual(f.calls,['markitdown']);
});
test('completed routes record fixed UTC completion, monotonic total and engine version/duration on success failure cancellation',async()=>{
 for(const config of [{},{markitdown:fail('FORBIDDEN')},{markitdown:fail('CANCELLED')},{markitdown:fail('INTERNAL_ERROR')}]){
  const f=await fixture(config),result=await f.router.route(f.input);
  assert.equal(result.completedAt,'2026-09-10T12:00:00.000Z');
  assert.equal(result.durationMs,result.attempts.length*10+10);
  for(const attempt of result.attempts){assert.equal(attempt.durationMs,10);assert.equal(attempt.engineVersion,attempt.engine==='mineru'?'paddleocr-3.7.0':'0.1.7');}
 }
});
test('text and scanned PDFs choose the sampled engine and expose metadata only',async()=>{
 for(const scan of [false,true]){const f=await fixture({scan});const result=await f.router.route(f.input);assert.deepEqual(f.calls,['sample',scan?'mineru':'markitdown']);assert.equal(result.status,'succeeded');assert.equal(result.productionReady,false);assert.doesNotMatch(JSON.stringify(result),/output|sha256|C:|document\.md|ocr\.json/);}
});
test('recoverable failures use the other engine once with a shared deadline',async()=>{
 const f=await fixture({markitdown:fail('INTERNAL_ERROR')});const result=await f.router.route(f.input);assert.deepEqual(f.calls,['sample','markitdown','mineru']);assert.deepEqual(f.timeouts,[1000,990,980]);assert.equal(result.finalEngine,'mineru');
 const g=await fixture({scan:true,mineru:fail('MODEL_LOAD_FAILED'),markitdown:fail('MEMORY_LIMIT')});assert.equal((await g.router.route(g.input)).status,'failed');assert.deepEqual(g.calls,['sample','mineru','markitdown']);assert.equal(g.records[0].attempts.length,2);
});
test('every non-recoverable or unknown error terminates without fallback',async()=>{
 for(const code of ['CANCELLED','FORBIDDEN','INVALID_REQUEST','INVALID_RESPONSE','RUNTIME_INTEGRITY','ISOLATION_REQUIRED','PROTOCOL_ERROR','PATH_CHANGED','PDF_ENCRYPTED','INVALID_PDF','UNKNOWN']){const f=await fixture({markitdown:fail(code)});const result=await f.router.route(f.input);assert.deepEqual(f.calls,['sample','markitdown'],code);assert.equal(result.status,code==='CANCELLED'?'cancelled':'failed');assert.equal('artifact' in f.records[0],false);}
});
test('sample failure creates a zero-attempt final record and starts no engine',async()=>{
 const f=await fixture({sample:{code:'INTERNAL_ERROR'}});assert.equal((await f.router.route(f.input)).status,'failed');assert.deepEqual(f.calls,['sample']);assert.equal(f.records[0].attempts.length,0);
});
test('forced engines skip sampling; non-PDF never reaches MinerU',async()=>{
 for(const mode of ['force-markitdown','force-mineru']){const f=await fixture({markitdown:fail('INTERNAL_ERROR'),mineru:fail('INTERNAL_ERROR')});await f.router.route({...f.input,mode});assert.deepEqual(f.calls,[mode.slice(6)]);}
 const f=await fixture({extension:'txt',markitdown:fail('INTERNAL_ERROR')});await f.router.route(f.input);assert.deepEqual(f.calls,['markitdown']);
 const g=await fixture({extension:'txt'});await assert.rejects(g.router.route({...g.input,mode:'force-mineru'}),{code:'INVALID_REQUEST'});assert.deepEqual(g.calls,[]);
});
test('handoff records quality rejection and only automatic mode switches engine',async()=>{
 for(const mode of ['auto','force-markitdown']){const f=await fixture({markitdown:async()=>({output:'mineru-request.json',sha256:hash,bytes:100,sourceSha256:hash,jobId:randomUUID()})});const result=await f.router.route({...f.input,mode});assert.equal(f.records[0].attempts[0].status,'quality-rejected');assert.equal(result.status,mode==='auto'?'succeeded':'failed');}
});
test('busy rejection, close cancellation and pre-engine cancellation persist only safe records',async()=>{
 let started;const begin=new Promise(r=>{started=r;});const f=await fixture({markitdown:async(_input,{signal})=>{started();await new Promise(r=>signal.addEventListener('abort',r,{once:true}));throw {code:'CANCELLED'};}});
 const pending=f.router.route(f.input);await begin;await assert.rejects(f.router.route(f.input),{code:'RESOURCE_LIMIT'});await f.router.close();assert.equal((await pending).status,'cancelled');assert.equal(f.records.length,1);
 const g=await fixture();const controller=new AbortController();controller.abort();assert.equal((await g.router.route(g.input,{signal:controller.signal})).status,'cancelled');assert.deepEqual(g.calls,[]);
});
test('a failed immutable commit blocks requests until successful recovery',async()=>{
 const config={commit:true},f=await fixture(config);await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});config.commit=false;await f.router.recover();await f.router.recover();assert.equal((await f.router.route(f.input)).status,'succeeded');
});
test('transient workspace contention stays retryable and never blocks the instance',async()=>{
 // BUSY is a held workspace lock, not a broken record store: the workspace contract already
 // publishes it as retryable. Reporting it as a transport failure and blocking the instance
 // forever turned one leaked handle into an unattributable, permanently dead acceptance run.
 const config={commitBusy:true},f=await fixture(config);
 await assert.rejects(f.router.route(f.input),{code:'BUSY'});
 await assert.rejects(f.router.route(f.input),{code:'BUSY'});
 assert.deepEqual(f.recoveries,[],'contention must not require a recovery to clear');
 config.commitBusy=false;
 assert.equal((await f.router.route(f.input)).status,'succeeded');
 assert.equal(f.records.length,1);
});
test('a spent deadline or late cancellation cannot start a fallback or publish success',async()=>{
 const f=await fixture({markitdown:fail('TIMEOUT')});const result=await f.router.route({...f.input,timeoutMs:15});assert.equal(result.status,'failed');assert.equal(result.errorCode,'TIMEOUT');assert.deepEqual(f.calls,['sample','markitdown']);
 assert.deepEqual(f.records[0].attempts.map(attempt=>attempt.engine),['markitdown']);
 const controller=new AbortController(),g=await fixture({markitdown:async()=>{controller.abort();return {jobId:randomUUID(),sourceSha256:hash,output:'document.md',sha256:hash,bytes:2};}});assert.equal((await g.router.route(g.input,{signal:controller.signal})).status,'cancelled');assert.deepEqual(g.calls,['sample','markitdown']);assert.equal(g.records[0].artifact,undefined);
});
test('failed attempts preserve only validated real child identities',async()=>{
 const jobId=randomUUID(),f=await fixture({markitdown:async()=>{throw {code:'FORBIDDEN',jobId};}});await f.router.route(f.input);assert.equal(f.records[0].attempts[0].jobId,jobId);
 const g=await fixture({markitdown:async()=>{throw {code:'FORBIDDEN',jobId:'C:/private'};}});await g.router.route(g.input);assert.equal(g.records[0].attempts[0].jobId,null);
});
test('child normalization never turns path or imported-source failures into recoverable transport errors',async()=>{
 const {normalizeChildError}=await import('../../desktop/electron/sidecar/supervisor.ts');
 assert.equal(typeof normalizeChildError,'function');
 for(const code of ['PATH_CHANGED','PATH_LINK','PATH_DENIED','IMPORT_INTEGRITY','IMPORT_COLLISION'])assert.equal(normalizeChildError({code},undefined,'TRANSPORT_ERROR').code,'INVALID_RESPONSE');
 const jobId=randomUUID();assert.equal(normalizeChildError({code:'PATH_CHANGED'},jobId,'TRANSPORT_ERROR').jobId,jobId);
});
test('both child services classify final lease cleanup failure as isolation failure and remain blocked',async t=>{
 const {SidecarService}=await import('../../desktop/electron/sidecar/service.ts'),{MineruOcrService}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts'),{PathGrantService}=await import('../../desktop/electron/paths/path-grant-service.ts'),{SidecarError}=await import('../../desktop/electron/sidecar/supervisor.ts');
 t.mock.method(PathGrantService.prototype,'close',async()=>{throw Error('private cleanup error');});
 const store={internalRoot:'C:/unused',transaction:async()=>{throw new SidecarError('FORBIDDEN');}},input={workspaceId:randomUUID(),materialId:randomUUID(),timeoutMs:1000};
 for(const service of [new SidecarService(store),new MineruOcrService(store)]){
  if(service.runtime)service.runtime.recover=async()=>{throw new SidecarError('FORBIDDEN');};
  await assert.rejects(service.run(input,{signal:new AbortController().signal}),error=>error.code==='ISOLATION_REQUIRED'&&error.jobId===undefined);
  await assert.rejects(service.convert(input),{code:'TRANSPORT_ERROR'});assert.equal(service.dirtyGrants.size,1);
 }
});
test('isolation failure takes precedence over cancellation and blocks the coordinator until recovery',async()=>{
 const controller=new AbortController(),f=await fixture({markitdown:async()=>{controller.abort();throw {code:'ISOLATION_REQUIRED'};}});
 const result=await f.router.route(f.input,{signal:controller.signal});assert.equal(result.status,'failed');assert.equal(result.errorCode,'ISOLATION_REQUIRED');assert.deepEqual(f.calls,['sample','markitdown']);await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});await f.router.recover();
});
test('a source-mismatched sample is discarded before final failure persistence',async()=>{
 const f=await fixture({sampleHash:'b'.repeat(64)}),result=await f.router.route(f.input);assert.equal(result.errorCode,'INVALID_RESPONSE');assert.equal(result.sample,null);assert.equal(f.records[0].attempts.length,0);
});
test('recovery calls both children despite first failure and retries only failures after locks are released',async()=>{
 let locked=true;const f=await fixture({markitdownRecover:async()=>{if(locked)throw Error('case lock');},mineruRecover:async()=>{locked=false;}});
 await f.router.recover();assert.deepEqual(f.recoveries,['markitdown','mineru','markitdown','records']);
 const g=await fixture({markitdownRecover:async()=>{throw Error('persistent failure');}});await assert.rejects(g.router.recover(),{code:'TRANSPORT_ERROR'});assert.deepEqual(g.recoveries,['markitdown','mineru','markitdown']);await assert.rejects(g.router.route(g.input),{code:'TRANSPORT_ERROR'});
});
test('a recoverable child is recovered before fallback so the next lawyer retry uses its selected engine',async()=>{
 let blocked=false,first=true;const events=[];
 const config={scan:true,mineru:async()=>{events.push('mineru');if(blocked)throw {code:'TRANSPORT_ERROR'};if(first){first=false;blocked=true;throw {code:'MODEL_LOAD_FAILED'};}return {jobId:randomUUID(),sourceSha256:hash,output:'ocr.json',sha256:hash,bytes:10,engine:'mineru',state:'ocr-complete',pageCount:1,quality:qualityReport(1),productionReady:false};},mineruRecover:async()=>{events.push('recover');blocked=false;},markitdown:async()=>{events.push('fallback');assert.equal(blocked,false);return {jobId:randomUUID(),sourceSha256:hash,output:'document.md',sha256:hash,bytes:10};}};
 const f=await fixture(config);assert.equal((await f.router.route(f.input)).finalEngine,'markitdown');assert.equal((await f.router.route(f.input)).finalEngine,'mineru');assert.deepEqual(events,['mineru','recover','fallback','mineru']);assert.deepEqual(f.recoveries,['mineru']);
});
test('recovery failure stops fallback, preserves the original attempt and requires explicit recovery',async()=>{
 const f=await fixture({markitdown:fail('INTERNAL_ERROR'),markitdownRecover:async()=>{throw Error('cleanup unavailable');}});const result=await f.router.route(f.input);
 assert.equal(result.errorCode,'ISOLATION_REQUIRED');assert.deepEqual(f.calls,['sample','markitdown']);assert.deepEqual(f.records[0].attempts.map(a=>[a.engine,a.errorCode]),[['markitdown','INTERNAL_ERROR']]);await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});
});
test('recovery spends the shared deadline and cannot fabricate an unstarted fallback attempt',async()=>{
 const f=await fixture({markitdown:fail('INTERNAL_ERROR'),recoveryDuration:15});const result=await f.router.route({...f.input,timeoutMs:30});
 assert.equal(result.errorCode,'TIMEOUT');assert.deepEqual(f.recoveries,['markitdown']);assert.deepEqual(f.calls,['sample','markitdown']);assert.deepEqual(f.records[0].attempts.map(a=>a.engine),['markitdown']);assert.equal(f.records[0].attempts[0].errorCode,'INTERNAL_ERROR');
 const g=await fixture({markitdown:fail('INTERNAL_ERROR'),recoveryDuration:20});assert.equal((await g.router.route(g.input)).status,'succeeded');assert.deepEqual(g.timeouts,[1000,990,960]);
});
test('a recoverable error beyond the deadline still recovers its child before the next lawyer retry',async()=>{
 let blocked=false,first=true;
 const f=await fixture({markitdown:async()=>{if(blocked)throw {code:'TRANSPORT_ERROR'};if(first){first=false;blocked=true;throw {code:'INTERNAL_ERROR'};}return {jobId:randomUUID(),sourceSha256:hash,output:'document.md',sha256:hash,bytes:10};},markitdownRecover:async()=>{blocked=false;}});
 const timedOut=await f.router.route({...f.input,timeoutMs:15});
 assert.equal(timedOut.errorCode,'TIMEOUT');assert.deepEqual(f.recoveries,['markitdown']);assert.equal(blocked,false);assert.deepEqual(f.calls,['sample','markitdown']);assert.deepEqual(f.records[0].attempts.map(a=>a.engine),['markitdown']);
 assert.equal((await f.router.route(f.input)).finalEngine,'markitdown');assert.deepEqual(f.calls,['sample','markitdown','sample','markitdown']);assert.deepEqual(f.recoveries,['markitdown']);
 const g=await fixture({markitdown:fail('INTERNAL_ERROR'),markitdownRecover:async()=>{throw Error('cleanup unavailable');}});
 const failed=await g.router.route({...g.input,timeoutMs:15});assert.equal(failed.errorCode,'ISOLATION_REQUIRED');assert.deepEqual(g.recoveries,['markitdown']);assert.deepEqual(g.calls,['sample','markitdown']);await assert.rejects(g.router.route(g.input),{code:'TRANSPORT_ERROR'});
});
