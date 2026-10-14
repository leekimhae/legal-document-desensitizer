import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),sha=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(read('receipt.json'));
test('four original PNG copies retain byte fingerprints and full dimensions',()=>{
 const pins=[['scan.png',529463,'0f7b18b7c15461fe4e3a92438987fe8fa775c606d8d4cdae9d8364723aae7e5b',2368,1281],
 ['text-pdf.png',303995,'de3b985444f48dfcf1a1a819f1cbe50aa439c3f047964d669bbbf60e875bf888',2362,1291],
 ['txt.png',293019,'bd7cc6539c03da3e415c954dacda36ce9891265dd5f9c33f8746147712decbc9',2261,1253],
 ['docx-category-entry.png',293870,'5943aa1a88824decc4c0dd1906b64a2014c86547bf02c0e018bb8e4d59cb391d',2222,1149]];
 assert.equal(receipt.assets.length,4);assert.equal(receipt.sourceAndCopiesByteEqual,true);
 for(const [path,bytes,digest,width,height] of pins){const raw=read(path),row=receipt.assets.find(r=>r.path===path);
  assert.equal(raw.length,bytes);assert.equal(sha(raw),digest);assert.equal(raw.readUInt32BE(16),width);assert.equal(raw.readUInt32BE(20),height);
  assert.equal(row.bytes,bytes);assert.equal(row.sha256,digest);assert.equal(row.width,width);assert.equal(row.height,height);}
});
test('all four latest cards complete while intermediate pending cards remain neither failures nor final state',()=>{
 const expected=[['synthetic-small-scan.pdf','mineru','2026-10-14T10:31:12.553Z',440854,403522],
 ['text-chinese.pdf','markitdown','2026-10-14T11:22:56.440Z',66902,32472],
 ['doc-08.txt','markitdown','2026-10-14T11:23:49.415Z',34110,32424],
 ['docx-structure.docx','markitdown','2026-10-14T11:25:10.170Z',34002,32318]];
 assert.equal(receipt.materialResults.length,4);
 for(const [name,engine,time,total,attempt] of expected){const row=receipt.materialResults.find(r=>r.materialName===name);
  assert.equal(row.uiStatus,'completed');assert.equal(row.mode,'auto');assert.equal(row.finalEngine,engine);assert.equal(row.completedAt,time);assert.equal(row.durationMs,total);assert.equal(row.attemptMs,attempt);assert.equal(row.routeHistoryCount,1);}
 assert.deepEqual(receipt.intermediatePendingCards,[{image:'text-pdf.png',materialName:'doc-08.txt'},{image:'txt.png',materialName:'docx-structure.docx'}]);
 const ocr=receipt.materialResults[0];assert.deepEqual(ocr.ocrPageCharacters,[49,45]);assert.equal(ocr.ocrCharacters,94);assert.deepEqual(ocr.scoredBlocks,[12,12]);
 assert.equal(ocr.tokenProbabilityIsHumanAccuracy,false);assert.equal(receipt.performanceAcceptance,false);
});
test('cropped result cards never prove new-case runtime source/job/body or overall acceptance',()=>{
 assert.equal(receipt.workspaceLabel,null);assert.equal(receipt.workspaceId,null);
 for(const flag of ['currentPositiveWorkspaceBindingVerified','normalEntryIdentityVerifiedForTheseImages','patchedRuntimeIdentityBoundToThisSession','newRouteSourceJobAndBodyVerified','actualTargetControl','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready','globalCleanupVerified'])assert.equal(receipt[flag],false);
 const observed=JSON.parse(read('../../observed-run.json'));
 assert.equal(observed.positiveParseUiObservation.workspaceBindingVerified,false);assert.equal(observed.positiveParseUiObservation.latestCompletedMaterialCount,4);
 for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
test('category load is the next read-only action and current docs retain unresolved identity/raw scope',()=>{
 assert.equal(receipt.categoryPanel.loadButtonText,'读取类别与本案识别状态');assert.equal(receipt.categoryPanel.categoryListExpanded,false);
 assert.equal(receipt.categoryPanel.savedPolicyVerified,false);assert.equal(receipt.categoryPanel.scanReceiptVerified,false);
 const guide=read('next-step.md').toString();assert.ok(guide.includes('工作区编号')&&guide.includes('保存按钮')&&guide.includes('读取类别与本案识别状态'));
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseRecognitionPanel.tsx'),'utf8');assert.ok(ui.includes('读取类别与本案识别状态'));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('四份材料最新解析卡片均完成')&&docs.includes('新案身份及本次原始route/source/job/正文仍待核'));
});
