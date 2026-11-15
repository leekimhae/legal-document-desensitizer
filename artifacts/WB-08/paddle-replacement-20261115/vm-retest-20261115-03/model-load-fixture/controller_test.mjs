import test from 'node:test';
import assert from 'node:assert/strict';
import {createDecoder, initializationRequest, naturalWorkerExit, INSTALL} from './controller.mjs';
import {waitForHostEvent} from './native-host-event-wait.mjs';

const frame=value=>{const b=Buffer.from(JSON.stringify(value)),h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b]);};
test('framed host events survive splits and coalescing without dropping terminal data',()=>{
 const received=[],push=createDecoder(item=>received.push(item));
 const bytes=Buffer.concat([frame({event:'started'}),frame({type:'error',error:{code:'MODEL_LOAD_FAILED'}}),frame({event:'exited',exitCode:2})]);
 for(const part of [bytes.subarray(0,2),bytes.subarray(2,7),bytes.subarray(7)])push(part);
 assert.deepEqual(received,[{event:'started'},{type:'error',error:{code:'MODEL_LOAD_FAILED'}},{event:'exited',exitCode:2}]);
});
test('invalid native frame lengths fail closed',()=>{
 for(const length of [0,1048577]){const b=Buffer.alloc(4);b.writeUInt32BE(length);assert.throws(()=>createDecoder(()=>{})(b));}
});
test('only an empty initialization request and fixed independent installation are exposed',()=>{
 assert.equal(INSTALL,String.raw`C:\PaddleManual-20261115\Diagnostic-01\CaseRedactor-Paddle`);
 const request=initializationRequest('job-id');
 assert.equal(request.method,'mineru.initialize');assert.deepEqual(request.params,{});
 assert.equal(request.timeoutMs,180000);assert.equal(request.jobId,'job-id');
 assert.equal(Object.hasOwn(request,'inputPath'),false);
});
test('native crashes and host failures cannot be labeled natural worker exits',()=>{
 assert.equal(naturalWorkerExit({exitCode:0,treeReaped:true},[]),true);
 assert.equal(naturalWorkerExit({exitCode:2,treeReaped:true},[]),true);
 assert.equal(naturalWorkerExit({exitCode:-1073741819,treeReaped:true},[]),false);
 assert.equal(naturalWorkerExit({exitCode:0,treeReaped:false},[]),false);
 assert.equal(naturalWorkerExit({exitCode:0,treeReaped:true},[{event:'failed'}]),false);
});
test('an asynchronous stream failure interrupts event waiting and reaches cleanup',async()=>{
 await assert.rejects(waitForHostEvent({events:[],name:'exited',timeoutMs:1000,pollMs:1,
  failure:()=>new Error('HOST_STDERR_LIMIT')}),/HOST_STDERR_LIMIT/);
});
