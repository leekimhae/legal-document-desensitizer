import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { SidecarService } from '../../desktop/electron/sidecar/service.ts';
import { withStartupRecovery } from '../../desktop/electron/workspace/workspace-controller.ts';
import { bindSidecarLifetime } from '../../desktop/electron/sidecar/lifetime.ts';
import { EventEmitter } from 'node:events';

const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const request=()=>({workspaceId:randomUUID(),materialId:randomUUID()});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('concurrent calls awaiting recovery reserve exactly one Job and close waits for it',async()=>{
  const recovery=deferred(),job=deferred(),service=new SidecarService({internalRoot:'unused'});let starts=0,signal;
  service.recoverInternal=()=>recovery.promise;
  service.run=async(_input,options)=>{starts++;signal=options.signal;await job.promise;return {};};
  const startup=service.recover();
  const first=service.convert(request()),second=service.convert(request());second.catch(()=>{});
  recovery.resolve();await startup;await tick();assert.equal(starts,1);await assert.rejects(second,{code:'RESOURCE_LIMIT'});
  let closed=false;const closing=service.close().then(()=>{closed=true;});await tick();assert.equal(signal.aborted,true);assert.equal(closed,false);
  job.resolve();await first;await closing;assert.equal(closed,true);
});
test('closing during recovery prevents a waiting conversion from starting',async()=>{
  const recovery=deferred(),service=new SidecarService({internalRoot:'unused'});let starts=0;
  service.recoverInternal=()=>recovery.promise;service.run=async()=>{starts++;};
  const conversion=service.convert(request());conversion.catch(()=>{});const closing=service.close();recovery.resolve();
  await assert.rejects(conversion,{code:'TRANSPORT_ERROR'});await closing;assert.equal(starts,0);
});
test('shutdown retries retained failed lease cleanup and releases successful retries',async()=>{
  const service=new SidecarService({internalRoot:'unused'});let retried=0;
  service.dirtyGrants.add({close:async()=>{retried++;}});await service.close();assert.equal(retried,1);assert.equal(service.dirtyGrants.size,0);
});
test('native recovery failures block workspace requests until explicit retry succeeds',async()=>{
  let calls=0,processed=0;
  const controller=withStartupRecovery({}, {handle:async()=>{processed++;return 'handled';}},async()=>{if(++calls===1)throw Error('secret path');});
  const result=await controller.handle({requestId:randomUUID()});assert.equal(result.ok,false);assert.equal(processed,0);assert.equal(JSON.stringify(result).includes('secret'),false);
  assert.equal(await controller.handle({requestId:randomUUID()}),'handled');assert.equal(processed,1);assert.equal(calls,2);
});

test('every quit request waits for cleanup, including repeated last-window closure',async()=>{
  const app=new EventEmitter(),window=new EventEmitter(),cleanup=deferred();let prevented=0,quits=0;
  app.quit=()=>{quits++;};bindSidecarLifetime(app,window,{close:()=>cleanup.promise});
  app.emit('before-quit',{preventDefault:()=>{prevented++;}});window.emit('closed');
  app.emit('before-quit',{preventDefault:()=>{prevented++;}});await tick();assert.equal(prevented,2);assert.equal(quits,0);
  cleanup.resolve();await tick();assert.equal(quits,1);
  app.emit('before-quit',{preventDefault:()=>{prevented++;}});assert.equal(prevented,2);
});
