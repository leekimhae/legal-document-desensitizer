import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-84a400aa-9268-4f71-bee9-af475f583f22.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'item-revoke.png');
assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-procurement-item-undecided-readback-after-guided-revoke',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'item-revoke.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',workspaceIdentityInThisImageVerified:false,
 selectedReview:{materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',riskText:'verified',context:'合成验收单据 当事人：星河公司 事由：办公用品采购 日期：2026年9月1日',suggestedToken:'【企业1】',decisionState:'undecided',operationText:'撤销当前决定',actorInputText:'WB08-验收员',writeButtonDisabled:true},
 revokeReadbackMatchesExpected:true,disabledRevokeMatchesContract:true,rawDecisionJournalVerified:false,rawRevokeRecordVerified:false,recordActorVerified:false,rawRowIdVerified:false,
 batchUi:{operation:'批量替换',method:'接受建议代称',scopeAxis:'类别',visibleOption:'organization',scopeSelected:false,planButtonDisabled:true,executed:false},
 upperReviewErrorClearedVerified:false,lawyerFormalConfirmationVerified:false,crossFileResolutionCovered:false,otherItemDecisionVerified:false,
 keepUiTested:false,editUiTested:false,previewVerified:false,rawSourceJobBodyVerified:false,globalCleanupVerified:false,assistantDirectTargetControl:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'keep-original-current-procurement-item-once-and-capture-keep-or-error'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));
