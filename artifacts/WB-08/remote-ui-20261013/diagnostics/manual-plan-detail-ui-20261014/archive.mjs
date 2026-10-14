import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const assets=[['manual-plan.png','0e124b7f-ef4d-451c-b26d-c919c7b80963'],['draft-first-documents.png','551d1b39-b1d7-4d73-abba-fb898c171aa5'],['draft-question-answer.png','0b39b86a-4a34-4137-9a71-234ea6baa1d8']].map(([path,id])=>{
 const sourcePath=`C:/Users/29628/AppData/Local/Temp/codex-clipboard-${id}.png`,raw=readFileSync(sourcePath),out=resolve(dir,path);
 assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
 return {sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true};
});
const receipt={schemaVersion:1,scope:'received-one-occurrence-manual-address-plan-and-unapplied-manual-drafts',assets,
 planUi:{materialId:'3cc4a070-1f95-4070-accd-11f6f4d92e53',start:40,end:43,length:3,selectedText:'长安镇',categoryLabel:'地址',scopeLabel:'仅本处',paragraphCount:1,pageDeclared:false,token:'【地址1】',sameTextTokenExists:false,suggestedFrom:'minted-lowest-unoccupied-ordinal',lawyerEditedSuggestion:false,affectedMaterialCount:1,hitCount:1,replacedChars:3,enumeratedChars:3,engineChars:3,sourceDocumentChars:134,sourceDocumentParagraphs:4},
 manualStatsUi:{materialCount:4,ruleCount:0,activeRuleCount:0,revokedRuleCount:0,hitCount:0,replacedChars:0,draftChars:450,originalChars:450,documentDraftChars:[105,153,134,58]},
 planDetailsUiVerified:true,planTokenUiVerified:true,planReachUiVerified:true,planCountsUiConsistent:true,manualDraftStillContainsOriginalSelection:true,
 nextExpectedIfSingleRuleApplied:{status:'prediction-not-target-measurement',ruleCount:1,activeRuleCount:1,revokedRuleCount:0,hitCount:1,replacedChars:3,token:'【地址1】',tokenChars:5,draftChars:452,questionAnswerDraftChars:136},
 rawPlanReceiptVerified:false,rawSourceBindingVerified:false,manualRuleAppliedVerified:false,manualAuditVerified:false,finalIntegratedPreviewVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'keep-current-selection-and-actor-apply-once-then-capture-returned-summary-rule-and-question-answer-draft'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(assets.map(({path,bytes,sha256,width,height})=>({path,bytes,sha256,width,height}))));
