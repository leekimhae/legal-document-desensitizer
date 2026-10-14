import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),sha=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(read('receipt.json'));
test('pre-group review original retains measured bytes hash and full dimensions',()=>{
 const raw=read('review-before-group.png');assert.equal(raw.length,534272);assert.equal(sha(raw),'d38ef675f67af316ee262fc32fab044ad2f689708f470d9de649133b801dacf9');
 assert.equal(raw.readUInt32BE(16),2363);assert.equal(raw.readUInt32BE(20),1301);assert.equal(receipt.sourceAndCopyByteEqual,true);
 assert.equal(receipt.asset.bytes,raw.length);assert.equal(receipt.asset.sha256,sha(raw));
});
test('readable scan and visible grouping control coexist with the recorded upper review error',()=>{
 assert.equal(receipt.workspaceLabelVisible,'WB08-正文修复正例');assert.equal(receipt.visibleWorkspaceIdPrefix,'6c0b6283');
 assert.equal(receipt.reviewPanel.errorCode,'SENSITIVE_REVIEW_INPUT_INVALID');assert.equal(receipt.reviewPanel.readOnlyValidityPending,true);
 assert.equal(receipt.actionsPanel.scanResultReadableUi,true);assert.equal(receipt.actionsPanel.stateText,'识别已有结果，尚无可读取的分组回执。');
 assert.equal(receipt.actionsPanel.generateButtonVisible,true);assert.equal(receipt.actionsPanel.generateButtonText,'生成初始跨文件分组');assert.equal(receipt.actionsPanel.groupTableDisplayed,false);
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.positiveReviewBeforeGroupObservation.groupReceiptReadableUi,false);
 assert.equal(observed.positiveReviewBeforeGroupObservation.reviewErrorCode,'SENSITIVE_REVIEW_INPUT_INVALID');
});
test('a missing readable group view proves neither corruption user history nor acceptance',()=>{
 for(const flag of ['rawWorkspaceIdentityVerified','corruptReceiptConfirmed','actualSchemaFailureConfirmed','newProductFailureConfirmed','userNeverClickedGenerateConfirmed','generateExecutionConfirmed','groupReceiptVerified','lawyerConfirmed','rawSourceJobBodyVerified','globalCleanupVerified','assistantDirectTargetControl','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const observed=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
test('next instruction uses the visible generate control once and captures failure rather than substituting old receipts',()=>{
 const guide=read('next-step.md').toString();assert.ok(guide.includes('生成初始跨文件分组')&&guide.includes('一次')&&guide.includes('完整模块/错误状态'));
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseReviewActionsPanel.tsx'),'utf8');assert.ok(ui.includes('识别已有结果，尚无可读取的分组回执。'));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('可读取识别但尚无可读分组')&&docs.includes('不能认定回执损坏'));
});
