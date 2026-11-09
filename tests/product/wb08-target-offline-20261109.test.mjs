import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const evidence = resolve(root, 'artifacts/WB-08/target-offline-20261109');
const read = name => readFileSync(resolve(evidence, name));
const json = name => JSON.parse(read(name).toString('utf8').replace(/^\uFEFF/, ''));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const basename = value => value.split(/[\\/]+/).at(-1);
const packageSha = '49286776fc49b23569767766202111e6616474924d54a847eebd2cdc41b16c80';

test('received evidence bytes remain pinned, including separately supplied photographs', () => {
  const receipt = json('receipt.json');
  assert.equal(receipt.runId, '20261109-111618-ef8d84236db541e0929ec68669e93fcd');
  assert.equal(receipt.files.length, 16);
  for (const item of receipt.files) {
    const path = resolve(evidence, item.path);
    assert.ok(path.startsWith(evidence + sep));
    const bytes = readFileSync(path);
    assert.equal(bytes.length, item.bytes, item.path);
    assert.equal(digest(bytes), item.sha256, item.path);
  }
  assert.match(read('.gitattributes').toString('utf8'), /^\* -text -diff\s*$/);
  for (const item of Object.values(receipt.preservation)) {
    const bytes = read(item.path);
    assert.equal(bytes.length, item.bytes);
    assert.equal(digest(bytes), item.sha256, item.path);
  }
  assert.equal(digest(read('raw/current-run.zip')),
    'ae4d3ac8a3be828e49c2bdca71350c0c35880f8b1476321a179369ec29a6d564');
  assert.equal(digest(read('raw/prior-self-check.zip')),
    '4c7bf7304874d2e3b85accbaf2852c65f429731140b59e7487ea38d1c32c355c');
});

test('prepare report binds the existing ordinary-user target and exact candidate', () => {
  const report = json('target-run/prepare-report.json');
  const candidate = json('target-run/候选身份.json');
  assert.equal(report.status, 'PREPARED_FOR_MANUAL_TEST_NOT_ACCEPTANCE');
  assert.equal(report.candidateVerified, true);
  assert.deepEqual(report.errors, []);
  assert.equal(report.machine.computerName, 'DESKTOP-86A9ATK');
  assert.equal(report.machine.isElevated, false);
  assert.equal(report.package.bytes, 2386317515);
  assert.equal(report.package.sha256, packageSha);
  assert.equal(candidate.package.sha256, packageSha);
  assert.equal(candidate.candidateId,
    '8f288c563470b46c675dfdf218f104f6366e10f80008802ff3e370b9f2c6e120');
  assert.equal(report.observation.productInvocationsByTool, 0);
  assert.equal(report.observation.newGInvocations, 0);
  assert.equal(report.observation.fullInvocations, 0);
});

test('all six reported preparation copies match actual received member bytes', () => {
  const report = json('target-run/prepare-report.json');
  assert.equal(report.copies.length, 6);
  for (const copy of report.copies) {
    const bytes = read(`target-run/${basename(copy.destination)}`);
    assert.equal(copy.sourceStable, true);
    assert.equal(copy.independentByteCopy, true);
    assert.equal(copy.sourceSha256, copy.copySha256);
    assert.equal(bytes.length, copy.bytes);
    assert.equal(digest(bytes), copy.copySha256);
  }
});

test('seven sample report entries match their manifest without claiming sample-body rehash', () => {
  const report = json('target-run/prepare-report.json');
  const manifest = json('target-run/样本清单.json');
  assert.equal(report.sampleVerification.length, 7);
  assert.equal(manifest.entries.length, 7);
  for (const expected of manifest.entries) {
    const matches = report.sampleVerification.filter(item => basename(item.path) === basename(expected.path));
    assert.equal(matches.length, 1, expected.path);
    assert.equal(matches[0].bytes, expected.bytes);
    assert.equal(matches[0].sha256, expected.sha256);
  }
  assert.equal(json('receipt.json').sampleBodiesIndependentlyRehashed, false);
});

