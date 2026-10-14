import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('format refusal image retains measured original fingerprint and dimensions',()=>{
 const raw=read('edit-format-refusal.png');assert.equal(raw.length,511522);assert.equal(createHash('sha256').update(raw).digest('hex'),'20fc4efacd4406178a59859d7678a2c5d30015ff353410cadf380a7a04be4390');
 assert.equal(raw.readUInt32BE(16),2380);assert.equal(raw.readUInt32BE(20),1285);assert.equal(receipt.sourceAndCopyByteEqual,true);
 assert.equal(receipt.selectedReview.tokenInputText,'企业99');assert.equal(receipt.selectedReview.decisionState,'keep');assert.equal(receipt.error.code,'INVALID_REQUEST');
});
test('actual shared token schema rejects the visible input and accepts the full requested token',async()=>{
 const contract=await import(pathToFileURL(resolve(root,'desktop/shared/decision-contract.ts')).href);
 assert.equal(contract.sensitiveDecisionTokenSchema.safeParse('企业99').success,false);assert.equal(contract.sensitiveDecisionTokenSchema.safeParse('【企业99】').success,true);
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseReviewActionsPanel.tsx'),'utf8');assert.ok(ui.includes("token: kind === 'edit' ? token.trim() : null"));
 assert.equal(receipt.inputFormatConsistentWithRequestRefusal,true);
});
test('an input refusal is not accepted edit raw no-write proof or whole acceptance',()=>{
 for(const flag of ['exactRequestPayloadVerified','rawNoAppendVerified','rawDecisionJournalVerified','workspaceIdentityInThisImageVerified','editAcceptedUi','correctedInputRetested','restoreConfirmExecuted','productFailureConfirmed','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const ledger=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(ledger.gates))assert.equal(flag,false);
 assert.equal(ledger.editTokenFormatRefusalObservation.errorCode,'INVALID_REQUEST');assert.equal(ledger.firstItemKeepUiObservation.currentDecision,'keep');
});
test('next guide replaces the entire input and conditions restore on a successful edit',()=>{
 const guide=read('next-step.md').toString();for(const text of ['Ctrl+A','【企业99】','一次','仅此成功后','停在该步','不恢复确认'])assert.ok(guide.includes(text));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('指定代称输入缺【】被拒绝')&&docs.includes('不把这次拒绝记为合法edit通过'));
});
