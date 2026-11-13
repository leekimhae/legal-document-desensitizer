import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { win32 } from 'node:path';

const COMMON_SCOPE = Object.freeze({
  guestRoot: 'C:\\Users\\Public\\Documents\\WB08-Acceptance',
  identity: 'DESKTOP-NTBK127\\小李', userProfile: 'C:\\Users\\小李', sessionId: 1,
});
export const FIXED_SCOPES = Object.freeze({
  'r4-component': Object.freeze({ ...COMMON_SCOPE, name: 'r4-component', enabled: true,
    task: 'WB08-VM-NATIVE-PREFLIGHT-R4-COMPONENT-20261113',
    completeCandidate: false, noModelOnly: true,
    softwareRoot: 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
    softwareManifestSha256: '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997',
    hostSha256: '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789',
    policySha256: '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6',
  }),
  'a4-baseline': Object.freeze({ ...COMMON_SCOPE, name: 'a4-baseline', enabled: false,
    blockedReason: 'A4_MINERU_SHARED_WORKER_PIN_MISMATCH',
    task: 'WB08-VM-NATIVE-PREFLIGHT-A4-20261113',
    softwareRoot: 'C:\\WB08独立验收-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
    softwareManifestSha256: '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4',
    hostSha256: 'f8c0963720ebe8d03e2b8e7107fe28ce351cd5a51acd196174e41e694b10ad8e',
    policySha256: 'bbb3184e1699223fcf89f365fa46859a234a1baa113becd52094fc46da80b8cb',
  }),
  // Historical five-metadata proposal: NOT an executable candidate scope.
  'r3-historical': Object.freeze({ ...COMMON_SCOPE, name: 'r3-historical', enabled: false,
    task: 'WB08-VM-NATIVE-PREFLIGHT-R3-20261113',
    softwareRoot: 'C:\\WB08独立验收-R3-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
    softwareManifestSha256: '2dd31d0e2b206e110f3850288fae002cedb15f56923d1f8fce70b2a7f66976b6',
    hostSha256: 'f8c0963720ebe8d03e2b8e7107fe28ce351cd5a51acd196174e41e694b10ad8e',
    policySha256: '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6',
    blockedReason: 'HOST_POLICY_PIN_CONFLICT',
  }),
});
export const SCOPE = FIXED_SCOPES['r4-component'];
export const CANDIDATE_PIN_AUDIT = Object.freeze({
  schemaVersion: 1, candidateScope: 'r4-component', allConsistent: true,
  completeCandidate: false, noModelOnly: true,
  reportPath: 'artifacts/WB-08/vm-acceptance-20261113/native-policy-audit/new-host-and-component-independent-review.json',
  reportSha256: '03fe7c65b2eb055b2725e0bb0e03831513dd4b9f9f26f0489e675009a05302a8',
  hostSha256: '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789',
  softwareManifestSha256: '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997',
  policySha256: '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6',
  sharedWorkerExpectedSha256: '1312bd4d789af88b2a36d61bd842255e4544885692847fca6eb67eb1ad26b876',
  sharedWorkerActualSha256: '1312bd4d789af88b2a36d61bd842255e4544885692847fca6eb67eb1ad26b876',
});
export function assertCandidatePinAudit() {
  assert.equal(CANDIDATE_PIN_AUDIT.allConsistent, true, 'CANDIDATE_PIN_AUDIT_BLOCKED');
  assert.equal(SCOPE.enabled, true, 'FIXED_SCOPE_BLOCKED');
  assert.equal(CANDIDATE_PIN_AUDIT.candidateScope, SCOPE.name, 'AUDIT_SCOPE_BINDING');
  for (const key of ['hostSha256', 'policySha256', 'softwareManifestSha256']) assert.equal(CANDIDATE_PIN_AUDIT[key], SCOPE[key], 'AUDIT_PIN_BINDING');
}
export const OWN_FILES = Object.freeze(['main.mjs', 'policy.mjs', 'lifecycle.mjs', 'token-proof.ps1', 'run-limited.ps1']);
export const PIN_PATHS = Object.freeze(['out/native/MineruHost.exe', 'python-core/desensitizer_core/mineru_worker.py', 'references/mineru/runtime-lock.json', 'references/mineru/ocr-policy.json']);
// Production OCR service's prepare/cleanup limits; no business/model deadline exists here.
export const DEADLINES = Object.freeze({ prepareMs: 600_000, runMs: 30_000, terminateMs: 15_000, cleanupMs: 180_000, exitMs: 10_000 });
export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const SHA = /^[a-f0-9]{64}$/u;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const parseJson = bytes => JSON.parse(String(bytes).replace(/^\uFEFF/u, ''));
export function exactKeys(value, keys) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'OBJECT_REQUIRED');
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), 'UNEXPECTED_KEYS');
}
export function validateQaManifest(value) {
  exactKeys(value, ['schemaVersion', 'task', 'scope', 'runId', 'sourceCommit', 'reviewed', 'softwareManifestSha256', 'files']);
  assert.equal(value.schemaVersion, 1, 'QA_SCHEMA'); assert.equal(value.task, SCOPE.task, 'QA_TASK');
  assert.equal(value.scope, SCOPE.name, 'FIXED_R4_COMPONENT_ONLY');
  assert.match(value.runId, UUID, 'RUN_ID'); assert.match(value.sourceCommit, /^[a-f0-9]{40}$/u, 'SOURCE_COMMIT');
  assert.equal(value.reviewed, true, 'SOURCE_REVIEW_REQUIRED');
  assert.equal(value.softwareManifestSha256, SCOPE.softwareManifestSha256, 'FIXED_CANDIDATE_MANIFEST');
  exactKeys(value.files, OWN_FILES);
  for (const name of OWN_FILES) assert.match(value.files[name], SHA, 'SOURCE_FILE_SHA');
  return value;
}
export function validateCliArguments(argv) {
  assert.equal(argv.length, 6, 'EXACT_QA_SCOPE_MANIFEST_ARGUMENTS');
  assert.equal(argv[0], '--scope', 'EXPLICIT_SCOPE_REQUIRED');
  assert.equal(argv[1], SCOPE.name, 'FIXED_R4_COMPONENT_ONLY_A4_R3_BLOCKED');
  assert.equal(argv[2], '--qa-manifest', 'QA_MANIFEST_ARGUMENT');
  assert.ok(win32.isAbsolute(argv[3]), 'QA_MANIFEST_ABSOLUTE_PATH');
  assert.equal(argv[4], '--qa-sha256', 'QA_SHA_ARGUMENT'); assert.match(argv[5], SHA, 'QA_SHA_REQUIRED');
  return { scope: SCOPE.name, path: argv[3], sha256: argv[5] };
}
export function validateDeploymentPaths(directory, manifestPath, runId) {
  assert.match(runId, UUID, 'RUN_ID');
  const expected = win32.join(SCOPE.guestRoot, 'tools', 'native-preflight-r4', runId);
  const same = (a, b) => typeof a === 'string' && win32.resolve(a).toLowerCase() === win32.resolve(b).toLowerCase();
  assert.ok(same(directory, expected), 'FIXED_QA_DEPLOYMENT_ROOT');
  assert.ok(same(manifestPath, win32.join(expected, 'qa-manifest.json')), 'FIXED_QA_MANIFEST_PATH');
  return expected;
}
export function selectCandidatePins(manifest) {
  assert.equal(manifest?.schemaVersion, 1, 'PORTABLE_SCHEMA'); assert.ok(Array.isArray(manifest.entries), 'PORTABLE_ENTRIES');
  return PIN_PATHS.map(path => {
    const matches = manifest.entries.filter(row => row?.path === path);
    assert.equal(matches.length, 1, 'CANDIDATE_PIN_ENTRY:' + path);
    const row = matches[0]; assert.match(row.sha256, SHA, 'CANDIDATE_PIN_SHA');
    assert.ok(Number.isSafeInteger(row.bytes) && row.bytes > 0, 'CANDIDATE_PIN_BYTES');
    if (path === 'out/native/MineruHost.exe') assert.equal(row.sha256, SCOPE.hostSha256, 'R4_COMPONENT_HOST_PIN');
    if (path === 'references/mineru/ocr-policy.json') assert.equal(row.sha256, SCOPE.policySha256, 'R4_COMPONENT_POLICY_PIN');
    return { path, bytes: row.bytes, sha256: row.sha256 };
  });
}
export function scratchPaths(runId) {
  assert.match(runId, UUID, 'RUN_ID');
  const root = win32.join(SCOPE.guestRoot, 'scratch', 'native-preflight-' + runId);
  return { root, recoveryRoot: win32.join(root, 'recovery'), evidenceRoot: root,
    lockPath: win32.join(SCOPE.guestRoot, 'scratch', 'native-preflight.active.json') };
}
export function validateTokenProof(value, pid, nonce) {
  assert.equal(value?.nonce, nonce, 'TOKEN_NONCE'); assert.equal(value.targetPid, pid, 'TOKEN_PID');
  assert.ok(Number.isSafeInteger(value.probePid) && value.probePid > 0 && value.probePid !== pid, 'TOKEN_PROBE_PID');
  assert.equal(value.identity, SCOPE.identity, 'TOKEN_IDENTITY'); assert.equal(value.userProfile, SCOPE.userProfile, 'TOKEN_PROFILE');
  assert.match(value.targetUserSid, /^S-1-5-21-(?:\d+-){3}\d+$/u, 'TOKEN_SID');
  assert.equal(value.targetUserSid, value.probeUserSid, 'TOKEN_SAME_USER');
  assert.equal(value.tokenElevation, false, 'NON_ELEVATED_REQUIRED'); assert.ok([1, 3].includes(value.tokenElevationType), 'LIMITED_OR_DEFAULT_TOKEN');
  assert.equal(value.sessionId, SCOPE.sessionId, 'DESKTOP_SESSION'); assert.equal(value.tokenIntegrityRid, 8192, 'MEDIUM_INTEGRITY');
  assert.equal(value.isInRoleAdministrator, false, 'ADMIN_ROLE_DISABLED'); assert.equal(value.userInteractive, true, 'INTERACTIVE_REQUIRED');
  return value;
}
