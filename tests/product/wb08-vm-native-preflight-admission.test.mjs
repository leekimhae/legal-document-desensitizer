import test from 'node:test';
import assert from 'node:assert/strict';
import { SCOPE, FIXED_SCOPES, CANDIDATE_PIN_AUDIT, OWN_FILES, assertCandidatePinAudit, selectCandidatePins, validateQaManifest, validateCliArguments, validateDeploymentPaths, validateTokenProof, scratchPaths } from '../../tools/wb08/vm-native-preflight/policy.mjs';
import { runPreflight } from '../../tools/wb08/vm-native-preflight/main.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const digest = 'a'.repeat(64);
const manifest = () => ({ schemaVersion: 1, task: SCOPE.task, scope: 'r4-component', runId: id, sourceCommit: 'b'.repeat(40), reviewed: true,
  softwareManifestSha256: SCOPE.softwareManifestSha256, files: Object.fromEntries(OWN_FILES.map(name => [name, digest])) });
const pins = () => ({ schemaVersion: 1, entries: ['out/native/MineruHost.exe', 'python-core/desensitizer_core/mineru_worker.py', 'references/mineru/runtime-lock.json', 'references/mineru/ocr-policy.json']
  .map(path => ({ path, sha256: path.endsWith('MineruHost.exe') ? SCOPE.hostSha256 : path.endsWith('ocr-policy.json') ? SCOPE.policySha256 : digest, bytes: 123 })) });
test('R4 no-model component is fixed and scratch never targets the app workspace', () => {
  assert.equal(SCOPE.name, 'r4-component'); assert.equal(SCOPE.enabled, true); assert.equal(SCOPE.completeCandidate, false);
  assert.equal(SCOPE.softwareRoot, 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版');
  assert.equal(SCOPE.softwareManifestSha256, '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997');
  assert.equal(scratchPaths(id).recoveryRoot, 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\scratch\\native-preflight-' + id + '\\recovery');
  assert.throws(() => scratchPaths('../workspaces'));
});
test('only the independently audited R4 component is enabled; A4 and R3 remain blocked', () => {
  assert.equal(CANDIDATE_PIN_AUDIT.allConsistent, true);
  assert.equal(CANDIDATE_PIN_AUDIT.candidateScope, 'r4-component');
  assert.equal(CANDIDATE_PIN_AUDIT.reportSha256, '03fe7c65b2eb055b2725e0bb0e03831513dd4b9f9f26f0489e675009a05302a8');
  assert.equal(Object.isFrozen(CANDIDATE_PIN_AUDIT), true);
  assert.doesNotThrow(() => assertCandidatePinAudit());
  assert.equal(FIXED_SCOPES['a4-baseline'].enabled, false); assert.equal(FIXED_SCOPES['r3-historical'].enabled, false);
});
test('actual QA entry refuses historical A4 before reading manifest or creating a Native child', async () => {
  const output = [], original = console.log; console.log = value => output.push(value);
  let code;
  try { code = await runPreflight(['--scope', 'a4-baseline', '--qa-manifest', 'C:\\nonexistent-wb08-blocked-proof\\qa-manifest.json', '--qa-sha256', digest]); }
  finally { console.log = original; }
  assert.equal(code, 1);
  const state = JSON.parse(output[0]);
  assert.equal(state.status, 'FAIL_NATIVE_ISOLATION_PREFLIGHT');
  assert.match(state.code, /FIXED_R4_COMPONENT_ONLY/u);
  assert.equal(state.outcome, undefined);
  assert.equal(state.paths, undefined);
  assert.equal(state.candidateScope, 'r4-component');
});
test('CLI requires explicit R4 component and refuses A4, R3 or arbitrary overrides before IO', () => {
  const args = ['--scope', 'r4-component', '--qa-manifest', 'C:\\proof\\qa.json', '--qa-sha256', digest];
  assert.deepEqual(validateCliArguments(args), { scope: 'r4-component', path: 'C:\\proof\\qa.json', sha256: digest });
  for (const scope of ['a4-baseline', 'r3-historical', 'D:\\custom', '', 'R3']) {
    const changed = [...args]; changed[1] = scope; assert.throws(() => validateCliArguments(changed));
  }
  assert.throws(() => validateCliArguments(args.slice(2)));
  assert.equal(FIXED_SCOPES['r3-historical'].enabled, false);
  assert.equal(FIXED_SCOPES['r3-historical'].softwareManifestSha256, '2dd31d0e2b206e110f3850288fae002cedb15f56923d1f8fce70b2a7f66976b6');
});
test('reviewed and source-bound manifest cannot widen installation or time limits', () => {
  assert.equal(validateQaManifest(manifest()).runId, id);
  for (const change of [{ reviewed: false }, { sourceCommit: '' }, { scope: 'a4-baseline' }, { scope: 'r3-historical' }, { scope: 'D:\\other' }, { softwareManifestSha256: digest }, { installRoot: 'D:\\other' }, { deadlines: {} }]) {
    assert.throws(() => validateQaManifest({ ...manifest(), ...change }));
  }
  const missing = manifest(); delete missing.files['token-proof.ps1']; assert.throws(() => validateQaManifest(missing));
});
test('QA deployment is only the fixed per-run R4 tools directory and manifest name', () => {
  const root = SCOPE.guestRoot + '\\tools\\native-preflight-r4\\' + id;
  assert.equal(validateDeploymentPaths(root, root + '\\qa-manifest.json', id), root);
  for (const [directory, path] of [[root + '-other', root + '\\qa-manifest.json'], [root, 'C:\\other.json'],
    [root, root + '\\other.json'], [SCOPE.guestRoot + '\\tools\\r3\\' + id, root + '\\qa-manifest.json']]) {
    assert.throws(() => validateDeploymentPaths(directory, path, id));
  }
});
test('all selected candidate pins include the fixed R4 host-policy pair with bytes and SHA', () => {
  assert.equal(selectCandidatePins(pins()).length, 4);
  const missing = pins(); missing.entries.pop(); assert.throws(() => selectCandidatePins(missing));
  const duplicate = pins(); duplicate.entries.push(duplicate.entries[0]); assert.throws(() => selectCandidatePins(duplicate));
  for (const value of [{ sha256: 'bad' }, { bytes: -1 }, { bytes: 0 }]) {
    const malformed = pins(); Object.assign(malformed.entries[0], value); assert.throws(() => selectCandidatePins(malformed));
  }
  for (const index of [0, 3]) { const changed = pins(); changed.entries[index].sha256 = digest; assert.throws(() => selectCandidatePins(changed)); }
});
const proof = () => ({ nonce: id, targetPid: 123, probePid: 124, identity: SCOPE.identity, targetUserSid: 'S-1-5-21-1-2-3-1001',
  probeUserSid: 'S-1-5-21-1-2-3-1001', userProfile: SCOPE.userProfile, tokenElevation: false, tokenElevationType: 3,
  sessionId: 1, tokenIntegrityRid: 8192, isInRoleAdministrator: false, userInteractive: true });
test('ordinary desktop admission binds actual PID nonce identity session and token', () => {
  assert.equal(validateTokenProof(proof(), 123, id).targetPid, 123);
  for (const value of [{ targetPid: 999 }, { nonce: 'wrong' }, { identity: 'other' }, { tokenElevation: true }, { tokenIntegrityRid: 12288 },
    { tokenElevationType: 2 }, { sessionId: 0 }, { userInteractive: false }, { isInRoleAdministrator: true }, { probeUserSid: 'S-1-5-18' }]) {
    assert.throws(() => validateTokenProof({ ...proof(), ...value }, 123, id));
  }
});
