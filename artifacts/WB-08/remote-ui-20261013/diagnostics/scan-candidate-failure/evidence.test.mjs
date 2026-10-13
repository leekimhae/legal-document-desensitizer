import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..'),root=resolve(remote,'../../..');
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));const digest=b=>createHash('sha256').update(b).digest('hex');
const receipt=json(join(dir,'receipt.json')),observation=json(join(dir,'observation.json'));
test('two raw reports and both PNGs preserve received bytes and digests',()=>{
 for(const row of receipt.raw){const raw=readFileSync(join(dir,row.path));assert.equal(raw.length,row.bytes);assert.equal(digest(raw),row.sha256);}
 const manifest=json(join(remote,'screenshot-manifest.json'));assert.equal(manifest.files.length,15);
 for(const row of receipt.screenshots){const raw=readFileSync(join(remote,row.path));assert.equal(raw.length,row.bytes);assert.equal(digest(raw),row.sha256);assert.deepEqual(manifest.files.find(e=>e.path===row.path),row);}
});
test('application receipt binds exactly the six candidate replacements and retained backup',()=>{
 const repair=json(join(dir,'target-repair.json')),path=join(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/repair-contract.json'),contract=json(path);
 assert.equal(repair.contractSha256,digest(readFileSync(path)));assert.equal(repair.productSourceCommit,contract.productSourceCommit);assert.equal(repair.baseZipSha256,contract.baseZipSha256);
 assert.equal(repair.code,'APPLIED');assert.equal(repair.applied,true);assert.equal(repair.accountScopeVerified,true);assert.equal(repair.localSynthetic,false);assert.equal(repair.backupRetained,true);
 assert.deepEqual(repair.counts,{backedUp:5,staged:6,written:6,verified:6,rolledBack:0});assert.equal(repair.hashes.length,6);assert.equal(new Set(repair.hashes.map(e=>e.path)).size,6);
 for(const row of contract.entries)assert.equal(repair.hashes.find(e=>e.path===row.path).sha256,row.next.sha256);
 assert.equal(receipt.repair.matchedTargetReplacementHashes,6);assert.equal(receipt.repair.targetRepairIdentityVerified,true);
 for(const gate of ['functionalAcceptance','distributionAllowed','productionReady'])assert.equal(repair[gate],false);
});
test('879b cleanup never becomes an original ACL snapshot, OCR job or global cleanup pass',()=>{
 const report=json(join(dir,'target-cleanup.json'));assert.equal(report.runId,'879b3adfee0a4c91803d0611dadc869a');assert.equal(report.cleanupComplete,true);assert.equal(report.accountScopeVerified,true);assert.equal(report.ownedProcessCount,0);assert.equal(report.ownedRootResult,'removed');assert.equal(report.profileResult,'already-absent');assert.equal(report.profileDirectoryResult,'confirmed-absent');
 for(const key of ['originalRuntimeTouched','otherProcessesKilled','aclRestorationAsserted','caseAccessed'])assert.equal(report[key],false);
 assert.equal(receipt.diagnosticCleanup.verified,true);assert.equal(receipt.diagnosticCleanup.wholeAcceptanceCleanupVerified,false);assert.equal(observation.targetOcrJobCleanupVerified,false);
});
test('scan route observes MinerU failure and failed fallback while phase, root cause and OCR content stay unknown',()=>{
 assert.equal(observation.materialName,'synthetic-small-scan.pdf');assert.equal(observation.mode,'auto');assert.equal(observation.status,'UI_FAILED');assert.equal(observation.completedAt,'2026-10-13T13:58:43.796Z');assert.equal(observation.durationMs,236852);
 assert.deepEqual(observation.samplePages,[1,2]);assert.deepEqual(observation.sampleReasons,['IMAGE_DOMINANT','NO_TEXT_LAYER']);assert.deepEqual(observation.attempts.map(e=>[e.engine,e.durationMs,e.errorCode]),[['mineru',168359,'MODEL_LOAD_FAILED'],['markitdown',31978,'INVALID_RESPONSE']]);assert.equal(observation.finalEngine,null);assert.equal(observation.routeHistoryCount,1);assert.equal(observation.rawRouteReceived,false);
 for(const key of ['modelFailurePhase','modelRootCause','sourceSha256','routeJobId'])assert.equal(observation[key],null);assert.equal(observation.ocrArtifactsVerified,false);
 const run=json(join(remote,'observed-run.json'));assert.equal(run.status,'BLOCKED_SCAN_OCR');assert.equal(run.currentCandidateObservation.targetIdentityVerified,true);assert.equal(run.currentCandidateObservation.ocrStatus,'UI_FAILED');assert.deepEqual(run.cleanup.unverifiedDiagnosticRunIds,[]);assert.equal(run.cleanup.targetVerified,false);
 for(const gate of Object.values(run.gates))assert.equal(gate,false);assert.equal(run.failure.errorCode,'TRANSPORT_ERROR');
});
