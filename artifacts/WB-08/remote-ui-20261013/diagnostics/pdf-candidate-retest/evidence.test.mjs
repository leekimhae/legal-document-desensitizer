import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..');
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
const report=json(join(dir,'observation.json'));
test('new screenshot is preserved and bound to its source digest and expanded manifest',()=>{
 const row=report.screenshot,bytes=readFileSync(join(remote,row.path));
 assert.equal(bytes.length,row.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);
 assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.deepEqual(json(join(remote,'screenshot-manifest.json')).files.find(e=>e.path===row.path),row);
});
test('displayed completion is scoped to repaired normal-entry UI and preserves missing content/source/cleanup evidence',()=>{
 assert.equal(report.materialName,'text-chinese.pdf');assert.equal(report.mode,'auto');assert.equal(report.status,'UI_COMPLETED');
 assert.equal(report.completedAt,'2026-10-13T13:42:37.380Z');assert.equal(report.durationMs,73348);
 assert.deepEqual(report.displayedSamplePages,[1]);assert.equal(report.displayedSampleReason,'抽样文字质量通过');
 assert.equal(report.displayedFinalEngine,'MarkItDown');assert.equal(report.displayedEngineVersion,'0.1.7');assert.equal(report.displayedEngineDurationMs,34193);assert.equal(report.routeHistoryCount,3);
 assert.equal(report.userConfirmation.normalEntry,'start-portable.cmd');assert.equal(report.userConfirmation.repairAppliedReported,true);
 assert.equal(report.candidate.productSourceCommit,'e51b9c7b851629e024192df327c85ce16019ff7a');assert.equal(report.candidate.targetHashReceiptReceived,false);
 for(const key of ['rawRouteReceived','outputContentVerified','targetRepairReceiptReceived','target879CleanupReceiptReceived','cleanupVerified','offlineVerified','cleanEnvironmentVerified','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(report[key],false,key);
 for(const key of ['workspaceId','materialId','sourceSha256','routeJobId'])assert.equal(report[key],null,key);
});
test('current status advances while immutable original failure and gates remain scoped',()=>{
 const run=json(join(remote,'observed-run.json'));
 assert.equal(run.status,'BLOCKED_SCAN_OCR');assert.equal(run.localActions.targetCandidateRetested,true);
 assert.equal(run.currentCandidateObservation.status,'TEXT_PDF_UI_COMPLETED');assert.equal(run.currentCandidateObservation.targetIdentityVerified,true);
 assert.equal(run.currentCandidateObservation.ocrStatus,'UI_FAILED');
 assert.equal(run.failure.errorCode,'TRANSPORT_ERROR');assert.equal(run.steps.find(e=>e.id==='text-pdf-route').status,'FAILED');assert.match(run.resultsScope,/Historical original unpatched/);
 for(const gate of Object.values(run.gates))assert.equal(gate,false);
 const record=readFileSync(resolve(remote,'../../../docs/verification/WB-08-验收.md'),'utf8');
 assert.match(record,/73,348/);assert.match(record,/34,193/);assert.match(record,/普通入口/);assert.match(record,/截图.*正文|正文.*未/);
});
