import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
const directory=fileURLToPath(new URL('.',import.meta.url));
const base=resolve(directory,'..');
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
test('one v5 native no-material run stays bound to current source with owned cleanup and separate acceptance',()=>{
 const receipt=json(join(base,'diagnostics/bootstrap-v5-native-validation.json'));const data={};
 for(const name of ['report','intent']){const bytes=readFileSync(join(base,receipt[name].path));assert.equal(bytes.length,receipt[name].bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt[name].sha256);data[name]=JSON.parse(bytes.toString('utf8'));}
 for(const item of receipt.sources){const bytes=readFileSync(join(directory,item.path));assert.equal(bytes.length,item.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);}
 const report=data.report;assert.equal(report.localSynthetic,true);assert.equal(report.diagnosticVersion,'v5-partial-result');assert.equal(report.status,'bootstrap-passed');
 assert.equal(report.phase.ok,true);assert.equal(report.phase.phase,14);assert.equal(report.harness.selfCheckExitCode,0);assert.equal(report.harness.denyProbeExitCode,13);
 assert.equal(report.harness.capabilitiesGranted,0);assert.equal(report.harness.aclRestored,true);assert.equal(report.harness.profileDeleted,true);
 assert.equal(report.ownedProcessCount,0);assert.equal(report.cleanupVerified,true);assert.equal(existsSync(report.ownedRoot),false);assert.equal(data.intent.cleanupVerified,true);
 assert.equal(report.partialHarness,null);assert.equal(report.operationFailureMetadata,null);
 for(const flag of ['targetV5RunReceived','targetA634CleanupVerified','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[flag],false);
});
