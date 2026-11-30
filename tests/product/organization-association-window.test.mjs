import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import test from 'node:test';
import electron from 'electron';
import {caseChannel} from '../../desktop/shared/case-contract.ts';
import {workspaceChannel} from '../../desktop/shared/workspace-contract.ts';
import {projectChannel,projectResponseSchema} from '../../desktop/shared/project-contract.ts';
import {listImports} from '../../desktop/electron/import/import-store.ts';
import {defaultPolicy,digestOf,grantRecoveryRoot,makeCase,makeController,prepareSid,root,scanRequest,send}
 from './fixtures/case-engine-chain.mjs';

const evidence=resolve('artifacts/candidate-11-association');
// Shipped renderer + shipped sandboxed preload. The relay substitutes only the
// Electron process boundary, not the actual Main/engine/store decisions or reads.
test('normal 03 UI associates pending aliases with single-row full-name decisions and durably adopts the shown custom token',
 {timeout:1200000},async t=>{
 await mkdir(evidence,{recursive:true});
 const text='星澜科技有限公司（以下简称“星澜”）。星澜主张付款。星澜提交证据。星澜支付价款。';
 const prepare=async label=>{
  const info=await makeCase(label,{text,storageVersion:2});
  const recovery=join(info.base,'recovery');await mkdir(recovery);
  grantRecoveryRoot(recovery,prepareSid(randomUUID(),root,recovery));
  const controller=await makeController(info);
  const scan=await send(controller,scanRequest(info,{policyDigest:digestOf(defaultPolicy())}));
  assert.equal(scan.ok,true,JSON.stringify(scan.error));
  return {info,controller,workspace:await info.store.open(info.workspaceId)};
 };
 const first=await prepare('合成企业关联甲案');let active=first,second;
 const writes=[],snapshots=[];
 const env={...process.env,ASSOCIATION_CHANNELS:JSON.stringify([caseChannel,workspaceChannel,projectChannel]),ASSOCIATION_EVIDENCE:evidence};
 delete env.ELECTRON_RUN_AS_NODE;
 const window=spawn(electron,[resolve('tests/product/fixtures/organization-association-window.cjs'),join(first.info.base,'ui-profile')],
  {env,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
 let output='';window.stdout.on('data',c=>{output+=c});window.stderr.on('data',c=>{output+=c});
 window.on('message',async message=>{
  if(message.control==='switch-case'){
   try{second=await prepare('合成企业关联乙案');console.log('Prepared second case; await normal project selection');window.send({control:'switched',target:second.info.workspaceId});}
   catch(error){window.send({control:'switch-error',error:error.stack});}
   return;
  }
  const {channel,input}=message;
  try{
   let answer;
   if(channel===caseChannel){
    answer=await send(active.controller,input);
    console.log('03 UI',input.action,answer.ok?'ok':answer.error.code);
    if(input.action==='review.decide'){
     assert.equal(answer.ok,true,JSON.stringify(answer.error));
     writes.push({rowId:input.rowId,kind:input.kind,token:input.token,scope:input.scope});
     snapshots.push(answer.result);
    }
   }else if(channel===projectChannel){
    assert.equal(input.action,'list');
    answer=projectResponseSchema.parse({protocolVersion:1,requestId:input.requestId,ok:true,result:{projects:
     [first,second].filter(Boolean).map(item=>({workspaceId:item.info.workspaceId,caseLabel:item.workspace.caseLabel,
      publishRootName:item.workspace.publishRootName,status:'in-progress'}))}});
   }else{
    assert.equal(channel,workspaceChannel);assert.ok(['status','list-imports','open-registered'].includes(input.action));
    if(input.action==='open-registered'){
     active=[first,second].find(item=>item?.info.workspaceId===input.workspaceId);assert.ok(active);
     active.workspace=await active.info.store.open(input.workspaceId);
    }
    answer={protocolVersion:1,requestId:input.requestId,ok:true,workspace:active.workspace,cancelled:false};
    if(input.action==='list-imports')answer.imports=await listImports(active.info.store,active.info.workspaceId);
   }
   if(window.connected)window.send({id:input.requestId,answer});
  }catch(error){if(window.connected)window.send({id:input.requestId,error:error.stack});}
 });
 t.after(()=>{if(window.exitCode===null)window.kill()});
 const code=await new Promise((done,reject)=>{window.once('error',reject);window.once('close',done)});
 assert.equal(code,0,output);
 assert.equal(writes.length,8,'only the eight explicit lawyer actions append records');
 assert.ok(writes.every(w=>w.scope==='single'));
 assert.deepEqual(writes.map(w=>[w.kind,w.token]),[
  ['edit','【企业99】'],['edit','【企业99】'],['edit','【独立企业88】'],['keep',null],
  ['edit','【企业77】'],['revoke',null],['confirm',null],['keep',null],
 ]);
 const readBack=async item=>{
  const reopened=await makeController(item.info);
  const answer=await send(reopened,{protocolVersion:1,requestId:randomUUID(),workspaceId:item.info.workspaceId,action:'review.snapshot'});
  assert.equal(answer.ok,true,JSON.stringify(answer.error));return answer.result;
 };
 const persisted=await readBack(first),other=await readBack(second);
 const full=persisted.listing.rows.find(r=>r.variant==='org-legal-form');
 const aliases=persisted.listing.rows.filter(r=>r.variant==='org-declared-alias');assert.equal(aliases.length,4);
 const entry=(view,row)=>view.decision.entries.find(e=>e.rowId===row.rowId);
 assert.equal(entry(persisted,full).state,'keep');
 assert.deepEqual(aliases.map(r=>[entry(persisted,r).state,entry(persisted,r).token]),
  [['edit','【企业99】'],['edit','【独立企业88】'],['keep',null],['undecided',null]]);
 assert.ok(aliases.every(r=>entry({decision:snapshots[0]},r).state==='undecided'),
  'confirming/editing the full name grants no alias confirmation');
 assert.equal(other.decision.records.length,0);assert.ok(other.decision.entries.every(e=>e.state==='undecided'));
 assert.equal(persisted.decision.records.length,8);
 await writeFile(join(evidence,'normal-03-proof.json'),JSON.stringify({writes,snapshots,persisted,other,
  boundaries:'Synthetic imports; real shipped UI/preload + Main/native engine/store; no guest/firewall/formal acceptance'},null,2)+'\n');
});
