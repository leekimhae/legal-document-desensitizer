import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {SidecarError,superviseConversation} from '../../desktop/electron/sidecar/supervisor.ts';
import {markitdownPrepareBudget} from '../../desktop/electron/sidecar/markitdown-prepare.ts';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
class Host extends EventEmitter {
 sent=[];kills=0;closes=0;closed=false;closeCode=0;autoClose=true;
 send(message){this.sent.push(message);}
 close(){this.closes++;if(this.autoClose&&!this.closed){this.closed=true;this.emit('close',this.closeCode);}}
 terminate(){this.kills++;if(!this.closed){this.closed=true;this.emit('close',1);}}
}
function scenario(t,{cleanupTimeoutMs,prepareTimeoutMs,onLifecycle,onPrepared=async()=>{},onExited=async()=>{},onStarted=()=>{}}={}){
 let now=0,preparedCalls=0,revokeCalls=0,startedCalls=0,outcome;
 t.mock.method(performance,'now',()=>now);t.mock.timers.enable({apis:['setInterval']});
 const host=new Host(),abort=new AbortController(),input={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),method:'core.status',params:{},timeoutMs:5000};
 const result=superviseConversation(host,input,{signal:abort.signal,cleanupTimeoutMs,prepareTimeoutMs,onLifecycle,onStarted:pid=>{startedCalls++;onStarted(pid);},onPrepared:async sid=>{preparedCalls++;await onPrepared(sid);},onExited:async terminal=>{revokeCalls++;await onExited(terminal);}});
 result.then(value=>{outcome={value};},error=>{outcome={error};});
 t.after(()=>{if(host.listenerCount('message'))host.terminate();});
 const advance=async(ms,timers=true)=>{now+=ms;if(timers)t.mock.timers.tick(ms);await tick();};
 const event=async(event,extra={})=>{host.emit('message',{protocolVersion:1,type:'host',event,jobId:input.jobId,...extra});await tick();};
 const prepared=()=>event('prepared',{sid:'S-1-15-2-1-2-3-4-5-6-7'}),cleaned=()=>event('cleaned',{runtimeAclRemoved:true,profileDeleted:true});
 const noWork=()=>{assert.equal(host.sent.some(x=>x.type==='host.run'||x.type==='request'),false);};
 return {host,abort,input,result,advance,event,prepared,cleaned,noWork,get outcome(){return outcome;},get startedCalls(){return startedCalls;},get preparedCalls(){return preparedCalls;},get revokeCalls(){return revokeCalls;}};
}
test('ordinary prepare can pass 60s but is capped at three minutes and the request budget',async t=>{
 assert.equal(markitdownPrepareBudget(840000),180000);assert.equal(markitdownPrepareBudget(75000),75000);
 const events=[],s=scenario(t,{prepareTimeoutMs:markitdownPrepareBudget(75000),cleanupTimeoutMs:120000,onLifecycle:(...args)=>events.push(args)});
 await s.advance(70000);await s.prepared();assert.equal(s.host.sent[0].type,'host.run');
 await s.advance(5000);assert.equal(events.find(e=>e[1]==='expired')[0],'started');
 assert.equal(s.host.sent.filter(m=>m.type==='host.terminate').length,1);
 await s.advance(15000);await assert.rejects(s.result,{code:'ISOLATION_REQUIRED'});
});
for(const late of ['prepare','grant-applied','exited'])test('ordinary supervisor attributes first expiration to '+late,async t=>{
 const events=[],grant=deferred(),s=scenario(t,{cleanupTimeoutMs:120000,
  onPrepared:late==='grant-applied'?()=>grant.promise:undefined,onLifecycle:(...args)=>events.push(args)});
 if(late==='prepare'){await s.advance(60000);await s.prepared();}
 if(late==='grant-applied'){await s.prepared();await s.advance(60000);grant.resolve();await tick();}
 if(late==='exited'){
  await s.prepared();await s.event('started',{pid:100});
  s.host.emit('message',{protocolVersion:1,type:'result',requestId:s.input.requestId,jobId:s.input.jobId,caseId:s.input.caseId,sequence:1,result:{core:'ready'}});
  await tick();await s.advance(5000);await s.event('exited',{exitCode:0,stderrBytes:0,treeReaped:true});
 }
 await s.cleaned();await assert.rejects(s.result,{code:'TIMEOUT'});
 assert.deepEqual(events.find(e=>e[1]==='expired'),[late,'expired','TIMEOUT']);
 assert.equal(events.some(e=>e[0]==='worker-terminal'),late==='exited');
});
test('a routing deadline during revoke records one cleanup expiry and preserves TIMEOUT after clean exit', async t => {
 const events = [], revoke = deferred();
 const s = scenario(t, {onExited: () => revoke.promise, onLifecycle: (...args) => events.push(args)});
 await s.prepared();
 await s.event('started', {pid:100});
 s.host.emit('message', {protocolVersion:1, type:'result', requestId:s.input.requestId, jobId:s.input.jobId,
  caseId:s.input.caseId, sequence:1, result:{core:'ready'}});
 await tick();
 await s.event('exited', {exitCode:0, stderrBytes:0, treeReaped:true});
 assert.equal(s.revokeCalls, 1);
 s.abort.abort(new SidecarError('TIMEOUT'));
 revoke.resolve();
 await tick();
 await s.cleaned();
 await assert.rejects(s.result, {code:'TIMEOUT'});
 assert.deepEqual(events.filter(e => e[1] === 'expired'), [['cleaned', 'expired', 'TIMEOUT']]);
});
test('114644ms prepare exceeds unchanged 60s but drains within ordinary existing 120s, without new case grants or work',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);assert.deepEqual(s.host.sent.map(x=>x.type),['host.terminate']);await s.advance(15000);assert.equal(s.host.kills,0,'the preparation drain must not use the running 15s kill');
 await s.advance(39644);await s.prepared();assert.equal(s.preparedCalls,0);assert.equal(s.revokeCalls,1);assert.deepEqual(s.host.sent.map(x=>x.type),['host.terminate','host.cleanup']);assert.equal(s.outcome,undefined);s.noWork();await s.cleaned();await assert.rejects(s.result,{code:'TIMEOUT'});
});
test('late prepared at the 60s boundary checks the absolute deadline even before polling',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000,false);await s.prepared();assert.equal(s.preparedCalls,0);assert.deepEqual(s.host.sent.map(x=>x.type),['host.terminate','host.cleanup']);s.noWork();await s.cleaned();await assert.rejects(s.result,{code:'TIMEOUT'});
});
test('onPrepared entered before 60s cannot run after its awaited ACL hook crosses the deadline',async t=>{
 const grant=deferred(),s=scenario(t,{cleanupTimeoutMs:120000,onPrepared:()=>grant.promise});await s.advance(59990);await s.prepared();assert.equal(s.preparedCalls,1);await s.advance(20,false);grant.resolve();await tick();s.noWork();assert.deepEqual(s.host.sent.map(x=>x.type),['host.terminate','host.cleanup']);await s.cleaned();await assert.rejects(s.result,{code:'TIMEOUT'});
});
test('pending onPrepared is included in the same deadline; its late completion sends nothing',async t=>{
 const grant=deferred(),s=scenario(t,{cleanupTimeoutMs:120000,onPrepared:()=>grant.promise});await s.advance(59990);await s.prepared();await s.advance(120010);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');const sent=s.host.sent.length;grant.resolve();await tick();assert.equal(s.host.sent.length,sent);s.noWork();
});
test('one large clock jump past original 60+120 cannot grant a fresh cleanup window',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(200000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');assert.equal(s.host.sent.filter(x=>x.type==='host.terminate').length,1);assert.equal(s.host.kills,1);s.noWork();
});
test('no prepared remains bounded by 60+120; terminate command is never repeated',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(119999);assert.equal(s.host.kills,0);await s.advance(1);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');assert.equal(s.host.sent.filter(x=>x.type==='host.terminate').length,1);s.noWork();
});
test('default cleanup budget stays 30000 rather than a hardcoded ordinary 120000',async t=>{
 const s=scenario(t);await s.advance(60000);await s.advance(29999);assert.equal(s.host.kills,0);await s.advance(1);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');
});
test('prepared and native cleanup do not reset the shared deadline',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(119000);await s.prepared();assert.equal(s.host.kills,0);await s.advance(1000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');s.noWork();
});
test('cleaned just before the shared deadline fails only TIMEOUT, never succeeds',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(119990);await s.prepared();await s.cleaned();await assert.rejects(s.result,{code:'TIMEOUT'});assert.equal(s.host.kills,0);s.noWork();
});
test('cleaned exactly at the shared deadline cannot race the polling timer into success/TIMEOUT',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(119990);await s.prepared();await s.advance(10,false);await s.cleaned();assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');s.noWork();
});
test('pending revoke consumes the same deadline and cannot send cleanup after it expires',async t=>{
 const revoke=deferred(),s=scenario(t,{cleanupTimeoutMs:120000,onExited:()=>revoke.promise});await s.advance(60000);await s.advance(40000);await s.prepared();assert.equal(s.revokeCalls,1);await s.advance(80000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');const sent=s.host.sent.length;revoke.resolve();await tick();assert.equal(s.host.sent.length,sent);assert.equal(s.host.sent.some(x=>x.type==='host.cleanup'),false);s.noWork();
});
test('an early close waiting on revoke still settles isolation at the shared deadline, with no late continuation',async t=>{
 const revoke=deferred(),s=scenario(t,{cleanupTimeoutMs:120000,onExited:()=>revoke.promise});await s.advance(60000);await s.prepared();s.host.close();await tick();assert.equal(s.outcome,undefined);await s.advance(120000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');const sent=s.host.sent.length;revoke.resolve();await tick();assert.equal(s.host.sent.length,sent);s.noWork();
});
test('late prepared with revoke failure remains ISOLATION_REQUIRED and never requests native cleanup/work',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000,onExited:async()=>{throw Error('revoke refused');}});await s.advance(60000);await s.prepared();await assert.rejects(s.result,{code:'ISOLATION_REQUIRED'});assert.equal(s.preparedCalls,0);assert.equal(s.host.sent.some(x=>x.type==='host.cleanup'),false);s.noWork();
});
test('nonzero native close after late cleanup is still ISOLATION_REQUIRED',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});s.host.closeCode=9;await s.advance(60000);await s.prepared();await s.cleaned();await assert.rejects(s.result,{code:'ISOLATION_REQUIRED'});s.noWork();
});
for(const [name,event] of [['wrong job',{event:'prepared',jobId:'00000000-0000-4000-8000-000000000099',sid:'S-1-15-2-1-2-3-4-5-6-7'}],['forged cleaned',{event:'cleaned',runtimeAclRemoved:false,profileDeleted:true}],['worker started',{event:'started',pid:55}]])test(name+' cannot complete timed-out preparation or cause work',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);const {event:kind,...rest}=event;await s.event(kind,rest);await s.advance(120000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');s.noWork();
});
test('duplicate prepared does not reapply case grants or restart the preparation drain',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(119000);await s.prepared();await s.prepared();assert.equal(s.preparedCalls,0);assert.equal(s.revokeCalls,1);await s.advance(1000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');s.noWork();
});
test('started queued after the preparation deadline cannot deliver secret callback or first request',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(59990);await s.prepared();assert.equal(s.preparedCalls,1);assert.deepEqual(s.host.sent.map(x=>x.type),['host.run']);await s.advance(10,false);await s.event('started',{pid:44});assert.equal(s.startedCalls,0);assert.equal(s.host.sent.some(x=>x.type==='request'),false);await s.advance(15000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');
});
test('prepared/start/result within the bound still follows the normal successful path',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(59990);await s.prepared();await s.event('started',{pid:100});assert.deepEqual(s.host.sent.map(x=>x.type),['host.run','request']);s.host.emit('message',{protocolVersion:1,type:'result',requestId:s.input.requestId,jobId:s.input.jobId,caseId:s.input.caseId,sequence:1,result:{core:'ready'}});await tick();await s.event('exited',{exitCode:0,stderrBytes:0,treeReaped:true});await s.cleaned();assert.equal((await s.result).result.core,'ready');
});
test('preparation fatal before its deadline retains the existing 15-second termination rule',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(1000);s.host.emit('fault',Error('framing'));await tick();await s.advance(14999);assert.equal(s.host.kills,0);await s.advance(1);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');
});
test('started received after an earlier abort never calls secret hook or sends the first request',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(1000);await s.prepared();s.abort.abort();await s.event('started',{pid:44});assert.equal(s.startedCalls,0);assert.equal(s.host.sent.some(x=>x.type==='request'),false);await s.advance(15000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');
});
test('actual close at the shared deadline is isolation failure even when cleaned arrived earlier and poll has not run',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});s.host.autoClose=false;await s.advance(60000);await s.advance(119990);await s.prepared();await s.cleaned();assert.equal(s.outcome,undefined);await s.advance(10,false);s.host.emit('close',0);await tick();assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');s.noWork();
});
for(const [label,event] of [['wrong-job',{event:'prepared',jobId:'00000000-0000-4000-8000-000000000099',sid:'S-1-15-2-1-2-3-4-5-6-7'}],['invalid-schema',{event:'prepared',sid:'invalid'}]])test('protocol '+label+' at 70s before polling cannot acquire a fresh preparation drain',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(70000,false);const {event:kind,...rest}=event;await s.event(kind,rest);assert.deepEqual(s.host.sent.map(x=>x.type),['host.terminate']);await s.advance(14999);assert.equal(s.host.kills,0);await s.advance(1);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');assert.equal(s.preparedCalls,0);s.noWork();
});
test('a bad frame in an existing preparation drain cannot extend the original fixed deadline or cause work',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(119000);s.host.emit('message',{invalid:'frame'});await tick();await s.advance(1000);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');assert.equal(s.host.sent.filter(x=>x.type==='host.terminate').length,1);s.noWork();
});
test('protocol fatal inside an existing preparation drain retains a 15s maximum without renewing the original budget',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});await s.advance(60000);await s.advance(10000);s.host.emit('message',{invalid:'frame'});await tick();await s.advance(14999);assert.equal(s.host.kills,0);await s.advance(1);assert.equal(s.outcome?.error?.code,'ISOLATION_REQUIRED');assert.equal(s.host.sent.filter(x=>x.type==='host.terminate').length,1);s.noWork();
});
for(const prior of ['TIMEOUT','CANCELLED'])test('protocol fatal cannot be hidden by earlier '+prior+' when native cleanup closes safely',async t=>{
 const s=scenario(t,{cleanupTimeoutMs:120000});if(prior==='CANCELLED')s.abort.abort();await s.advance(60000);await s.prepared();await s.advance(1000);s.host.emit('message',{invalid:'frame'});await tick();await s.cleaned();await assert.rejects(s.result,{code:'PROTOCOL_ERROR'});s.noWork();
});
test('onPrepared ACL rejection after crossing its deadline retains local cleanup and the original shared budget',async t=>{
 const grant=deferred(),s=scenario(t,{cleanupTimeoutMs:120000,onPrepared:()=>grant.promise});await s.advance(59990);await s.prepared();await s.advance(10010,false);grant.reject(Error('case ACL refused'));await tick();assert.deepEqual(s.host.sent.map(x=>x.type),['host.terminate','host.cleanup']);assert.equal(s.revokeCalls,1);await s.advance(15000);assert.equal(s.host.kills,0);await s.advance(94999);assert.equal(s.host.kills,0);await s.cleaned();await assert.rejects(s.result,{code:'TIMEOUT'});s.noWork();
});
