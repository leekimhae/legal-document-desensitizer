import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {ocrDocumentSchema} from '../../../desktop/shared/ocr-contract.ts';
import {checkOcrText} from '../../../tools/paddle/vm-smoke-policy.mjs';
import {intervalMs,previewSettlementGoals,run,timing} from './plan.mjs';
import {sha,read} from './assemble.mjs';

export const reviewCaptureStages=Object.freeze(['scan','capture-initial','capture-split','snapshot']);
const reviewCaptureName=/^review-capture-\d{8}T\d{6}\d{7}Z\.json$/u;

export function reviewCaptureLeaf(stage,report,guestRoot,workspaceId){
 assert(reviewCaptureStages.includes(stage),'R18_REVIEW_CAPTURE_STAGE');
 transition(stage,report);
 assert.equal(report.workspaceId,workspaceId,'R18_REVIEW_CAPTURE_WORKSPACE');
 assert.equal(typeof report.path,'string','R18_REVIEW_CAPTURE_PATH');
 const name=reviewCaptureName.exec(path.win32.basename(report.path))?.[0];
 // Require the wire path to match the exact joined path, including the full leaf.
 assert(name&&report.path===path.win32.join(guestRoot,name),'R18_REVIEW_CAPTURE_PATH');
 return name;
}

export function verifySettledScan(settled,importProof,parseReport,fixture){
 assert.equal(settled.run,run,'R18_OCR_SETTLED_RUN');
 assert.equal(settled.workspaceId,importProof.workspace.workspaceId,'R18_OCR_WORKSPACE');
 assert.ok(settled.complete,'R18_OCR_SETTLED_INCOMPLETE');
 const materials=importProof.materials.filter(row=>row.name===path.posix.basename(fixture.path));
 assert.equal(materials.length,1,'R18_OCR_IMPORT_UNIQUE');
 const [material]=materials;
 assert.equal(material.sourceSha256,fixture.sha256,'R18_OCR_IMPORT_SHA');
 assert.equal(material.storedSha256,fixture.sha256,'R18_OCR_STORED_SHA');
 const routes=parseReport.materials.find(row=>row.materialId===material.materialId)?.routes;
 assert.equal(routes?.length,1,'R18_OCR_ROUTE_UNIQUE');
 const [route]=routes;
 const artifact=route.artifact;
 assert.ok(route.sourceMatches&&route.resultVerified&&route.status==='succeeded'&&route.finalEngine==='mineru'&&
  artifact?.output==='ocr.json','R18_OCR_RESULT_REQUIRED');
 const matches=settled.sources.filter(row=>row.kind==='ocr.json'&&row.materialId===material.materialId&&row.jobId===artifact.jobId);
 assert.equal(matches.length,1,'R18_OCR_ARTIFACT_UNIQUE');
 const [source]=matches;
 const bytes=Buffer.from(source.base64,'base64');
 assert.ok(source.stable&&source.sha256===artifact.sha256&&source.bytes===artifact.bytes&&
  bytes.length===source.bytes&&sha(bytes)===source.sha256,'R18_OCR_ARTIFACT_DRIFT');
 const validated=ocrDocumentSchema.safeParse(JSON.parse(bytes));
 assert.ok(validated.success,'R18_OCR_SCHEMA');
 const doc=validated.data;
 assert.equal(doc.sourceSha256,fixture.sha256,'R18_OCR_RESULT_SOURCE');
 assert.equal(doc.pageCount,fixture.pages,'R18_OCR_PAGE_COUNT');
 assert.ok(doc.pages.every(page=>page.rotation===0),'R18_OCR_PAGE_ORIENTATION');
 const content=checkOcrText(doc.pages.map(page=>doc.blocks.filter(row=>row.page===page.page).map(row=>row.text).join('\n')));
 assert.equal(content.pass,true,'R18_OCR_PAGE_TEXT');
 return {materialId:material.materialId,sourceSha256:doc.sourceSha256,artifactSha256:artifact.sha256,
  pages:doc.pageCount,organizationMentions:content.fields.companyOccurrences};
}