test('fresh self-check has an explicit success verdict, empty stderr and limited engine scope', () => {
  const line = read('target-run/self-check-01.stdout.log').toString('utf8').split(/\r?\n/)[0];
  assert.ok(line.startsWith('T09.3-SELF-CHECK '));
  const result = JSON.parse(line.slice('T09.3-SELF-CHECK '.length));
  assert.equal(result.conclusion, 'PORTABLE-SELF-CHECK-OK');
  assert.deepEqual(result.problems, []);
  assert.equal(result.counts.missingEntries, 0);
  assert.equal(result.counts.mismatchedEntries, 0);
  for (const value of [result.runtime.electron.status, result.runtime.python.status, result.engine.status]) {
    assert.equal(value, 0);
  }
  assert.equal(result.engine.report.enabledCount, 1);
  assert.deepEqual(result.engine.report.categoriesFound, ['email']);
  assert.equal(result.engine.report.verifiedCount, 1);
  assert.equal(read('target-run/self-check-01.stderr.log').length, 0);
});

test('manual network evidence never promotes clean-machine, post-self-check process or delivery gates', () => {
  const receipt = json('receipt.json');
  assert.equal(receipt.verdict, 'TARGET_OFFLINE_SELF_CHECK_PASSED_MANUAL_NETWORK_CORROBORATED');
  assert.equal(receipt.networkEvidence.kind, 'PREPARE_SNAPSHOT_USER_STATEMENT_AND_LATER_PHOTO');
  assert.equal(receipt.networkEvidence.continuousCapture, false);
  assert.equal(receipt.processEvidenceScope, 'PREPARE_ONLY_NOT_POST_SELF_CHECK');
  assert.equal(receipt.normalOfflineLaunch, 'PENDING');
  assert.equal(receipt.historicalG, 'FAIL_NOT_REPRODUCED');
  assert.equal(receipt.historicalFull, 'FULL_FAILED');
  assert.equal(receipt.gBudget, 0);
  assert.equal(receipt.fullBudget, 0);
  for (const value of Object.values(receipt.deliveryGates)) assert.equal(value, false);
  const report = json('target-run/prepare-report.json');
  assert.equal(report.machine.offlineConfirmed, null);
  assert.equal(report.machine.machineClean, null);
  assert.ok(report.processAfter.observedAt.startsWith('2026-11-09T03:16:40'));
});

test('recorded before/after fingerprints preserve 25 existing changes without freezing future source', () => {
  const before = json('protected-before.json');
  const after = json('protected-after.json');
  assert.equal(before.length, 25);
  assert.deepEqual(after, before);
});

test('user network-scope decision removes duplicate whole-machine tests without promoting unrelated gates', () => {
  const decision = json('network-scope-decision.json');
  assert.equal(decision.authority, 'USER_EXPLICIT_SCOPE_CHANGE');
  assert.equal(decision.acceptanceCriterion, 'APPLICATION_CANNOT_ACCESS_NETWORK');
  assert.equal(decision.futureMethod, 'APPLICATION_NETWORK_BLOCK_WITH_UU_RETAINED');
  assert.equal(decision.separateWholeMachineOfflineTestRequired, false);
  assert.equal(decision.repeatCompletedNetworkTests, false);
  assert.equal(decision.recordActualNetworkMethod, true);
  assert.equal(decision.historicalEvidenceReclassified, false);
  assert.equal(decision.technicalEquivalenceClaim, false);
  assert.equal(decision.independentCleanEnvironmentTestRequired, true);
  for (const key of ['authorizesNewG', 'authorizesNewFullRegression', 'authorizesRetryOfFailedOcr',
    'promotesDeliveryGates', 'changesFirewallByThisRecord']) assert.equal(decision[key], false, key);
  const record = readFileSync(resolve(root, 'docs/verification/WB08-现场离线-20261109.md'), 'utf8');
  assert.match(record, /不再单独安排整机断网测试/);
  assert.match(record, /不重复已完成的断网项目/);
});
