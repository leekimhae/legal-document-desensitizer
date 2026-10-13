import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url));
const bytes=path=>readFileSync(join(dir,path));
const json=path=>JSON.parse(bytes(path));
const sha=value=>createHash('sha256').update(value).digest('hex');
const handoff=json('torch-dll-probe-handoff.json'),contract=json('torch-dll-probe/probe-contract.json');
test('Torch DLL handoff keeps exact frozen ZIP, assets, passing logs and source failure evidence',()=>{
 const zip=bytes('WB08-torch-dll-probe-e51b9c7b.zip');assert.equal(zip.length,85774);assert.equal(sha(zip),'aa726bdaa98cdc436f5be1063971a634fd66c02864026301fa2bcb7c059cfe3c');
 assert.equal(handoff.zipBytes,zip.length);assert.equal(handoff.zipSha256,sha(zip));assert.equal(handoff.entries,11);assert.equal(handoff.crcPassed,true);assert.equal(handoff.bytesMatched,true);
 assert.equal(handoff.contractSha256,sha(bytes('torch-dll-probe/probe-contract.json')));assert.deepEqual(handoff.assets,contract.assets);assert.equal(new Set(handoff.assets.map(row=>row.path)).size,10);
 for(const row of handoff.assets){const value=bytes('torch-dll-probe/'+row.path);assert.equal(value.length,row.bytes,row.path);assert.equal(sha(value),row.sha256,row.path);}
 for(const row of handoff.checks){assert.equal(row.exitCode,0);assert.equal(sha(bytes('torch-dll-probe/tests/'+row.name+'.log')),row.logSha256);}
 assert.equal(handoff.nativeControllerTests,14);assert.equal(handoff.pythonMetadataTests,21);
 assert.equal(sha(bytes(handoff.priorEvidence.path)),handoff.priorEvidence.sha256);assert.equal(handoff.priorEvidence.winerror,1114);assert.equal(handoff.priorEvidence.stage,'import-torch');
});
test('fixed source and nine DLL bindings keep instrumented Torch diagnosis separate from original initialization and acceptance',()=>{
 assert.equal(handoff.productSourceCommit,'e51b9c7b851629e024192df327c85ce16019ff7a');assert.equal(handoff.baseZipSha256,'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9');
 assert.deepEqual(handoff.target,contract.target);assert.deepEqual(handoff.productPins,contract.productPins);assert.deepEqual(handoff.torchPins,contract.torchPins);
 assert.equal(new Set(handoff.target.map(row=>row.path)).size,6);assert.equal(new Set(handoff.productPins.map(row=>row.path)).size,13);
 assert.equal(handoff.torchPins[0].sha256,'51f02753e29e0fcedd4250bc54c66435a7f9903b0603778b585d4b2ffa79f6be');
 assert.deepEqual(handoff.torchPins.slice(1).map(row=>row.path.split('/').at(-1)),['c10.dll','libiomp5md.dll','libiompstubs5md.dll','shm.dll','torch_cpu.dll','torch_global_deps.dll','torch_python.dll','torch.dll','uv.dll']);
 assert.equal(handoff.instrumentation,'ctypes-kernel32-one-call-forwarder');
 for(const key of ['actualNativeProfileRun','actualLocalTorchImportRun','actualLocalOcrRun','modelInitializationRun','torchImportPassed','originalInitializationPassed','caseAccessed','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady','ownedDiagnosticCleanupVerified','globalCleanupVerified'])assert.equal(handoff[key],false,key);
 const run=json('observed-run.json');assert.equal(run.initializationProbeObservation.initialized,false);assert.equal(run.initializationProbeObservation.underlyingCauseVerified,false);for(const value of Object.values(run.gates))assert.equal(value,false);
});
test('independent review binds the final frozen candidate and only claims read-only source and package checks',()=>{
 const review=json('torch-dll-probe/tests/independent-review.json');assert.equal(review.zipSha256,handoff.zipSha256);assert.equal(review.zipBytes,handoff.zipBytes);assert.equal(review.contractSha256,handoff.contractSha256);assert.equal(review.wrapperSha256,handoff.assets.find(row=>row.path==='torch-dll-probe.py').sha256);
 assert.deepEqual(review.blockingFindings,[]);assert.equal(review.zipEntriesCompared,11);assert.equal(review.assetsCompared,10);assert.equal(review.productPinsCompared,13);assert.equal(review.originalNativeRunCompared,true);
 for(const key of ['reviewerExecutedTorch','reviewerCreatedNativeProfile','reviewerExecutedOcr','rootCauseVerified','targetDiagnosticRunCompleted','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(review[key],false,key);
});
