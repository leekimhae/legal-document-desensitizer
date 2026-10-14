import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),sha=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(read('receipt.json'));
test('new scan UI preserves full source PNG bytes and dimensions',()=>{
 const raw=read('scan-result.png');assert.equal(raw.length,824949);assert.equal(sha(raw),'db2cfa45913b9e2dd08d4a5afb26f268d41de05e6beada395b7c06eecada28b5');
 assert.equal(raw.readUInt32BE(16),2361);assert.equal(raw.readUInt32BE(20),1286);assert.equal(receipt.sourceAndCopyByteEqual,true);
 assert.equal(receipt.asset.bytes,raw.length);assert.equal(receipt.asset.sha256,sha(raw));
});
test('current four-material UI contains two preliminary names in one material and no lawyer approval',()=>{
 assert.equal(receipt.uiStateText,'当前识别：4 份材料，2 处建议。');assert.equal(receipt.uiReceiptDisplayedAsCurrent,true);
 assert.equal(receipt.materialCount,4);assert.equal(receipt.suggestionCount,2);assert.equal(receipt.selectedCategoryCount,12);
 assert.deepEqual(receipt.rows,[{materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',suggestedToken:'【企业1】',evidenceText:'已校验'},
 {materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',suggestedToken:'【企业2】',evidenceText:'已校验'}]);
 assert.equal(receipt.lawyerConfirmed,false);assert.equal(receipt.crossFileResolutionCovered,false);assert.equal(receipt.allTwelveCategoriesTested,false);
});
test('matching fixed OCR names cannot bind the new raw material job or prove overall acceptance',()=>{
 const oracle=JSON.parse(readFileSync(resolve(root,'tests/fixtures/WB-04/synthetic-small-scan.json'),'utf8'));
 assert.equal(oracle.content.flat().filter(line=>line==='当事人：星河公司').length,2);
 assert.equal(receipt.fixedScanOracleContainsTwoMatchingNames,true);assert.equal(receipt.oracleDoesNotBindNewMaterialOrJob,true);
 for(const flag of ['workspaceIdentityVisibleInThisImage','saveSequenceIndependentlyVerified','rawPolicyScanReceiptReceived','materialIdToOriginalFileBound','newRawRouteSourceJobBodyVerified','groupReceiptVerified','assistantDirectTargetControl','unsavedDefaultPolicyPathAccepted','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.positiveScanUiObservation.materialCount,4);assert.equal(observed.positiveScanUiObservation.suggestionCount,2);
 for(const flag of Object.values(observed.gates))assert.equal(flag,false);
});
test('next instructions load review before generating grouping and retain prior unpassed scopes',()=>{
 const guide=read('next-step.md').toString();assert.ok(guide.indexOf('读取本案复核数据')<guide.indexOf('生成初始跨文件分组'));
 for(const phrase of ['03 律师复核','分组、逐项决定与批量计划','跨文件分组与冲突'])assert.ok(guide.includes(phrase));
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseReviewActionsPanel.tsx'),'utf8');for(const phrase of ['读取本案复核数据','生成初始跨文件分组'])assert.ok(ui.includes(phrase));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('识别窗口返回4份材料、2处建议'));
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
