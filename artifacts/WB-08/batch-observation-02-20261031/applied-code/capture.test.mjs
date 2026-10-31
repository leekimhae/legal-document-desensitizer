import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createCapture } from './capture.mjs';
const program = 'E:\\verified\\SidecarHost.exe';
const frame = packet => { const body=Buffer.from(JSON.stringify(packet)); const header=Buffer.alloc(4); header.writeUInt32BE(body.length); return Buffer.concat([header,body]); };
function fixture(options={}) {
  let tick=0n;
  const capture=createCapture({nativePrograms:{ordinary:program},clock:()=>++tick,...options});
  const child=new EventEmitter(); child.pid=456; child.stdout=new EventEmitter(); child.stdin=new EventEmitter();
  child.stdin.write=function(){return true;};
  const spawn=capture.wrapSpawn(function(){return child;});
  return {capture,child,spawn};
}
test('spawn preserves receiver, exact arguments, child, exceptions, ignores unmatched program',()=>{
  const {capture,child}=fixture(); const receiver={}; const argv=['x']; const options={env:{}};
  const spawn=capture.wrapSpawn(function(...args){assert.equal(this,receiver);assert.equal(args[0],program);assert.equal(args[1],argv);assert.equal(args[2],options);return child;});
  assert.equal(spawn.call(receiver,program,argv,options),child);
  assert.equal(capture.snapshot().events[0].kind,'spawn');
  const error=new Error('spawn');assert.throws(()=>capture.wrapSpawn(()=>{throw error;})(program),e=>e===error);
  const other=new EventEmitter();other.stdin={write(){}};const original=other.stdin.write;
  capture.wrapSpawn(()=>other)('E:\\other.exe');assert.equal(other.stdin.write,original);
});
test('write preserves Buffer/receiver/callback/false/backpressure/drain; snapshots before callback mutation',()=>{
  const {capture,child,spawn}=fixture(); const bytes=frame({command:'cleanup',jobId:'job-1'}); const before=Buffer.from(bytes); let drained=0,called=0;
  const callback=()=>{called++;bytes.fill(0);};
  child.stdin.write=function(...args){assert.equal(this,child.stdin);assert.equal(args[0],bytes);assert.equal(args[1],callback);args[1]();return false;};
  child.stdin.on('drain',()=>drained++);spawn(program);
  assert.equal(child.stdin.write(bytes,callback),false);child.stdin.emit('drain');assert.equal(called,1);assert.equal(drained,1);
  const events=capture.snapshot().events;assert.deepEqual(events.map(e=>e.kind),['spawn','stdin-write-call','stdin-write-return','command-accepted']);
  assert.equal(events[2].packet.returnValue,false);assert.deepEqual(events[3].packet,JSON.parse(before.subarray(4)));assert.equal(events[3].jobId,'job-1');assert.equal(events[3].writeCallSequence,events[1].sequence);
});
test('write throws original exception, records no acceptance, invalidates partial command',()=>{
  const {capture,child,spawn}=fixture();let fail=false;const error=Error('write');child.stdin.write=()=>{if(fail)throw error;return true;};spawn(program);
  const bytes=frame({command:'prepare',jobId:'job'});child.stdin.write(bytes.subarray(0,5));fail=true;
  assert.throws(()=>child.stdin.write(bytes.subarray(5)),e=>e===error);
  assert.equal(capture.snapshot().events.filter(e=>e.kind==='command-accepted').length,0);
  assert.equal(capture.snapshot().events.at(-1).packet.threw,true);
});
test('merged and split stdout/stdin frames retain exact Buffer delivery and per-transport identity',()=>{
  const {capture,child,spawn}=fixture();spawn(program);let observed;
  child.stdout.on('data',chunk=>{observed=chunk;});const a=frame({type:'host',event:'prepared',jobId:'j'}),b=frame({type:'result',jobId:'j'});
  const first=a.subarray(0,3);assert.equal(child.stdout.emit('data',first),true);assert.equal(observed,first);
  const rest=Buffer.concat([a.subarray(3),b]);child.stdout.emit('data',rest);assert.equal(observed,rest);
  const command=frame({command:'prepare',jobId:'j'});child.stdin.write(command.subarray(0,6));child.stdin.write(command.subarray(6));
  child.emit('close',0,null);
  const events=capture.snapshot().events;assert.equal(events.filter(e=>e.kind==='stdout-frame').length,2);assert.equal(events.filter(e=>e.kind==='command-accepted').length,1);
  assert.equal(new Set(events.map(e=>e.transportId)).size,1);assert.ok(events.every(e=>e.pid===456&&e.role==='ordinary'));
  assert.ok(events.every((e,i)=>!i||BigInt(e.monotonicNs)>BigInt(events[i-1].monotonicNs)&&e.sequence>events[i-1].sequence));
});
test('malformed lengths/JSON, clock faults and capacity limits never change original delivery/return',()=>{
  for (const options of [{maxEvents:1},{maxBytes:1},{clock:()=>{throw Error('clock');}},{ }]) {
    const {capture,child,spawn}=fixture(options);spawn(program);const chunk=Buffer.alloc(4);let delivered;
    child.stdout.on('data',value=>{delivered=value;});assert.equal(child.stdout.emit('data',chunk),true);assert.equal(delivered,chunk);
    assert.equal(child.stdin.write(frame({command:'cleanup'})),true);assert.equal(capture.snapshot().diagnostics.complete,false);
  }
  const {capture,child,spawn}=fixture();spawn(program);const invalid=Buffer.from([0,0,0,1,123]);child.stdout.emit('data',Buffer.concat([invalid,frame({type:'host',jobId:'valid'})]));
  assert.equal(capture.snapshot().diagnostics.complete,false);assert.equal(capture.snapshot().events.at(-1).jobId,'valid');
});
test('does not consume error events, original listener errors and emit returns dominate diagnostics',()=>{
  const {child,spawn}=fixture({clock:()=>{throw Error('logging');}});spawn(program);const error=Error('stream');
  assert.throws(()=>child.stdout.emit('error',error),e=>e===error);assert.throws(()=>child.stdin.emit('error',error),e=>e===error);assert.throws(()=>child.emit('error',error),e=>e===error);
  const listenerError=Error('consumer');child.stdout.on('data',()=>{throw listenerError;});assert.throws(()=>child.stdout.emit('data',frame({type:'host'})),e=>e===listenerError);
  assert.equal(child.emit('close',0),false);
});
test('observer uses parent clock and detached snapshots; no filesystem or wall-clock hot path',async()=>{
  const {capture}=fixture();const packet={jobId:'j',tick:999,nested:{value:1}};capture.recordObserver('ordinary',packet);packet.nested.value=2;
  const snap=capture.snapshot();assert.equal(snap.events[0].packet.nested.value,1);assert.equal(snap.events[0].monotonicNs,'1');snap.events.length=0;assert.equal(capture.snapshot().events.length,1);
  assert.ok(BigInt(capture.snapshot().diagnostics.overhead.totalNs)>=0n);
  const source=await readFile(new URL('./capture.mjs',import.meta.url),'utf8');assert.doesNotMatch(source,/node:fs|Date\.now|new Date|writeFile|await\s/);
});
test('binary SEN1 secret frames are skipped without raw-secret retention or false framing faults',()=>{
  const {capture,child,spawn}=fixture();spawn(program);
  const secret=Buffer.from('synthetic-secret');const body=Buffer.concat([Buffer.from('SEN1'),Buffer.alloc(8),Buffer.alloc(4),secret]);body.writeUInt32BE(secret.length,12);const bytes=Buffer.alloc(body.length+4);bytes.writeUInt32BE(body.length);body.copy(bytes,4);
  child.stdin.write(bytes.subarray(0,9));child.stdin.write(bytes.subarray(9));child.stdin.write(frame({command:'cleanup',jobId:'job'}));
  const snapshot=capture.snapshot();assert.equal(snapshot.diagnostics.complete,true);assert.equal(snapshot.events.filter(e=>e.kind==='command-accepted').length,1);assert.ok(!JSON.stringify(snapshot).includes('synthetic-secret'));
});
test('no data listener added or original flowing state changed; merged commands bind both roles',()=>{
  const {capture,child,spawn}=fixture();const before=child.stdout.listenerCount('data');spawn(program);assert.equal(child.stdout.listenerCount('data'),before);
  child.stdin.write(Buffer.concat([frame({command:'prepare',jobId:'a'}),frame({command:'cleanup',jobId:'b'})]));assert.deepEqual(capture.snapshot().events.filter(e=>e.kind==='command-accepted').map(e=>e.jobId),['a','b']);
  const c=createCapture({nativePrograms:{mineru:'E:\\verified\\MineruHost.exe'}});const other=new EventEmitter();other.pid=789;other.stdout=new EventEmitter();other.stdin={write(){return true;}};c.wrapSpawn(()=>other)('e:/verified/MineruHost.exe');assert.equal(c.snapshot().events[0].role,'mineru');
});
test('real Node streams retain asynchronous callback, backpressure, drain and paused stdout',async()=>{
  const {Writable,PassThrough}=await import('node:stream');const {once}=await import('node:events');
  const capture=createCapture({nativePrograms:{ordinary:program}});const child=new EventEmitter();child.pid=987;child.stdout=new PassThrough();let passed;
  child.stdin=new Writable({highWaterMark:1,write(chunk,encoding,done){passed=chunk;setImmediate(done);}});
  const initial=child.stdout.readableFlowing;capture.wrapSpawn(()=>child)(program);assert.equal(child.stdout.readableFlowing,initial);
  const bytes=frame({command:'prepare',jobId:'real-stream'});let callbacks=0;const drained=once(child.stdin,'drain');assert.equal(child.stdin.write(bytes,()=>callbacks++),false);assert.equal(passed,bytes);assert.equal(callbacks,0);await drained;assert.equal(callbacks,1);
  assert.equal(capture.snapshot().events.find(e=>e.kind==='command-accepted').jobId,'real-stream');child.stdin.end();child.stdout.destroy();
});
test('split commands with synchronous reentrant writes cannot fabricate reversed job identity',()=>{
  const {capture,child,spawn}=fixture();const deliveries=[];const returns=[];const prefix=Buffer.from('{"command":"prepare","jobId":"');const suffix=Buffer.from('"}');const header=Buffer.alloc(4);header.writeUInt32BE(prefix.length+2+suffix.length);
  const a=Buffer.from('A'),b=Buffer.from('B');let callbackCount=0;
  const callback=()=>{callbackCount++;returns.push(child.stdin.write(b));};
  child.stdin.write=function(...args){assert.equal(this,child.stdin);deliveries.push(args[0]);if(args[0]===a){assert.equal(args[1],callback);args[1]();}return args[0]!==b;};spawn(program);
  child.stdin.write(Buffer.concat([header,prefix]));assert.equal(child.stdin.write(a,callback),true);child.stdin.write(suffix);
  assert.equal(callbackCount,1);assert.deepEqual(returns,[false]);assert.equal(deliveries[1],a);assert.equal(deliveries[2],b);assert.equal(Buffer.concat(deliveries).subarray(4).toString(),'{"command":"prepare","jobId":"AB"}');
  const snapshot=capture.snapshot();const accepted=snapshot.events.filter(e=>e.kind==='command-accepted');assert.ok(accepted.every(e=>e.jobId==='AB'),'must never capture reversed BA identity');
  assert.ok(snapshot.diagnostics.complete ? accepted.length===1 : accepted.length===0);
});
test('nested throwing writes preserve Buffer/callback/receiver and exact throw while observation stays conservative',()=>{
  const {capture,child,spawn}=fixture();const error=Error('nested-write');const calls=[];const outer=Buffer.from('A'),inner=Buffer.from('B');let callbacks=0;
  const callback=()=>{callbacks++;assert.throws(()=>child.stdin.write(inner),e=>e===error);};
  child.stdin.write=function(...args){assert.equal(this,child.stdin);calls.push(args[0]);if(args[0]===inner)throw error;if(args[0]===outer){assert.equal(args[1],callback);args[1]();}return false;};spawn(program);
  const prefix=Buffer.from('{"command":"prepare","jobId":"'),suffix=Buffer.from('"}'),header=Buffer.alloc(4);header.writeUInt32BE(prefix.length+1+suffix.length);child.stdin.write(Buffer.concat([header,prefix]));assert.equal(child.stdin.write(outer,callback),false);child.stdin.write(suffix);
  assert.equal(callbacks,1);assert.equal(calls[1],outer);assert.equal(calls[2],inner);const snapshot=capture.snapshot();assert.equal(snapshot.diagnostics.complete,false);assert.equal(snapshot.events.filter(e=>e.kind==='command-accepted').length,0);assert.equal(snapshot.events.filter(e=>e.kind==='stdin-write-return'&&e.packet.threw).length,1);
});
