import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { validateQaManifest } from '../../tools/wb08/vm-native-preflight/policy.mjs';

const root = new URL('../../artifacts/WB-08/native-pin-candidate-20261113/', import.meta.url);
const bytes = name => readFileSync(new URL(name, root));
const json = name => JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/u, ''));
const hash = value => createHash('sha256').update(value).digest('hex');
const component = json('component-manifest.json');
const manifestBytes = bytes('software-overlay/便携清单.json');
const manifest = JSON.parse(manifestBytes);
const hostSha = '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789';
const manifestSha = '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997';

test('Git preserves the reviewed exact bytes of all five QA runtime files', () => {
  const names = ['main.mjs', 'policy.mjs', 'lifecycle.mjs', 'token-proof.ps1', 'run-limited.ps1'];
  const paths = names.map(name => 'tools/wb08/vm-native-preflight/' + name);
  const result = execFileSync('git', ['check-attr', '-z', 'text', '--', ...paths], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8',
  }).split('\0');
  const validation = JSON.parse(readFileSync(new URL('../../artifacts/WB-08/vm-acceptance-20261113/native-policy-audit/qa-source-validation-diagnostic-fix.json', import.meta.url), 'utf8'));
  for (let index = 0; index < names.length; index++) {
    assert.equal(result[index * 3 + 2], 'unset', paths[index]);
    assert.equal(hash(readFileSync(new URL('../../' + paths[index], import.meta.url))), validation.files[names[index]]);
  }
});

test('component records bind actual build, audit and overlay bytes without advancing acceptance', () => {
  const report = json('native-component-report.json');
  assert.equal(report.buildInvocations, 1);
  assert.equal(report.limits.noModelOnly, true);
  for (const [key, value] of Object.entries(report.limits)) {
    if (!['noModelOnly', 'productionCliBlocked'].includes(key)) assert.equal(value, false, key);
  }
  assert.equal(report.limits.productionCliBlocked, true);
  assert.equal(report.records.length, 5);
  for (const entry of report.records) {
    const raw = bytes(win32.basename(entry.path));
    assert.equal(raw.length, entry.bytes);
    assert.equal(hash(raw), entry.sha256);
  }
  const build = json('build-receipt.json');
  assert.equal(build.invocations, 1);
  assert.equal(build.invocationExitCode, 0);
  assert.equal(build.sourceInputsUnchanged, true);
  assert.equal(build.protectedInputsUnchanged, true);
  assert.equal(build.sourceHead, '1eb769746b6c912c5fffdbf18dc20f22035c0c38');
  assert.equal(hash(bytes('build/MineruHost.exe')), hostSha);
  assert.equal(hash(bytes('build/MineruIntegrity.cs')), build.integrity.sha256);
});