export function assertScanOrganization(groupAudit,fixture){
 const matches=groupAudit.organizations.filter(row=>row.text===fixture.expectedOrganization);
 assert.equal(matches.length,1,'R18_OCR_ORGANIZATION_REQUIRED');
 const [{mentions,entityIds,tokens}]=matches;
 assert.deepEqual([mentions,entityIds.length,tokens.length],[fixture.expectedOrganizationMentions,1,1],
  'R18_OCR_ORGANIZATION_GROUP');
}

const bad=new Set(['FAIL','FAILED','ERROR','PRODUCT_ERROR','BLOCKED','SUBMISSION_UNKNOWN','COUNT_DIFFERS','REFUSED']);
function assertClean(report){
 if(!report||typeof report!=='object')return;
 assert(!bad.has(report.status),'R18_STEP_RESULT_BLOCKED');
 if(Array.isArray(report.errors))assert.equal(report.errors.length,0,'R18_STEP_PRODUCT_ERROR');
 for(const [k,v] of Object.entries(report))if(['intent','view','submitted','prepared','result','after'].includes(k))assertClean(v);
 if(Array.isArray(report))report.forEach(assertClean);
}
function assertPreviewSettlement(receipt,goal){
 assert.deepEqual(receipt,{goal,resultShown:true,busy:false,controlEnabled:true,alertCount:0},'R18_PREVIEW_SETTLEMENT_REQUIRED');
}
const parseReceiptFailures=new Map([
 ['parse','R18_PARSE_RECEIPT_FAILED'],['observe-parse','R18_OBSERVE_PARSE_RECEIPT_FAILED'],
 ['settled','R18_SETTLED_RECEIPT_FAILED'],['observe-negative','R18_OBSERVE_NEGATIVE_RECEIPT_FAILED'],
 ['negative-parse','R18_NEGATIVE_PARSE_RECEIPT_FAILED'],
]);
export function transition(id,r){
 try{return pickTransition(id,r);}
 catch(error){
  if(parseReceiptFailures.has(id))throw Error(parseReceiptFailures.get(id));
  throw error;
 }
}
function pickTransition(id,r){
 if(id==='observe-negative'){
  if(r.pending===true&&r.routes.length===0)return 'observe';
  assert(r.expectedSafeRejectionObserved===true && r.routes.length===1 && r.routes[0].sourceBound);return 'advance';
 }
 if(id==='review' && r.reviewDiagnostic==='PASSIVE_SNAPSHOT_REFUSAL'){
  const expected='发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。（SENSITIVE_REVIEW_INPUT_INVALID）';
  assert.deepEqual(r.view.errors,[expected]);assert.deepEqual(r.rawDiagnostics,[expected]);
  assertClean({...r,view:{...r.view,errors:[]}});
 }else assertClean(r);
 if(Object.hasOwn(previewSettlementGoals,id)){
  const goal=previewSettlementGoals[id];
  const action=goal==='page1'||goal==='page2'?'step05-show-safe-page-'+goal.at(-1):id;
  assert.deepEqual([r.status,r.submitted,r.actionId],['INVOKED',true,action],'R18_PREVIEW_INVOCATION_REQUIRED');
  assertPreviewSettlement(r.settled,goal);
 }
 switch(id){
 case 'verify-import':
  if(r.status==='UNKNOWN'&&r.receiptCount<=1)return 'observe';
  assert(r.status==='PASS'&&r.materials.length===6);break;
 case 'observe-parse':{
  assert(r.workspaceSeen===true && r.page02===true && r.materials.length===6 && new Set(r.materials.map(x=>x.materialId)).size===6);
  assertParseNavigation(r.navigation);
  assert.equal(r.workspaceId,r.navigation.workspaceId);
  assert.deepEqual(r.materials.map(x=>x.materialId),r.navigation.activation.materialIds);
  const routes=r.materials.flatMap(m=>{assert(m.routes.length<=1);return m.routes;});
  for(const route of routes)assert(route.sourceMatches===true && route.status==='succeeded' && route.resultVerified===true && !route.errorCode);
  if(routes.length<6)return 'observe';
  assert.equal(routes.filter(x=>x.artifact.output==='ocr.json').length,1);
  assert(r.materials.find(x=>x.name.startsWith('06-'))?.routes[0].artifact.output==='ocr.json');
  // The final result files can appear before the parsing UI has released the batch.
  assert(Array.isArray(r.status)&&Array.isArray(r.cancelControl));
  if(r.cancelControl.length||r.status.some(text=>/^正在(?:批量解析|停止并回收)/u.test(text))||
    !r.status.some(text=>/^本批解析已结束，请查看每份结果。(?:\s+已处理 6\/6 份)?$/u.test(text)))return 'observe';
  break;
 }
 case 'settled':assert.equal(r.complete,true);break;
 case 'recognize':if(r.status==='PENDING')return 'observe'; assert.equal(r.status,'RECEIPT_OBSERVED');break;
 case 'split':if(r.status==='SPLIT_PENDING')return 'observe';assert.equal(r.status,'SPLIT_OBSERVED');break;
 case 'initial-resolve':if(r.status==='RESOLVE_PENDING')return 'observe';assert.equal(r.status,'RESOLVE_OBSERVED_REQUIRES_AUDIT');break;
 case 'verify-negative':if(r.status==='PENDING_OR_DIFFERENT_IMPORT_COUNT'&&r.receipts===0)return 'observe';assert.equal(r.status,'PASS');break;
 case 'postcheck':assert(r.status==='UNKNOWN'&&r.processStatus!=='FAIL'&&r.caseLeaseCount===0&&r.nativeJournalCount===0);break;
 case 'review':assert.equal(r.status,'GROUP_PREPARATION_VIEW_ONLY');break;
 case 'group':assert.equal(r.status,'SUBMITTED_REQUIRES_RESOLVE_AUDIT');break;
 case 'step04-manual-plan':
  assert.equal(r.status,'SUBMITTED_PLAN_ONLY');
  assert.equal(r.intent.status,'INVOKED');
  assert.deepEqual([
   r.readback.ready,r.readback.headingCount,r.readback.summaryCount,r.readback.materialItemCount,
   r.readback.materialItemMatches,r.readback.applyEnabled,r.readback.manualAlertCount,
  ],[true,1,1,1,true,true,0]);break;
 case 'step04-manual-apply':
  assert.equal(r.status,'SUBMITTED');
  assert.equal(r.intent.status,'INVOKED');
  assert.deepEqual([r.readback.ruleRowCount,r.readback.manualAlertCount],[1,0]);break;
 case 'step04-manual-revoke':
  assert.equal(r.status,'SUBMITTED');
  assert.equal(r.intent.status,'INVOKED');
  assert.deepEqual([
   r.readback.ruleRowCount,r.readback.ruleAlreadyWithdrawn,r.readback.withdrawButtonCount,r.readback.manualAlertCount,
  ],[1,true,0,0]);
  assertPreviewSettlement(r.settled,'review-idle');break;
 case 'step05-page1-into-view':case 'step05-page2-into-view':
  assert.equal(r.image,'第 '+(id==='step05-page1-into-view'?1:2)+' 页已核验的安全衍生图片');
  assert.equal(r.offscreen,false);
  assert(Array.isArray(r.rectangle)&&r.rectangle.length===4&&r.rectangle.every(Number.isFinite)&&
    r.rectangle[2]>0&&r.rectangle[3]>0,'R18_PREVIEW_PAGE_NOT_VISIBLE');break;
 case 'detect':assert.equal(r.status,'SUBMITTED_ON02_ONCE');break;
 case 'categories':assert.equal(r.status,'POLICY_READ_ON02');break;
 case 'save-policy':assert.equal(r.status,'POLICY_SAVED');assert.equal(r.revisions,2);break;
 case 'parse':assertParseNavigation(r);break;
 case 'create':assert.equal(r.status,'SINGLE_CASE_CREATED');break;
 case 'scan':case 'capture-initial':case 'capture-split':case 'snapshot':assert.equal(r.complete,true);break;
 default:assert(r!==null && r!==undefined,'R18_STEP_RESULT_MISSING');break;
 }
 return 'advance';
}
function assertParseNavigation(receipt){
 assert.equal(receipt.status,'RETURNED_TO_02');
 assert(uuid.test(receipt.workspaceId));
 assert.equal(receipt.activation.workspaceId,receipt.workspaceId);
 assert.equal(receipt.activation.intendedActivations,1);
 const ids=receipt.activation.materialIds;
 assert(ids.length===6&&new Set(ids).size===6&&ids.every(id=>uuid.test(id)));
 const times=[receipt.activation.utc,receipt.liveUtc,receipt.observedOn01,receipt.returnedAt];
 assert(times.every(utc)&&times.every((time,index)=>index===0||Date.parse(time)>=Date.parse(times[index-1])));
}
export const criteria={
 'closeout-evidence':['same-pid-exits','no-product-or-worker','lease-and-journal','temporary-profiles','case-acls','source-hashes','memory-grant-ended'],
 'publication-evidence':['v1-body','v1-manifest','v1-report','v1-index','v1-signature','sign-ledger'],
 'v2-review-evidence':['same-workspace','new-decision','new-confirmed-preview','same-main-session'],
 'b07-revoked-ui':['v1-authorized-material','revoke-confirmed','read-content-cleared','observation'],
 'b07-expired-ui':['v1-authorized-material','natural-expiry','read-content-cleared','observation'],
 'b07-v1-before-switch-ui':['v1-authorized-material','same-workspace-and-session','observation'],
 'b07-superseded-ui':['v2-current','v1-read-content-cleared','observation'],
 'b07-v2-read-ui':['v2-current','fresh-authorization','v2-authorized-material','observation'],
 'b07-server-audit':['server-refusal-audit'],
 'vault-created':['encrypted-mapping-created'],
 'vault-verified':['local-secret-prompt','mapping-three-checks'],
 'recovery-evidence':['local-secret-prompt','warnings-acknowledged','restored-mapping','audit-digest'],
 'reopen-evidence':['same-case','same-publish-root','signature-persists','vault-persists','verification-audit'],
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

export const b07Instructions = {
 'b07-revoked-ui': '在同案用授权读取界面读取一份 V1 合成材料，撤销授权，记录确认提示及正文和读取控件清除。',
 'b07-expired-ui': '另开一次 V1 正常授权并读材料，在同一会话自然等待至少 302 秒。记录用时、到期提示及正文和读取控件清除。',
 'b07-v1-before-switch-ui': '在同案同一产品会话再开一次 V1 正常授权，读一份材料并记录版本。随后由驱动提交 V2。',
 'b07-superseded-ui': '确认 V2 成为当前版本并回到授权页，核对 V1 授权正文和读取控件已经清除。',
 'b07-v2-read-ui': '授予新的 V2 正常授权，选一份本案材料并在界面读取，记录 V2 和读取成功，随后撤销新授权。',
 'b07-server-audit': '核对同案同 V1 的现成服务端拒绝审计。若无可核验来源，记录 UNAVAILABLE。仅保存受限元数据。',
};
export const nativePromptInstructions = {
 'vault-created':'等待首次创建的两个本机口令窗，自行设置并再次确认。仅记录加密映射已创建的证据。不要记录口令或截取口令窗口。',
 'vault-verified':'等待本机口令窗，输入本案既有口令。等到代称与实体引用、加密信封和案件关联均显示通过再确认。只记录窗口交互与非秘密结果。',
 'recovery-evidence':'在本机口令窗输入本案既有口令。恢复完成后核对五项警示、案内恢复结果与审计摘要。不要记录口令或恢复原值。',
 'reopen-evidence':'同案重开后，映射校验会再次打开本机口令窗。输入本案既有口令，待三项校验均通过后核对同案、发布位置、签署、映射与审计证据。不要记录口令。',
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const utc = value => /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/u.test(value) && Number.isFinite(Date.parse(value));

function readAttachment(dir, id, workspaceId, key) {
 const { file, sha256 } = verifyWitness(dir,id,workspaceId).checks[key];
 assert(file.endsWith('.json'));
 const raw = fs.readFileSync(path.join(dir,'evidence',file));
 assert.equal(sha(raw),sha256);
 return JSON.parse(raw.toString('utf8'));
}

export function evaluateB07(dir,workspaceId) {
 const ids = ['b07-revoked-ui','b07-expired-ui','b07-v1-before-switch-ui','b07-superseded-ui','b07-v2-read-ui'];
 const observations = ids.map((id,index) => {
  const row = readAttachment(dir,id,workspaceId,'observation');
  const expected = ['releaseId','utc'];
  if(index===1){expected.push('elapsedMs');assert(Number.isSafeInteger(row.elapsedMs) && row.elapsedMs>=302000);}
  if(index===3){expected.push('previousReleaseId');assert(uuid.test(row.previousReleaseId));}
  assert.deepEqual(Object.keys(row).sort(),expected.sort());
  assert(uuid.test(row.releaseId) && utc(row.utc));
  return row;
 });
 const [revoked,expired,switchStart,superseded,readV2] = observations;
 const {releaseId:v1}=revoked,{releaseId:v2}=superseded;
 assert(expired.releaseId===v1 && switchStart.releaseId===v1 && superseded.previousReleaseId===v1 && v2!==v1 && readV2.releaseId===v2);
 assert(observations.every((row,i)=>i===0 || Date.parse(row.utc)>=Date.parse(observations[i-1].utc)));

 const audit = readAttachment(dir,'b07-server-audit',workspaceId,'server-refusal-audit');
 if(audit.status==='UNAVAILABLE'){
  assert.deepEqual(audit,{status:'UNAVAILABLE',reason:'NO_APPROVED_SERVER_AUDIT'});
  return {status:'BACKEND_UNVERIFIED',ui:'VERIFIED',v1,v2};
 }
 assert.deepEqual(Object.keys(audit).sort(),['records','source','status']);
 assert(audit.status==='OBSERVED' && audit.source==='SERVER_REFUSAL_AUDIT' && Array.isArray(audit.records) && audit.records.length===3);
 assert.equal(new Set(audit.records.map(row=>row.requestId)).size,3);
 const expected = [
  ['REVOKED',['PATH_REVOKED'],null,revoked],
  ['EXPIRED',['PATH_EXPIRED','PATH_REVOKED'],revoked,expired],
  ['SUPERSEDED',['PUBLICATION_CHANGED'],switchStart,superseded],
 ];
 for(const [index,[event,codes,lower,upper]] of expected.entries()){
  const row=audit.records[index];
  assert.deepEqual(Object.keys(row).sort(),['action','code','event','releaseId','requestId','utc','workspaceId','zeroPayload']);
  assert(row.action==='access.read' && row.event===event && codes.includes(row.code) &&
    row.workspaceId===workspaceId && row.releaseId===v1 && row.zeroPayload===true && uuid.test(row.requestId) && utc(row.utc));
  const at=Date.parse(row.utc),end=Date.parse(upper.utc);
  assert(at<=end && at>=end-600000 && (!lower || at>Date.parse(lower.utc)));
 }
 return {status:'PASS',ui:'VERIFIED',v1,v2,audit:'OBSERVED'};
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

export async function waitForOperatorEvidence(isReady,{
 now=()=>performance.now(),pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),interval=intervalMs,
}={}){
 const deadline=now()+timing.operatorEvidenceMs;
 for(;;){
  const remaining=deadline-now();
  assert(remaining>0,'R18_OPERATOR_EVIDENCE_TIMEOUT');
  if(isReady())return;
  await pause(Math.min(remaining,interval));
 }
}

