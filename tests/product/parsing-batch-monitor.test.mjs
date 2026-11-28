import assert from 'node:assert/strict';
import test from 'node:test';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {workspaceRequestsInFlight} from '../../desktop/renderer/src/workspace-inflight.ts';
import {workspaceFailure} from '../../desktop/shared/workspace-contract.ts';
const wait=async(predicate)=>{const end=Date.now()+2000;while(!predicate()){if(Date.now()>end)throw Error('monitor did not settle');await new Promise(r=>setTimeout(r,5));}};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
async function setup(handler){
 assert.ok(existsSync('desktop/renderer/src/parsing-batch-monitor.ts'),'persistent batch monitor is required');
 const {ParsingBatchMonitor}=await import('../../desktop/renderer/src/parsing-batch-monitor.ts');
 const workspace={workspaceId:randomUUID(),caseLabel:'批次测试',revision:1,publication:'unpublished'};
 const materialId=randomUUID();const calls=[];
 const reply=(input,batch)=>({protocolVersion:1,requestId:input.requestId,ok:true,workspace,cancelled:false,parsingBatch:batch});
 const batch=(input,state='running')=>({batchId:input.batchId??input.requestId,workspaceId:workspace.workspaceId,state,items:[{materialId,state:state==='running'||state==='cancelling'?'running':'cancelled'}]});
 const request=async input=>{calls.push(input);return handler(input,{reply,batch,workspace,materialId});};
 return {monitor:new ParsingBatchMonitor(workspace.workspaceId,request,5),workspace,materialId,calls};
}
test('batch monitor retains global busy without subscribers and releases only after terminal readback',async()=>{
 let finish=false;
 const f=await setup((input,{reply,batch})=>reply(input,batch(input,finish?'cancelled':'running')));
 const before=workspaceRequestsInFlight();
 await f.monitor.start([f.materialId],'auto');
 assert.equal(workspaceRequestsInFlight(),before+1);
 const detach=f.monitor.subscribe(()=>{});detach();
 assert.equal(f.monitor.getSnapshot().busy,true);
 finish=true;await wait(()=>!f.monitor.getSnapshot().busy);
 assert.equal(workspaceRequestsInFlight(),before);
});
test('duplicate start is suppressed before first reply and cancelling remains busy until drained',async()=>{
 const gate=deferred();let ended=false;
 const f=await setup(async(input,{reply,batch})=>{
  if(input.action==='route-batch')await gate.promise;
  return reply(input,batch(input,ended?'cancelled':input.action==='route-batch-cancel'?'cancelling':'running'));
 });
 const starting=f.monitor.start([f.materialId],'auto');
 await f.monitor.start([f.materialId],'auto');
 assert.equal(f.calls.length,1);gate.resolve();await starting;
 await f.monitor.cancel();assert.equal(f.monitor.getSnapshot().busy,true);
 assert.equal(f.monitor.getSnapshot().batch.state,'cancelling');
 ended=true;await wait(()=>!f.monitor.getSnapshot().busy);
});
test('lost start reply is reconciled by known request batch ID without resending start',async()=>{
 const f=await setup((input,{reply,batch})=>{
  if(input.action==='route-batch')throw Error('private material path');
  return reply(input,batch(input,'cancelled'));
 });
 await f.monitor.start([f.materialId],'auto');await wait(()=>!f.monitor.getSnapshot().busy);
 assert.equal(f.calls.filter(c=>c.action==='route-batch').length,1);
 const status=f.calls.find(c=>c.action==='route-batch-status');
 assert.equal(status.batchId,f.calls[0].requestId);
 assert.doesNotMatch(JSON.stringify(f.monitor.getSnapshot()),/private material/);
});
test('cross-case status is rejected without releasing busy; explicit recheck can recover',async()=>{
 let valid=false;
 const f=await setup((input,{reply,batch})=>{
  const snapshot=batch(input,input.action==='route-batch'?'running':'cancelled');
  if(input.action!=='route-batch'&&!valid)snapshot.workspaceId=randomUUID();
  return reply(input,snapshot);
 });
 await f.monitor.start([f.materialId],'auto');
 await wait(()=>!!f.monitor.getSnapshot().error);
 assert.equal(f.monitor.getSnapshot().busy,true);
 assert.match(f.monitor.getSnapshot().error,/INVALID_RESPONSE/);
 valid=true;await f.monitor.refresh();await wait(()=>!f.monitor.getSnapshot().busy);
});
test('definitive rejected start releases busy without polling or starting a second batch',async()=>{
 const f=await setup(input=>({protocolVersion:1,requestId:input.requestId,ok:false,error:{code:'BUSY',message:'工作区正在处理另一项操作，请稍后重试。'}}));
 const before=workspaceRequestsInFlight();await f.monitor.start([f.materialId],'auto');
 assert.equal(f.monitor.getSnapshot().busy,false);assert.equal(workspaceRequestsInFlight(),before);
 assert.equal(f.calls.length,1);assert.match(f.monitor.getSnapshot().error,/BUSY/);
});

