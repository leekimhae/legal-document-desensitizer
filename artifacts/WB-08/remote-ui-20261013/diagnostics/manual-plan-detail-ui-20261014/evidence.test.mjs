import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p)),r=JSON.parse(read('receipt.json'));
test('three original plan and draft screenshots retain measured fingerprints',()=>{
 const pins=[['manual-plan.png',769921,'c66680d9239ca9666193d1d2f8a38e9703fb304cf88195b3f679a96809d6bcf2',2274,1293],['draft-first-documents.png',429335,'3bc8cacd232ab73d24b89abc8182ec1ff91c979406e1957161fdf7e294520a0f',2262,1297],['draft-question-answer.png',472329,'3c63de3f860569addeb92e51c776914eb34d79edaef64b6c9880dfc571ce0aa5',2234,1246]];
 for(const [p,n,h,w,v]of pins){const b=read(p);assert.equal(b.length,n);assert.equal(createHash('sha256').update(b).digest('hex'),h);assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),v);assert.equal(r.assets.find(a=>a.path===p).sourceAndCopyByteEqual,true);}
});
test('actual displayed single-place plan closes its counts while prior cropped observation remains historical',()=>{
 const p=r.planUi;assert.equal(p.selectedText,'长安镇');assert.equal(p.end-p.start,Array.from(p.selectedText).length);assert.equal(p.token,'【地址1】');assert.equal(p.scopeLabel,'仅本处');assert.equal(p.affectedMaterialCount,1);assert.equal(p.hitCount,1);assert.equal(p.replacedChars,p.enumeratedChars);assert.equal(p.enumeratedChars,p.engineChars);assert.equal(p.engineChars,3);assert.equal(p.pageDeclared,false);
 const l=JSON.parse(read('../../observed-run.json'));assert.equal(l.manualPlanControlsUiObservation.planDetailsVerified,false);assert.equal(l.manualPlanDetailUiObservation.planDetailsUiVerified,true);assert.equal(l.manualPlanDetailUiObservation.manualRuleAppliedVerified,false);
});
test('zero-rule drafts and predicted longer token never become target application or full acceptance claims',()=>{
 const s=r.manualStatsUi,e=r.nextExpectedIfSingleRuleApplied;assert.equal(s.ruleCount,0);assert.equal(s.documentDraftChars.reduce((a,b)=>a+b,0),s.draftChars);assert.equal(s.draftChars,450);assert.equal(e.status,'prediction-not-target-measurement');assert.equal(e.tokenChars,Array.from(e.token).length);assert.equal(e.draftChars,s.draftChars-r.planUi.replacedChars+e.tokenChars);assert.equal(e.questionAnswerDraftChars,134-3+5);
 for(const f of ['rawPlanReceiptVerified','rawSourceBindingVerified','manualRuleAppliedVerified','manualAuditVerified','finalIntegratedPreviewVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(r[f],false);
 for(const f of Object.values(JSON.parse(read('../../observed-run.json')).gates))assert.equal(f,false);
});
test('next guide allows exactly one existing-plan application and preserves error and audit boundaries',()=>{
 const g=read('next-step.md').toString();for(const t of ['确认并写入规则','一次','452','136','不重复写入','暂不撤销规则','不用表单actor证明审计'])assert.ok(g.includes(t));
 const d=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(d.includes('长安镇单处计划已显示：地址1、1材料1处3字；规则尚未写入'));
});
