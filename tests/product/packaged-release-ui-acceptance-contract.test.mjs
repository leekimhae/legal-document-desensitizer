import assert from 'node:assert/strict';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {packagedReleaseUiOutcome,requiredUiPackageBindings,requiredUiSources} from '../../tools/portable/packaged-release-ui-report.mjs';
import {historical,historicalPackagedOutcome,frozen,sha,recordedHistoricalBindings,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';

test('frozen historical package validation uses its recorded temp parent without changing the current isolated environment',()=>{
 const report=historical('artifacts/WB-04/packaged-release-ui.json');
 const before={TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,temp:tmpdir()};
 const old=process.env.TEMP;
 try{
  process.env.TEMP=join(dirname(report.cleanup.path),'wb05-private-environment-proof');
  assert.equal(packagedReleaseUiOutcome(report).ok,false,'live validator must continue to enforce the current temporary root');
  const isolatedTemp=tmpdir(),result=historicalPackagedOutcome(report,'ui');
  assert.equal(result.ok,true,result.message);assert.equal(result.currentSource,false);
  assert.equal(tmpdir(),isolatedTemp,'historical child must not rewrite parent environment');
  const forged=structuredClone(report);forged.cleanup.path=join(isolatedTemp,'wb04a-packaged-ui-forged');
  const refused=historicalPackagedOutcome(forged,'ui');assert.equal(refused.ok,false);assert.match(refused.message,/fresh owned external root/);
  const alien=structuredClone(report);alien.runId='00000000-0000-4000-8000-000000000000';
  assert.throws(()=>historicalPackagedOutcome(alien,'ui'),/frozen historical run/);
  assert.throws(()=>historicalPackagedOutcome(report,'unknown'),/historical validator/);
 }finally{if(old===undefined)delete process.env.TEMP;else process.env.TEMP=old;}
 assert.deepEqual({TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,temp:tmpdir()},before);
});
test('historical v1 actual-control UI journey retains frozen phases and screenshots without claiming current delivery',()=>{
 const report=historical('artifacts/WB-04/packaged-release-ui.json'),result=historicalPackagedOutcome(report,'ui');assert.equal(result.ok,true,result.message);assert.equal(result.currentSource,false);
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
