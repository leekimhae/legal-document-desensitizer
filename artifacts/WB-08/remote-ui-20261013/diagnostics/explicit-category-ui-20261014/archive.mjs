import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const inputs=[['codex-clipboard-177f82fa-a55c-4617-858a-5f72edc515cf.png','categories.png'],
 ['codex-clipboard-8a28b639-4c04-43bc-9d2d-2b9a039685c5.png','workspace.png']];
const assets=inputs.map(([name,path])=>{
 const sourcePath=resolve('C:/Users/29628/AppData/Local/Temp',name),raw=readFileSync(sourcePath),target=resolve(dir,path);
 assert.ok(!existsSync(target));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 copyFileSync(sourcePath,target);assert.deepEqual(readFileSync(target),raw);
 return {sourcePath,path,bytes:raw.length,sha256:sha(raw),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)};
});
const receipt={schemaVersion:1,scope:'received-positive-workspace-and-category-panel-ui',sourceAndCopiesByteEqual:true,assets,
 workspace:{image:'workspace.png',label:'WB08-正文修复正例',workspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',uiIdentityVisible:true,rawWorkspaceManifestVerified:false},
 categoryPanel:{image:'categories.png',labels:['身份证号','统一社会信用代码','银行卡号','车牌号','电话','电子邮箱','姓名','企业名称','法院名称','案号','地址','银行账户'],checkedCount:12,
  saveButtonGrey:true,runButtonBlue:true,statusText:'本案还没有识别回执。',policyPersistenceVerified:false,policyReceiptReceived:false,scanReceiptVerified:false},
 scanCardInWorkspaceImage:{materialName:'synthetic-small-scan.pdf',engine:'mineru',completedAt:'2026-10-14T10:31:12.553Z',durationMs:440854,
  matchesPreviousUiTimeAndDuration:true,rawSourceJobBodyVerified:false},
 nextFlow:{scope:'explicit-saved-category-selection',temporaryUncheckedLabel:'车牌号',firstSaveEnabledCategoryCount:11,restoreLabel:'车牌号',secondSaveEnabledCategoryCount:12,
  runOnlyAfterSecondSave:true,targetCategorySaveExecuted:false,targetRecognitionExecuted:false},
 unsavedDefaultPolicyPath:{sourceConsistencyRiskRecorded:true,targetFailureReproduced:false,pathAccepted:false},
 assistantDirectTargetControl:false,runtimeIdentityBoundToSession:false,newRouteSourceJobBodyVerified:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
