import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),sha=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(read('receipt.json'));
test('two original PNG copies retain measured bytes hashes and full dimensions',()=>{
 const pins=[['categories.png',772998,'2899517d4f0648cdfd478a5a2bb1286d9f82495b89ccdfca0d1ac0e0bb410560',2394,1296],
 ['workspace.png',747471,'b485b1adcba41cdd6bb7feb2d770f0080ea86882c80578ffd48c6fcb821a0705',2392,1299]];
 assert.equal(receipt.assets.length,2);assert.equal(receipt.sourceAndCopiesByteEqual,true);
 for(const [path,bytes,digest,width,height] of pins){const raw=read(path),row=receipt.assets.find(r=>r.path===path);
  assert.equal(raw.length,bytes);assert.equal(sha(raw),digest);assert.equal(row.bytes,bytes);assert.equal(row.sha256,digest);
  assert.equal(raw.readUInt32BE(16),width);assert.equal(raw.readUInt32BE(20),height);assert.equal(row.width,width);assert.equal(row.height,height);}
});
test('positive-case UI identity and matching scan time are distinct from raw source/job/body identity',()=>{
 assert.equal(receipt.workspace.label,'WB08-正文修复正例');
 assert.equal(receipt.workspace.workspaceId,'6c0b6283-3d31-4ec1-addc-cdc81b1176fc');
 assert.notEqual(receipt.workspace.workspaceId,'cfea0e20-aa31-4b06-967f-53afd1ff32bf');
 assert.equal(receipt.workspace.uiIdentityVisible,true);assert.equal(receipt.workspace.rawWorkspaceManifestVerified,false);
 const previous=JSON.parse(read('../positive-parse-ui-20261014/receipt.json')).materialResults[0];
 assert.equal(receipt.scanCardInWorkspaceImage.completedAt,previous.completedAt);assert.equal(receipt.scanCardInWorkspaceImage.durationMs,previous.durationMs);
 assert.equal(receipt.scanCardInWorkspaceImage.rawSourceJobBodyVerified,false);
 const observed=JSON.parse(read('../../observed-run.json'));
 assert.equal(observed.positiveCaseCategoryObservation.workspaceId,receipt.workspace.workspaceId);
 assert.equal(observed.positiveCaseCategoryObservation.workspaceUiIdentityVerified,true);
 assert.equal(observed.positiveParseUiObservation.workspaceBindingVerified,false);
});
test('full selection and disabled save never become persisted policy or recognition completion',()=>{
 assert.equal(receipt.categoryPanel.labels.length,12);assert.equal(new Set(receipt.categoryPanel.labels).size,12);
 assert.equal(receipt.categoryPanel.checkedCount,12);assert.equal(receipt.categoryPanel.saveButtonGrey,true);assert.equal(receipt.categoryPanel.runButtonBlue,true);
 assert.equal(receipt.categoryPanel.statusText,'本案还没有识别回执。');
 for(const flag of ['policyPersistenceVerified','policyReceiptReceived','scanReceiptVerified'])assert.equal(receipt.categoryPanel[flag],false);
 assert.deepEqual(receipt.unsavedDefaultPolicyPath,{sourceConsistencyRiskRecorded:true,targetFailureReproduced:false,pathAccepted:false});
 for(const flag of ['assistantDirectTargetControl','runtimeIdentityBoundToSession','newRouteSourceJobBodyVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
});
test('explicit category path restores all twelve before scan and retains unsaved-default limitation',()=>{
 assert.equal(receipt.nextFlow.firstSaveEnabledCategoryCount,11);assert.equal(receipt.nextFlow.secondSaveEnabledCategoryCount,12);
 assert.equal(receipt.nextFlow.runOnlyAfterSecondSave,true);assert.equal(receipt.nextFlow.targetCategorySaveExecuted,false);assert.equal(receipt.nextFlow.targetRecognitionExecuted,false);
 const guide=read('next-step.md').toString();for(const phrase of ['车牌号','再点击一次','全部12类','当前还不运行识别','默认全选但从未保存'])assert.ok(guide.includes(phrase));
 const source=readFileSync(resolve(root,'desktop/renderer/src/CaseRecognitionPanel.tsx'),'utf8');for(const phrase of ['保存类别选择','运行本案识别'])assert.ok(source.includes(phrase));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes(receipt.workspace.workspaceId)&&docs.includes('显式保存类别路径'));
 const observed=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(observed.gates))assert.equal(flag,false);
});
