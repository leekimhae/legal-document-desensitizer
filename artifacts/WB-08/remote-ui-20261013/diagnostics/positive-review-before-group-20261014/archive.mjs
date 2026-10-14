import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-0d940726-78be-41fe-86fe-3565f9be0346.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'review-before-group.png');assert.ok(!existsSync(output));
assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-positive-review-with-readable-scan-but-no-readable-group',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'review-before-group.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 workspaceLabelVisible:'WB08-正文修复正例',visibleWorkspaceIdPrefix:'6c0b6283',guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',rawWorkspaceIdentityVerified:false,
 reviewPanel:{errorCode:'SENSITIVE_REVIEW_INPUT_INVALID',message:'发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。',readOnlyValidityPending:true},
 actionsPanel:{scanResultReadableUi:true,stateText:'识别已有结果，尚无可读取的分组回执。',loadButtonVisible:true,generateButtonVisible:true,generateButtonText:'生成初始跨文件分组',groupTableDisplayed:false},
 preconditionExplanationConsistentWithSource:true,corruptReceiptConfirmed:false,actualSchemaFailureConfirmed:false,newProductFailureConfirmed:false,
 userNeverClickedGenerateConfirmed:false,generateExecutionConfirmed:false,groupReceiptVerified:false,lawyerConfirmed:false,
 nextAction:'click-generate-once-and-capture-result',rawSourceJobBodyVerified:false,globalCleanupVerified:false,
 assistantDirectTargetControl:false,functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
