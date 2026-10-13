import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..');
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const receipt=json(join(dir,'receipt.json')),result=json(join(dir,'result.json')),intent=json(join(dir,'intent.json'));
test('target stage results retain original bytes and bind run, job, frozen contract and repaired source',()=>{
 assert.deepEqual(receipt.files.map(row=>row.bytes),[376,5584]);
 for(const row of receipt.files){const raw=readFileSync(join(dir,row.path));assert.equal(raw.length,row.bytes);assert.equal(createHash('sha256').update(raw).digest('hex'),row.sha256);}
 for(const key of ['runId','jobId','productSourceCommit','contractSha256'])assert.equal(intent[key],result[key]);
 const handoff=json(join(remote,'mineru-stage-probe-handoff.json'));
 assert.equal(result.contractSha256,handoff.contractSha256);assert.equal(result.productSourceCommit,handoff.productSourceCommit);
 assert.equal(result.runId,'429a197efd094f07ab08df391a82eab3');assert.equal(result.jobId,'6330c85c-e181-4821-bb12-1e4a45909e0f');
 assert.equal(result.accountScopeVerified,true);assert.equal(result.targetIdentityVerified,true);
});
test('successful metadata collection preserves failed Torch import rather than promoting model initialization',()=>{
 assert.equal(result.status,'metadata-collected');assert.equal(result.operation.hostExitCode,0);assert.equal(result.operation.initialized,false);
 const metadata=result.operation.metadata;assert.equal(metadata.status,'failed');assert.equal(metadata.stage,'import-torch');assert.equal(metadata.exitCode,2);
 assert.deepEqual(metadata.completedStages,['preflight','worker-load','isolation-check','runtime-integrity','offline-guards']);
 assert.deepEqual(metadata.error,{kind:'OSError',errno:22,winerror:1114});assert.equal(metadata.elapsedMs,90140);
 assert.equal(receipt.initializationPassed,false);assert.equal(receipt.modelWeightsLoadingReached,false);assert.equal(receipt.specificDllIdentified,false);assert.equal(receipt.underlyingCauseVerified,false);
 const run=json(join(remote,'observed-run.json'));assert.equal(run.initializationProbeObservation.phase,'import-torch');assert.equal(run.initializationProbeObservation.initialized,false);assert.equal(run.currentCandidateObservation.ocrStatus,'UI_FAILED');
});
test('own diagnostic cleanup remains scoped and all material, environment and delivery gates remain false',()=>{
 for(const key of ['treeReaped','nativeCleaned','runtimeAclRemoved','ownedSidAceAbsent','nativeProfileDeleted','hostExited'])assert.equal(result.operation[key],true,key);
 for(const key of ['profileAbsent','ownedRecoveryEmpty','ownedRootRemoved','ownedCleanupVerified'])assert.equal(result[key],true,key);
 assert.equal(result.operation.timeoutTerminationAttempted,false);assert.equal(result.recovery,null);assert.equal(result.baselineAccessEqual,null);assert.equal(result.globalCleanupVerified,false);
 for(const key of ['caseAccessed','runtimeCopied','modelInstalled','productModified','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady'])assert.equal(result[key],false,key);
 for(const key of ['caseAccessed','specificDllIdentified','underlyingCauseVerified','globalCleanupVerified','materialOcrPassed','functionalAcceptance','cleanEnvironmentVerified','formalAcceptance','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(receipt[key],false,key);
 for(const value of Object.values(json(join(remote,'observed-run.json')).gates))assert.equal(value,false);
});
