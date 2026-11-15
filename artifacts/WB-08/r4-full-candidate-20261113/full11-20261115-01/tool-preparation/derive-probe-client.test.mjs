import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {deriveProbeClient} from './derive-probe-client.mjs';

const original=readFileSync(resolve('.task-work/r4-full10-handoff/external-tools/工具/授权负例/probe-client.js'),'utf8');
const normalized=original.replace(/\r\n/g,'\n');
const V1='11111111-1111-4111-8111-111111111111',V2='22222222-2222-4222-8222-222222222222';
const W1='33333333-3333-4333-8333-333333333333',W2='44444444-4444-4444-8444-444444444444';
const M1='55555555-5555-4555-8555-555555555555';
const hex=value=>createHash('sha256').update(Buffer.from(value)).digest('hex');

function factory(){
 const output=deriveProbeClient(original),start=output.indexOf('function createAccessProbe(d) {'),end=output.indexOf('\n})({',start);
 assert.ok(start>0&&end>start);
 return vm.runInNewContext('('+output.slice(start,end+2)+')',{TextEncoder,Uint8Array,DataView,structuredClone});
}
function harness({onSleep,readFailure,clockStuck=false}={}){
 const state={now:1000,workspaceId:W1,materialId:M1,releaseId:V1,manifestSha256:'a'.repeat(64),scope:'app://release/0'};
 const calls=[],sleeps=[],grants=new Map();
 const reply=(request,result)=>({protocolVersion:1,requestId:request.requestId,ok:true,result});
 const refusal=(request,code)=>({protocolVersion:1,requestId:request.requestId,ok:false,error:{code,message:{
  PATH_EXPIRED:'该授权已到期，请重新授权。',PATH_REVOKED:'该授权已被撤权或会话已关闭。',PUBLICATION_CHANGED:'发布版本已变化，本次授权已失效，请重新申请授权。'}[code]}});
 const core=factory()({
  clock:{mono:()=>state.now,utc:()=>new Date(state.now).toISOString()},scope:()=>state.scope,uuid:randomUUID,
  digest:async bytes=>hex(bytes),
  sleep:async ms=>{sleeps.push(ms);if(!clockStuck)state.now+=onSleep?onSleep(ms,state,sleeps.length):ms;},
  workspace:{request:async request=>({protocolVersion:1,requestId:request.requestId,ok:true,
   workspace:{workspaceId:state.workspaceId},imports:{documents:[{materialId:state.materialId}]}})},
  release:{request:async request=>{
   calls.push({...request,at:state.now});
   if(request.action==='release.status')return reply(request,{current:{releaseId:state.releaseId,manifestSha256:state.manifestSha256}});
   if(request.action==='access.grant'){
    const grantId=randomUUID(),g={grantId,releaseId:state.releaseId,manifestSha256:state.manifestSha256,ttlMs:request.ttlMs,expires:state.now+request.ttlMs,revoked:false};
    grants.set(grantId,g);return reply(request,{grantId,releaseId:g.releaseId,manifestSha256:g.manifestSha256,ttlMs:g.ttlMs});
   }
   const g=grants.get(request.grantId);assert.ok(g,'read/revoke must use the actually issued grant');
   if(request.action==='access.revoke'){g.revoked=true;return reply(request,{revoked:true});}
   assert.equal(request.action,'access.read');
   if(g.revoked)return refusal(request,'PATH_REVOKED');
   if(g.releaseId!==state.releaseId||g.manifestSha256!==state.manifestSha256)return refusal(request,'PUBLICATION_CHANGED');
   if(state.now>=g.expires)return refusal(request,'PATH_EXPIRED');
   if(readFailure)return refusal(request,readFailure);
   return reply(request,{material:{digest:'b'.repeat(64),paragraphs:[]}});
  }}
 });
 return {core,state,calls,sleeps,grants};
}

