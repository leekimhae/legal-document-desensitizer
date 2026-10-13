import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
const directory=fileURLToPath(new URL('.',import.meta.url));
const base=resolve(directory,'..');
const json=(path)=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
test('v4 real local bootstrap validation stays byte-bound and separate from the uncompleted target run',()=>{
 const receipt=json(join(base,'diagnostics/bootstrap-v4-native-validation.json'));
 const loaded={};
 for(const name of ['report','intent']){
  const bytes=readFileSync(join(base,receipt[name].path));
  assert.equal(bytes.length,receipt[name].bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt[name].sha256);
  loaded[name]=JSON.parse(bytes.toString('utf8'));
 }
 assert.equal(createHash('sha256').update(readFileSync(join(directory,'runner.ps1'))).digest('hex'),receipt.runnerSha256);
 const report=loaded.report;
 assert.equal(report.diagnosticVersion,'v4-harness-detail');assert.equal(report.localSynthetic,true);
 assert.equal(report.status,'bootstrap-passed');assert.equal(report.phase.phase,14);assert.equal(report.phase.ok,true);
 assert.equal(report.harness.selfCheckExitCode,0);assert.equal(report.harness.denyProbeExitCode,13);
 assert.equal(report.harness.profileDeleted,true);assert.equal(report.harness.aclRestored,true);
 assert.equal(report.ownedProcessCount,0);assert.equal(report.cleanupVerified,true);assert.equal(existsSync(report.ownedRoot),false);
 assert.equal(loaded.intent.cleanupVerified,true);assert.equal(report.failureMetadata,null);
 for(const key of ['functionalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[key],false);
});
