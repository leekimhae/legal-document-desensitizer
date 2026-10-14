import assert from 'node:assert/strict';import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const assets=[['selection-pending.png','d4e405f0-902e-4fac-a69e-ad63586b165e',false],['plan-controls-ready.png','6da72add-7df9-4728-88ca-51946e0a3523',true]].map(([path,id,buttonsAppearEnabled])=>{
 const sourcePath=`C:/Users/29628/AppData/Local/Temp/codex-clipboard-${id}.png`,raw=readFileSync(sourcePath),out=resolve(dir,path);assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
 return {sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true,buttonsAppearEnabled};
});
const receipt={schemaVersion:1,scope:'correct-manual-selection-pending-and-ready-controls-with-plan-detail-cropped',assets,
 controls:{materialId:'3cc4a070-1f95-4070-accd-11f6f4d92e53',selectedText:'长安镇',start:40,end:43,category:'address',scopeLabel:'仅本处',tokenInputEmpty:true,actorInput:'WB08-验收员'},
 userReport:{planButtonClicked:true,waitAtPendingImage:'less-than-one-minute',directClickOrElapsedTimeVerified:false},
 manualStats:{ruleCount:0,activeRuleCount:0,revokedRuleCount:0,hitCount:0,replacedChars:0,draftChars:450},
 sourceNoSelectionLabelMeansNoPlan:true,selectionMatchesThreeCharacters:true,planExistenceConsistentWithEnabledApply:true,
 rawBusyCauseVerified:false,hungRequestConfirmed:false,productFailureConfirmed:false,planDetailsVerified:false,planTokenVerified:false,planReachVerified:false,
 manualRuleAppliedVerified:false,rawSourceBindingVerified:false,manualAuditVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'scroll-to-existing-plan-card-and-capture-details-without-generating-or-applying-again'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(assets.map(({path,bytes,sha256,width,height})=>({path,bytes,sha256,width,height}))));
