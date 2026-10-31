import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { FrameDecoder, SidecarConversation, encodeFrame } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { EventEmitter } from 'node:events';
import { superviseConversation } from '../../desktop/electron/sidecar/supervisor.ts';
import { HostFrameDecoder,hostFrame } from '../../desktop/electron/sidecar/host-transport.ts';
import * as caseEngineSession from '../../desktop/electron/case/engine-session.ts';
import { PathError } from '../../desktop/electron/paths/native-broker.ts';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
class ControlledHost extends EventEmitter {
  sent=[];killed=false;
  send(message){this.sent.push(message);this.emit('sent',message);}
  close(){this.emit('close',0);}
  terminate(){this.killed=true;this.emit('close',1);}
}
async function running({timeoutMs=5000,revoke=async()=>{}}={}) {
  const host=new ControlledHost(),input={...request(),method:'core.status',params:{},timeoutMs},abort=new AbortController();
  const result=superviseConversation(host,input,{onPrepared:async()=>{},onExited:revoke,workingDirectory:'C:\\private',signal:abort.signal});
  // Attach rejection immediately, including tests which deliberately kill the host.
  result.catch(()=>{});
  const event=(event,extra={})=>host.emit('message',{protocolVersion:1,type:'host',event,jobId:input.jobId,...extra});
  event('prepared',{sid:'S-1-15-2-1-2-3-4-5-6-7'});await tick();event('started',{pid:100});await tick();
  const finish=async(exitCode=0,stderrBytes=0)=>{event('exited',{exitCode,stderrBytes,treeReaped:true});await tick();if(!host.killed){event('cleaned',{runtimeAclRemoved:true,profileDeleted:true});await tick();}};
  return {host,input,abort,result,event,finish};
}

// Exercise real supervision at minute boundaries without sleeping for minutes.
// Only the external host and time source are controlled; phase transitions,
// conversation deadlines, cancellation and cleanup use the production code.
function preparingCase(t, { timeoutMs = 180_000, onPrepared = async () => {}, onExited = async () => {} } = {}) {
  assert.equal(typeof caseEngineSession.caseEngineBudgets, 'function',
    'case jobs do not yet expose the bounded preparation policy');
  const budgets = caseEngineSession.caseEngineBudgets(timeoutMs);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const host = new ControlledHost();
  const input = { ...request(), method: 'core.status', params: {}, timeoutMs };
  const abort = new AbortController();
  const result = superviseConversation(host, input, {
    onPrepared, onExited, workingDirectory: 'C:\\private', signal: abort.signal,
    prepareTimeoutMs: budgets.prepareTimeoutMs, cleanupTimeoutMs: 120_000,
  });
  result.catch(() => {});
  t.after(() => { if (host.listenerCount('message') > 0) host.terminate(); });
  const event = async (event, extra = {}) => {
    host.emit('message', { protocolVersion: 1, type: 'host', event, jobId: input.jobId, ...extra });
    await tick();
  };
  const advance = async (ms) => { now += ms; t.mock.timers.tick(ms); await tick(); };
  const prepared = () => event('prepared', { sid: 'S-1-15-2-1-2-3-4-5-6-7' });
  const cleaned = () => event('cleaned', { runtimeAclRemoved: true, profileDeleted: true });
  const success = async () => {
    host.emit('message', { protocolVersion: 1, type: 'result', requestId: input.requestId,
      jobId: input.jobId, caseId: input.caseId, sequence: 1, result: { core: 'ready' } });
    await tick();
    await event('exited', { exitCode: 0, stderrBytes: 0, treeReaped: true });
    await cleaned();
    return result;
  };
  return { host, input, abort, result, event, advance, prepared, cleaned, success };
}

test('case preparation after 60 seconds but within its bound runs the worker exactly once', async (t) => {
  const s = preparingCase(t);
  await s.advance(61_464);
  assert.deepEqual(s.host.sent, [], 'a worker or termination was requested before preparation');
  await s.prepared();
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.run']);
  await s.event('started', { pid: 100 });
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.run', 'request']);
  assert.equal((await s.success()).result.core, 'ready');
  assert.equal(s.host.sent.filter((message) => message.type === 'host.run').length, 1);
  assert.equal(s.host.sent.filter((message) => message.type === 'request').length, 1);
});

test('case preparation beyond its bound refuses a late prepared event and waits for cleanup before TIMEOUT', async (t) => {
  let revoked = 0, settled = false;
  const s = preparingCase(t, { onExited: async () => { revoked++; } });
  void s.result.then(() => { settled = true; }, () => { settled = true; });
  await s.advance(120_000);
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.terminate']);
  await s.prepared();
  assert.equal(revoked, 1);
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.terminate', 'host.cleanup']);
  assert.equal(settled, false, 'timeout settled while native cleanup was still outstanding');
  await s.cleaned();
  await assert.rejects(s.result, { code: 'TIMEOUT' });
});

