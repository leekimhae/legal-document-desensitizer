import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-ff134e5d-a286-41ff-b6ab-b4b984af4fc2.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'item-confirm.png');
assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-current-procurement-item-confirm-state-after-guided-write',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'item-confirm.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',workspaceIdentityInThisImageVerified:false,
 grouping:{entityCount:1,conflictCount:0,completedUi:true,selectedCategory:'name',visibleTableRows:0},
 selectedReview:{materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',riskText:'verified',context:'合成验收单据 当事人：星河公司 事由：办公用品采购 日期：2026年9月1日',suggestedToken:'【企业1】',decisionState:'confirm',operationText:'确认建议',actorInputText:'WB08-验收员',writeButtonDisabled:false},
 uiReadbackConfirmed:true,sourceReadAfterWrite:true,rawDecisionJournalVerified:false,recordActorVerified:false,rawRowIdVerified:false,
 rawGroupReceiptVerified:false,upperReviewErrorClearedVerified:false,lawyerFormalConfirmationVerified:false,crossFileResolutionCovered:false,otherItemDecisionVerified:false,
 revokeUiTested:false,keepUiTested:false,editUiTested:false,batchUiTested:false,previewVerified:false,rawSourceJobBodyVerified:false,globalCleanupVerified:false,assistantDirectTargetControl:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'revoke-current-procurement-decision-once-and-capture-undecided-or-error'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));
