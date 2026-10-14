import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p)),r=JSON.parse(read('receipt.json'));
test('both original revoke screenshots retain measured fingerprints',()=>{
 const pins=[['manual-revoked-summary.png',579419,'63fe90115c494415d30d0215f43c22feca0a692a949682281bee486e3d60f0d7',2271,1257],['manual-restored-draft.png',469941,'0405d2dbefed1d79bb29d5ada468a073fe7cbc5e893ab5a43fc33f3f8855cac0',2030,1290]];
 for(const [p,n,h,w,v]of pins){const b=read(p);assert.equal(b.length,n);assert.equal(createHash('sha256').update(b).digest('hex'),h);assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),v);assert.equal(r.assets.find(a=>a.path===p).sourceAndCopyByteEqual,true);}
});
test('withdrawn rule stays historical while current hits and replacement counts return to zero',()=>{
 const previous=JSON.parse(read('../manual-apply-ui-20261014/receipt.json')),s=r.manualStatsUi,q=r.questionAnswerDraftUi;
 assert.equal(r.ruleUi.ruleId,previous.ruleUi.ruleId);assert.equal(r.ruleUi.materialId,previous.ruleUi.materialId);assert.equal(r.ruleUi.retained,true);assert.equal(r.ruleUi.inForce,false);assert.equal(r.ruleUi.withdrawnRecordSeqShown,2);assert.equal(r.ruleUi.historicalRuleHitCount,1);assert.equal(s.hitCount,0);assert.equal(s.ruleCount,s.activeRuleCount+s.revokedRuleCount);assert.equal(s.draftChars,s.documentDraftChars.reduce((a,b)=>a+b,0));assert.equal(s.draftChars,previous.nextExpectedIfRuleRevoked.draftChars);assert.equal(q.originalRestored,'长安镇');assert.equal(q.draftChars,q.plainChars+q.tokenChars);assert.equal(previous.manualStatsUi.activeRuleCount,1);assert.equal(previous.ruleRevokedUiVerified,false);
 const l=JSON.parse(read('../../observed-run.json'));assert.equal(l.manualRevokeUiObservation.ruleRevokedUiVerified,true);assert.equal(l.manualApplyUiObservation.ruleRevokedUiVerified,false);
});
test('visible restored draft and record number never become raw audit session image or full acceptance proof',()=>{
 assert.equal(r.manualDraftRestoredUiVerified,true);assert.equal(r.manualApplyAndRevokeUiObserved,true);
 for(const f of ['rawManualRevokeVerified','fullRuleDigestVerified','rawSourceBindingVerified','manualAuditVerified','reopenedSessionVerified','finalIntegratedPreviewVerified','imageRegionLoadedVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(r[f],false);
 for(const f of Object.values(JSON.parse(read('../../observed-run.json')).gates))assert.equal(f,false);
});
test('next guide reads image-region state once and leaves new image work and rule writes unclaimed',()=>{
 const g=read('next-step.md').toString();for(const t of ['图片区域','一次','暂不框选','暂不生成','不重新应用'])assert.ok(g.includes(t));
 const d=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(d.includes('长安镇撤销UI已回显：规则保留第2条撤销记录，草稿恢复450字'));
});
