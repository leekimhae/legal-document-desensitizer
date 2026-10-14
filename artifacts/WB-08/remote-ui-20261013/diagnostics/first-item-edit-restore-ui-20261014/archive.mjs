import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sources=[['item-edit.png','aacca592-50c7-47da-a0c3-df1b0778a02e','edit','指定代称','【企业99】'],['item-restored-confirm.png','c308d638-c412-4265-99e2-7e876ea92d9e','confirm','确认建议',null]];
const images=sources.map(([path,id,decisionState,operation,tokenInput])=>{
 const sourcePath=`C:/Users/29628/AppData/Local/Temp/codex-clipboard-${id}.png`,raw=readFileSync(sourcePath),output=resolve(dir,path);
 assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
 return {sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true,decisionState,operation,tokenInput};
});
const receipt={schemaVersion:1,scope:'supplied-edit-and-restored-confirm-ui-pair-for-current-procurement-item',images,
 guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',contextLabel:'办公用品采购/2026年9月1日',suggestedToken:'【企业1】',actorInput:'WB08-验收员',grouping:{entityCount:1,conflictCount:0,completedUi:true},
 suppliedPairShowsEditAndConfirm:true,firstImagePriorFormatErrorBannerAbsent:true,sourceReadsSnapshotAfterSuccessfulWrite:true,
 workspaceIdentityInTheseImagesVerified:false,rawWriteSequenceVerified:false,rawDecisionJournalVerified:false,recordActorVerified:false,actualEditedTokenVerified:false,editPreviewVerified:false,
 otherItemDecisionVerified:false,batchPlanVerified:false,batchApplicationVerified:false,batchHistoryNotExecutedVerified:false,upperReviewErrorClearedVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'select-organization-in-batch-category-scope-and-read-plan-once-without-applying'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(images.map(({path,bytes,sha256,width,height})=>({path,bytes,sha256,width,height}))));
