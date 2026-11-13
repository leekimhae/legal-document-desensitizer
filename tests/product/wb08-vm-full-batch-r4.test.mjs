import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as policy from '../../tools/wb08/vm-full-batch/policy.mjs';
import { R4_SCOPE } from '../../tools/wb08/r4-candidate-metadata.mjs';

const MANIFEST = '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997';
const HOST = '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789';
const OCR_POLICY = '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6';
const SID = 'S-1-5-21-2495684262-3924623351-999977332-1001';
const token = () => ({ identity: 'DESKTOP-NTBK127\\小李', userProfile: 'C:\\Users\\小李',
  targetUserSid: SID, probeUserSid: SID, sid: SID, tokenElevation: false,
  isInRoleAdministrator: false, tokenIntegrityRid: 8192, sessionId: 1, userInteractive: true });
function evidence() {
  return {
    selfcheck: { schemaVersion: 1, status: 'DEPLOYED_NOMODEL_PACKAGECHECK_PASS', softwareRoot: R4_SCOPE.softwareRoot,
      componentManifestSha256: '7ff815b18515ec9895c8ab44335e318b3db8a5d1c8499386629ed8eabcc262d6',
      identity: token(), selfcheckOnly: true, nativeLifecycleInvoked: false, ocrInvoked: false, error: null,
      mainProcess: { exitCode: 0, naturalExit: true, captureComplete: true, stderrBytes: 0 },
      packageCheck: { passed: true, parsed: true, markerCount: 1, report: { conclusion: 'PORTABLE-SELF-CHECK-OK', problems: [],
        counts: { declaredEntries: 30448, countedEntries: 30448, verifiedEntries: 30447, declaredBytes: 3848758592,
          countedBytes: 3848758592, missingEntries: 0, mismatchedEntries: 0 } } } },
    native: { schemaVersion: 1, status: 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY', candidateScope: 'r4-component',
      completeCandidate: false, noModelOnly: true, cleanup: true, recoveryEntries: [], token: token(),
      candidate: { installRoot: R4_SCOPE.softwareRoot, softwareManifestSha256: MANIFEST },
      candidatePinAudit: { allConsistent: true, hostSha256: HOST, policySha256: OCR_POLICY, softwareManifestSha256: MANIFEST,
        reportSha256: '03fe7c65b2eb055b2725e0bb0e03831513dd4b9f9f26f0489e675009a05302a8' },
      outcome: { passed: true, cleanupConfirmed: true, naturalHostExit: true, hostExitCode: 0, forcedTermination: false,
        nativeFacts: { runtimeAclRemovedReported: true, profileDeletedReported: true, treeReapedReported: true,
          modelLoadRequested: false, ocrRequested: false } } },
    worker: { runId: '3771ecd5-4234-4416-a734-d84be772b776', qaManifestSha256: '5695c2af97c6b2f7933389d9319d5bda0fef2ceabfecb1de56a36cfd729efc7a',
      state: 'NATURAL_EXIT', naturalExit: true, captureComplete: true, streamsSettled: true, exitCode: 0, stderrBytes: 0, pid: 7372 },
  };
}
function completeEvidence() {
  const e = evidence();
  Object.assign(e.native, { runId: e.worker.runId, qaManifestSha256: e.worker.qaManifestSha256, pid: e.worker.pid });
  e.wrapper = { runId: e.worker.runId, qaManifestSha256: e.worker.qaManifestSha256,
    status: 'COMPLETE', passed: true, cleanup: true, retryPerformed: false, worker: structuredClone(e.worker) };
  return e;
}
const admit = e => policy.validateR4Prerequisites(e.selfcheck, e.native, e.worker, e.wrapper);