test('batch monitor displays a historical integrity error without exposing the retired engine',async()=>{
 const f=await setup(input=>workspaceFailure(input.requestId,'MARKITDOWN_RUNTIME_INTEGRITY'));
 await f.monitor.start([f.materialId],'auto');
 assert.equal(f.monitor.getSnapshot().error,'旧版解析环境校验失败。');
});

for (const [lateAction,lateFailure] of ['route-batch', 'route-batch-status', 'route-batch-cancel'].flatMap(action=>[[action,false],[action,true]])) {
 test(`a delayed ${lateAction} ${lateFailure?'failure':'reply'} from A cannot replace B or release its busy lease`, async()=>{
  const gate=deferred();let firstId;let finishA=false;let cleanup=false;
  const f=await setup(async(input,{reply,batch})=>{
   if(input.action==='route-batch'&&!firstId)firstId=input.requestId;
   const id=input.batchId??input.requestId;
   if(id===firstId&&input.action===lateAction){
    await gate.promise;
    if(lateFailure)return{protocolVersion:1,requestId:input.requestId,ok:false,error:{code:'BUSY',message:'工作区正在处理另一项操作，请稍后重试。'}};
   }
   return reply(input,batch(input,cleanup||id===firstId&&(finishA||input.action===lateAction)?'cancelled':'running'));
  });
  const before=workspaceRequestsInFlight();let late;
  try {
   const starting=f.monitor.start([f.materialId],'auto');
   if(lateAction==='route-batch')late=starting;
   else {
    await starting;
    late=lateAction==='route-batch-status'?f.monitor.refresh():f.monitor.cancel();
   }
   finishA=true;
   if(lateAction==='route-batch-status')await f.monitor.cancel();
   else await f.monitor.refresh();
   assert.equal(f.monitor.getSnapshot().busy,false);
   await f.monitor.start([f.materialId],'auto');
   const secondId=f.calls.filter(call=>call.action==='route-batch')[1].requestId;
   assert.notEqual(secondId,firstId);
   assert.equal(f.monitor.getSnapshot().batch.batchId,secondId);
   assert.equal(workspaceRequestsInFlight(),before+1);
   if(lateAction==='route-batch-status'){
    // B must obtain its own status request while A's status promise remains open.
    const refreshing=f.monitor.refresh();
    await Promise.resolve();await Promise.resolve();
    assert.ok(f.calls.some(call=>call.action==='route-batch-status'&&call.batchId===secondId));
    await refreshing;
   }
   gate.resolve();await late;
   assert.equal(f.monitor.getSnapshot().batch.batchId,secondId);
   assert.equal(f.monitor.getSnapshot().busy,true);
   assert.equal(workspaceRequestsInFlight(),before+1);
  } finally {
   cleanup=true;gate.resolve();if(late)await late;
   await f.monitor.cancel();await f.monitor.refresh();
   await wait(()=>!f.monitor.getSnapshot().busy);
   assert.equal(workspaceRequestsInFlight(),before);
  }
 });
}

test('A status finally cannot clear B status promise or permit duplicate B polls',async()=>{
 const oldGate=deferred();const currentGate=deferred();let firstId;
 const f=await setup(async(input,{reply,batch})=>{
  if(input.action==='route-batch'&&!firstId)firstId=input.requestId;
  const id=input.batchId??input.requestId;
  if(input.action==='route-batch-status')await(id===firstId?oldGate.promise:currentGate.promise);
  return reply(input,batch(input,input.action==='route-batch-cancel'||id===firstId&&input.action==='route-batch-status'?'cancelled':'running'));
 });
 const before=workspaceRequestsInFlight();let oldStatus;let currentStatus;
 try {
  await f.monitor.start([f.materialId],'auto');oldStatus=f.monitor.refresh();
  await f.monitor.cancel();await f.monitor.start([f.materialId],'auto');
  const secondId=f.monitor.getSnapshot().batch.batchId;
  currentStatus=f.monitor.refresh();
  assert.ok(f.calls.some(call=>call.action==='route-batch-status'&&call.batchId===secondId));
  oldGate.resolve();await oldStatus;
  assert.equal(f.monitor.refresh(),currentStatus);
  assert.equal(f.calls.filter(call=>call.action==='route-batch-status'&&call.batchId===secondId).length,1);
  assert.equal(f.monitor.getSnapshot().batch.batchId,secondId);
  assert.equal(workspaceRequestsInFlight(),before+1);
 } finally {
  oldGate.resolve();currentGate.resolve();
  if(oldStatus)await oldStatus;if(currentStatus)await currentStatus;
  await f.monitor.cancel();await wait(()=>!f.monitor.getSnapshot().busy);
  assert.equal(workspaceRequestsInFlight(),before);
 }
});