test('A2 uses one normal grant and one path: positive read, full TTL+2000, then denial',async()=>{
 const h=harness(),result=await h.core.expire();
 assert.equal(result.verdict,'PASS');assert.equal(result.code,'PATH_EXPIRED');
 assert.equal(result.ttlMs,300000);assert.equal(result.elapsedMs,302000);assert.equal(result.preExpiryMaterialRead,true);
 const grants=h.calls.filter(x=>x.action==='access.grant'),reads=h.calls.filter(x=>x.action==='access.read');
 assert.equal(grants.length,1);assert.equal(grants[0].ttlMs,300000);assert.equal(reads.length,2);
 assert.equal(reads[0].grantId,reads[1].grantId);assert.equal(reads[0].path,reads[1].path);
 assert.ok(reads[0].at<grants[0].at+300000);assert.ok(reads[1].at>=grants[0].at+302000);
 assert.equal(h.calls.some(x=>x.action==='access.revoke'),false);assert.deepEqual(h.sleeps,[302000]);
});
test('A2 continues waiting after an early timer wakeup',async()=>{
 const h=harness({onSleep:(ms,_state,count)=>count===1?100:ms}),result=await h.core.expire();
 assert.equal(result.verdict,'PASS');assert.equal(result.elapsedMs,302000);assert.deepEqual(h.sleeps,[302000,301900]);
});
test('A2 refuses changes to workspace, route, material, release or manifest during the wait',async()=>{
 for(const change of [s=>s.workspaceId=W2,s=>s.scope+='/navigated',s=>s.materialId=V2,s=>s.releaseId=V2,s=>s.manifestSha256='c'.repeat(64)]){
  const h=harness({onSleep:(ms,state)=>{change(state);return ms;}}),result=await h.core.expire();
  assert.equal(result.verdict,'FAIL');assert.equal(result.reason,'EXPIRY_PRECONDITION_CHANGED');
  assert.equal(h.calls.filter(x=>x.action==='access.grant').length,1);
  assert.equal(h.calls.filter(x=>x.action==='access.read').length,1,'must not claim a denial after altered preconditions');
  assert.equal(h.calls.some(x=>x.action==='access.revoke'),false);
 }
});
test('A2 cannot pass without a real pre-expiry positive read',async()=>{
 const h=harness({readFailure:'PATH_REVOKED'}),result=await h.core.expire();
 assert.equal(result.verdict,'FAIL');assert.equal(result.reason,'PATH_REVOKED');assert.equal(h.sleeps.length,0);
 assert.equal(h.calls.filter(x=>x.action==='access.grant').length,1);
});
test('A2 rejects a stuck monotonic clock instead of spinning forever',async()=>{
 const h=harness({clockStuck:true}),result=await h.core.expire();
 assert.equal(result.verdict,'FAIL');assert.equal(result.reason,'CLOCK_DID_NOT_ADVANCE');assert.equal(h.sleeps.length,1);
});
test('the A1 and A3 source bodies remain byte-identical after newline normalization',()=>{
 const output=deriveProbeClient(original);
 const a1=text=>text.slice(text.indexOf('    revoke: () =>'),text.indexOf('    expire: () =>'));
 const a3=text=>text.slice(text.indexOf('    prepareSwitch: () =>'),text.indexOf('    report: () =>'));
 assert.equal(a1(output),a1(normalized));assert.equal(a3(output),a3(normalized));
 assert.ok(output.includes('A2 正常授权自然到期'));assert.equal(output.includes('A2 1毫秒自然到期'),false);
 assert.equal(output.includes('TTL=1ms'),false);
});
test('unchanged A1 revocation and A3 publication-change behaviors still execute',async()=>{
 const a1=harness();assert.equal((await a1.core.revoke()).code,'PATH_REVOKED');
 const a3=harness();assert.equal((await a3.core.prepareSwitch()).verdict,'READY');
 a3.state.releaseId=V2;a3.state.manifestSha256='c'.repeat(64);
 const switched=await a3.core.finishSwitch();assert.equal(switched.verdict,'PASS');assert.equal(switched.code,'PUBLICATION_CHANGED');
 assert.equal(a3.calls.filter(x=>x.action==='access.grant').length,1);
});
test('derivation refuses unknown, changed or ambiguous source instead of broad replacement',()=>{
 assert.throws(()=>deriveProbeClient('unknown source'));
 assert.throws(()=>deriveProbeClient(normalized.replace('await d.sleep(25)','await d.sleep(26)')));
 assert.throws(()=>deriveProbeClient(normalized+normalized));
});
