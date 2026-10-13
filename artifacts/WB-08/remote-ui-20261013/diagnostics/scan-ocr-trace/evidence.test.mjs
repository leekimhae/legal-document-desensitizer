import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..');const json=path=>JSON.parse(readFileSync(path,'utf8'));const receipt=json(join(dir,'receipt.json'));
test('three raw trace sources and screenshot retain exact digests and ordered sequences',()=>{
 assert.deepEqual(receipt.files.map(e=>[e.records,e.bytes]),[[597,88568],[176,26276],[1072,159847]]);
 for(const row of receipt.files){const bytes=readFileSync(join(dir,row.path));assert.equal(bytes.length,row.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);const events=bytes.toString('utf8').trimEnd().split('\n').map(JSON.parse);assert.deepEqual(events.map(e=>e.sequence),events.map((_,n)=>n+1));assert.equal(events.length,row.records);}
 const image=receipt.screenshot,bytes=readFileSync(join(remote,image.path));assert.equal(bytes.length,343373);assert.equal(createHash('sha256').update(bytes).digest('hex'),image.sha256);assert.deepEqual(json(join(remote,'screenshot-manifest.json')).files.find(e=>e.path===image.path),image);
});
test('third trace identifies initialization failure before any rendering and keeps the root cause unknown',()=>{
 const rows=readFileSync(join(dir,'trace-3.jsonl'),'utf8').trimEnd().split('\n').map(JSON.parse),ocr=rows.filter(e=>e.program==='MineruHost'&&e.instanceId===271);
 assert.equal(ocr.find(e=>e.event==='prepared').jobId,receipt.ocr.jobId);assert.deepEqual(ocr.filter(e=>e.source==='worker'&&e.event==='progress').map(e=>e.stage),['starting','checking','loading-model']);
 assert.equal(receipt.ocr.millisecondsAfterLoadingStage,658);assert.equal(receipt.ocr.phase,'initialization-before-rendering');assert.equal(receipt.ocr.rootCause,null);assert.equal(receipt.ocr.exit.exitCode,2);assert.equal(receipt.ocr.exit.stderrBytes,0);assert.equal(receipt.ocr.exit.treeReaped,true);
 assert.equal(receipt.ocr.cleanup.runtimeAclRemoved,true);assert.equal(receipt.ocr.cleanup.profileDeleted,true);assert.equal(receipt.rawExceptionReceived,false);
 assert.equal(rows.filter(e=>e.program==='MineruHost'&&e.event==='prepared').length,1);assert.equal(receipt.capturedOcrJobs,1);
});
test('duplicate-start observations never excuse OCR failure or imply global cleanup and formal acceptance',()=>{
 assert.deepEqual(receipt.files.map(e=>[e.workerFrames,e.observerStopped]),[[0,1],[0,0],[11,1]]);
 for(const row of receipt.files){const first=JSON.parse(readFileSync(join(dir,row.path),'utf8').split('\n')[0]);assert.equal(first.productSourceCommit,receipt.candidateSourceCommit);assert.equal(first.candidateContractSha256,receipt.candidateContractSha256);assert.equal(first.candidateFilesVerified,6);}
 for(const key of ['duplicateStartCausationProven','allWindowsClosedVerified','allProcessCleanupVerified','routeReceived','exactSourceJobBindingVerified','normalLauncherAcceptance','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(receipt[key],false,key);
 const run=json(join(remote,'observed-run.json'));assert.equal(run.currentCandidateObservation.modelFailurePhase,'initialization-before-rendering');assert.equal(run.currentCandidateObservation.targetOcrJobCleanupReported,true);assert.equal(run.currentCandidateObservation.targetCleanupVerified,false);for(const gate of Object.values(run.gates))assert.equal(gate,false);
});
