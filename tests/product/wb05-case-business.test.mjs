import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {makeCase,makeController,send,defaultPolicy,digestOf,scanRequest,resolveRunRequest,
 sealRequest,PASSPHRASE,prepareSid,grantRecoveryRoot,root} from './fixtures/case-engine-chain.mjs';
import {withRegisteredCaseStorage} from '../../desktop/electron/case/case-storage.ts';
import {readCommitted,CASE_ARTIFACTS} from '../../desktop/electron/case/commit-store.ts';
import {reviewContextDigest} from '../../desktop/shared/review-context.ts';
import {decisionTrailDigest} from '../../desktop/shared/decision-contract.ts';
import {caseRequestSchema} from '../../desktop/shared/case-contract.ts';
const request=(f,action,extra={})=>({protocolVersion:1,requestId:randomUUID(),workspaceId:f.workspaceId,action,...extra});
async function fixture(t){const f=await makeCase('WB05 synthetic business',{storageVersion:2});
 t.after(async()=>{const part=relative(tmpdir(),f.base);assert.ok(!isAbsolute(part)&&part.startsWith('wb02-controller-')&&!part.includes('..'));await rm(f.base,{recursive:true,force:true});});return f;}
async function ok(controller,input){caseRequestSchema.parse(input);console.log(JSON.stringify({action:input.action,phase:'start',at:new Date().toISOString()}));
 const response=await send(controller,input);assert.equal(response.ok,true,`${input.action}: ${JSON.stringify(response)}`);
 console.log(JSON.stringify({action:input.action,phase:'complete',at:new Date().toISOString()}));return response.result;}
async function container(f,action){return withRegisteredCaseStorage(await f.store.storageContext(f.workspaceId),async broker=>{
 const current=await readCommitted(broker,f.caseRoot,action);assert.equal(current.kind,'ok');return current.container;});}

test('WB05 v2 controller reads default policy/readiness and saves policy without old fixed files',async t=>{
 const f=await fixture(t),controller=await makeController(f);
 const initial=await ok(controller,request(f,'policy.get'));assert.equal(initial.policyDigest,digestOf(defaultPolicy()));
 const write=request(f,'policy.set',{clientToken:randomUUID(),expectedPolicyDigest:initial.policyDigest,policy:defaultPolicy()});
 const saved=await ok(controller,write);assert.equal(saved.policyDigest,initial.policyDigest);
 assert.deepEqual(await ok(controller,{...write,requestId:randomUUID()}),saved);
 const readiness=await ok(controller,request(f,'review.readiness',{expectedPreviewDigest:null}));assert.equal(readiness.ready,false);
 assert.equal((await container(f,'policy.set')).resultPayload.policyDigest,saved.policyDigest);
 await assert.rejects(readFile(join(f.caseRoot,CASE_ARTIFACTS['policy.set'])),{code:'ENOENT'});
});

test('WB05 v2 controller refuses a deleted generation ledger and recovers only when exact evidence is restored',async t=>{
 const f=await fixture(t),controller=await makeController(f),initial=await ok(controller,request(f,'policy.get'));
 await ok(controller,request(f,'policy.set',{clientToken:randomUUID(),expectedPolicyDigest:initial.policyDigest,policy:defaultPolicy()}));
 const path=join(f.caseRoot,'04_审计与恢复/state-v2/.idempotency.v2.jsonl'),raw=await readFile(path);await rm(path);
 const response=await send(controller,request(f,'policy.get'));assert.equal(response.ok,false);assert.equal(response.error.code,'IDEMPOTENCY_LEDGER_INVALID');
 await writeFile(path,raw);assert.equal((await ok(controller,request(f,'policy.get'))).policyDigest,initial.policyDigest);
});

