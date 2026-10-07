import test from 'node:test';
import assert from 'node:assert/strict';
import {finalAcceptancePassed,fullRegressionPassed,REQUIRED_SOURCE_KEYS} from '../../tools/wb05/final-acceptance.mjs';
import {validPackagedWB05} from '../../tools/wb05/run-packaged-acceptance.mjs';
import {finalProof} from './fixtures/wb05-final-proof.mjs';
test('WB05 strict final proof accepts complete synthetic protocol evidence only',()=>{
 const v=finalProof();assert.equal(fullRegressionPassed(v.fullRegression),true);assert.equal(validPackagedWB05(v.packaged),true);assert.equal(finalAcceptancePassed(v),true);
});
const mutations={
 'another final run channel':v=>{v.fullRegression.measurements.byCategory[0].targets[0].channel='wb05-final-another';},
 'historical measurement time':v=>{v.fullRegression.measurements.byCategory[0].targets[0].measuredAt='2026-10-06T00:00:00Z';},
 'future measurement time':v=>{v.fullRegression.measurements.byCategory[0].targets[0].measuredAt='2026-10-08T00:00:00Z';},
 'reported verification failure':v=>{v.failure='raw package proof changed after preflight';},
 'missing OCR policy binding':v=>{delete v.sourcesBefore['references/mineru/ocr-policy.json'];delete v.sourcesAfter['references/mineru/ocr-policy.json'];},
 'missing historical identity':v=>{delete v.legacyEvidence;},
 'history claimed as current':v=>{v.legacyEvidence[0].currentSource=true;},
 'history scope relabeled':v=>{v.legacyEvidence[0].scope='current';},
 'history frozen commit replaced':v=>{v.legacyEvidence[0].commit='b'.repeat(40);},
 'history digest changed':v=>{v.legacyEvidence[0].sha256='b'.repeat(64);},
 'source drift':v=>{v.sourcesAfter[REQUIRED_SOURCE_KEYS[0]]='b'.repeat(64);},
 'missing native binding':v=>{delete v.sourcesBefore['out/native/PathBroker.exe'];delete v.sourcesAfter['out/native/PathBroker.exe'];},
 'nonzero exit':v=>{v.steps[0].exitCode=1;},'timeout':v=>{v.steps[0].timedOut=true;},
 'skipped case':v=>{v.fullRegression.measurements.byCategory[0].targets[0].skipped=1;},
 'cancelled case':v=>{v.fullRegression.measurements.byCategory[0].targets[0].cancelled=1;},
 'missing suite':v=>{v.fullRegression.measurements.byCategory[0].targets=[];},
 'carried historical readings':v=>{v.fullRegression.carriedFromPrevious=['集成'];},
 'unclaimed suite':v=>{v.fullRegression.plan.unclaimed=['missing'];},
 'remaining test':v=>{v.fullRegression.measurements.filesPending=1;},
 'new residue':v=>{v.cleanup.newOwnedRoots=['wb05-owned'];},'live native child':v=>{v.cleanup.nativeAfter=[{pid:1}];},
 'unattributed temp residue':v=>{v.cleanup.newUnattributedTempEntries=['unknown'];},
 'new workspace directory':v=>{v.cleanup.newWorkspaceDirectories=['.t02.3-owned'];},
 'missing normal control':v=>{v.findings[0].normalControl=false;},'missing refusal':v=>{v.findings[1].mutationRefused=false;},
 'archive drift':v=>{v.packaged.archive.after='b'.repeat(64);},'stale package':v=>{v.packageCurrent=false;},
 'missing signed UI':v=>{v.packaged.phases[2].transcript.checks.signedThroughUi=false;},
 'missing real controls':v=>{v.packaged.phases[2].transcript.controls=[];},
 'missing actual IPC reply':v=>{v.packaged.phases[3].transcript.steps[0].response.ok=false;},
 'cross-version signature':v=>{v.packaged.phases[2].transcript.signature={releaseId:'wrong',manifestSha256:'f'.repeat(64)};},
 'failed OCR':v=>{v.packaged.phases[1].transcript.steps[1].response.route.status='failed';},
 'incomplete package cleanup':v=>{v.packaged.cleanup.absent=false;},
 'invented production readiness':v=>{v.productionReady=true;},'power loss substituted':v=>{v.powerLossTested=true;},
};
for(const [name,mutate]of Object.entries(mutations))test(`WB05 final proof refuses ${name}`,()=>{const v=finalProof();mutate(v);assert.equal(finalAcceptancePassed(v),false);});
