import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {run} from './plan.mjs';
import {sha,read} from './assemble.mjs';
const bad=new Set(['FAIL','FAILED','ERROR','PRODUCT_ERROR','BLOCKED','SUBMISSION_UNKNOWN','COUNT_DIFFERS','REFUSED']);
export function verifyProbe(id,report){
 const groups={a1:'A1',a2:'A2','a3-ready':'A3_PREPARE',a3:'A3'};
 const {proof,workspaceId}=report;assert(proof?.noBodiesOrPasswords&&report.group===groups[id]&&proof.events.every(x=>x.workspaceId===workspaceId));
 const tests=proof.tests.filter(x=>x.group===groups[id]);assert.equal(tests.length,1);const result=tests[0];
 assert.equal(result.verdict,id==='a3-ready'?'READY':'PASS');
 if(id==='a3-ready')return;
 const reads=proof.events.filter(x=>x.action==='access.read');
 const refusals=reads.filter(x=>x.ok===false);
 assert.equal(refusals.length,{a1:1,a2:2,a3:3}[id]);
 const deny=refusals.at(-1);assert.equal(deny.zeroPayload,true);assert.match(deny.grantSha256,/^[a-f0-9]{64}$/);
 assert.equal(new Set(refusals.map(x=>x.grantSha256)).size,refusals.length);
 assert(reads.slice(0,reads.indexOf(deny)).some(x=>x.ok&&x.grantSha256===deny.grantSha256&&x.path===deny.path&&x.monotonicMs<=deny.monotonicMs&&/^[a-f0-9]{64}$/.test(x.materialSha256)));
 if(id==='a1')assert.equal(deny.code,'PATH_REVOKED');
 if(id==='a2')assert(['PATH_REVOKED','PATH_EXPIRED'].includes(deny.code)&&result.ttlMs===300000&&result.elapsedMs>=302000&&result.preExpiryMaterialRead===true);
 if(id==='a3'){
  assert(deny.code==='PUBLICATION_CHANGED'&&result.releaseId&&result.previousReleaseId&&result.releaseId!==result.previousReleaseId);
  const following=proof.events.slice(proof.events.indexOf(deny)+1);
  const grant=following.find(x=>x.action==='access.grant'&&x.ok&&x.releaseId===result.releaseId&&x.monotonicMs>=deny.monotonicMs);
  assert(grant&&/^[a-f0-9]{64}$/.test(grant.grantSha256)&&!refusals.some(y=>y.grantSha256===grant.grantSha256));
  assert(following.slice(following.indexOf(grant)+1).some(x=>x.action==='access.read'&&x.ok&&x.grantSha256===grant.grantSha256&&x.monotonicMs>=grant.monotonicMs&&/^[a-f0-9]{64}$/.test(x.materialSha256)));
 }
 assert.equal(deny.code,result.code);
}
function assertClean(report){
 if(!report||typeof report!=='object')return;
 assert(!bad.has(report.status),'R18_STEP_RESULT_BLOCKED');
 if(Array.isArray(report.errors))assert.equal(report.errors.length,0,'R18_STEP_PRODUCT_ERROR');
 for(const [k,v] of Object.entries(report))if(['intent','view','submitted','prepared','result','after'].includes(k))assertClean(v);
 if(Array.isArray(report))report.forEach(assertClean);
}
export function transition(id,r){
 if(id==='observe-negative'){
  if(r.pending===true&&r.routes.length===0)return 'observe';
  assert(r.expectedSafeRejectionObserved===true && r.routes.length===1 && r.routes[0].sourceBound);return 'advance';
 }
 if(id==='review' && r.reviewDiagnostic==='PASSIVE_SNAPSHOT_REFUSAL'){
  const expected='发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。（SENSITIVE_REVIEW_INPUT_INVALID）';
  assert.deepEqual(r.view.errors,[expected]);assert.deepEqual(r.rawDiagnostics,[expected]);
  assertClean({...r,view:{...r.view,errors:[]}});
 }else assertClean(r);
 switch(id){
 case 'verify-import':
  if(r.status==='UNKNOWN'&&r.receiptCount<=1)return 'observe';
  assert(r.status==='PASS'&&r.materials.length===6);break;
 case 'observe-parse':{
  assert(r.workspaceSeen===true && r.page02===true && r.materials.length===6 && new Set(r.materials.map(x=>x.materialId)).size===6);
  const routes=r.materials.flatMap(m=>{assert(m.routes.length<=1);return m.routes;});
  for(const route of routes)assert(route.sourceMatches===true && route.status==='succeeded' && route.resultVerified===true && !route.errorCode);
  if(routes.length<6)return 'observe';
  assert.equal(routes.filter(x=>x.artifact.output==='ocr.json').length,1);
  assert(r.materials.find(x=>x.name.startsWith('06-'))?.routes[0].artifact.output==='ocr.json');break;
 }
 case 'recognize':if(r.status==='PENDING')return 'observe'; assert.equal(r.status,'RECEIPT_OBSERVED');break;
 case 'a1':case 'a2':case 'a3-ready':case 'a3':if(r.status==='PROBE_PENDING')return 'observe';assert.equal(r.status,'PROBE_VERIFIED');verifyProbe(id,r);break;
 case 'split':if(r.status==='SPLIT_PENDING')return 'observe';assert.equal(r.status,'SPLIT_OBSERVED');break;
 case 'initial-resolve':if(r.status==='RESOLVE_PENDING')return 'observe';assert.equal(r.status,'RESOLVE_OBSERVED_REQUIRES_AUDIT');break;
 case 'verify-negative':if(r.status==='PENDING_OR_DIFFERENT_IMPORT_COUNT'&&r.receipts===0)return 'observe';assert.equal(r.status,'PASS');break;
 case 'postcheck':assert(r.status==='UNKNOWN'&&r.processStatus!=='FAIL'&&r.caseLeaseCount===0&&r.nativeJournalCount===0);break;
 case 'review':assert.equal(r.status,'GROUP_PREPARATION_VIEW_ONLY');break;
 case 'group':assert.equal(r.status,'SUBMITTED_REQUIRES_RESOLVE_AUDIT');break;
 case 'detect':assert.equal(r.status,'SUBMITTED_ON02_ONCE');break;
 case 'categories':assert.equal(r.status,'POLICY_READ_ON02');break;
 case 'save-policy':assert.equal(r.status,'POLICY_SAVED');assert.equal(r.revisions,2);break;
 case 'parse':assert.equal(r.status,'RETURNED_TO_02');break;
 case 'create':assert.equal(r.status,'SINGLE_CASE_CREATED');break;
 case 'scan':case 'capture-initial':case 'capture-split':case 'snapshot':assert.equal(r.complete,true);break;
 default:assert(r!==null && r!==undefined,'R18_STEP_RESULT_MISSING');break;
 }
 return 'advance';
}
export const criteria={
 'closeout-evidence':['same-pid-exits','no-product-or-worker','lease-and-journal','temporary-profiles','case-acls','source-hashes','memory-grant-ended'],
 'review-evidence':['confirm','edit','revoke','keep','batch-organization','batch-email','manual-applied','manual-undone'],
 'page1-evidence':['scan-page-1','orientation-and-boxes','non-sensitive-regions'],
 'page2-evidence':['scan-page-2','orientation-and-boxes','non-sensitive-regions'],
 'unconfirmed-evidence':['unconfirmed-refusal'],
 'preview-evidence':['safe-text','confirmed-ready'],
 'publication-evidence':['v1-body','v1-manifest','v1-report','v1-index','v1-signature','sign-ledger'],
 'v2-review-evidence':['same-workspace','new-decision','new-confirmed-preview','same-main-session'],
 'vault-created':['encrypted-mapping-created'],
 'recovery-evidence':['local-secret-prompt','warnings-acknowledged','restored-mapping','audit-digest'],
 'reopen-evidence':['same-case','same-publish-root','signature-persists','vault-persists','verification-audit'],
 'parse-evidence':['six-source-hashes','five-text-results','one-two-page-ocr','ocr-orientation','ocr-boxes','no-outbound'],
};
export function verifyWitness(dir,id,workspaceId){
 const record=read(path.join(dir,id+'.json'));
 assert.deepEqual(Object.keys(record).sort(),['checks','id','outcome','run','workspaceId']);
 assert(record.run===run&&record.id===id&&record.workspaceId===workspaceId&&record.outcome==='VERIFIED');
 assert.deepEqual(Object.keys(record.checks).sort(),[...criteria[id]].sort());
 for(const row of Object.values(record.checks)){
  assert.deepEqual(Object.keys(row).sort(),['file','sha256']);assert.match(row.file,/^[\w-]+\.(json|png|pdf|txt)$/);
  const base=fs.realpathSync(path.join(dir,'evidence')),file=path.join(base,row.file);
  assert(fs.lstatSync(file).isFile()&&fs.realpathSync(file)===file);
  assert.equal(sha(fs.readFileSync(file)),row.sha256);
 }
 return record;
}
export async function withinBudget(step,request,{now=()=>performance.now(),pause=ms=>new Promise(r=>setTimeout(r,ms)),budgetMs,interval=2000}={}){
 const start=now();
 for(;;){
  const remaining=budgetMs-(now()-start);
  assert(remaining>0,'R18_OBSERVATION_BUDGET_EXHAUSTED');
  const result=await request(remaining);const decision=transition(step,result.report);
  if(decision==='advance')return result;
  assert(now()-start+interval<budgetMs,'R18_OBSERVATION_BUDGET_EXHAUSTED');
  await result.ack('observe');await pause(interval);assert(now()-start<budgetMs,'R18_OBSERVATION_BUDGET_EXHAUSTED');
 }
}

