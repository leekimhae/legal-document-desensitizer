import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const url=new URL('../../tools/wb08/vm-full-batch/host-submit.mjs',import.meta.url);
const runId='00000000-0000-4000-8000-000000000081', manifestSha256='a'.repeat(64),launchSha256='b'.repeat(64),receiptSha256='c'.repeat(64);
const ack=()=>({schemaVersion:1,task:'WB08-VM-BUSINESS-GUI-SCHEDULER-R4-20261113',scope:'r4-business-gui',runId,
  runManifestSha256:manifestSha256,launchManifestSha256:launchSha256,hostBudgetReceiptSha256:receiptSha256,
  taskName:'WB08-VM-BusinessGui-R4-'+runId,dispatchAccepted:true,status:'TASK_DISPATCH_ACCEPTED',businessPassed:false,ocrPassed:false});
test('one stage and exactly one launch precede a matching atomic task-dispatch ack',async()=>{
  const {submitSequence}=await import(url);const calls=[];let reads=0;
  const result=await submitSequence({runId,manifestSha256,launchSha256,receiptSha256,
    stageReceipt:async()=>calls.push('stage'),launchOnce:async()=>calls.push('launch'),readAck:async()=>{calls.push('read');return ++reads===1?null:ack();},pollMs:1,ackMs:100});
  assert.equal(result.accepted,true);assert.deepEqual(calls,['stage','launch','read','read']);assert.equal(result.acceptance,'TASK_DISPATCH_ONLY');
});
test('failed stage/launch never retries or returns accepted',async()=>{
  const {submitSequence}=await import(url);
  for(const where of ['stage','launch']){const calls=[];await assert.rejects(submitSequence({runId,manifestSha256,launchSha256,receiptSha256,
    stageReceipt:async()=>{calls.push('stage');if(where==='stage')throw Error('transport');},
    launchOnce:async()=>{calls.push('launch');throw Error('transport');},readAck:async()=>{throw Error('forbidden');},pollMs:1,ackMs:10}));
    assert.deepEqual(calls,where==='stage'?['stage']:['stage','launch']);}
});
test('wrong/missing ack binding, failed task and fake business greens never establish acceptance',async()=>{
  const {validateDispatchAck}=await import(url);const expected={runId,manifestSha256,launchSha256,receiptSha256};
  assert.equal(validateDispatchAck(ack(),expected),true);
  for(const key of ['runId','runManifestSha256','launchManifestSha256','hostBudgetReceiptSha256','taskName','dispatchAccepted','status','businessPassed','ocrPassed']){
    const bad=ack();bad[key]=key==='businessPassed'||key==='ocrPassed'?true:'WRONG';assert.throws(()=>validateDispatchAck(bad,expected));
  }
});
test('missing ack is UNKNOWN after one launch and read polling never resubmits',async()=>{
  const {submitSequence}=await import(url);let launches=0,reads=0;
  await assert.rejects(submitSequence({runId,manifestSha256,launchSha256,receiptSha256,stageReceipt:async()=>{},
    launchOnce:async()=>{launches++;},readAck:async()=>{reads++;return null;},pollMs:1,ackMs:10}),/DISPATCH_ACK_UNKNOWN/u);
  assert.equal(launches,1);assert.ok(reads>0);
});
test('client exit0 cannot hide broker rejection, vmrun failure, unknown stderr or wrong response identity',async()=>{
  const {parseBrokerResponse,assertBrokerSuccess}=await import(url);
  const capture=reply=>({exitCode:0,stdout:Buffer.from(JSON.stringify(reply)),stderr:Buffer.alloc(0)});
  const good={requestId:'a'.repeat(32),ok:true,data:{exitCode:0}};
  assert.equal(parseBrokerResponse(capture(good)).ok,true);assert.doesNotThrow(()=>assertBrokerSuccess(good));
  for(const reply of [{...good,ok:false},{...good,data:{exitCode:1}},{...good,data:null}]) assert.throws(()=>assertBrokerSuccess(parseBrokerResponse(capture(reply))));
  assert.throws(()=>parseBrokerResponse({...capture(good),stderr:Buffer.from('unknown')}),/BROKER_STDERR/u);
  assert.throws(()=>parseBrokerResponse({...capture(good),exitCode:2}),/BROKER_TRANSPORT_UNKNOWN/u);
  assert.throws(()=>parseBrokerResponse(capture({...good,requestId:'wrong'})));
});
test('actual frozen d843 manifest keeps its reviewed results receipt path without invoking a transport',async()=>{
  const {fixedGuestPaths}=await import(url);
  const raw=readFileSync(new URL('../../artifacts/WB-08/r4-full-candidate-20261113/business-preparation/d8434752-3f46-4f49-828e-ca6ae05f81bb/run-manifest.json',import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'),'11e95de14c98f8be71f503b77943db7154faf3fde69ff2a660bfd8a6750c532e');
  const manifest=JSON.parse(raw),paths=fixedGuestPaths(manifest);
  assert.equal(paths.guestReceipt,manifest.hostBudgetReceiptPath);
  assert.equal(paths.guestReceipt,'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\host-budget-d8434752-3f46-4f49-828e-ca6ae05f81bb.json');
  assert.throws(()=>fixedGuestPaths({...manifest,hostBudgetReceiptPath:paths.guestRun+'\\host-budget-receipt.json'}));
});
const schedulingRaw=readFileSync(new URL('./fixtures/wb08-dispatch-scheduling-d843.json',import.meta.url));
const scheduling=()=>JSON.parse(schedulingRaw);
const actualExpected=()=>{const value=scheduling();return{runId:value.runId,manifestSha256:value.runManifestSha256,
  launchSha256:value.launchManifestSha256,receiptSha256:value.hostBudgetReceiptSha256};};
test('actual d843 SCHEDULING snapshot is observed until dispatch acceptance without restaging or relaunching',async()=>{
  const {submitSequence,validateDispatchAck}=await import(url);
  assert.equal(createHash('sha256').update(schedulingRaw).digest('hex'),'bba50fd1de2aa9470b0a1eed6bd3ef02178abd64205f998cdc59c07295a43161');
  assert.throws(()=>validateDispatchAck(scheduling(),actualExpected()),'The original nonaccepted snapshot is still never final acceptance');
  const sequence=[scheduling(),scheduling(),{...scheduling(),status:'TASK_DISPATCH_ACCEPTED',dispatchAccepted:true}];
  const calls=[],result=await submitSequence({...actualExpected(),stageReceipt:async()=>calls.push('stage'),
    launchOnce:async()=>calls.push('launch'),readAck:async()=>{calls.push('read');return sequence.shift();},pollMs:1,ackMs:100});
  assert.equal(result.accepted,true);assert.equal(result.acceptance,'TASK_DISPATCH_ONLY');
  assert.deepEqual(calls,['stage','launch','read','read','read']);
});
test('continuous legitimate SCHEDULING cannot reset the observation deadline or retry a launch',async()=>{
  const {submitSequence}=await import(url);let launches=0,reads=0;const started=performance.now();
  await assert.rejects(submitSequence({...actualExpected(),stageReceipt:async()=>{},launchOnce:async()=>{launches++;},
    readAck:async()=>{reads++;return scheduling();},pollMs:1,ackMs:20}),/DISPATCH_ACK_UNKNOWN_BUDGET_REMAINS_CONSUMED/u);
  assert.equal(launches,1);assert.ok(reads>1);assert.ok(performance.now()-started<500);
});
test('SCHEDULING preserves strict identities, booleans and known shape; errors and unknown fields fail immediately',async()=>{
  const {submitSequence}=await import(url);
  const badFrames=Object.entries({schemaVersion:2,task:'other',scope:'other',runId:'other',runManifestSha256:'0'.repeat(64),
    launchManifestSha256:'0'.repeat(64),hostBudgetReceiptSha256:'0'.repeat(64),taskName:'other',dispatchAccepted:'false',
    cleanup:true,processSucceeded:true,businessPassed:true,ocrPassed:true,status:'FAILED',error:'SCHEDULER_FAILED',unknown:true})
    .map(([key,value])=>({...scheduling(),[key]:value}));
  for(const frame of badFrames){let launches=0,reads=0;await assert.rejects(submitSequence({...actualExpected(),stageReceipt:async()=>{},
    launchOnce:async()=>{launches++;},readAck:async()=>{reads++;return frame;},pollMs:1,ackMs:100}));
    assert.equal(launches,1);assert.equal(reads,1);}
});