test('case worker receives its full timeout from started after a long preparation', async (t) => {
  const s = preparingCase(t, { timeoutMs: 60_000 });
  await s.advance(110_000);
  await s.prepared();
  await s.advance(5_000);
  assert.equal(s.host.sent.some((message) => message.type === 'request'), false);
  await s.event('started', { pid: 100 });
  await s.advance(59_990);
  assert.equal(s.host.sent.some((message) => message.type === 'cancel'), false);
  await s.advance(10);
  assert.equal(s.host.sent.find((message) => message.type === 'cancel')?.reason, 'TIMEOUT');
  await s.event('exited', { exitCode: 1, stderrBytes: 0, treeReaped: true });
  await s.cleaned();
  await assert.rejects(s.result, { code: 'TIMEOUT' });
});

test('case cancellation during preparation never starts a worker and cleans before CANCELLED', async (t) => {
  let revoked = 0;
  const s = preparingCase(t, { onExited: async () => { revoked++; } });
  await s.advance(61_464);
  s.abort.abort();
  await s.prepared();
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.cleanup']);
  assert.equal(revoked, 1);
  await s.cleaned();
  await assert.rejects(s.result, { code: 'CANCELLED' });
});

test('an expired case grant refused at prepared prevents every worker frame and still cleans', async (t) => {
  let revoked = 0;
  const s = preparingCase(t, {
    onPrepared: async () => { throw new PathError('PATH_EXPIRED'); },
    onExited: async () => { revoked++; },
  });
  await s.advance(61_464);
  await s.prepared();
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.cleanup']);
  assert.equal(revoked, 1);
  await s.cleaned();
  // The existing supervisor reduces an onPrepared refusal to a fixed transport
  // error; the timing change must not permit work after the grant refused ACLs.
  await assert.rejects(s.result, { code: 'PROTOCOL_ERROR' });
});

test('case preparation timeout with failed revoke retains ISOLATION_REQUIRED precedence', async (t) => {
  const s = preparingCase(t, { onExited: async () => { throw new PathError('PATH_IO'); } });
  await s.advance(120_000);
  await s.prepared();
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.terminate']);
  assert.equal(s.host.killed, true);
  await assert.rejects(s.result, { code: 'ISOLATION_REQUIRED' });
});

test('case preparation timeout with missing native cleanup cannot report ordinary TIMEOUT', async (t) => {
  const s = preparingCase(t);
  await s.advance(120_000);
  await s.prepared();
  assert.deepEqual(s.host.sent.map((message) => message.type), ['host.terminate', 'host.cleanup']);
  await s.advance(120_000);
  assert.equal(s.host.killed, true);
  await assert.rejects(s.result, { code: 'ISOLATION_REQUIRED' });
});

