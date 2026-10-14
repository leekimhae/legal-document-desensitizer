import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('keep image retains original bytes hash and dimensions',()=>{
 const raw=read('item-keep.png');assert.equal(raw.length,453448);assert.equal(createHash('sha256').update(raw).digest('hex'),'878a1726f240171bb758d26a877169b00024e2f306131bed7c7a868479d3de10');
 assert.equal(raw.readUInt32BE(16),2362);assert.equal(raw.readUInt32BE(20),1289);assert.equal(receipt.sourceAndCopyByteEqual,true);
});
test('same procurement item keep is separate from historical undecided and unused batch',()=>{
 const prior=JSON.parse(read('../first-item-revoke-ui-20261014/receipt.json'));assert.equal(prior.selectedReview.decisionState,'undecided');
 assert.equal(receipt.selectedReview.context,prior.selectedReview.context);assert.equal(receipt.selectedReview.decisionState,'keep');assert.equal(receipt.keepReadbackMatchesExpected,true);
 assert.equal(receipt.batchScopeSelected,false);assert.equal(receipt.batchExecuted,false);
 const ledger=JSON.parse(read('../../observed-run.json'));assert.equal(ledger.firstItemKeepUiObservation.currentDecision,'keep');assert.equal(ledger.firstItemRevokeUiObservation.currentDecision,'undecided');
});
test('keep UI result does not verify preview raw journal other row or whole acceptance',()=>{
 for(const flag of ['workspaceIdentityInThisImageVerified','rawDecisionJournalVerified','recordActorVerified','rawRowIdVerified','keepPreviewVerified','otherItemDecisionVerified','editUiTested','upperReviewErrorClearedVerified','lawyerFormalConfirmationVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const ledger=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(ledger.gates))assert.equal(flag,false);
});
test('edit instruction uses a valid test token and restores confirm only after a captured successful edit',async()=>{
 const contract=await import(pathToFileURL(resolve(root,'desktop/shared/decision-contract.ts')).href);assert.equal(contract.sensitiveDecisionTokenSchema.safeParse('【企业99】').success,true);
 const guide=read('next-step.md').toString();for(const text of ['指定代称','【企业99】','仅在第2步没有报错且回读edit后','截图A','截图B','停止后续操作'])assert.ok(guide.includes(text));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('同一处保留窗口回读keep')&&docs.includes('保留预览仍待核'));
});
