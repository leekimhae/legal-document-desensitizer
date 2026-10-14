import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..');
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const result=json(join(dir,'result.json')),intent=json(join(dir,'intent.json')),receipt=json(join(dir,'receipt.json'));
test('ordinary target control keeps exact intent/result bytes and immutable v1 identity',()=>{
 assert.deepEqual(receipt.files.map(row=>row.bytes),[377,7868]);for(const row of receipt.files){const raw=readFileSync(join(dir,row.path));assert.equal(raw.length,row.bytes);assert.equal(createHash('sha256').update(raw).digest('hex'),row.sha256);}
 for(const key of ['runId','jobId','productSourceCommit','contractSha256'])assert.equal(intent[key],result[key]);assert.equal(result.contractSha256,json(join(remote,'torch-token-control-handoff-v1.json')).contractSha256);assert.equal(result.diagnosticVersion,'v1');assert.equal(result.operation.nativeParentIntegrityVerified,true);assert.equal(result.operation.nativeTokenVerified,true);assert.equal(result.operation.sameUserVerified,true);assert.equal(result.operation.appContainer,false);assert.equal(result.operation.isElevated,false);assert.equal(result.operation.inJob,true);
});
test('matching first c10 failure in both contexts preserves causal uncertainty and incomparable timing scope',()=>{
 const meta=result.operation.metadata,prior=json(join(remote,'diagnostics/torch-dll-result/receipt.json'));assert.deepEqual(meta.dllAttempts,prior.dllAttempts);assert.deepEqual(meta.error,{kind:'OSError',errno:22,winerror:1114});assert.equal(meta.status,'failed');assert.equal(meta.stage,'import-torch');assert.equal(meta.elapsedMs,1170);assert.equal(result.operation.workerExitCode,2);assert.equal(receipt.sameRecordedDllApiAndError,true);
 for(const key of ['sameRootCauseProven','soleAppContainerCauseProven','sharedJobAndEnvironmentCausesExcluded','dependencyRootCauseIdentified','strictSingleVariableComparison','torchImportPassed','originalInitializationPassed','modelLoadingReached'])assert.equal(receipt[key],false,key);
 for(const key of ['appContainerGuardExecuted','runtimeVerifierExecuted','osNetworkPrecheckExecuted','originalOfflineGuardFullyExecuted','osNetworkIsolationVerified','osPathIsolationVerified'])assert.equal(result[key],false,key);assert.equal(meta.control.pythonNetworkGuardInstalled,true);
});
test('dedicated ordinary diagnostic cleanup never promotes global cleanup, model acceptance or distribution',()=>{
 for(const key of ['treeReaped','nativeCleaned','runtimeAclRemoved','ownedSidAceAbsent','nativeProfileDeleted','hostExited'])assert.equal(result.operation[key],true,key);for(const key of ['profileAbsent','ownedRecoveryEmpty','ownedRootRemoved','ownedCleanupVerified'])assert.equal(result[key],true,key);
 assert.equal(result.operation.timeoutTerminationAttempted,false);assert.equal(result.recovery,null);assert.equal(result.baselineAccessEqual,null);assert.equal(result.globalCleanupVerified,false);
 for(const key of ['torchImportPassed','originalInitializationPassed','caseAccessed','runtimeCopied','modelInstalled','productModified','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady'])assert.equal(result[key],false,key);for(const value of Object.values(json(join(remote,'observed-run.json')).gates))assert.equal(value,false);
});
