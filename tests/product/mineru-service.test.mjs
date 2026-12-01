import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { mkdtemp, writeFile, unlink, rm } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';

const loaded=await import('../../desktop/electron/sidecar/mineru-service.ts').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const ready={engine:'mineru',state:'ready',device:'cpu',modelRevision:'56e749da3e646b7ab3bd0b337bda9393fbbac8aff7faa2974ca756c183e3faf7',productionReady:false};
const tick=()=>new Promise(r=>setImmediate(r));
class Host extends EventEmitter {
  sent=[];input;job;reaped=false;
  event(event,extra={}){this.emit('message',{protocolVersion:1,type:'host',event,jobId:this.job,...extra});}
  send(m){this.sent.push(m);queueMicrotask(()=>{
    if(m.type==='host.prepare'){this.job=m.jobId;this.event('prepared',{sid:'S-1-15-2-1-2-3-4-5-6-7'});}
    if(m.type==='host.run')this.event('started',{pid:123});
    if(m.type==='request')this.input=m;
    if(m.type==='cancel'){this.error(m.reason);this.exit(2);}
    if(m.type==='host.cleanup'){assert.equal(this.reaped,true);this.event('cleaned',{runtimeAclRemoved:true,profileDeleted:true});}
  });}
  terminal(type,payload){const r=this.input;this.emit('message',{protocolVersion:1,requestId:r.requestId,jobId:r.jobId,caseId:r.caseId,sequence:1,type,...payload});}
  error(code){this.terminal('error',{error:{code,message:code==='CANCELLED'?'操作已取消。':'模型加载失败。'}});}
  exit(code=0){this.reaped=true;this.event('exited',{exitCode:code,stderrBytes:0,treeReaped:true});}
  close(){this.emit('close',0);}
  terminate(){this.emit('close',1);}
}
function setup(){assert.equal(typeof loaded.MineruService,'function');const hosts=[];
  const service=new loaded.MineruService('C:\\install','C:\\internal\\.mineru-runtime',()=>{const h=new Host();hosts.push(h);return h;});
  service.recover=async()=>{};return {service,hosts};}
async function running(s){for(let i=0;i<8&&!s.hosts[0]?.input;i++)await tick();assert.ok(s.hosts[0]?.input);return s.hosts[0];}

test('MinerU Main only accepts bounded initialization and rejects caller paths before spawning',async()=>{
  const s=setup();
  for(const input of [{path:'secret'},{model:'other'},{timeoutMs:840001},{timeoutMs:0},{engine:'markitdown'},null])
    await assert.rejects(s.service.initialize(input),{code:'INVALID_REQUEST'});
  const abort=new AbortController();abort.abort();await assert.rejects(s.service.initialize({}, {signal:abort.signal}),{code:'CANCELLED'});
  assert.equal(s.hosts.length,0);
});
test('MinerU Main serializes model jobs and returns ready only after native cleanup',async()=>{
  const s=setup(),result=s.service.initialize({});const h=await running(s);
  await assert.rejects(s.service.initialize({}),{code:'RESOURCE_LIMIT'});
  assert.equal(h.input.method,'mineru.initialize');assert.deepEqual(h.input.params,{});
  assert.equal('workingDirectory' in h.sent.find(m=>m.type==='host.run'),false);
  h.terminal('result',{result:ready});h.exit();assert.deepEqual(await result,ready);
  assert.equal(h.sent.at(-1).type,'host.cleanup');await s.service.close();
  await assert.rejects(s.service.initialize({}),{code:'TRANSPORT_ERROR'});
});
test('MinerU close cancels the active job and waits for its cleanup',async()=>{
  const s=setup(),result=s.service.initialize({});result.catch(()=>{});const h=await running(s);
  await s.service.close();await assert.rejects(result,{code:'CANCELLED'});assert.equal(h.sent.at(-1).type,'host.cleanup');
});
test('initialize reports an early worker exit without exposing worker output', async () => {
  const s = setup(), events = [];
  const work = s.service.initialize({}, { onDiagnostic: (source, payload) => events.push({ source, ...payload }) });
  const host = await running(s);
  host.exit(134);
  await assert.rejects(work, { code: 'TRANSPORT_ERROR' });
  const exit = events.find(event => event.source === 'main' && event.phase === 'exited');
  assert.equal(exit?.exitCode, 134);
  assert.equal(exit?.terminalState, 'none');
  assert.equal(exit?.stderrBytes, 0);
});
test('a clean model error remains normalized and does not disable subsequent jobs',async()=>{
  const s=setup(),result=s.service.initialize({});result.catch(()=>{});const h=await running(s);
  h.error('MODEL_LOAD_FAILED');h.exit(2);await assert.rejects(result,{code:'MODEL_LOAD_FAILED'});
  const next=s.service.initialize({});next.catch(()=>{});await tick();await tick();await tick();await tick();
  const other=s.hosts[1];assert.ok(other.input);other.terminal('result',{result:ready});other.exit();await next;
});
test('all concurrent callers observe the same fixed recovery failure',async()=>{
  const service=new loaded.MineruService('C:\\install','C:\\internal\\.mineru-runtime');
  service.recoverInternal=async()=>{await tick();throw Object.assign(Error('SECRET recovery path'),{code:'EPERM'});};
  const results=await Promise.allSettled([service.initialize({}),service.initialize({}),service.recover()]);
  for(const result of results){assert.equal(result.status,'rejected');assert.equal(result.reason.code,'TRANSPORT_ERROR');assert.equal(result.reason.message,'通信连接不可用。');}
});
test('native integrity failures become specific errors only after successful recovery',async()=>{
  for(const recovered of [true,false]){
    const s=setup();let recoveryCalls=0;
    s.service.recoverInternal=async()=>{recoveryCalls++;if(!recovered)throw Error('SECRET cleanup failure');};
    const work=s.service.initialize({});work.catch(()=>{});const host=await running(s);
    host.emit('message',{protocolVersion:1,type:'host',event:'failed',code:'HOST_INTEGRITY'});
    await tick();host.terminate();
    await assert.rejects(work,{code:recovered?'RUNTIME_INTEGRITY':'TRANSPORT_ERROR'});
    assert.equal(recoveryCalls,1);
  }
});
test('Main refuses unprocessed recovery records even after a recovered event',async()=>{
  const root=resolve('.'),temporary=await mkdtemp(join(root,'.t04.2-service-'));
  assert.match(relative(root,temporary),/^\.t04\.2-service-[A-Za-z0-9]+$/);
  class RecoveryHost extends EventEmitter {send(){queueMicrotask(()=>this.emit('message',{protocolVersion:1,type:'host',event:'recovered',jobs:0}));}close(){this.emit('close',0);}terminate(){this.emit('close',1);}}
  const service=new loaded.MineruService(root,temporary,()=>new RecoveryHost());
  try{await writeFile(join(temporary,'unprocessed.sidecar.json'),'synthetic');await assert.rejects(service.recover(),{code:'TRANSPORT_ERROR'});
    await unlink(join(temporary,'unprocessed.sidecar.json'));await service.recover();
  }finally{await service.close();await rm(temporary,{recursive:true,force:true});}
});