test('WB05 v2 real isolated scan resolve seal and review append actions share registered state',async t=>{
 const f=await fixture(t),recovery=join(f.base,'recovery');await mkdir(recovery);grantRecoveryRoot(recovery,prepareSid(randomUUID(),root,recovery));
 const secrets=[],controller=await makeController(f,async()=>{const secret=Buffer.from(PASSPHRASE);secrets.push(secret);return secret;});
 const initial=await ok(controller,request(f,'policy.get'));
 const policy=await ok(controller,request(f,'policy.set',{clientToken:randomUUID(),expectedPolicyDigest:initial.policyDigest,policy:defaultPolicy()}));
 await ok(controller,scanRequest(f,{policyDigest:policy.policyDigest}));const scan=await container(f,'scan.run');
 await ok(controller,resolveRunRequest(f,digestOf(scan.payload)));let resolution=await container(f,'resolve.run');
 await ok(controller,request(f,'resolve.decide',{clientToken:randomUUID(),decisions:[],expectedResolutionDigest:digestOf(resolution.payload)}));
 resolution=await container(f,'resolve.run');assert.equal(resolution.action,'resolve.decide');
 const sealed=await ok(controller,sealRequest(f,digestOf(resolution.payload)));assert.equal(sealed.caseId,f.workspaceId);
 assert.ok(secrets.every(secret=>secret.every(byte=>byte===0)));
 const list=await ok(controller,request(f,'review.list'));assert.ok(list.rows.length>0);
 const decision=await ok(controller,request(f,'review.decide',{clientToken:randomUUID(),kind:'confirm',
  rowId:list.rows[0].rowId,actor:'synthetic',expectedDecisionDigest:decisionTrailDigest({records:[]}),reviewContextDigest:await reviewContextDigest(list)}));
 assert.equal(decision.records.length,1);
 const reopened=await makeController(f);const state=await ok(reopened,request(f,'decisions.state'));assert.deepEqual(state,decision);
 const batch={kind:'replace',method:'token',axis:'document',values:[list.rows[0].documentId],token:'【自定电话99】'};
 const batchPlan=await ok(reopened,request(f,'batch.plan',batch));assert.ok(batchPlan.affectedCount>0);
 await ok(reopened,request(f,'batch.apply',{...batch,scopeDigest:batchPlan.scopeDigest,actor:'synthetic',clientToken:randomUUID(),
  expectedDecisionDigest:decisionTrailDigest(state),reviewContextDigest:await reviewContextDigest(list)}));
 await ok(reopened,request(f,'review.snapshot'));await ok(reopened,request(f,'review.preview'));
 const manual={documentId:f.materialId,start:0,end:2,categoryId:'name',scope:'this-occurrence',token:null};
 const manualPlan=await ok(reopened,request(f,'manual.plan',manual));
 const applied=await ok(reopened,request(f,'manual.apply',{...manual,scopeDigest:manualPlan.planDigest,actor:'synthetic',clientToken:randomUUID()}));
 assert.equal(applied.rules.length,1);
 const revoked=await ok(reopened,request(f,'manual.revoke',{ruleId:applied.rules[0].ruleId,actor:'synthetic',clientToken:randomUUID()}));
 assert.equal(revoked.stats.revokedCount,1);
 await ok(reopened,request(f,'manual.state'));
 for(const action of ['region.plan','region.final-plan']){const region=await send(reopened,request(f,action));
  assert.equal(region.ok,false);assert.equal(region.error.code,'SENSITIVE_REGION_SOURCE_UNAVAILABLE');}
 const readiness=await ok(reopened,request(f,'review.readiness',{expectedPreviewDigest:null}));
 const confirmed=await send(reopened,request(f,'review.confirm-preview',{clientToken:randomUUID(),expectedPreviewDigest:readiness.previewDigest}));
 assert.equal(confirmed.ok,false);assert.equal(confirmed.error.code,'SENSITIVE_REGION_STALE');
 for(const action of ['policy.set','scan.run','resolve.run','vault.seal'])
  await assert.rejects(readFile(join(f.caseRoot,CASE_ARTIFACTS[action])),{code:'ENOENT'});
});
