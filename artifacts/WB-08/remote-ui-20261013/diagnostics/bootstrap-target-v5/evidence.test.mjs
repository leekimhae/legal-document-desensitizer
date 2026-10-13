import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const directory = fileURLToPath(new URL('.', import.meta.url));
const remote = resolve(directory, '../..');
const repository = resolve(remote, '../../..');
const json = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const receipt = json(join(directory, 'receipt.json'));
const report = json(join(directory, 'target-report.json'));

test('target v5 keeps the three received attachments byte-bound and all 35 copied inputs pinned', () => {
  for (const raw of receipt.raw) {
    const bytes = readFileSync(join(directory, raw.path));
    assert.equal(bytes.length, raw.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), raw.sha256);
  }
  const intent = json(join(directory, 'target-intent.json'));
  for (const value of [report, intent]) {
    assert.equal(value.runId, '879b3adfee0a4c91803d0611dadc869a');
    assert.equal(value.profileName, `T011-${value.runId}`);
    assert.equal(value.ownedRoot, `C:\\Users\\T\\Desktop\\测试v5\\owned-run-${value.runId}`);
  }
  assert.equal(report.localSynthetic, false);
  assert.deepEqual(report.copiedFiles, json(resolve(remote, 'bootstrap-probe-v5/runtime-manifest.json')).entries);
  assert.equal(report.copiedFiles.length, 35);
});

