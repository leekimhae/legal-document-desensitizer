import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
const directory=fileURLToPath(new URL('.',import.meta.url));
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
const receipt=json(join(directory,'receipt.json'));
test('target v4 retains all three exact attachments and the 35 pinned copied members',()=>{
 for(const raw of receipt.raw){const bytes=readFileSync(join(directory,raw.path));assert.equal(bytes.length,raw.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),raw.sha256);}
 const report=json(join(directory,'target-report.json')),intent=json(join(directory,'target-intent.json'));
 const manifest=json(resolve(directory,'../../bootstrap-probe-v4/runtime-manifest.json'));
 for(const value of [report,intent]){assert.equal(value.runId,'a6347d8d3a314ad1b5bc1db59d79908f');assert.equal(value.profileName,`T011-${value.runId}`);assert.equal(value.ownedRoot,`C:\\Users\\T\\Desktop\\测试V4\\owned-run-${value.runId}`);}
 assert.deepEqual(report.copiedFiles,manifest.entries);assert.equal(report.copiedFiles.length,35);
});
test('two-node cleanup-exit inference cannot become a Python result or a product root cause',()=>{
 const report=json(join(directory,'target-report.json'));
 assert.equal(report.diagnosticVersion,'v4-harness-detail');assert.equal(report.failureCode,'HARNESS_RUN_FAILED');
 assert.deepEqual(report.failureMetadata.exceptions.map(row=>row.kind),['MethodInvocationException','InvalidOperationException']);
 assert.ok(report.failureMetadata.exceptions.every(row=>row.nativeErrorCode===null));
 assert.equal(report.phase,null);assert.equal(report.harness,null);assert.equal(report.cleanupVerified,false);
 assert.equal(receipt.inferredFinalExit,'cleanup-boolean-boundary');assert.equal(receipt.inferenceConditionalOnDeliveredHarness,true);
 for(const key of ['aclRestored','profileDeleted','selfCheckOutcome','rootCause'])assert.equal(receipt[key],null);
 for(const key of ['pythonPhaseDetermined','newRunCleanupVerified','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[key],false);
});
test('previous-run cleanup is confirmed only for 75ed and never covers the new a634 run',()=>{
 const previous=json(join(directory,'target-previous-cleanup.json'));
 assert.equal(previous.runId,'75ed585c6b154765af207a4c275f8a97');assert.equal(previous.localSynthetic,false);
 assert.equal(previous.cleanupComplete,true);assert.equal(previous.accountScopeVerified,true);
 assert.equal(previous.profileResult,'already-absent');assert.equal(previous.profileDirectoryResult,'confirmed-absent');assert.equal(previous.ownedRootResult,'removed');
 assert.equal(previous.ownedProcessCount,0);assert.equal(previous.aclRestorationAsserted,false);
 for(const key of ['caseAccessed','otherProcessesKilled','originalRuntimeTouched'])assert.equal(previous[key],false);
 assert.equal(receipt.previousRun.cleanupComplete,true);assert.equal(receipt.newRunCleanupVerified,false);
});
