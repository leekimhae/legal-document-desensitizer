import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {reportOutcome} from '../../tools/acceptance/release-sign-recovery-window-report.mjs';
import {packagedSensitiveOutcome} from '../../tools/portable/packaged-sensitive-report.mjs';
import {historical,pinnedArtifact,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';
test('historical v1 native sign/recovery window retains four distinct processes, raw phases and separate closing',()=>{
 const report=historical('artifacts/WB-04b/sensitive-window-current.json'),result=reportOutcome(report);assert.equal(result.ok,true,result.message);
 for(const phase of report.phases){
  const raw=pinnedArtifact('artifacts/WB-04b/'+phase.artifactPath,phase.artifactSha256);
  pinnedArtifact('artifacts/WB-04b/'+phase.outputPath,phase.outputSha256);
  const value=JSON.parse(raw);assert.equal(value.runId,report.runId);assert.equal(value.pid,phase.pid);
  if(value.preparation)pinnedArtifact(value.preparation.artifactPath,value.preparation.sha256);
  if(value.screenshot)pinnedArtifact(resolve('artifacts/WB-04b',value.screenshot.path),value.screenshot.sha256);
 }
 pinnedArtifact('artifacts/WB-04b/'+report.closing.outputPath,report.closing.outputSha256);
});
test('historical v1 delivered sensitive window retains controls, claims and independent restart refusal',()=>{
 const report=historical('artifacts/WB-04/packaged-release-ui.json'),result=packagedSensitiveOutcome(report);assert.equal(result.ok,true,result.message);
});
test('WB05 current v2 sign/access package independently requires actual signing, isolated read and revoked lease refusal',async()=>{await verifyCurrentV2Package();});
