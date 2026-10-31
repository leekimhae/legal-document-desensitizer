import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
let api={};try{api=await import('./recover-prior-failure.mjs');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
const call=(name,...args)=>{assert.equal(typeof api[name],'function',`${name} guard is not implemented`);return api[name](...args);};
const manifest=JSON.parse(fs.readFileSync(new URL('../formal-g03-20261031/capsule/manifest.json',import.meta.url)));
const tag='SEALED_BYTE_RECOVERY_NON_ORIGINAL_IDENTITIES';

test('fixed recovery requires explicit mode and keeps imports inert',()=>{
  assert.equal(call('parseArgs',['--check']),'check');assert.equal(call('parseArgs',['--restore']),'restore');
  for(const args of [[],['--restore','--retry'],['--restore','E:/other'],['--force'],['--check','--restore']])assert.throws(()=>call('parseArgs',args));
  const resolve=p=>{if(p==='missing')throw Error('ENOENT');return p;};
  assert.equal(call('isDirectExecution',undefined,'E:/tool.mjs',resolve),false);
  assert.equal(call('isDirectExecution','missing','E:/tool.mjs',resolve),false);
  assert.equal(call('isDirectExecution','E:/other.mjs','E:/tool.mjs',resolve),false);
});

test('the fixed sealed manifest selects only generation8 plus residue28 and preserves the other24',()=>{
  const plan=call('selectFixedPlan',manifest);
  assert.equal(plan.restore.length,36);assert.equal(plan.preserve.length,24);assert.equal(plan.bytes,353700);
  assert.equal(plan.restore.filter(r=>r.member.startsWith('generation/')).length,8);
  assert.equal(plan.restore.filter(r=>r.member.startsWith('residual/')).length,28);
  for(const change of [m=>m.rows.pop(),m=>m.rows[0].source='E:/outside/file',m=>m.rows[0].member='generation/../../out/host.exe',m=>m.rows[1]={...m.rows[0]},m=>m.rows[0].bytes++]){
    const copy=structuredClone(manifest);change(copy);assert.throws(()=>call('selectFixedPlan',copy));
  }
});

test('freshness, paths and file identity guards reject overwrite, aliases, sharing and drift',()=>{
  const clean={sceneEntries:[],existingTargets:[],outputExists:false};assert.equal(call('assertFresh',clean),true);
  for(const change of [{sceneEntries:['.git']},{sceneEntries:['.runtime']},{sceneEntries:['out']},{existingTargets:['one-existing-file']},{outputExists:true}])assert.throws(()=>call('assertFresh',{...clean,...change}));
  for(const p of ['../a','C:/a','a:stream','a\\b','a//b','NUL.txt','a/space ','a/trailing.','a/\u007f'])assert.throws(()=>call('safeRelative',p));
  assert.equal(call('safeRelative','generation/.gitattributes'),'generation/.gitattributes');
  const good={file:true,link:false,nlink:1};assert.equal(call('assertPlainMeta',good),true);
  for(const bad of [{...good,link:true},{...good,nlink:2},{...good,file:false}])assert.throws(()=>call('assertPlainMeta',bad));
  const a={dev:'1',ino:'2',bytes:10,mtimeNs:'3',ctimeNs:'4',nlink:1};call('assertStable',a,{...a});
  for(const key of Object.keys(a))assert.throws(()=>call('assertStable',a,{...a,[key]:key==='bytes'||key==='nlink'?99:'99'}));
  assert.throws(()=>call('assertIndependent',a,{...a}));assert.equal(call('assertIndependent',a,{...a,ino:'9'}),true);
});

test('all sealed-source and preserved-original preflight completes before any claim or destination write',async()=>{
  for(const phase of ['inspect','recheck']){
    const seen=[],io={async inspect(){seen.push('inspect');if(phase==='inspect')throw Error('RAW_PIN');return {};},async recheck(){seen.push('recheck');throw Error('FRESH_OR_SOURCE_DRIFT');},createOutput(){seen.push('create');},claim(){seen.push('claim');}};
    await assert.rejects(()=>call('performRecovery',io));assert.deepEqual(seen,phase==='inspect'?['inspect']:['inspect','recheck']);
  }
});

test('success is explicitly non-original identities; partial failure is retained once without retry',async()=>{
  const seen=[],io={async inspect(){seen.push('inspect');return {};},async recheck(){seen.push('recheck');},createOutput(){seen.push('create');},claim(){seen.push('claim');},async restore(){seen.push('restore');return [];},async verify(){seen.push('verify');return {status:tag};},save(name){seen.push(name);}};
  assert.deepEqual(await call('performRecovery',io),{status:tag});assert.deepEqual(seen,['inspect','recheck','create','claim','restore','verify','receipt.json']);
  const failed=[],bad={...io,async inspect(){return {};},async recheck(){},createOutput(){},claim(){failed.push('claim');},async restore(){failed.push('restore');throw Error('READBACK_MISMATCH');},failureContext(){return {lastAttemptedMember:'generation/events.jsonl',verifiedFiles:1};},save(name,value){failed.push(name);assert.equal(name,'failure.json');assert.equal(value.automaticRetry,false);assert.equal(value.originalIdentitiesPreserved,false);assert.equal(value.verifiedFiles,1);}};
  await assert.rejects(()=>call('performRecovery',bad),/READBACK_MISMATCH/);assert.deepEqual(failed,['claim','restore','failure.json']);
});
