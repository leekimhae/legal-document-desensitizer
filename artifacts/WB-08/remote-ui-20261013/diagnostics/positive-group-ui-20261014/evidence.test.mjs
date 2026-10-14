import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('initial grouping image retains original bytes hash and full dimensions',()=>{
 const raw=read('group-result.png');assert.equal(raw.length,498644);
 assert.equal(createHash('sha256').update(raw).digest('hex'),'4f9a3095ef2678396c35a46a33a55d841f7df23358d1a3dfabd96f6965dad793');
 assert.equal(raw.readUInt32BE(16),2391);assert.equal(raw.readUInt32BE(20),1296);
 assert.equal(receipt.sourceAndCopyByteEqual,true);assert.equal(receipt.asset.bytes,raw.length);
});
test('group completion and pending current item are separately recorded',()=>{
 assert.equal(receipt.grouping.entityCount,1);assert.equal(receipt.grouping.conflictCount,0);assert.equal(receipt.grouping.completedUi,true);
 assert.equal(receipt.grouping.selectedCategory,'name');assert.equal(receipt.grouping.visibleTableRows,0);
 assert.equal(receipt.selectedReview.materialId,'16d40107-4aa5-44fd-ba5c-988df688537c');assert.equal(receipt.selectedReview.categoryId,'organization');
 assert.equal(receipt.selectedReview.suggestedToken,'【企业1】');assert.equal(receipt.selectedReview.decisionState,'undecided');
 assert.equal(receipt.selectedReview.actorEmpty,true);assert.equal(receipt.selectedReview.writeButtonDisabled,true);
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.positiveGroupUiObservation.completedUi,true);
 assert.equal(observed.positiveReviewBeforeGroupObservation.groupReceiptReadableUi,false);
});
test('window completion does not prove raw identity decisions coverage or acceptance',()=>{
 for(const flag of ['workspaceIdentityInThisImageVerified','upperReviewErrorClearedVerified','rawGroupReceiptVerified','groupingRebindTested','crossFileResolutionCovered','itemDecisionWriteVerified','lawyerConfirmed','rawPolicyScanReceiptVerified','rawSourceJobBodyVerified','globalCleanupVerified','assistantDirectTargetControl','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const observed=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
test('guidance uses category filter and actor gate with only one current decision',()=>{
 const guide=read('next-step.md').toString();for(const text of ['organization','WB08-验收员','确认并写入这处决定','一次','不继续确认第二处'])assert.ok(guide.includes(text));
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseReviewActionsPanel.tsx'),'utf8');
 assert.ok(ui.includes('item.categoryId === next')&&ui.includes('!actor.trim()'));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('初始分组窗口完成：1实体、0冲突')&&docs.includes('逐项决定尚未写入'));
 const review=JSON.parse(read('independent-review.json'));assert.equal(review.categorySwitchDoesNotChangeReviewRowOrWriteDecision,true);
});
