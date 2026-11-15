import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const json=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8').replace(/^\uFEFF/u,''));
test('reported cause matches deployed pure-branch replay and keeps original IPC uncertainty',()=>{
 const facts=json('findings.json'),replay=json('replay-result.json');
 assert.equal(replay.status,'PASS');assert.equal(replay.checks.length,7);assert.equal(replay.caseFilesVerified,31);
 assert.equal(replay.resolutionReceiptParseCalls,0);assert.equal(replay.buildListCalls,0);assert.equal(replay.writePortsInstalled,0);
 assert.equal(replay.requestFrames[0].request.action,'review.snapshot');assert.equal(replay.requestFrames[0].syntheticReplayRequestId,true);
 assert.match(facts.originalIpcFrames,/UNKNOWN/u);assert.equal(facts.actualVersions,'N/A; no committed resolve receipt');
 assert.equal(facts.productCodeChanged,false);assert.equal(facts.businessRetried,false);assert.equal(facts.vmOrProductStarted,false);assert.equal(facts.r4Attempt12Started,false);
});
test('repair proposal preserves the version contract and correct producer stages',()=>{
 const facts=json('findings.json');
 assert.deepEqual(facts.expectedVersions,{resolutionVersion:'sensitive-resolution-v1',normalizationVersion:'resolution-normalization-v1',ruleSetVersion:'sensitive-rules-v4',policyVersion:'sensitive-policy-v2'});
 assert.equal(facts.requiredTopLevelKeys.length,12);assert.ok(!facts.requiredTopLevelKeys.includes('schemaVersion'));
 assert.deepEqual(facts.requiredDocumentKeys,['documentId','textSha256','textLength','findings']);
 assert.equal(facts.commitLifecycle[0].legacy,'00_任务配置/policy.commit.json');
 assert.deepEqual(facts.commitLifecycle.map(row=>row.producer),['policy.set','scan.run','resolve.run or resolve.decide']);
 assert.ok(facts.repairPlanOnly.some(line=>line.includes('Do not fabricate receipts')));
});
test('original attempt11 evidence has not changed during investigation',()=>{
 const report=json('original-evidence-unchanged.json');assert.equal(report.referenceCommit,'a108738f');assert.equal(report.pass,true);
 assert.ok(report.files.length>=322);assert.ok(report.files.every(row=>row.sameAsOriginalCommit));
});
