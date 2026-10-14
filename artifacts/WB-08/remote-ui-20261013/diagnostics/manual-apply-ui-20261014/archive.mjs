import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const assets=[['manual-rule-summary.png','7f3a3c69-f52e-4a8b-bc63-5021cfd489c0'],['manual-question-answer-draft.png','243114d2-f6f3-4e25-99e9-818d57bfc713']].map(([path,id])=>{
 const sourcePath=`C:/Users/29628/AppData/Local/Temp/codex-clipboard-${id}.png`,raw=readFileSync(sourcePath),out=resolve(dir,path);
 assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
 return {sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true};
});
const receipt={schemaVersion:1,scope:'received-active-manual-rule-and-visible-one-place-address-replacement-in-manual-draft',assets,
 ruleUi:{ruleId:'rule-000001',materialId:'3cc4a070-1f95-4070-accd-11f6f4d92e53',start:40,end:43,scopeLabel:'仅本处',token:'【地址1】',hitCount:1,inForce:true,revokeButtonVisible:true,digestIsTruncated:true},
 manualStatsUi:{materialCount:4,ruleCount:1,activeRuleCount:1,revokedRuleCount:0,hitCount:1,replacedChars:3,draftChars:452,originalChars:450,documentDraftChars:[105,153,136,58]},
 questionAnswerDraftUi:{draftChars:136,replacedHitCount:1,replacedOriginalChars:3,plainChars:131,tokenChars:5,actualReplacement:'【地址1】',previousOriginal:'长安镇'},
 noSelectionMessageShown:true,planCardAbsent:true,sourceClearsPlanAndSelectionAfterApply:true,
 manualRuleAppliedUiVerified:true,manualDraftReplacementUiVerified:true,appliedUiCountsMatchPriorPrediction:true,
 nextExpectedIfRuleRevoked:{status:'prediction-not-target-measurement',ruleCount:1,activeRuleCount:0,revokedRuleCount:1,hitCount:0,replacedChars:0,draftChars:450,questionAnswerDraftChars:134,questionAnswerOriginalRestored:'长安镇',revokedRuleRetained:true},
 rawManualApplicationVerified:false,fullRuleDigestVerified:false,rawSourceBindingVerified:false,manualAuditVerified:false,ruleRevokedUiVerified:false,finalIntegratedPreviewVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'retain-actor-revoke-rule-000001-once-and-capture-rule-summary-withdrawn-row-and-restored-question-answer-draft'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(assets.map(({path,bytes,sha256,width,height})=>({path,bytes,sha256,width,height}))));
