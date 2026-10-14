import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const assets=[['manual-revoked-summary.png','5a92c52b-3ebf-4cd3-ad92-4c31a3f96db0'],['manual-restored-draft.png','e77d6044-ba7e-4767-b7de-f061e44596a1']].map(([path,id])=>{
 const sourcePath=`C:/Users/29628/AppData/Local/Temp/codex-clipboard-${id}.png`,raw=readFileSync(sourcePath),out=resolve(dir,path);
 assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
 return {sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true};
});
const receipt={schemaVersion:1,scope:'received-withdrawn-manual-rule-retained-and-original-question-answer-draft-restored',assets,reviewedDate:'2026-10-15',nextImageAction:'region.plan',nextImageActionIsReadOnlyComputation:true,
 ruleUi:{ruleId:'rule-000001',materialId:'3cc4a070-1f95-4070-accd-11f6f4d92e53',start:40,end:43,scopeLabel:'仅本处',token:'【地址1】',historicalRuleHitCount:1,inForce:false,retained:true,grayRow:true,struckRuleId:true,withdrawnLabel:'已撤销（第2条记录）',withdrawnRecordSeqShown:2,digestIsTruncated:true},
 manualStatsUi:{materialCount:4,ruleCount:1,activeRuleCount:0,revokedRuleCount:1,hitCount:0,replacedChars:0,draftChars:450,originalChars:450,documentDraftChars:[105,153,134,58]},
 questionAnswerDraftUi:{draftChars:134,replacedHitCount:0,replacedOriginalChars:0,plainChars:134,tokenChars:0,originalRestored:'长安镇'},
 noSelectionMessageShown:true,ruleRevokedUiVerified:true,manualDraftRestoredUiVerified:true,revokeUiCountsMatchPriorPrediction:true,manualApplyAndRevokeUiObserved:true,
 rawManualRevokeVerified:false,fullRuleDigestVerified:false,rawSourceBindingVerified:false,manualAuditVerified:false,reopenedSessionVerified:false,finalIntegratedPreviewVerified:false,imageRegionLoadedVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'compute-read-only-ocr-coordinate-suggestions-once-without-manual-rule-write-final-plan-or-safe-image-render'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(assets.map(({path,bytes,sha256,width,height})=>({path,bytes,sha256,width,height}))));