test('cancel has a bounded grace period, terminates the Job, then waits for cleanup',async()=>{
  const s=await running();s.abort.abort();assert.equal(s.host.sent.at(-1).type,'cancel');
  await new Promise(resolve=>{const timer=setTimeout(()=>assert.fail('No bounded termination'),2500);s.host.on('sent',m=>{if(m.type==='host.terminate'){clearTimeout(timer);resolve();}});});
  await s.finish(1);await assert.rejects(s.result,{code:'CANCELLED'});assert.equal(s.host.killed,false);
});
test('timeout sends a protocol cancellation and reaps an unresponsive worker',async()=>{
  const s=await running({timeoutMs:30});
  await new Promise(resolve=>{const timer=setTimeout(()=>assert.fail('No timeout termination'),2500);s.host.on('sent',m=>{if(m.type==='host.terminate'){clearTimeout(timer);resolve();}});});
  assert.equal(s.host.sent.find(m=>m.type==='cancel').reason,'TIMEOUT');await s.finish(1);await assert.rejects(s.result,{code:'TIMEOUT'});
});
test('cleanup failure overrides cancellation and keeps native recovery intent',async()=>{
  const s=await running({revoke:async()=>{throw Error('secret filesystem detail');}});s.abort.abort();await s.finish(1);
  await assert.rejects(s.result,{code:'ISOLATION_REQUIRED'});assert.equal(s.host.sent.some(m=>m.type==='host.cleanup'),false);assert.equal(s.host.killed,true);
});
test('host loss during cancellation is a cleanup failure, not successful cancellation',async()=>{
  const s=await running();s.abort.abort();s.host.terminate();await assert.rejects(s.result,{code:'ISOLATION_REQUIRED'});
});
test('a secret is offered after the worker exists and before its request frame',async()=>{
  const host=new ControlledHost(),input={...request(),method:'core.status',params:{},timeoutMs:5000},abort=new AbortController();
  const at=[];
  const result=superviseConversation(host,input,{onPrepared:async()=>{},onStarted:()=>{at.push(host.sent.at(-1)?.type??null,host.sent.some(m=>m.type==='request'));},onExited:async()=>{},workingDirectory:'C:\\private',signal:abort.signal});
  result.catch(()=>{});
  host.emit('message',{protocolVersion:1,type:'host',event:'prepared',jobId:input.jobId,sid:'S-1-15-2-1-2-3-4-5-6-7'});await tick();
  // Not at `prepared`: the host refuses a secret that arrives before the worker
  // process exists - `DeliverSecret` opens with
  // `if(!Prepared||!Started||Exited||Failed)Fail("HOST_STATE")` - because the
  // queue the secret is written into is created together with that process.
  assert.deepEqual(at,[],'the secret was offered before the worker existed');
  host.emit('message',{protocolVersion:1,type:'host',event:'started',jobId:input.jobId,pid:100});await tick();
  // At `started`: the run control frame is out and the request is not.  That
  // window is the only one the host accepts a secret in, and it is also the one
  // the worker needs, because its reader takes the secret before the request it
  // belongs to.
  assert.deepEqual(at,['host.run',false],'the secret was not offered between the run frame and the request');
  assert.equal(host.sent.at(-1).type,'request');
  host.emit('message',{protocolVersion:1,type:'result',requestId:input.requestId,jobId:input.jobId,caseId:input.caseId,sequence:1,result:{core:'ready'}});
  await new Promise(r=>setImmediate(r));
  host.emit('message',{protocolVersion:1,type:'host',event:'exited',jobId:input.jobId,exitCode:0,stderrBytes:0,treeReaped:true});
  await new Promise(r=>setImmediate(r));
  host.emit('message',{protocolVersion:1,type:'host',event:'cleaned',jobId:input.jobId,runtimeAclRemoved:true,profileDeleted:true});
  host.close();
  assert.equal((await result).result.core,'ready');
});
test('cancellation at worker-start sends the initial request before its cancel frame',async t=>{
  const host=new ControlledHost(),input={...request(),method:'core.status',params:{},timeoutMs:5000},abort=new AbortController();
  const result=superviseConversation(host,input,{onPrepared:async()=>{},onStarted:()=>abort.abort(),onExited:async()=>{},signal:abort.signal});
  result.catch(()=>{});t.after(()=>{if(host.listenerCount('message'))host.terminate();});
  const event=(event,extra={})=>host.emit('message',{protocolVersion:1,type:'host',event,jobId:input.jobId,...extra});
  event('prepared',{sid:'S-1-15-2-1-2-3-4-5-6-7'});await tick();event('started',{pid:100});await tick();
  assert.deepEqual(host.sent.map(message=>message.type),['host.run','request','cancel']);
  host.emit('message',{protocolVersion:1,type:'error',requestId:input.requestId,jobId:input.jobId,caseId:input.caseId,sequence:1,error:{code:'CANCELLED',message:'操作已取消。'}});await tick();
  event('exited',{exitCode:0,stderrBytes:0,treeReaped:true});await tick();event('cleaned',{runtimeAclRemoved:true,profileDeleted:true});await tick();
  await assert.rejects(result,{code:'CANCELLED'});
});
test('a burst exceeding the bounded pending-event queue terminates the Job',async()=>{
  const s=await running();for(let sequence=1;sequence<=130;sequence++)s.host.emit('message',{
    protocolVersion:1,type:'progress',requestId:s.input.requestId,jobId:s.input.jobId,caseId:s.input.caseId,sequence,stage:'checking',percent:0});
  assert.equal(s.host.sent.at(-1).type,'host.terminate');await tick();await s.finish(1);await assert.rejects(s.result,{code:'PROTOCOL_ERROR'});
});
test('raw stderr and malformed identities never become user-visible diagnostics',async()=>{
  const s=await running();s.host.emit('message',{protocolVersion:1,type:'result',requestId:s.input.requestId,jobId:s.input.jobId,caseId:s.input.caseId,sequence:1,result:{core:'ready'}});
  await s.finish(0,20);await assert.rejects(s.result,error=>error.code==='PROTOCOL_ERROR'&&!error.message.includes('secret'));
  const other=await running();other.event('exited',{jobId:randomUUID(),exitCode:0,stderrBytes:0,treeReaped:true});await tick();assert.equal(other.host.sent.at(-1).type,'host.terminate');other.host.terminate();await assert.rejects(other.result,{code:'ISOLATION_REQUIRED'});
});
test('host decoder rejects oversized, truncated, duplicate and secret-bearing frames',()=>{
  const valid={protocolVersion:1,type:'host',event:'recovered',jobs:0};
  const decoder=new HostFrameDecoder(),frame=hostFrame(valid);assert.deepEqual(decoder.push(frame.subarray(0,3)),[]);assert.deepEqual(decoder.push(frame.subarray(3)),[valid]);decoder.end();
  for(const frame of [Buffer.from([0,16,0,1]),hostFrame({...valid,secret:'sentinel'}),hostFrame({protocolVersion:1,type:'host',event:'failed',code:'private path'})]) {
    const bad=new HostFrameDecoder();assert.throws(()=>bad.push(frame),{message:'PROTOCOL_ERROR'});assert.throws(()=>bad.push(hostFrame(valid)));
  }
  const short=new HostFrameDecoder();short.push(Buffer.from([0,0]));assert.throws(()=>short.end());
});

