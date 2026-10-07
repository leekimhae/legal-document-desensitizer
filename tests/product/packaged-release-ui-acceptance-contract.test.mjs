import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import test from 'node:test';
import {packagedReleaseUiOutcome,requiredUiPackageBindings,requiredUiSources} from '../../tools/portable/packaged-release-ui-report.mjs';
import {historical,frozen,sha,recordedHistoricalBindings,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';
test('historical v1 actual-control UI journey retains frozen phases and screenshots without claiming current delivery',()=>{
 const report=historical('artifacts/WB-04/packaged-release-ui.json'),result=packagedReleaseUiOutcome(report);assert.equal(result.ok,true,result.message);
 for(const path of requiredUiSources)assert.ok(report.sourceHashes[path]);recordedHistoricalBindings(report.sourceHashes);
 for(const path of requiredUiPackageBindings)assert.ok(report.packageBindings[path]);
 for(const row of Object.values(report.packageBindings))assert.equal(row.packaged,row.current);
 for(const phase of report.phases){
  assert.deepEqual(JSON.parse(frozen(`artifacts/WB-04/packaged-release-ui-${phase.name}-${report.runId}.json`)),phase.transcript);
 }
 for(const phase of report.phases.slice(1)){
  assert.equal(phase.transcript.packageEntry.sha256,report.packageBindings['out/main/index.js'].packaged);
  const shot=phase.transcript.screenshot,expected=`artifacts/WB-04/packaged-release-ui-${phase.name}-${report.runId}.png`;
  assert.equal(resolve(shot.path),resolve(expected));const bytes=frozen(expected);
  assert.ok(bytes.length>4000);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(sha(bytes),shot.sha256);
 }
 assert.equal(report.cleanup.absent,true);
});
test('WB05 current v2 UI package independently requires every publication, signing and controlled reading button',async()=>{await verifyCurrentV2Package();});
