import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(run){
 const {ParsingBatchService}=await import('../../desktop/electron/sidecar/parsing-batch-service.ts');
 const workspaceId=randomUUID(),materialIds=Array.from({length:5},()=>randomUUID());
 let active=0,peak=0,closed=0;
 const service=new ParsingBatchService({}, {prepare:async()=>{},session:async(_id,operation)=>operation({internalRoot:'C:/unused'}),
  inputs:async()=>materialIds.map(materialId=>({materialId,path:'source.txt'})),
  worker:()=>({route:async(input,options)=>{active++;peak=Math.max(peak,active);try{return await run(input,options);}finally{active--;}},close:async()=>{closed++;}})});
 return {service,workspaceId,materialIds,input:{workspaceId,materialIds,mode:'auto',timeoutMs:1000},metrics:()=>({active,peak,closed})};
}
test('batch overlaps two real asynchronous workers and drains before terminal status',async()=>{
 const releases=[];const f=await fixture(input=>new Promise(resolve=>releases.push(()=>resolve({workspaceId:input.workspaceId,materialId:input.materialId,status:'succeeded'}))));
 const first=f.service.start(f.input);assert.equal(first.state,'running');
 while(releases.length<2)await tick();assert.equal(f.metrics().active,2);
 await assert.rejects(async()=>f.service.start(f.input),{code:'RESOURCE_LIMIT'});
 for(let done=0;done<5;){const release=releases.shift();if(release){release();done++;}await tick();}
 await f.service.drain();assert.equal(f.metrics().peak,2);assert.equal(f.metrics().active,0);assert.equal(f.metrics().closed,2);
 assert.equal(f.service.status(f.workspaceId,first.batchId).state,'completed');
});
test('cancel drains active workers and never dispatches queued documents',async()=>{
 let starts=0;const f=await fixture(async(_input,{signal})=>{starts++;await new Promise(resolve=>signal.addEventListener('abort',()=>setImmediate(resolve),{once:true}));throw {code:'CANCELLED'};});
 const first=f.service.start(f.input);while(starts<2)await tick();
 const cancelling=f.service.cancel(f.workspaceId,first.batchId);assert.equal(cancelling.state,'cancelling');
 await f.service.drain();assert.equal(starts,2);assert.equal(f.metrics().active,0);
 const result=f.service.status(f.workspaceId,first.batchId);assert.equal(result.state,'cancelled');assert.ok(result.items.every(item=>item.state==='cancelled'));
});
test('close cancels preparatory recovery before dispatch and drains as cancelled',async()=>{
 const {ParsingBatchService}=await import('../../desktop/electron/sidecar/parsing-batch-service.ts');
 const workspaceId=randomUUID();
 let signal;
 const service=new ParsingBatchService({}, {
  prepare: value=>{signal=value;return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject({code:'CANCELLED'}),{once:true}));},
  session:async()=>assert.fail('closing batch must not start a workspace session'),
 });
 const {batchId}=service.start({workspaceId,materialIds:[randomUUID()],mode:'auto',timeoutMs:1000});
 await service.close();
 assert.equal(signal.aborted,true);
 assert.equal(service.status(workspaceId,batchId).state,'cancelled');
 assert.equal(service.requiresRecovery,false);
});
test('security failure stops queued work, drains siblings, and stale identifiers fail closed',async()=>{
 const f=await fixture(async()=>{throw {code:'ISOLATION_REQUIRED'};});const first=f.service.start(f.input);await f.service.drain();
 assert.equal(f.service.status(f.workspaceId,first.batchId).state,'failed');
 assert.throws(()=>f.service.status(randomUUID(),first.batchId),{code:'FORBIDDEN'});
 assert.throws(()=>f.service.cancel(f.workspaceId,randomUUID()),{code:'FORBIDDEN'});
 assert.throws(()=>f.service.start({...f.input,materialIds:[f.materialIds[0],f.materialIds[0]]}),{code:'INVALID_REQUEST'});
 assert.equal(f.metrics().active,0);
});
test('ordinary document failure retains independent results and progresses the queue',async()=>{
 let count=0;const f=await fixture(async input=>({workspaceId:input.workspaceId,materialId:input.materialId,status:++count===1?'failed':'succeeded',...(count===1?{errorCode:'TIMEOUT'}:{})}));
 const first=f.service.start(f.input);await f.service.drain();const result=f.service.status(f.workspaceId,first.batchId);
 assert.equal(result.state,'completed');assert.equal(result.items.filter(item=>item.state==='failed').length,1);assert.equal(result.items.filter(item=>item.state==='succeeded').length,4);
 result.items[0].state='queued';assert.equal(f.service.status(f.workspaceId,first.batchId).items[0].state,'failed','snapshots are detached');
});
test('case parsing guard closes writes and work starters but preserves safe reads',async()=>{
 const {CaseSessionRegistry}=await import('../../desktop/electron/case/session-registry.ts');
 const session=new CaseSessionRegistry(),id=randomUUID();await session.settle(id);
 assert.equal(session.beginParsing(randomUUID()),false);assert.equal(session.beginParsing(id),true);
 assert.equal(session.permits({writes:true,startsWork:false}),false);assert.equal(session.permits({writes:false,startsWork:true}),false);
 assert.equal(session.permits({writes:false,startsWork:false}),true);assert.equal(session.beginDraining(),false);
 session.endParsing(true);assert.equal(session.beginParsing(id),true);session.endParsing(false);
 assert.equal(session.snapshot().state,'blocked');assert.equal(session.permits({writes:true,startsWork:true}),false);
});
test('snapshot contract rejects contradictory, rebound and private progress payloads',async()=>{
 const {parsingBatchSnapshotSchema}=await import('../../desktop/shared/parsing-batch-contract.ts');
 const materialId=randomUUID(),base={batchId:randomUUID(),workspaceId:randomUUID(),state:'running',items:[{materialId,state:'queued'}]};
 assert.equal(parsingBatchSnapshotSchema.safeParse(base).success,true);
 assert.equal(parsingBatchSnapshotSchema.safeParse({...base,state:'failed',items:[{materialId,state:'cancelled'}]}).success,false);
 for(const changed of [{...base,state:'completed'}, {...base,items:[...base.items,...base.items]}, {...base,items:[{materialId,state:'succeeded'}]}, {...base,items:[{materialId,state:'running',stage:'C:/secret'}]}])assert.equal(parsingBatchSnapshotSchema.safeParse(changed).success,false);
});
test('shared OCR permit admits one engine while the global document bound stays two',async()=>{
 const {ParsingBatchService}=await import('../../desktop/electron/sidecar/parsing-batch-service.ts');
 const workspaceId=randomUUID(),materialIds=Array.from({length:4},()=>randomUUID());let active=0,peak=0,count=0;
 let routes=0,peakRoutes=0;
 const service=new ParsingBatchService({}, {prepare:async()=>{},session:async(_id,operation)=>operation({}),inputs:async()=>materialIds.map(materialId=>({materialId,path:'scan.pdf'})),
  ocr:()=>({convert:async()=>{active++;peak=Math.max(peak,active);await tick();active--;count++;return {};},close:async()=>{},recover:async()=>{}}),
  worker:(_store,ocr)=>({route:async(input,options)=>{routes++;peakRoutes=Math.max(peakRoutes,routes);await ocr.convert(input,options);routes--;return {workspaceId,materialId:input.materialId,status:'succeeded'};},close:async()=>{}})});
 const batchId=randomUUID();assert.equal(service.start({workspaceId,materialIds,mode:'auto',timeoutMs:1000},batchId).batchId,batchId);
 await service.drain();assert.equal(peak,1);assert.equal(count,4);
 assert.equal(peakRoutes,1,'the next PDF starts its per-document deadline only after obtaining the OCR permit');
});
test('preflight failure is path-free, visible and blocks all dispatch',async()=>{
 const {ParsingBatchService}=await import('../../desktop/electron/sidecar/parsing-batch-service.ts');let started=0;
 const workspaceId=randomUUID(),service=new ParsingBatchService({}, {prepare:async()=>{throw {code:'RUNTIME_INTEGRITY',message:'C:/secret'};},worker:()=>{started++;throw Error();}});
 const first=service.start({workspaceId,materialIds:[randomUUID()],mode:'auto',timeoutMs:1000});await service.drain();
 const result=service.status(workspaceId,first.batchId);assert.equal(result.state,'failed');assert.equal(result.items[0].errorCode,'RUNTIME_INTEGRITY');assert.equal(started,0);assert.doesNotMatch(JSON.stringify(result),/secret/);
});
test('pre-dispatch refusal releases admission and permits a corrected request',async()=>{
 const {ParsingBatchService}=await import('../../desktop/electron/sidecar/parsing-batch-service.ts');let attempts=0;
 const workspaceId=randomUUID(),service=new ParsingBatchService({}, {prepare:async()=>{attempts++;throw {code:'RESOURCE_LIMIT'};}});
 const input={workspaceId,materialIds:[randomUUID()],mode:'auto',timeoutMs:1000};const first=service.start(input);await service.drain();
 assert.equal(service.status(workspaceId,first.batchId).errorCode,'RESOURCE_LIMIT');assert.equal(service.requiresRecovery,false);
 service.start(input);await service.drain();assert.equal(attempts,2);
});
test('workspace batch IPC retains Main ownership, known batch identity, busy exclusion and stale-scope refusal',async()=>{
 const {createWorkspaceController}=await import('../../desktop/electron/workspace/workspace-controller.ts');
 const {CaseSessionRegistry}=await import('../../desktop/electron/case/session-registry.ts');
 const {matchesWorkspaceResponse}=await import('../../desktop/shared/workspace-contract.ts');
 const f=await fixture(async(_input,{signal})=>{await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));throw {code:'CANCELLED'};});
 const workspace={workspaceId:f.workspaceId,caseLabel:'synthetic',revision:1,publication:'unpublished',storageFormat:'activation-v2'},session=new CaseSessionRegistry();await session.settle(f.workspaceId);
 const controller=createWorkspaceController({create:async()=>workspace},async()=>'/unused',undefined,undefined,undefined,f.service,session);
 const request=(action,extra={})=>({protocolVersion:1,requestId:randomUUID(),action,...extra});
 await controller.handle(request('create',{caseLabel:'synthetic'}));
 const input=request('route-batch',f.input),started=await controller.handle(input);assert.equal(started.parsingBatch.batchId,input.requestId);assert.equal(matchesWorkspaceResponse(input,started),true);
 assert.equal(matchesWorkspaceResponse(input,{...started,parsingBatch:{...started.parsingBatch,batchId:randomUUID()}}),false);
 assert.equal((await controller.handle(request('import-files'))).error.code,'BUSY');assert.equal((await controller.handle(input)).error.code,'INVALID_REQUEST');
 assert.equal((await controller.handle(request('route-batch-status',{workspaceId:randomUUID(),batchId:input.requestId}))).error.code,'WORKSPACE_CONFLICT');
 const status=await controller.handle(request('route-batch-status',{workspaceId:f.workspaceId,batchId:input.requestId}));assert.equal(status.ok,true);
 assert.equal(session.permits({writes:true,startsWork:true}),false);
 while(f.metrics().active<2)await tick();
 const cancelled=await controller.handle(request('route-batch-cancel',{workspaceId:f.workspaceId,batchId:input.requestId}));assert.equal(cancelled.parsingBatch.state,'cancelling');
 await f.service.drain();await tick();assert.equal(session.permits({writes:true,startsWork:true}),true);
});