test('supervisor waits for OS cleanup and maps arbitrary helper diagnostics to fixed errors', async () => {
  const { superviseConversation }=await import('../../desktop/electron/sidecar/supervisor.ts');
  const input={...request(),method:'core.status',params:{}};
  class FakeHost extends EventEmitter { sent=[]; send(value){this.sent.push(value);} close(){this.emit('close',0);} terminate(){this.emit('close',1);} }
  const host=new FakeHost();let revoked=false;
  const promise=superviseConversation(host,input,{onPrepared:async()=>{},onExited:async()=>{revoked=true;},workingDirectory:'C:\\private',signal:new AbortController().signal});
  host.emit('message',{protocolVersion:1,type:'host',event:'prepared',jobId:input.jobId,sid:'S-1-15-2-1-2-3-4-5-6-7'});
  await new Promise(r=>setImmediate(r));
  host.emit('message',{protocolVersion:1,type:'host',event:'started',jobId:input.jobId,pid:100});
  host.emit('message',{protocolVersion:1,type:'result',requestId:input.requestId,jobId:input.jobId,caseId:input.caseId,sequence:1,result:{core:'ready'}});
  host.emit('message',{protocolVersion:1,type:'host',event:'exited',jobId:input.jobId,exitCode:0,stderrBytes:0,treeReaped:true});
  await new Promise(r=>setImmediate(r));assert.equal(revoked,true);assert.equal(host.sent.at(-1).type,'host.cleanup');
  host.emit('message',{protocolVersion:1,type:'host',event:'cleaned',jobId:input.jobId,runtimeAclRemoved:true,profileDeleted:true});
  host.close();assert.equal((await promise).result.core,'ready');
});

const request = () => ({protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),
  method:'document.convert',params:{inputPath:'C:\\private\\input.txt',outputPath:'C:\\private\\document.md',inputIdentity:'01234567:0000000000000001',outputDirectoryIdentity:'01234567:0000000000000002',format:'txt',sourceSha256:'a'.repeat(64)},timeoutMs:5000});

test('conversion protocol permits only bounded authorized descriptors and digest results', () => {
  const input=request();const decoded=new FrameDecoder().push(encodeFrame(input));assert.deepEqual(decoded,[input]);
  for(const params of [{...input.params,llm_client:'secret'},{...input.params,format:'zip'},{...input.params,inputPath:'https://outside/doc'},
    {...input.params,inputIdentity:undefined},{...input.params,outputDirectoryIdentity:'private path'}])
    assert.throws(()=>encodeFrame({...input,params}),{message:'PROTOCOL_ERROR'});
  const result={protocolVersion:1,type:'result',requestId:input.requestId,jobId:input.jobId,caseId:input.caseId,sequence:1,
    result:{output:'document.md',sha256:'b'.repeat(64),bytes:42,sourceSha256:input.params.sourceSha256}};
  assert.deepEqual(new SidecarConversation(input).accept(result),result);
  assert.throws(()=>new SidecarConversation(input).accept({...result,result:{core:'ready'}}),{message:'PROTOCOL_ERROR'});
  assert.throws(()=>encodeFrame({...result,result:{...result.result,markdown:'private text'}}),{message:'PROTOCOL_ERROR'});
});

test('duplicate JSON keys are rejected instead of discarding hidden values', () => {
  const input={...request(),method:'core.status',params:{}};
  const text=JSON.stringify(input).replace('"params":{}','"params":{"secret":"sentinel"},"params":{}');
  const body=Buffer.from(text);const header=Buffer.alloc(4);header.writeUInt32BE(body.length);
  assert.throws(()=>new FrameDecoder().push(Buffer.concat([header,body])),{message:'PROTOCOL_ERROR'});
});
