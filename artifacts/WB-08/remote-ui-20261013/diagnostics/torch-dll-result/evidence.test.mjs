import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..');
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const receipt=json(join(dir,'receipt.json')),result=json(join(dir,'result.json')),intent=json(join(dir,'intent.json'));
test('raw target DLL evidence binds the actual post-commit helper and preserves the prior frozen package',()=>{
 assert.deepEqual(receipt.files.map(row=>row.bytes),[5195,373]);for(const row of receipt.files){const raw=readFileSync(join(dir,row.path));assert.equal(raw.length,row.bytes);assert.equal(sha(raw),row.sha256);}
 for(const key of ['runId','jobId','productSourceCommit','contractSha256'])assert.equal(result[key],intent[key]);
 assert.equal(result.contractSha256,'69e28571619513f9ed846d8ea04b8dfcad279f152299ec68639e52a909eab376');assert.equal(result.contractSha256,json(join(remote,'torch-dll-probe-handoff.json')).contractSha256);
 const oldZip=readFileSync(join(dir,'handoff-c16bde67/WB08-torch-dll-probe-e51b9c7b.zip'));assert.equal(oldZip.length,85774);assert.equal(sha(oldZip),'aa726bdaa98cdc436f5be1063971a634fd66c02864026301fa2bcb7c059cfe3c');
 const oldContract=readFileSync(join(dir,'handoff-c16bde67/probe-contract.json'));assert.equal(sha(oldContract),receipt.previousFrozenContractSha256);assert.notEqual(result.contractSha256,receipt.previousFrozenContractSha256);assert.equal(receipt.handoffDriftDetected,true);
});
test('first recorded c10 load failure stays a DLL-or-dependency observation rather than a proven root cause',()=>{
 assert.equal(result.operation.metadata.status,'failed');assert.equal(result.operation.metadata.stage,'import-torch');assert.deepEqual(result.operation.metadata.dllAttempts,[{dll:'c10.dll',api:'LoadLibraryExW',succeeded:false,winerror:1114}]);
 assert.deepEqual(result.operation.metadata.error,{kind:'OSError',errno:22,winerror:1114});assert.equal(result.operation.metadata.elapsedMs,69703);assert.equal(result.operation.workerExitCode,2);
 assert.equal(receipt.loadedDllOrDependencyFailureLocated,true);for(const key of ['specificFailingDependencyIdentified','underlyingCauseVerified','ordinaryTokenControlRun','modelLoadingReached','torchImportPassed','originalInitializationPassed'])assert.equal(receipt[key],false,key);
 const run=json(join(remote,'observed-run.json'));assert.equal(run.torchDllProbeObservation.dll,'c10.dll');assert.equal(run.torchDllProbeObservation.underlyingCauseVerified,false);assert.equal(run.currentCandidateObservation.ocrStatus,'UI_FAILED');
});
test('dedicated DLL diagnostic cleanup is verified without promoting global cleanup, OCR or distribution',()=>{
 for(const key of ['treeReaped','nativeCleaned','runtimeAclRemoved','ownedSidAceAbsent','nativeProfileDeleted','hostExited'])assert.equal(result.operation[key],true,key);
 for(const key of ['profileAbsent','ownedRecoveryEmpty','ownedRootRemoved','ownedCleanupVerified'])assert.equal(result[key],true,key);
 assert.equal(result.operation.timeoutTerminationAttempted,false);assert.equal(result.recovery,null);assert.equal(result.baselineAccessEqual,null);assert.equal(result.globalCleanupVerified,false);
 for(const key of ['torchImportPassed','originalInitializationPassed','caseAccessed','runtimeCopied','modelInstalled','productModified','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady'])assert.equal(result[key],false,key);
 for(const value of Object.values(json(join(remote,'observed-run.json')).gates))assert.equal(value,false);
});
