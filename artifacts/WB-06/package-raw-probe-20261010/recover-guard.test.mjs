import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertContained,framed} from './recover.mjs';
test('owned recovery accepts only descendants of the named runtime root',()=>{assertContained('C:/owned/runtime','C:/owned/runtime/packages/a.py');assert.throws(()=>assertContained('C:/owned/runtime','C:/owned/runtime-elsewhere/a.py'),/escapes/);assert.throws(()=>assertContained('C:/owned/runtime','C:/owned/runtime/../a.py'),/escapes/);assert.throws(()=>assertContained('C:/owned/runtime','D:/unrelated/a.py'),/escapes/);});
test('root itself cannot be renamed as a runtime file',()=>assert.throws(()=>assertContained('C:/owned/runtime','C:/owned/runtime'),/escapes/));
test('recovery framing matches the original big endian host contract',()=>{const value={protocolVersion:1,type:'host.recover'};const body=Buffer.from(JSON.stringify(value));const got=framed(value);assert.deepEqual([...got.subarray(0,4)],[0,0,0,body.length]);assert.deepEqual(got.subarray(4),body);});
test('temporary names fit the two actual longest runtime parents',async()=>{const {shortRecoveryPath}=await import('./recover.mjs');const {readFile}=await import('node:fs/promises');const data=JSON.parse(await readFile(new URL('./path-length-inventory.json',import.meta.url)));for(const item of data.longFiles){const p=shortRecoveryPath(item.path,'1234abcd');assert.ok(p.length<260);assert.equal((await import('node:path')).dirname(p),(await import('node:path')).dirname(item.path));}});
test('a parent beyond the legacy directory limit is refused',async()=>{const {shortRecoveryPath}=await import('./recover.mjs');assert.throws(()=>shortRecoveryPath('C:/owned/'+ 'a'.repeat(248)+'/file.py','1234abcd'),/too long/);});
test('temporary nonce cannot escape its parent',async()=>{const {shortRecoveryPath}=await import('./recover.mjs');assert.throws(()=>shortRecoveryPath('C:/owned/runtime/file.py','../escape'),/nonce/);});

function memoryPlan(options={}) {
  const receipt={files:[
    {original:'C:/owned/a.py',temporary:'C:/owned/w6-a.py',before:{ino:1,bytes:4,sha256:'a'},moved:false},
    {original:'C:/owned/b.py',temporary:'C:/owned/w6-b.py',before:{ino:2,bytes:5,sha256:'b'},moved:false},
  ],restored:false,success:false};
  const state=new Map(receipt.files.map(f=>[f.original,f.before]));const events=[];let plan,saved;
  const ops={
    persistPlan:async value=>{events.push('plan');if(options.planFailure)throw Error('plan write denied');plan=structuredClone(value);},
    persistProgress:async value=>{events.push(['progress',value.files.map(f=>f.moved)]);},
    absent:async path=>!state.has(path),
    identity:async path=>{assert.ok(state.has(path),'file must exist');return state.get(path);},
    rename:async(from,to)=>{events.push(['rename',from,to]);assert.ok(plan,'write-ahead plan must exist before rename');if(options.firstRestoreFailure&&from===receipt.files[0].temporary)throw Error('first restore denied');assert.ok(state.has(from));assert.ok(!state.has(to));state.set(to,state.get(from));state.delete(from);},
    recover:async()=>{events.push('recover');if(options.recoveryFailure)throw Error('native recovery failed');},
    verifyFinal:async()=>{events.push('verify');if(options.verificationFailure)throw Error('final verification denied');},
    persistReceipt:async value=>{events.push('receipt');saved=structuredClone(value);},
  };
  return {receipt,ops,state,events,get plan(){return plan;},get saved(){return saved;}};
}
test('exact rename plan is durable before mutation and every rename updates progress',async()=>{
  const {executeRecoveryPlan}=await import('./recover.mjs');const task=memoryPlan();await executeRecoveryPlan(task.receipt,task.ops);
  assert.deepEqual(task.plan.files,task.receipt.files);assert.equal(task.events[0],'plan');
  for(let i=0;i<task.events.length;i++)if(Array.isArray(task.events[i])&&task.events[i][0]==='rename')assert.equal(task.events[i+1][0],'progress');
  assert.equal(task.saved.success,true);assert.equal(task.saved.restored,true);assert.equal(task.events.at(-1),'receipt');
});
test('first restore failure still attempts the second and saves an honest receipt',async()=>{
  const {executeRecoveryPlan}=await import('./recover.mjs');const task=memoryPlan({firstRestoreFailure:true});await executeRecoveryPlan(task.receipt,task.ops);
  assert.ok(task.events.some(e=>Array.isArray(e)&&e[0]==='rename'&&e[1]===task.receipt.files[1].temporary));
  assert.ok(task.state.has(task.receipt.files[1].original));assert.ok(task.state.has(task.receipt.files[0].temporary));
  assert.equal(task.saved.success,false);assert.equal(task.saved.restored,false);assert.equal(task.saved.restoreFailures.length,1);
  assert.deepEqual(task.saved.unrestored.map(f=>f.original),[task.receipt.files[0].original]);assert.equal(task.events.at(-1),'receipt');
});
test('failed plan persistence prevents all mutations and still saves the failure',async()=>{
  const {executeRecoveryPlan}=await import('./recover.mjs');const task=memoryPlan({planFailure:true});await executeRecoveryPlan(task.receipt,task.ops);
  assert.equal(task.events.some(e=>Array.isArray(e)&&e[0]==='rename'),false);assert.ok(!task.events.includes('recover'));
  assert.equal(task.saved.success,false);assert.match(task.saved.failure,/plan write denied/);assert.equal(task.events.at(-1),'receipt');
});
test('final verification failure cannot prevent receipt persistence or claim success',async()=>{
  const {executeRecoveryPlan}=await import('./recover.mjs');const task=memoryPlan({verificationFailure:true});await executeRecoveryPlan(task.receipt,task.ops);
  assert.equal(task.saved.restored,true);assert.equal(task.saved.success,false);assert.match(task.saved.finalVerificationFailure,/final verification denied/);assert.equal(task.events.at(-1),'receipt');
});
test('recovery failure restores both owned names and retains the original failure',async()=>{
  const {executeRecoveryPlan}=await import('./recover.mjs');const task=memoryPlan({recoveryFailure:true});await executeRecoveryPlan(task.receipt,task.ops);
  assert.ok(task.receipt.files.every(f=>task.state.has(f.original)));assert.equal(task.saved.restored,true);assert.equal(task.saved.success,false);assert.match(task.saved.failure,/native recovery failed/);
});
