import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p)),r=JSON.parse(read('receipt.json'));
test('both original application screenshots retain measured fingerprints',()=>{
 const pins=[['manual-rule-summary.png',566491,'3cddd6765a6279c8a32ae11b8525c4addc578572ec5121501c7611289a225c73',2351,1286],['manual-question-answer-draft.png',474154,'c1976c4fcbceaa4f710f562bfa9abffbd29b7cfba94a82d47d16ecb82796731c',2318,1292]];
 for(const [p,n,h,w,v]of pins){const b=read(p);assert.equal(b.length,n);assert.equal(createHash('sha256').update(b).digest('hex'),h);assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),v);assert.equal(r.assets.find(a=>a.path===p).sourceAndCopyByteEqual,true);}
});
test('actual rule and rendered draft close prior plan prediction without overwriting its historical unapplied state',()=>{
 const previous=JSON.parse(read('../manual-plan-detail-ui-20261014/receipt.json')),s=r.manualStatsUi,q=r.questionAnswerDraftUi;
 assert.equal(r.ruleUi.ruleId,'rule-000001');assert.equal(r.ruleUi.materialId,previous.planUi.materialId);assert.equal(r.ruleUi.start,previous.planUi.start);assert.equal(r.ruleUi.end,previous.planUi.end);assert.equal(r.ruleUi.token,previous.planUi.token);
 assert.equal(s.ruleCount,s.activeRuleCount+s.revokedRuleCount);assert.equal(s.draftChars,s.documentDraftChars.reduce((a,b)=>a+b,0));assert.equal(s.draftChars,previous.nextExpectedIfSingleRuleApplied.draftChars);assert.equal(q.actualReplacement,r.ruleUi.token);assert.equal(q.draftChars,q.plainChars+q.tokenChars);assert.equal(q.tokenChars,Array.from(q.actualReplacement).length);assert.equal(s.documentDraftChars[2],q.draftChars);assert.equal(previous.manualStatsUi.ruleCount,0);assert.equal(previous.manualRuleAppliedVerified,false);
 const l=JSON.parse(read('../../observed-run.json'));assert.equal(l.manualApplyUiObservation.manualRuleAppliedUiVerified,true);assert.equal(l.manualPlanDetailUiObservation.manualRuleAppliedVerified,false);
});
test('UI replacement and next revoke prediction remain separate from raw audit final preview and whole acceptance',()=>{
 assert.equal(r.manualRuleAppliedUiVerified,true);assert.equal(r.manualDraftReplacementUiVerified,true);assert.equal(r.ruleUi.digestIsTruncated,true);assert.equal(r.nextExpectedIfRuleRevoked.status,'prediction-not-target-measurement');assert.equal(r.nextExpectedIfRuleRevoked.ruleCount,1);assert.equal(r.nextExpectedIfRuleRevoked.activeRuleCount,0);assert.equal(r.nextExpectedIfRuleRevoked.draftChars,450);
 for(const f of ['rawManualApplicationVerified','fullRuleDigestVerified','rawSourceBindingVerified','manualAuditVerified','ruleRevokedUiVerified','finalIntegratedPreviewVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(r[f],false);
 for(const f of Object.values(JSON.parse(read('../../observed-run.json')).gates))assert.equal(f,false);
});
test('next guide targets one existing rule revoke and retains error and historical rule boundaries',()=>{
 const g=read('next-step.md').toString();for(const t of ['rule-000001','撤销这一条','一次','总数仍1','450','134','不重复撤销','规则行保留','暂不重新应用'])assert.ok(g.includes(t));
 const d=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(d.includes('长安镇规则应用UI已回显：1在效/1命中/452字；撤销待验'));
});