test('returned phase 2 proves probe NUL-open EACCES while preserving the cleanup failure', () => {
  assert.equal(report.status, 'incomplete');
  assert.equal(report.failureCode, 'HARNESS_RUN_FAILED');
  assert.deepEqual(report.phase, { schemaVersion: 1, purpose: 'WB08Bootstrap', ok: false,
    phase: 2, error: 'os', errno: 13, winerror: null });
  assert.deepEqual(receipt.phase, report.phase);
  assert.equal(receipt.observedBootstrapOperation, 'os.open(os.devnull, os.O_WRONLY)');
  const phaseSource = readFileSync(resolve(remote, 'bootstrap-probe-v5/phase.py'), 'utf8');
  assert.match(phaseSource, /def open_null\(\): state\['null'\] = os\.open\(os\.devnull, os\.O_WRONLY\)/);
  assert.match(phaseSource, /evaluate_steps\(\[dup_stdout, open_null, redirect_stdout/);
  assert.equal(report.harness, null);
  assert.equal(report.partialHarness.operationStage, 8);
  assert.equal(report.partialHarness.cleanupStage, 4);
  for (const key of ['selfCheckAttempted', 'selfCheckReturned', 'denyProbeAttempted', 'denyProbeReturned'])
    assert.equal(report.partialHarness[key], true, key);
  assert.equal(report.partialHarness.selfCheckExitCode, 102);
  assert.equal(report.partialHarness.denyProbeExitCode, 13);
  assert.equal(report.partialHarness.denyProbeDenied, true);
  assert.equal(report.partialHarness.capabilitiesGranted, 0);
  assert.equal(report.partialHarness.aclRestored, false);
  assert.equal(report.partialHarness.profileDeleted, true);
  for (const key of ['partialMetadataFailureCode', 'phaseMetadataFailureCode', 'operationFailureMetadata'])
    assert.equal(report[key], null, key);
  assert.equal(receipt.originalPdfRootCauseVerifiedByRetest, false);
});

test('a634 recovery covers only that diagnostic run and new 879 remains unverified', () => {
  const previous = json(join(directory, 'target-previous-cleanup.json'));
  assert.equal(previous.runId, 'a6347d8d3a314ad1b5bc1db59d79908f');
  assert.equal(previous.localSynthetic, false);
  assert.equal(previous.cleanupComplete, true);
  assert.equal(previous.accountScopeVerified, true);
  assert.equal(previous.profileResult, 'already-absent');
  assert.equal(previous.profileDirectoryResult, 'confirmed-absent');
  assert.equal(previous.ownedRootResult, 'removed');
  assert.equal(previous.ownedProcessCount, 0);
  for (const key of ['aclRestorationAsserted', 'caseAccessed', 'otherProcessesKilled', 'originalRuntimeTouched'])
    assert.equal(previous[key], false, key);
  assert.equal(receipt.priorRunCleanupVerified, true);
  assert.equal(receipt.newRunCleanupVerified, false);
  assert.equal(report.ownedProcessCount, null);
  assert.equal(report.ownedRootRemoved, false);
  assert.equal(report.cleanupVerified, false);
});

test('local native smoke is zero-material startup and owned cleanup evidence, not target PDF acceptance', () => {
  const path = resolve(remote, '../inherited-quiet-20261013/native-smoke-13d79630-e948-4bb2-aad8-0f523af9a89e.json');
  const bytes = readFileSync(path);
  assert.equal(bytes.length, 2118);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),
    '98d1c2475a42acd61ddc5115232d8f94485f5ab016b698db8f77090fe193f723');
  const smoke = JSON.parse(bytes.toString('utf8'));
  assert.equal(smoke.purpose, 'WB08InheritedQuietNativeSmoke');
  assert.equal(smoke.localSynthetic, true);
  assert.equal(smoke.passed, true);
  assert.equal(smoke.exitCode, 0);
  assert.equal(smoke.bootstrapStderrBytes, 0);
  assert.equal(smoke.treeAndHostCleaned, true);
  assert.equal(smoke.ownedRootRemoved, true);
  assert.deepEqual(smoke.events.filter(row => row.type === 'progress').map(row => row.stage), ['starting', 'checking']);
  assert.deepEqual(smoke.events.find(row => row.type === 'result').result, { core: 'ready' });
  const exited = smoke.events.find(row => row.event === 'exited');
  assert.equal(exited.exitCode, 0); assert.equal(exited.stderrBytes, 0); assert.equal(exited.treeReaped, true);
  const cleaned = smoke.events.find(row => row.event === 'cleaned');
  assert.equal(cleaned.runtimeAclRemoved, true); assert.equal(cleaned.profileDeleted, true);
  for (const key of ['functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(smoke[key], false);
});

test('current observations distinguish target NUL evidence, local candidate and outstanding target functional gates', () => {
  const run = json(join(remote, 'observed-run.json'));
  const latest = run.observations.find(row => row.id === 'target-v5-null-device-denied');
  assert.ok(latest);
  assert.deepEqual(latest.evidence, ['diagnostics/bootstrap-target-v5/receipt.json']);
  assert.match(latest.actual, /phase2.*errno13.*selfExit102/);
  assert.match(latest.actual, /AclRestored=false.*ProfileDeleted=true/);
  assert.equal(run.localActions.productCodeChanged, true);
  assert.equal(run.localActions.fullZipRebuilt, false);
  assert.equal(run.localActions.targetCandidateRetested, true);
  assert.equal(run.currentCandidateObservation.status, 'TEXT_PDF_UI_COMPLETED');
  assert.equal(run.currentCandidateObservation.targetIdentityVerified, true);
  assert.deepEqual(run.results, { formalPassed: 0, observedPartial: 5, failed: 1, notRun: 18 });
  assert.deepEqual(run.cleanup.verifiedDiagnosticRunIds,
    ['75ed585c6b154765af207a4c275f8a97', 'a6347d8d3a314ad1b5bc1db59d79908f', '879b3adfee0a4c91803d0611dadc869a']);
  assert.deepEqual(run.cleanup.unverifiedDiagnosticRunIds, []);
  assert.equal(run.cleanup.targetVerified, false);
  assert.equal(run.failure.rootCause, null);
  for (const gate of Object.values(run.gates)) assert.equal(gate, false);
  for (const key of ['functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
});

test('current documentation names target phase and local candidate without declaring functional acceptance', () => {
  const record = readFileSync(resolve(repository, 'docs/verification/WB-08-验收.md'), 'utf8');
  const diagnosis = readFileSync(join(remote, 'diagnosis.md'), 'utf8');
  for (const source of [record, diagnosis]) {
    assert.match(source, /879b3adfee0a4c91803d0611dadc869a/);
    assert.match(source, /os\.open\(os\.devnull, os\.O_WRONLY\)/);
    assert.match(source, /AclRestored=false/);
    assert.match(source, /core\.status/);
    assert.match(source, /目标.*复验.*待/);
    assert.match(source, /distributionAllowed=false/);
  }
});
