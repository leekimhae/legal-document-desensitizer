import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('revoke image retains original bytes hash and full dimensions',()=>{
 const raw=read('item-revoke.png');assert.equal(raw.length,402698);assert.equal(createHash('sha256').update(raw).digest('hex'),'93f53e384098992c27b95b6bd7dd2a5a7e86a514eb6b41824be9a48e6fef7f58');
 assert.equal(raw.readUInt32BE(16),2269);assert.equal(raw.readUInt32BE(20),1211);assert.equal(receipt.sourceAndCopyByteEqual,true);
});
test('current revoke readback is distinguished from historical confirmation and unused batch UI',()=>{
 const prior=JSON.parse(read('../first-item-confirm-ui-20261014/receipt.json'));assert.equal(prior.selectedReview.decisionState,'confirm');
 assert.equal(receipt.selectedReview.context,prior.selectedReview.context);assert.equal(receipt.selectedReview.materialId,prior.selectedReview.materialId);
 assert.equal(receipt.selectedReview.decisionState,'undecided');assert.equal(receipt.selectedReview.operationText,'撤销当前决定');assert.equal(receipt.selectedReview.writeButtonDisabled,true);
 assert.equal(receipt.revokeReadbackMatchesExpected,true);assert.equal(receipt.batchUi.scopeSelected,false);assert.equal(receipt.batchUi.executed,false);
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.firstItemRevokeUiObservation.currentDecision,'undecided');assert.equal(observed.firstItemConfirmUiObservation.currentDecision,'confirm');
});
test('scoped revoke window result does not mean the full journey has ended',()=>{
 for(const flag of ['workspaceIdentityInThisImageVerified','rawDecisionJournalVerified','rawRevokeRecordVerified','recordActorVerified','rawRowIdVerified','upperReviewErrorClearedVerified','lawyerFormalConfirmationVerified','crossFileResolutionCovered','otherItemDecisionVerified','keepUiTested','editUiTested','previewVerified','rawSourceJobBodyVerified','globalCleanupVerified','assistantDirectTargetControl','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const observed=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
test('next step settles the same current item as keep while broader obligations stay pending',async()=>{
 const guide=read('next-step.md').toString();for(const text of ['保留原文','确认并写入这处决定','一次','keep','不选择第二处','WB08-验收员','发布签署','失败恢复'])assert.ok(guide.includes(text));
 const decision=await import(pathToFileURL(resolve(root,'desktop/shared/decision-contract.ts')).href);assert.equal(decision.SENSITIVE_DECISION_KEEP_KIND,'keep');assert.equal(decision.SENSITIVE_DECISION_UNDECIDED,'undecided');
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('同一处撤销窗口回读undecided')&&docs.includes('撤销这一窗口步骤结束不等于WB-08整体结束'));
});
