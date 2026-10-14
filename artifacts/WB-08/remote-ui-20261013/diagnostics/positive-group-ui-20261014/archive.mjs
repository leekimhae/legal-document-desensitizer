import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-22a00922-5334-44e6-9a1f-de0df8947ea3.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'group-result.png');
assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-initial-group-completed-ui-before-first-item-decision',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'group-result.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',workspaceIdentityInThisImageVerified:false,
 grouping:{stateText:'1 个实体，0 处冲突；分组已完成。',entityCount:1,conflictCount:0,completedUi:true,selectedCategory:'name',visibleTableRows:0,rebindButtonDisabled:true},
 selectedReview:{materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',riskText:'verified',context:'合成验收单据 当事人：星河公司 事由：办公用品采购 日期：2026年9月1日',suggestedToken:'【企业1】',decisionState:'undecided',operationText:'确认建议',actorEmpty:true,writeButtonDisabled:true},
 emptyNameTableConsistentWithSourceFilter:true,actorRequiredBySource:true,upperReviewPanelVisible:false,upperReviewErrorClearedVerified:false,
 rawGroupReceiptVerified:false,groupingRebindTested:false,crossFileResolutionCovered:false,itemDecisionWriteVerified:false,lawyerConfirmed:false,
 rawPolicyScanReceiptVerified:false,rawSourceJobBodyVerified:false,globalCleanupVerified:false,assistantDirectTargetControl:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'view-organization-and-confirm-current-procurement-mention-once-with-test-actor'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt.asset));
