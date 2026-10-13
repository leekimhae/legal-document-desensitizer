import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url));
const bytes=path=>readFileSync(join(dir,path)),json=path=>JSON.parse(bytes(path));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const handoff=json('torch-token-control-handoff-v1.json'),contract=json('torch-token-control-20261014/probe-contract.json');
test('immutable ordinary control v1 package and logs bind the actual c10 failure and all shipped assets',()=>{
 const zip=bytes('WB08-torch-token-control-e51b9c7b-v1.zip');assert.equal(zip.length,95003);assert.equal(sha(zip),'d307e44d01c7ef6c228a8255821131bd71a1dfa1c076180aebfb3625e1c50ee9');assert.equal(handoff.zipSha256,sha(zip));assert.equal(handoff.zipBytes,zip.length);
 assert.equal(handoff.contractSha256,sha(bytes('torch-token-control-20261014/probe-contract.json')));assert.equal(handoff.entries,11);assert.equal(handoff.crcPassed,true);assert.equal(handoff.bytesMatched,true);
 assert.deepEqual(handoff.assets,contract.assets);assert.equal(new Set(handoff.assets.map(row=>row.path)).size,10);for(const row of handoff.assets){const raw=bytes('torch-token-control-20261014/'+row.path);assert.equal(raw.length,row.bytes,row.path);assert.equal(sha(raw),row.sha256,row.path);}
 assert.equal(handoff.nativeControllerTests,18);assert.equal(handoff.pythonMetadataTests,28);for(const row of handoff.checks){assert.equal(row.exitCode,0);assert.equal(sha(bytes('torch-token-control-20261014/tests/'+row.name+'.log')),row.logSha256);}
 assert.equal(sha(bytes(handoff.priorEvidence.path)),handoff.priorEvidence.sha256);assert.equal(handoff.priorEvidence.runId,'3a773ca0a94d45dd88ace0723d2deb14');assert.equal(handoff.priorEvidence.dll,'c10.dll');assert.equal(handoff.priorEvidence.winerror,1114);
});
test('ordinary control guard differences never imply AppContainer isolation, original initialization or product acceptance',()=>{
 assert.equal(handoff.guardSkippedReason,'NORMAL_TOKEN_CONTROL');assert.equal(handoff.controlMode,contract.controlMode);assert.equal(handoff.integrityAuthority,contract.integrityAuthority);assert.deepEqual(handoff.target,contract.target);assert.deepEqual(handoff.productPins,contract.productPins);assert.deepEqual(handoff.torchPins,contract.torchPins);
 assert.equal(handoff.productSourceCommit,'e51b9c7b851629e024192df327c85ce16019ff7a');
 for(const key of ['actualNativeProfileRun','actualLocalTorchImportRun','actualLocalOcrRun','modelInitializationRun','appContainerGuardExecuted','runtimeVerifierExecuted','osNetworkPrecheckExecuted','originalOfflineGuardFullyExecuted','osNetworkIsolationVerified','osPathIsolationVerified','strictSingleVariableComparison','torchImportPassed','originalInitializationPassed','caseAccessed','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady','ownedDiagnosticCleanupVerified','globalCleanupVerified'])assert.equal(handoff[key],false,key);
 for(const value of Object.values(json('observed-run.json').gates))assert.equal(value,false);
});
test('read-only final review binds v1 bytes and does not claim target execution or root cause',()=>{
 const review=json('torch-token-control-20261014/tests/independent-review.json');assert.equal(review.zipSha256,handoff.zipSha256);assert.equal(review.zipBytes,handoff.zipBytes);assert.equal(review.contractSha256,handoff.contractSha256);assert.equal(review.wrapperSha256,handoff.assets.find(row=>row.path==='torch-token-control.py').sha256);assert.deepEqual(review.blockingFindings,[]);
 assert.equal(review.childTokenVerifiedBeforeResume,true);assert.equal(review.oldFrozenToolsUnchanged,true);assert.equal(review.extraIdentityPinsGrantNewAce,false);
 for(const key of ['reviewerExecutedTorch','reviewerCreatedNativeProfile','reviewerExecutedOcr','targetControlRunCompleted','rootCauseVerified','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(review[key],false,key);
});
