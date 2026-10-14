import assert from 'node:assert/strict';import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const assets=[['manual-controls.png','c56352c3-163e-4bd4-ae7d-0ce90d28b005'],['manual-summary.png','0098159f-2edb-4f8d-ab82-1fbce6865a2d'],['manual-documents.png','82592bdd-ede9-4234-ad27-b5475129ff2a']].map(([path,id])=>{
 const sourcePath=`C:/Users/29628/AppData/Local/Temp/codex-clipboard-${id}.png`,raw=readFileSync(sourcePath),out=resolve(dir,path);assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
 return {sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true};
});
const receipt={schemaVersion:1,scope:'received-manual-controls-and-zero-rule-layer-draft',assets,
 controls:{selectedMaterialId:'16d40107-4aa5-44fd-ba5c-988df688537c',category:'id_card',scopeLabel:'仅本处',noSelection:true,tokenInputEmpty:true,actorInputEmpty:true,planButtonDisabled:true,applyButtonDisabled:true},
 stats:{materialCount:4,ruleCount:0,activeRuleCount:0,revokedRuleCount:0,hitCount:0,replacedChars:0,draftChars:450,originalChars:450,perDocumentDraftChars:[105,153,134,58]},
 manualControlsLoadedUi:true,manualOnlyDraftExplanationSourceVerified:true,originalCompanyVisible:true,
 nextSelectedMaterialId:'3cc4a070-1f95-4070-accd-11f6f4d92e53',nextSelectedText:'长安镇',nextCategory:'address',nextScopeLabel:'仅本处',nextToken:null,
 rawSourceIdentityVerified:false,finalIntegratedPreviewVerified:false,selectionPlanVerified:false,manualRuleAppliedVerified:false,manualAuditVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'select-three-character-place-in-question-answer-material-and-view-one-occurrence-plan'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(assets.map(({path,bytes,sha256,width,height})=>({path,bytes,sha256,width,height}))));