test('only four fixed payloads form the NoModel overlay and each matches its original-byte pin', () => {
  assert.deepEqual(component.entries.map(row => row.path).sort(), [
    'out/native/MineruHost.exe', 'references/mineru/ocr-policy.json', '使用说明.txt', '便携清单.json',
  ].sort());
  for (const entry of component.entries) {
    assert.equal(entry.payload, 'software-overlay/' + entry.path);
    const raw = bytes(entry.payload);
    assert.equal(raw.length, entry.after.bytes);
    assert.equal(hash(raw), entry.after.sha256);
    assert.notEqual(entry.before.sha256, entry.after.sha256);
  }
  assert.equal(component.instructions.requireFreshRoot, true);
  assert.equal(component.instructions.overwriteFrozenRoot, false);
  assert.equal(component.instructions.completeCandidate, false);
  assert.equal(component.instructions.originalTInstaller, false);
  for (const key of ['nativeExecuted', 'ocr', 'G', 'full', 'functionalAcceptance', 'offlineAcceptance',
    'independentEnvironmentAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) {
    assert.equal(component[key], false, key);
  }
});

test('new software manifest closes actual payload totals and preserves the other parser and name rule', () => {
  assert.equal(hash(manifestBytes), manifestSha);
  assert.equal(manifest.entries.length, 30447);
  assert.equal(manifest.declaredEntries, 30448);
  assert.equal(manifest.selfDigestExcluded, '便携清单.json');
  assert.equal(manifest.entries.reduce((sum, row) => sum + row.bytes, manifestBytes.length), 3848758592);
  assert.equal(manifest.declaredBytes, 3848758592);
  for (const pin of component.verification.protectedBefore) {
    const row = manifest.entries.find(entry => entry.path === pin.path);
    assert.equal(row?.bytes, pin.bytes);
    assert.equal(row?.sha256, pin.sha256);
  }
  const verification = json('overlay-verification.json');
  assert.equal(verification.basisChangedRows, 1);
  assert.equal(verification.basisUnchangedRows, 30446);
  assert.equal(verification.componentManifestSha256, hash(bytes('component-manifest.json')));
});

test('compiled MinerU dictionary matches all thirteen exact candidate entries without executing Native', () => {
  const audit = json('new-host-dictionary-audit.json');
  assert.equal(audit.assemblySha256, hostSha);
  assert.equal(audit.count, 13);
  assert.equal(audit.missing, 0);
  assert.equal(audit.extra, 0);
  assert.equal(audit.nativeExecuted, false);
  assert.equal(audit.cctorExecuted, false);
  assert.equal(audit.ocr, false);
  for (const entry of audit.entries) {
    assert.equal(entry.matches, true);
    assert.equal(entry.sha256, entry.plannedSha256);
    assert.equal(manifest.entries.find(row => row.path === entry.path)?.sha256, entry.sha256);
  }
});

test('synthetic OCR policy admits exactly the four reviewed samples and remains production-disabled', () => {
  const policy = json('software-overlay/references/mineru/ocr-policy.json');
  assert.equal(policy.scope, 'synthetic-ocr-only');
  assert.equal(policy.productionReady, false);
  assert.deepEqual(policy.allowedSourceSha256, [
    'a31356d5a034ae732074a6e086319a4122213510d0e828f0631bd5995e0fb7b3',
    'cfd79f35299dab470e990ffb69e958ac75f3ce225a9650e82d214f43a26ea52c',
    '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828',
    'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba',
  ]);
});

test('actual R4 deployment is ordinary-user owned with a natural complete package self-check', () => {
  const prefix = 'deployment-evidence/component-deployment-r4-20261113';
  const record = json(prefix + '.json');
  assert.equal(record.status, 'DEPLOYED_NOMODEL_PACKAGECHECK_PASS');
  assert.equal(record.identity.tokenElevation, false);
  assert.equal(record.identity.isInRoleAdministrator, false);
  assert.equal(record.identity.tokenIntegrityRid, 8192);
  assert.equal(record.identity.sessionId, 1);
  assert.equal(record.extractedFiles, 30475);
  assert.equal(record.overlayFiles, 4);
  assert.deepEqual(record.softwareTotals, { files: 30448, bytes: 3848758592 });
  assert.equal(record.mainProcess.naturalExit, true);
  assert.equal(record.mainProcess.captureComplete, true);
  assert.equal(record.mainProcess.exitCode, 0);
  assert.equal(bytes(prefix + '.stderr.log').length, 0);
  assert.equal(bytes(prefix + '.stdout.log').length, 1340);
  assert.equal(record.packageCheck.passed, true);
  assert.equal(record.packageCheck.report.counts.verifiedEntries, 30447);
  assert.equal(record.packageCheck.report.counts.missingEntries, 0);
  assert.equal(record.packageCheck.report.counts.mismatchedEntries, 0);
  for (const owner of record.ownerReadback) assert.equal(owner.ownerSid, record.identity.sid);
  assert.equal(record.nativeLifecycleInvoked, false);
  assert.equal(record.ocrInvoked, false);
  const index = json('deployment-evidence/evidence-manifest.json');
  for (const entry of index.entries) {
    const raw = bytes('deployment-evidence/' + entry.path);
    assert.equal(raw.length, entry.bytes);
    assert.equal(hash(raw), entry.sha256);
  }
});

test('deployment task is naturally cleaned and the next exact no-model manifest only binds committed files', () => {
  const closed = json('deployment-evidence/component-deployment-r4-task-closeout.json');
  assert.equal(closed.cleanup, true);
  assert.equal(closed.lastTaskResult, 0);
  assert.equal(closed.stateBefore, 'Ready');
  assert.equal(closed.nativeLaunched, false);
  const plan = json('execution-inputs/native-run-plan.json');
  const base = 'execution-inputs/native-preflight-r4/' + plan.runId + '/';
  const raw = bytes(base + 'qa-manifest.json');
  const qa = validateQaManifest(JSON.parse(raw));
  assert.equal(hash(raw), closed.qaManifestSha256);
  assert.equal(hash(raw), plan.qaManifestSha256);
  assert.equal(qa.sourceCommit, 'd8e570192a866761e1da3643f9557602670cb727');
  for (const [name, digest] of Object.entries(qa.files)) assert.equal(hash(bytes(base + name)), digest);
  assert.equal(plan.requiresSuccessfulDeploymentBeforeLaunch, true);
  assert.equal(plan.business, false);
  assert.equal(plan.ocr, false);
});

test('the first native QA admission failure remains original evidence and cannot count as Native or OCR success', () => {
  const base = 'native-attempt-01-failure/';
  const record = json(base + 'failure-manifest.json');
  assert.equal(record.status, 'FAILED_BEFORE_NATIVE');
  assert.equal(record.nativeLaunched, false);
  assert.equal(record.ocr, false);
  assert.equal(record.business, false);
  for (const entry of record.entries) {
    const raw = bytes(base + entry.path);
    assert.equal(raw.length, entry.bytes);
    assert.equal(hash(raw), entry.sha256);
  }
  const output = JSON.parse(bytes(base + 'native-preflight-r4-' + record.runId + '.stdout.bin').toString('utf8'));
  assert.equal(output.code, 'TOKEN_PROBE_STDERR');
  assert.equal(output.pid, 5004);
  assert.equal(output.status, 'FAIL_NATIVE_ISOLATION_PREFLIGHT');
  assert.equal(output.serialLockPreserved, false);
  assert.equal(output.outcome, undefined);
  for (const value of Object.values(output.gates)) assert.equal(value, false);
  const followup = json(base + 'native-unpublished-records-01.json');
  assert.equal(followup.nativeProcesses.length, 0);
  assert.equal(followup.records.length, 1);
  const unpublished = followup.records[0];
  const original = bytes(base + win32.basename(unpublished.path));
  assert.deepEqual(original, Buffer.from(unpublished.rawBase64, 'base64'));
  assert.equal(unpublished.state, 'WORKER_FAILED');
  assert.equal(unpublished.errorType, 'System.Management.Automation.CommandNotFoundException');
  assert.equal(unpublished.pid, 5004);
  assert.equal(unpublished.exitCode, 1);
  assert.equal(unpublished.naturalExit, true);
});

test('second run retains the actual diagnostic rejection and uncertain native recovery without a false pass', () => {
  const base = 'native-attempt-02-failure/';
  const record = json(base + 'failure-manifest.json');
  for (const entry of record.entries) {
    const raw = bytes(base + entry.path);
    assert.equal(raw.length, entry.bytes);
    assert.equal(hash(raw), entry.sha256);
  }
  const state = json(base + 'native-preflight.json');
  assert.equal(state.code, 'PROTOCOL_ERROR');
  assert.equal(state.outcome.controls.length, 1);
  assert.equal(state.outcome.events.length, 0);
  assert.equal(state.outcome.forcedTermination, true);
  assert.equal(state.outcome.cleanupConfirmed, false);
  assert.equal(state.cleanup, false);
  assert.equal(state.token.tokenElevation, false);
  assert.equal(state.tokenProbe.exitCode, 0);
  assert.equal(state.tokenProbe.stderr.bytes, 0);
  const chunk = state.outcome.lifecycle.find(row => row.kind === 'stdout-chunk');
  const wire = Buffer.from(chunk.wireBase64, 'base64');
  assert.equal(wire.readUInt32BE(0), wire.length - 4);
  const actual = JSON.parse(wire.subarray(4));
  assert.equal(actual.event, 'diagnostic');
  assert.equal(actual.source, 'native');
  assert.equal(actual.diagnostic.phase, 'native-intent');
  assert.equal(bytes(base + 'recovery-journal.sidecar.json').length, 0);
  assert.equal(record.profileAndAclCleanupUnknown, true);
  assert.equal(record.activeLockPreserved, true);
  assert.equal(record.fullCarrierBuildAllowed, false);
  assert.equal(record.ocr, false);
});

test('manual time-bounded observation supplements unknown API without rewriting the failed run', () => {
  const base = 'native-attempt-02-failure/';
  const raw = bytes(base + 'recovery-readonly-actual.json');
  assert.equal(hash(raw), '4f35c3fb11ae10f020124247a9a1936a1523c662b73e00782a76148d5a41fea3');
  const audit = JSON.parse(raw);
  assert.equal(audit.conclusion, 'BLOCKED_RESIDUE_OR_UNKNOWN');
  assert.equal(audit.acl.planned, 28607);
  assert.equal(audit.acl.queried, 28607);
  assert.equal(audit.acl.matches, 0);
  assert.equal(audit.acl.complete, true);
  assert.equal(audit.processCandidates.length, 0);
  assert.equal(audit.profileAfter.folderAbsentConfirmed, false);
  const directoryRaw = bytes(base + 'native-run02-profile-directory-check.json');
  assert.equal(hash(directoryRaw), 'b5605a99761963053cee7e72038ee8827cfbe32eb40ec3ccc5ee13eeee588aba');
  const directory = JSON.parse(directoryRaw);
  assert.equal(directory.packagesRootReadable, true);
  assert.equal(directory.ancestorsReparse, false);
  assert.equal(directory.exactNameMatches.length, 0);
  assert.equal(directory.paths.length, 3);
  for (const row of directory.paths) assert.equal(row.state, 'NOT_FOUND');
  const closeout = json(base + 'native-run02-manual-closeout.json');
  assert.equal(closeout.lockArchived, true);
  assert.equal(closeout.lockBytes, 99);
  assert.equal(closeout.oldScratchPreserved, true);
  assert.equal(closeout.oldZeroByteJournalPreserved, true);
  assert.equal(closeout.originalAuditBlockedUnchanged, true);
  assert.equal(closeout.oldRunPassed, false);
  assert.equal(closeout.nativeRecovered, false);
  assert.equal(closeout.budgetChanged, false);
});

test('third run proves the complete real native lifecycle and natural cleanup only', () => {
  const base = 'native-attempt-03-pass/';
  const index = json(base + 'evidence-manifest.json');
  for (const row of index.entries) {
    const raw = bytes(base + row.path);
    assert.equal(raw.length, row.bytes);
    assert.equal(hash(raw), row.sha256);
  }
  const state = json(base + 'native-preflight.json');
  assert.equal(state.status, 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY');
  assert.equal(state.cleanup, true);
  assert.equal(state.outcome.passed, true);
  assert.equal(state.outcome.forcedTermination, false);
  assert.equal(state.outcome.naturalHostExit, true);
  assert.equal(state.outcome.hostExitCode, 0);
  assert.deepEqual(state.outcome.controls.map(row => row.type), ['host.prepare', 'host.run', 'host.terminate', 'host.cleanup']);
  assert.deepEqual(state.outcome.events.map(row => row.event), ['prepared', 'started', 'exited', 'cleaned']);
  assert.deepEqual(state.recoveryEntries, []);
  assert.equal(state.outcome.diagnostics.length, 9);
  assert.equal(state.token.tokenElevation, false);
  const wrapper = json(base + 'native-preflight-r4-' + index.runId + '.wrapper.json');
  assert.equal(wrapper.passed, true);
  assert.equal(wrapper.cleanup, true);
  assert.equal(wrapper.taskInfo.lastTaskResult, 0);
  for (const value of Object.values(state.gates)) assert.equal(value, false);
  const power = json(base + 'vm-sleep-policy-restored.json');
  assert.equal(power.afterAcSeconds, 900);
  assert.equal(power.afterDcSeconds, 600);
  assert.equal(power.restoreRequired, false);
  assert.equal(power.hostPowerSettingsChanged, false);
});
