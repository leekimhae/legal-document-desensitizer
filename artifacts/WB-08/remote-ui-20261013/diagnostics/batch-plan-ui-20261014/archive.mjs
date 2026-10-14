import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-1e46ffe0-15ae-48e3-80bf-8ddeb53f6124.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'batch-plan.png');assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'organization-confirm-batch-plan-visible-before-guided-apply',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'batch-plan.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',actorInput:'WB08-验收员',
 plan:{kind:'replace',method:'confirm',axis:'category',selectedValues:['organization'],affectedCount:1,unchangedCount:1,selectedCountDerivedFromVisibleCounts:2,
  affected:[{rowId:'16d40107-4aa5-44fd-ba5c-988df688537c#16d40107-4aa5-44fd-ba5c-988df688537c:66',stateBefore:'undecided',nextKind:'confirm',nextToken:'【企业1】'}],applyButtonDisabled:false},
 planUiReturned:true,planBeforeApplyRecorded:true,workspaceIdentityInThisImageVerified:false,rawScopeDigestVerified:false,rawPlanSnapshotVerified:false,
 batchAppliedVerified:false,postApplyCountsVerified:false,rawBatchAuditVerified:false,rawDecisionJournalVerified:false,previewVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'apply-current-plan-once-then-read-same-scope-plan-once',expectedPostApplyCountsIfNoOtherChange:{affected:0,unchanged:2}};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));
