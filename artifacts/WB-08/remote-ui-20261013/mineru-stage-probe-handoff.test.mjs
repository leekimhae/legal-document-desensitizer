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
const handoff=json('mineru-stage-probe-handoff.json');
const contract=json('mineru-stage-probe/probe-contract.json');

test('initialization handoff keeps exact reviewed package, assets and passing verification logs',()=>{
 const zip=bytes('WB08-mineru-stage-probe-e51b9c7b.zip');
 assert.equal(zip.length,82318);
 assert.equal(sha(zip),'ccf01d4c85ea54f8ba9fac48f545503d622b55aee3fea4a5d52fc694ddd6c005');
 assert.equal(handoff.zipBytes,zip.length);assert.equal(handoff.zipSha256,sha(zip));
 assert.equal(handoff.contractSha256,sha(bytes('mineru-stage-probe/probe-contract.json')));
 assert.equal(handoff.entries,11);assert.equal(handoff.crcPassed,true);assert.equal(handoff.bytesMatched,true);
 assert.equal(new Set(handoff.assets.map(row=>row.path)).size,10);
 assert.deepEqual(handoff.assets,contract.assets);
 for(const row of handoff.assets){const value=bytes('mineru-stage-probe/'+row.path);assert.equal(value.length,row.bytes,row.path);assert.equal(sha(value),row.sha256,row.path);}
 assert.deepEqual(handoff.checks.map(row=>[row.name,row.exitCode]),[['native-controller-green',0],['python-final-green',0]]);
 for(const row of handoff.checks)assert.equal(sha(bytes('mineru-stage-probe/tests/'+row.name+'.log')),row.logSha256);
 assert.equal(handoff.nativeControllerTests,14);assert.equal(handoff.pythonMetadataTests,17);
});

test('diagnostic preparation binds the repaired candidate and never promotes target initialization or acceptance',()=>{
 assert.equal(handoff.productSourceCommit,'e51b9c7b851629e024192df327c85ce16019ff7a');
 assert.equal(handoff.baseZipSha256,'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9');
 assert.deepEqual(handoff.target,contract.target);assert.deepEqual(handoff.productPins,contract.productPins);
 assert.equal(new Set(handoff.target.map(row=>row.path)).size,6);assert.equal(new Set(handoff.productPins.map(row=>row.path)).size,13);
 for(const key of ['actualNativeProfileRun','actualLocalOcrRun','modelInitializationRun','caseAccessed','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady','ownedDiagnosticCleanupVerified','globalCleanupVerified'])assert.equal(handoff[key],false,key);
 const run=json('observed-run.json');for(const value of Object.values(run.gates))assert.equal(value,false);
 assert.equal(run.currentCandidateObservation.modelRootCause,null);
 assert.equal(run.currentCandidateObservation.status,'TEXT_PDF_UI_COMPLETED');
 assert.equal(run.currentCandidateObservation.ocrStatus,'UI_FAILED');
});