test('business scope exactly follows R4 while Main/renderer remain at 5c', () => {
  const { SCOPE } = policy;
  assert.equal(SCOPE.bundleRoot, R4_SCOPE.candidateBundle);
  assert.equal(SCOPE.softwareRoot, R4_SCOPE.softwareRoot);
  assert.equal(SCOPE.groups.positive.label, R4_SCOPE.positiveCase);
  assert.equal(SCOPE.groups.negative.label, R4_SCOPE.negativeCase);
  assert.equal(SCOPE.groups.positive.publishParent, R4_SCOPE.positiveRoot);
  assert.equal(SCOPE.groups.negative.publishParent, R4_SCOPE.negativeRoot);
  assert.equal(SCOPE.networkGroup, R4_SCOPE.groupPrefix);
  assert.equal(SCOPE.softwareManifestSha256, MANIFEST);
  assert.equal(SCOPE.mineruHostSha256, HOST);
  assert.equal(SCOPE.ocrPolicySha256, OCR_POLICY);
  assert.equal(SCOPE.sourceCommit, '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485');
  assert.equal(SCOPE.nativeSourceCommit, '1eb769746b6c912c5fffdbf18dc20f22035c0c38');
  assert.match(SCOPE.evidenceRoot, /vm-full-batch-r4-20261113$/u);
  assert.equal(SCOPE.oncePath, 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\vm-full-batch-20261113.once.json');
  const receipt = JSON.parse(readFileSync(new URL('../../artifacts/WB-08/r4-full-candidate-20261113/full-carrier-receipt.json', import.meta.url), 'utf8'));
  assert.equal(receipt.status, 'R4_FULL_CARRIER_READBACK_PASS_NOT_ACCEPTANCE');
  assert.equal(SCOPE.candidateZipSha256, receipt.sha256);
});

test('R4 prerequisites accept actual deployment/NoModel shapes without elevating business gates', () => {
  assert.equal(typeof policy.validateR4Prerequisites, 'function');
  const e = completeEvidence();
  const result = admit(e);
  assert.equal(result.softwareManifestSha256, MANIFEST);
  assert.equal(result.nativeNoModelOnly, true);
  assert.equal(result.functionalAcceptance, false);
});

test('stale A4, partial checks, elevation, forced Host exit or residuals refuse business preparation', () => {
  assert.equal(typeof policy.validateR4Prerequisites, 'function');
  const mutations = [e => e.selfcheck.status = 'PASS_PACKAGE_SELFCHECK_NON_ELEVATED',
    e => e.selfcheck.softwareRoot = 'C:\\WB08独立验收-20261113\\old',
    e => e.selfcheck.componentManifestSha256 = 'f'.repeat(64), e => e.selfcheck.mainProcess.naturalExit = false,
    e => e.selfcheck.packageCheck.report.counts.verifiedEntries--, e => e.selfcheck.identity.tokenElevation = true,
    e => e.selfcheck.nativeLifecycleInvoked = true, e => e.native.status = 'FAILED',
    e => e.native.candidate.softwareManifestSha256 = '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4',
    e => e.native.candidatePinAudit.hostSha256 = 'f'.repeat(64), e => e.native.candidatePinAudit.policySha256 = 'f'.repeat(64),
    e => e.native.token.targetUserSid = 'S-1-5-21-OTHER', e => e.native.cleanup = false,
    e => e.native.recoveryEntries.push('unsettled.sidecar.json'), e => e.native.outcome.forcedTermination = true,
    e => e.native.outcome.hostExitCode = 2, e => e.native.outcome.nativeFacts.modelLoadRequested = true,
    e => e.native.outcome.nativeFacts.profileDeletedReported = false, e => e.worker.exitCode = 7,
    e => e.wrapper.status = 'PENDING', e => e.wrapper.cleanup = false,
    e => e.wrapper.worker.captureComplete = false, e => e.native.runId = 'OLD-RUN'];
  for (const mutate of mutations) { const e = completeEvidence(); mutate(e); assert.throws(() => admit(e)); }
});

test('actual R4 receipts satisfy the same pure admission; no Guest or product is started', () => {
  assert.equal(typeof policy.validateR4Prerequisites, 'function');
  const read = relative => JSON.parse(readFileSync(new URL('../../artifacts/WB-08/native-pin-candidate-20261113/' + relative, import.meta.url), 'utf8').replace(/^\uFEFF/u, ''));
  assert.equal(policy.validateR4Prerequisites(read('deployment-evidence/component-deployment-r4-20261113.json'), read('native-attempt-03-pass/native-preflight.json'),
    read('native-attempt-03-pass/native-preflight-r4-3771ecd5-4234-4416-a734-d84be772b776.worker.json'),
    read('native-attempt-03-pass/native-preflight-r4-3771ecd5-4234-4416-a734-d84be772b776.wrapper.json')).nativeNoModelOnly, true);
});

test('all four prerequisite paths/bytes are fixed while ordinary-network declarations remain allowed', () => {
  const manifest = { schemaVersion: 1, task: policy.SCOPE.task, runId: '00000000-0000-4000-8000-000000000099',
    sourceCommit: policy.SCOPE.sourceCommit, candidateZipSha256: policy.SCOPE.candidateZipSha256,
    softwareManifestSha256: MANIFEST, scanSha256: policy.SCOPE.scanSha256, attemptBudget: 1, phase: 'import-parse-only',
    hostBudgetReceiptPath: 'C:\\proof\\budget.json', hostBudgetReceiptSha256: 'c'.repeat(64),
    deadlines: { startupMs: 1000, actionMs: 1000, positiveBatchMs: 1000, negativeBatchMs: 1000, shutdownMs: 1000 },
    inputs: policy.MATERIALS.map(x => ({ ...x })), driverFiles: Object.fromEntries(policy.OWN_FILES.map(x => [x, 'a'.repeat(64)])),
    prerequisites: { ...structuredClone(policy.PREREQUISITES), network: { path: 'C:\\proof\\network.json', sha256: 'd'.repeat(64), declaredStatus: 'NETWORK_UNVERIFIED' } } };
  for (const status of ['NETWORK_UNVERIFIED', 'RULES_ONLY', 'REVIEWED_APP_DENIAL_EVIDENCE']) {
    const m = structuredClone(manifest); m.prerequisites.network.declaredStatus = status; assert.equal(policy.validateRunManifest(m), m);
  }
  for (const name of Object.keys(policy.PREREQUISITES)) for (const bad of [{ path: 'C:\\proof\\old.json' }, { sha256: 'f'.repeat(64) }]) {
    const m = structuredClone(manifest); Object.assign(m.prerequisites[name], bad); assert.throws(() => policy.validateRunManifest(m));
  }
});

test('executed runtime bytes remain in the original commit while current files disable Git text conversion', () => {
  const pins = {
    'main.mjs': 'b008b8874327dfd67295ac3e58734f66a01bd3d57b9dbe24a1246cce9fd23a02',
    'policy.mjs': '28676ba3200e96df79cce44d9f6290b85c4efaf685c3921aca7b2cb4f804ee40',
    'flow.mjs': 'cad40518d6481ac58487535acb7756ba2ee249b4b05546635963c8adcf8d4974',
    'token-proof.ps1': '50b6fb3bcfb5c4ec0eb130927d68c402ddb91722a315e3f8dac35a12cae3d7ba',
    'package.json': '4856ccc8dd3f40bbe6534715d44faf7fe67ba5b832adbb390b372afad1523e93',
  };
  for (const [name, expected] of Object.entries(pins)) {
    const path = 'tools/wb08/vm-full-batch/' + name;
    assert.equal(execFileSync('git', ['check-attr', 'text', '--', path], { encoding: 'utf8' }).trim(), path + ': text: unset');
    const executedBytes = execFileSync('git', ['show', 'a56e5bf48ec7f399dc9f355caadaf17a40dad3a6:' + path]);
    assert.equal(createHash('sha256').update(executedBytes).digest('hex'), expected, 'original d843 bytes must remain unchanged');
    assert.equal(execFileSync('git', ['hash-object', '--', path], { encoding: 'utf8' }),
      execFileSync('git', ['hash-object', '--no-filters', '--', path], { encoding: 'utf8' }), 'Git must store the exact runtime bytes');
  }
});
