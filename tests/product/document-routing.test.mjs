import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { qualityReport } from './fixtures/ocr-quality.mjs';
const hash='a'.repeat(64);
test('all supported formats use only the Paddle worker, including explicit Paddle retries',async()=>{
 for(const extension of ['pdf','DOCX','txt','html','htm']){
  for(const mode of ['auto','force-mineru']){
   const f=await fixture({extension});
   const route=await f.router.route({...f.input,mode});
   assert.deepEqual(f.calls,['mineru']);
   assert.equal(route.finalEngine,'mineru');
   assert.equal(route.attempts[0].engineVersion,'paddleocr-3.7.0');
   assert.equal(route.sample,null);
  }
 }
});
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
 const run=async(input,options)=>{calls.push('mineru');timeouts.push(input.timeoutMs);time+=10;return config.mineru?config.mineru(input,options):{...completed(),materialId};};
 const recovery=async()=>{recoveries.push('mineru');time+=config.recoveryDuration??0;await config.mineruRecover?.();};
 const unexpected=async()=>assert.fail('retired engine was called');
 const sidecar={convert:unexpected,samplePdf:unexpected,recover:unexpected,close:unexpected};
 const mineru={convert:run,recover:recovery,close:async()=>{}};
 const recordStore={inputs:async()=>{time+=config.inputsDuration??0;return [{materialId,path:`C:/input.${config.extension??'pdf'}`,sha256:hash}];},commit:async record=>{if(config.commit)throw Error('private path');if(config.commitBusy)throw new WorkspaceError('BUSY');records.push(record);return routeSummary(record);},list:async()=>[],recover:async()=>{recoveries.push('records');}};
 const router=new DocumentRoutingService({}, {sidecar,mineru,records:recordStore,now:()=>time,wallNow:()=>new Date('2026-09-10T12:00:00.000Z')});
 return {router,calls,records,timeouts,recoveries,input:{workspaceId,materialId,mode:'auto',timeoutMs:1000}};
}
const completed=()=>({jobId:randomUUID(),sourceSha256:hash,output:'ocr.json',sha256:hash,bytes:10,engine:'mineru',state:'ocr-complete',pageCount:1,quality:qualityReport(1),productionReady:false});
const fail=code=>async()=>{throw {code,message:'C:/private document body'};};
test('PDF gets a full-day CPU budget by default while text and explicit deadlines stay bounded',async()=>{
 for(const [extension,expected] of [['pdf',24*60*60*1000],['txt',840000]]){
  const f=await fixture({extension});
  const {timeoutMs,...input}=f.input;
  assert.equal((await f.router.route(input)).status,'succeeded');
  assert.deepEqual(f.timeouts,[expected]);
  assert.equal((await f.router.route({...input,timeoutMs})).status,'succeeded');
  assert.equal(f.timeouts[1],timeoutMs);
 }
});
test('deadline spent before the first engine persists TIMEOUT without blocking subsequent routes',async()=>{
 const config={inputsDuration:1000,extension:'txt'},f=await fixture(config);
 const result=await f.router.route(f.input);
 assert.equal(result.status,'failed');assert.equal(result.errorCode,'TIMEOUT');assert.equal(result.failureStage,'before-engine');assert.deepEqual(result.attempts,[]);assert.deepEqual(f.calls,[]);
 assert.equal(f.records.length,1);config.inputsDuration=0;
 assert.equal((await f.router.route(f.input)).status,'succeeded');assert.deepEqual(f.calls,['mineru']);
});
test('completed routes record fixed UTC completion, monotonic total and engine version/duration on success failure cancellation',async()=>{
 for(const config of [{},{mineru:fail('FORBIDDEN')},{mineru:fail('CANCELLED')},{mineru:fail('INTERNAL_ERROR')}]){
  const f=await fixture(config),result=await f.router.route(f.input);
  assert.equal(result.completedAt,'2026-09-10T12:00:00.000Z');
  assert.equal(result.durationMs,result.attempts.length*10);
  for(const attempt of result.attempts){assert.equal(attempt.durationMs,10);assert.equal(attempt.engineVersion,'paddleocr-3.7.0');}
 }
});
test('the retired conversion mode is refused before any child starts',async()=>{
 const f=await fixture();
 await assert.rejects(f.router.route({...f.input,mode:'force-markitdown'}),{code:'INVALID_REQUEST'});
 assert.deepEqual(f.calls,[]);
});
test('every non-recoverable or unknown error terminates without fallback',async()=>{
 for(const code of ['CANCELLED','FORBIDDEN','INVALID_REQUEST','INVALID_RESPONSE','RUNTIME_INTEGRITY','ISOLATION_REQUIRED','PROTOCOL_ERROR','PATH_CHANGED','PDF_ENCRYPTED','INVALID_PDF','UNKNOWN']){
  const f=await fixture({mineru:fail(code)}),result=await f.router.route(f.input);
  assert.deepEqual(f.calls,['mineru'],code);assert.deepEqual(f.recoveries,[]);
  assert.equal(result.status,code==='CANCELLED'?'cancelled':'failed');assert.equal('artifact' in f.records[0],false);
 }
});
test('the material digest from the child must match the imported source',async()=>{
 const f=await fixture({mineru:async()=>({...completed(),sourceSha256:'b'.repeat(64)})});
 const result=await f.router.route(f.input);assert.equal(result.errorCode,'INVALID_RESPONSE');assert.equal(result.attempts.length,1);
});
test('busy rejection, close cancellation and pre-engine cancellation persist only safe records',async()=>{
 let started;const begin=new Promise(r=>{started=r;});const f=await fixture({mineru:async(_input,{signal})=>{started();await new Promise(r=>signal.addEventListener('abort',r,{once:true}));throw {code:'CANCELLED'};}});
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
 const f=await fixture({mineru:fail('TIMEOUT')});const result=await f.router.route({...f.input,timeoutMs:15});assert.equal(result.status,'failed');assert.equal(result.errorCode,'TIMEOUT');assert.deepEqual(f.calls,['mineru']);
 assert.deepEqual(f.records[0].attempts.map(attempt=>attempt.engine),['mineru']);
 const controller=new AbortController(),g=await fixture({mineru:async()=>{controller.abort();return completed();}});assert.equal((await g.router.route(g.input,{signal:controller.signal})).status,'cancelled');assert.deepEqual(g.calls,['mineru']);assert.equal(g.records[0].artifact,undefined);
});
test('failed attempts preserve only validated real child identities',async()=>{
 const jobId=randomUUID(),f=await fixture({mineru:async()=>{throw {code:'FORBIDDEN',jobId};}});await f.router.route(f.input);assert.equal(f.records[0].attempts[0].jobId,jobId);
 const g=await fixture({mineru:async()=>{throw {code:'FORBIDDEN',jobId:'C:/private'};}});await g.router.route(g.input);assert.equal(g.records[0].attempts[0].jobId,null);
});
test('child normalization never turns path or imported-source failures into recoverable transport errors',async()=>{
 const {normalizeChildError}=await import('../../desktop/electron/sidecar/supervisor.ts');
 assert.equal(typeof normalizeChildError,'function');
 for(const code of ['PATH_CHANGED','PATH_LINK','PATH_DENIED','IMPORT_INTEGRITY','IMPORT_COLLISION'])assert.equal(normalizeChildError({code},undefined,'TRANSPORT_ERROR').code,'INVALID_RESPONSE');
 const jobId=randomUUID();assert.equal(normalizeChildError({code:'PATH_CHANGED'},jobId,'TRANSPORT_ERROR').jobId,jobId);
});
test('the Paddle service classifies final lease cleanup failure as isolation failure and remains blocked',async t=>{
 const {MineruOcrService}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts'),{PathGrantService}=await import('../../desktop/electron/paths/path-grant-service.ts'),{SidecarError}=await import('../../desktop/electron/sidecar/supervisor.ts');
 t.mock.method(PathGrantService.prototype,'close',async()=>{throw Error('private cleanup error');});
 const store={internalRoot:'C:/unused',transaction:async()=>{throw new SidecarError('FORBIDDEN');}},input={workspaceId:randomUUID(),materialId:randomUUID(),timeoutMs:1000};
 {
  const service=new MineruOcrService(store);
  if(service.runtime)service.runtime.recover=async()=>{throw new SidecarError('FORBIDDEN');};
  await assert.rejects(service.run(input,{signal:new AbortController().signal}),error=>error.code==='ISOLATION_REQUIRED'&&error.jobId===undefined);
  await assert.rejects(service.convert(input),{code:'TRANSPORT_ERROR'});assert.equal(service.dirtyGrants.size,1);
 }
});
test('isolation failure takes precedence over cancellation and blocks the coordinator until recovery',async()=>{
 const controller=new AbortController(),f=await fixture({mineru:async()=>{controller.abort();throw {code:'ISOLATION_REQUIRED'};}});
 const result=await f.router.route(f.input,{signal:controller.signal});assert.equal(result.status,'failed');assert.equal(result.errorCode,'ISOLATION_REQUIRED');assert.deepEqual(f.calls,['mineru']);await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});await f.router.recover();
});
test('recovery retries Paddle once, then validates route records',async()=>{
 let attempts=0;const f=await fixture({mineruRecover:async()=>{if(++attempts===1)throw Error();}});
 await f.router.recover();assert.deepEqual(f.recoveries,['mineru','mineru','records']);
 const g=await fixture({mineruRecover:fail('TRANSPORT_ERROR')});
 await assert.rejects(g.router.recover(),{code:'TRANSPORT_ERROR'});await assert.rejects(g.router.route(g.input),{code:'TRANSPORT_ERROR'});
});
test('a failed attempt recovers its child before the next user retry',async()=>{
 let blocked=false,first=true;
 const f=await fixture({mineru:async()=>{assert.equal(blocked,false);if(first){first=false;blocked=true;throw {code:'MODEL_LOAD_FAILED'};}return completed();},mineruRecover:async()=>{blocked=false;}});
 assert.equal((await f.router.route(f.input)).errorCode,'MODEL_LOAD_FAILED');assert.deepEqual(f.calls,['mineru']);assert.deepEqual(f.recoveries,['mineru']);
 assert.equal((await f.router.route(f.input)).finalEngine,'mineru');
});
test('cleanup failure blocks subsequent routes while retaining the original attempt',async()=>{
 const f=await fixture({mineru:fail('INTERNAL_ERROR'),mineruRecover:fail('TRANSPORT_ERROR')});
 const result=await f.router.route(f.input);
 assert.equal(result.errorCode,'ISOLATION_REQUIRED');assert.deepEqual(result.attempts.map(a=>a.errorCode),['INTERNAL_ERROR']);
 await assert.rejects(f.router.route(f.input),{code:'TRANSPORT_ERROR'});
});
test('cleanup after a deadline cannot overwrite the failed attempt or start another engine',async()=>{
 const f=await fixture({mineru:fail('INTERNAL_ERROR'),recoveryDuration:20});
 const result=await f.router.route({...f.input,timeoutMs:15});assert.deepEqual(f.calls,['mineru']);assert.deepEqual(f.recoveries,['mineru']);
 assert.equal(result.errorCode,'TIMEOUT');assert.deepEqual(result.attempts.map(a=>a.errorCode),['INTERNAL_ERROR']);
});
