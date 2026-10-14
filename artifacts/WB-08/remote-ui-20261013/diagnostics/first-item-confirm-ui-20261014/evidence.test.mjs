import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('confirmation image retains original bytes hash and full dimensions',()=>{
 const raw=read('item-confirm.png');assert.equal(raw.length,444388);
 assert.equal(createHash('sha256').update(raw).digest('hex'),'774593913d5173d48a899f1e6e2860a286100737f1e5ede6a8adf60a520f485b');
 assert.equal(raw.readUInt32BE(16),2350);assert.equal(raw.readUInt32BE(20),1264);assert.equal(receipt.sourceAndCopyByteEqual,true);
});
test('current procurement item displays confirmation while prior undecided observation is retained',()=>{
 const prior=JSON.parse(read('../positive-group-ui-20261014/receipt.json'));
 assert.equal(receipt.selectedReview.materialId,prior.selectedReview.materialId);assert.equal(receipt.selectedReview.context,prior.selectedReview.context);
 assert.equal(prior.selectedReview.decisionState,'undecided');assert.equal(receipt.selectedReview.decisionState,'confirm');
 assert.equal(receipt.selectedReview.actorInputText,'WB08-验收员');assert.equal(receipt.uiReadbackConfirmed,true);
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.firstItemConfirmUiObservation.currentDecision,'confirm');
 assert.equal(observed.positiveGroupUiObservation.selectedReviewDecision,'undecided');
});
test('UI confirmation does not promote raw provenance other actions or acceptance',()=>{
 for(const flag of ['workspaceIdentityInThisImageVerified','rawDecisionJournalVerified','recordActorVerified','rawRowIdVerified','rawGroupReceiptVerified','upperReviewErrorClearedVerified','lawyerFormalConfirmationVerified','crossFileResolutionCovered','otherItemDecisionVerified','revokeUiTested','keepUiTested','editUiTested','batchUiTested','previewVerified','rawSourceJobBodyVerified','globalCleanupVerified','assistantDirectTargetControl','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const observed=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
test('next instruction withdraws the currently standing decision once with the existing actor',async()=>{
 const guide=read('next-step.md').toString();for(const text of ['撤销当前决定','确认并写入这处决定','一次','undecided','不选择第二处','WB08-验收员'])assert.ok(guide.includes(text));
 const decision=await import(pathToFileURL(resolve(root,'desktop/shared/decision-contract.ts')).href);assert.equal(decision.SENSITIVE_DECISION_REVOKE_KIND,'revoke');assert.equal(decision.SENSITIVE_DECISION_UNDECIDED,'undecided');
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseReviewActionsPanel.tsx'),'utf8');assert.ok(ui.includes("revokes: kind === 'revoke' ? entry.seq : null"));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('逐项确认窗口回读confirm')&&docs.includes('输入框操作人不等于日志actor字段已核'));
});
