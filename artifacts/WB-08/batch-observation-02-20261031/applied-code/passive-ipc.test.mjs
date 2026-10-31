import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {observeIpc,createRawObserverTee} from './passive-ipc.mjs';
test('IPC preserves receiver arguments exact promise and synchronous exception; observer failures do not escape',async()=>{
 const records=[],ipc={handle(channel,handler){this.channel=channel;this.handler=handler;return 19;}};
 observeIpc(ipc,x=>{records.push(x);if(x.kind==='reply')throw Error('logger');});
 const promise=Promise.resolve({ok:true}),receiver={},arg={action:'route-batch',materialIds:['b','a']},event={};
 assert.equal(ipc.handle('case-redactor:workspace:v1',function(e,r){assert.equal(this,receiver);assert.equal(e,event);assert.equal(r,arg);return promise;}),19);
 assert.equal(ipc.handler.call(receiver,event,arg),promise);await promise;await Promise.resolve();
 assert.equal(records[0].kind,'request');assert.deepEqual(records[0].value.materialIds,['b','a']);assert.equal(records[1].kind,'reply');
 const err=Error('original');ipc.handle('case-redactor:workspace:v1',()=>{throw err;});assert.throws(()=>ipc.handler(event,arg),e=>e===err);
 const rejected=Promise.reject(err);ipc.handle('case-redactor:workspace:v1',()=>rejected);assert.equal(ipc.handler(event,arg),rejected);await assert.rejects(rejected,e=>e===err);
});
test('observer raw tee keeps exact bytes, spawn identity, flowing behavior and errors',()=>{
 const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.pid=13;
 const receiver={},args=['program',['arg'],{env:{x:'y'}}];
 const tee=createRawObserverTee(function(...a){assert.equal(this,receiver);assert.deepEqual(a,args);return child;},64);
 assert.equal(tee.spawn.call(receiver,...args),child);assert.equal(child.stdout.listenerCount('data'),0);
 const bytes=Buffer.from([0,255,1,13,10]),errors=Error('listener');child.stdout.once('data',b=>assert.equal(b,bytes));
 child.stdout.emit('data',bytes);bytes.fill(9);child.stderr.emit('data',Buffer.from('bad'));
 assert.equal(tee.snapshot().streams[0].stdoutBase64,'AP8BDQo=');assert.equal(tee.snapshot().streams[0].stderrBase64,'YmFk');
 child.stdout.on('data',()=>{throw errors;});assert.throws(()=>child.stdout.emit('data',Buffer.from('x')),e=>e===errors);
 assert.throws(()=>child.emit('error',errors),e=>e===errors);
 child.stderr.emit('data',Buffer.alloc(65));assert.equal(tee.snapshot().complete,false);
});

