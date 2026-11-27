import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { sidecarRequestSchema, sidecarMessageSchema } from '../../desktop/shared/sidecar-contract.ts';
import { SidecarConversation, encodeFrame, FrameDecoder } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { superviseConversation } from '../../desktop/electron/sidecar/supervisor.ts';

const request=()=>({protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),method:'mineru.initialize',params:{},timeoutMs:5000});
const ready={engine:'mineru',state:'ready',device:'cpu',modelRevision:'56e749da3e646b7ab3bd0b337bda9393fbbac8aff7faa2974ca756c183e3faf7',productionReady:false};
const message=(r,sequence,type,payload)=>({protocolVersion:1,requestId:r.requestId,jobId:r.jobId,caseId:r.caseId,sequence,type,...payload});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('MinerU initialization accepts no paths, models, URLs or case input',()=>{
  const r=request();assert.deepEqual(sidecarRequestSchema.parse(r),r);
  for(const params of [{inputPath:'C:\\case.pdf'},{model:'other'},{url:'https://outside'},{device:'cuda'},{productionReady:true}])
    assert.equal(sidecarRequestSchema.safeParse({...r,params}).success,false);
  const terminal=message(r,1,'result',{result:ready});
  assert.deepEqual(new FrameDecoder().push(encodeFrame(terminal)),[terminal]);
  assert.deepEqual(new SidecarConversation(r).accept(terminal),terminal);
  assert.deepEqual(new SidecarConversation(r).accept({...terminal,result:{...ready,productionReady:true}}),{...terminal,result:{...ready,productionReady:true}});
  for(const result of [{core:'ready'},{...ready,productionReady:'yes'},{...ready,modelRevision:'a'.repeat(40)},{...ready,path:'secret'}])
    assert.throws(()=>new SidecarConversation(r).accept({...terminal,result}));
  assert.throws(()=>new SidecarConversation({...r,method:'core.status'}).accept(terminal));
});

test('MinerU progress is method-bound, stage-monotonic and terminal-safe',()=>{
  const r=request(),c=new SidecarConversation(r);
  for(const [index,stage] of ['starting','checking','loading-model','ready'].entries())
    c.accept(message(r,index+1,'progress',{stage,percent:[0,10,30,100][index]}));
  c.accept(message(r,5,'result',{result:ready}));
  assert.throws(()=>c.accept(message(r,6,'progress',{stage:'ready',percent:100})));
  const backwards=new SidecarConversation(r);
  backwards.accept(message(r,1,'progress',{stage:'loading-model',percent:30}));
  assert.throws(()=>backwards.accept(message(r,2,'progress',{stage:'checking',percent:40})));
  assert.throws(()=>new SidecarConversation({...r,method:'core.status'}).accept(message(r,1,'progress',{stage:'loading-model',percent:30})));
  assert.throws(()=>new SidecarConversation(r).accept(message(r,1,'progress',{stage:'converting',percent:30})));
});

test('MinerU errors have fixed messages and never permit raw diagnostics',()=>{
  const r=request();
  for(const [code,text] of Object.entries({RUNTIME_INTEGRITY:'运行环境完整性校验失败。',MODEL_LOAD_FAILED:'模型加载失败。',ISOLATION_REQUIRED:'缺少必要的进程隔离。',MEMORY_LIMIT:'运行内存不足。'})) {
    const value=message(r,1,'error',{error:{code,message:text}});
    assert.equal(sidecarMessageSchema.safeParse(value).success,true);
    assert.equal(sidecarMessageSchema.safeParse({...value,error:{code,message:'SECRET C:\\private'}}).success,false);
  }
});

test('MinerU supervisor sends profile-owned cwd and waits for cleanup before ready',async()=>{
  class Host extends EventEmitter {sent=[];send(m){this.sent.push(m);}close(){this.emit('close',0);}terminate(){this.emit('close',1);}}
  const host=new Host(),r=request();let exited=false,settled=false;
  const result=superviseConversation(host,r,{signal:new AbortController().signal,onPrepared:async()=>{},onExited:async()=>{exited=true;},prepareTimeoutMs:600000,cleanupTimeoutMs:180000});
  result.finally(()=>{settled=true;}).catch(()=>{});
  const event=(event,extra={})=>host.emit('message',{protocolVersion:1,type:'host',event,jobId:r.jobId,...extra});
  event('prepared',{sid:'S-1-15-2-1-2-3-4-5-6-7'});await tick();
  assert.deepEqual(host.sent[0],{protocolVersion:1,type:'host.run',jobId:r.jobId});
  event('started',{pid:42});await tick();host.emit('message',message(r,1,'result',{result:ready}));await tick();assert.equal(settled,false);
  event('exited',{exitCode:0,stderrBytes:0,treeReaped:true});await tick();assert.equal(exited,true);assert.equal(settled,false);
  event('cleaned',{runtimeAclRemoved:true,profileDeleted:true});assert.deepEqual((await result).result,ready);
});
