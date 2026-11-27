import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { INDEX_PATH, INPUTS, safeRelativePath, verifyHandoffIndex, verifyRepositoryIndex } from '../../tools/wb08/c05-wb07/verify-handoff-index.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const verifierPath = 'tools/wb08/c05-wb07/verify-handoff-index.mjs';
const live = JSON.parse(await readFile(join(repo, INDEX_PATH), 'utf8'));
const clone = () => structuredClone(live);

async function fixture(t, omitted) {
  const parent = await mkdtemp(join(tmpdir(), 'wb09-handoff-'));
  const root = join(parent, 'repo');
  await mkdir(root);
  t.after(async () => {
    assert.equal(dirname(parent), resolve(tmpdir()));
    assert.ok(parent.startsWith(join(resolve(tmpdir()), 'wb09-handoff-')));
    await rm(parent, { recursive: true, force: true });
  });
  for (const { path } of live.references) {
    if (path === omitted) continue;
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(repo, path), target);
  }
  return { root, parent };
}

test('live Candidate 09 handoff index validates without product, archive, VM or network access', async () => {
  const result = await verifyRepositoryIndex();
  assert.deepEqual(result, {
    status: 'DRAFT_INDEX_CONSISTENT_NOT_SIGNED', referencesChecked: live.references.length,
    openGates: 11, wb09Signed: false, independentFinalReview: 'PENDING', distributionAllowed: false,
    productionReady: false, gAllowed: false, fullAllowed: false,
  });
  const receipt = JSON.parse(await readFile(join(repo, INPUTS.b07Verification), 'utf8'));
  assert.equal(receipt.status, 'PASS');
  assert.equal(live.tracks.C01.b07, receipt.probeStatus);
  assert.equal(live.tracks.C02.realEtw.scope, 'HOST');
  assert.equal(live.tracks.C02.b09, 'POSTCHECK_UNVERIFIED');
  assert.equal(live.tracks.C03.optionA.evidencePack.exitCode, 1);
  assert.deepEqual(live.tracks.C04.starts, { init: 0, g: 0, full: 0 });
});

const mutations = [
  ['premature WB09 signature with open gates', x => { x.wb09.wb09Signed = true; }, /WB09_PREMATURE_SIGNOFF/u],
  ['signature with self-reported blockers deleted', x => { x.wb09.wb09Signed = true; x.openGates = []; }, /WB09_PREMATURE_SIGNOFF/u],
  ['claimed final review', x => { x.wb09.independentFinalReview.status = 'APPROVED'; }, /WB09_PREMATURE_SIGNOFF/u],
  ['missing open gate', x => { x.openGates.pop(); }, /OPEN_GATE_OMITTED/u],
  ['ZIP SHA drift', x => { x.identity.originalZipSha256 = 'a'.repeat(64); }, /CANDIDATE_09_IDENTITY_DRIFT/u],
  ['portable manifest SHA drift', x => { x.identity.portableManifestSha256 = 'b'.repeat(64); }, /CANDIDATE_09_IDENTITY_DRIFT/u],
  ['source commit drift', x => { x.identity.productSourceCommit = 'c'.repeat(40); }, /CANDIDATE_09_IDENTITY_DRIFT/u],
  ['evidence snapshot commit drift', x => { x.evidenceThroughCommit = x.identity.productSourceCommit; }, /SNAPSHOT_COMMIT/u],
  ['ZIP size drift', x => { x.identity.originalZipBytes++; }, /CANDIDATE_09_IDENTITY_DRIFT/u],
  ['distribution contradicts C05-P1', x => { x.tracks.C05.externalDistribution.distributionAllowed = true; }, /LICENSE_CONTRADICTION/u],
  ['production contradicts C05-P1', x => { x.tracks.C05.productionCaseUse.productionReady = true; }, /LICENSE_CONTRADICTION/u],
  ['internal eligibility is not external permission', x => { x.distributionAllowed = true; }, /INDEX_SCHEMA/u],
  ['Chinese installation limitation omitted', x => { x.knownLimitations = x.knownLimitations.filter(r => r.id !== 'CHINESE_INSTALL'); }, /KNOWN_LIMITATION/u],
  ['Chinese installation original requirement claimed', x => { x.tracks.C03.originalRequirementMet = true; }, /TRACK_STATUS/u],
  ['DESKTOP-NTBK127 finding omitted', x => { x.knownLimitations = x.knownLimitations.filter(r => r.id !== 'GUEST_DEVELOPMENT_DEPENDENCIES'); }, /KNOWN_LIMITATION/u],
  ['Python 3.10.11 finding hidden', x => { delete x.tracks.C03.environment.pythonVersion; }, /TRACK_STATUS/u],
  ['guest registry Python confused with packaged runtime', x => { x.knownLimitations[1].pythonVersion = '3.12.10'; }, /KNOWN_LIMITATION/u],
  ['license UNKNOWN group omitted', x => { x.tracks.C05.externalDistribution.unknownGroups.pop(); }, /LICENSE_CONTRADICTION/u],
  ['B07 v10 receipt omitted', x => { x.referenceGroups.C01.artifact = x.referenceGroups.C01.artifact.filter(path => path !== INPUTS.b07Verification); }, /REQUIRED_REFERENCE/u],
  ['B07 still reported as unverified', x => { x.tracks.C01.b07 = 'BACKEND_UNVERIFIED'; }, /TRACK_STATUS/u],
  ['pure TXT final-plan failure hidden', x => { x.knownLimitations = x.knownLimitations.filter(row => row.id !== 'TXT_ONLY_FINAL_PLAN'); }, /KNOWN_LIMITATION/u],
  ['PaddleOCR synthetic PDF allowlist widened', x => { x.knownLimitations.find(row => row.id === 'PADDLE_SYNTHETIC_SCAN_ALLOWLIST').allowlistedScanPdfs++; }, /KNOWN_LIMITATION/u],
  ['B09 falsely closed', x => { x.tracks.C02.b09 = 'VERIFIED'; }, /TRACK_STATUS/u],
  ['host ETW attributed to guest', x => { x.tracks.C02.realEtw.scope = 'GUEST'; }, /TRACK_STATUS/u],
  ['guest pre-write observation claimed', x => { x.tracks.C02.guest.preAclWriteObservation = 'VERIFIED'; }, /TRACK_STATUS/u],
  ['network falsely verified', x => { x.tracks.C03.network = 'VERIFIED'; }, /TRACK_STATUS/u],
  ['unreachable endpoints counted as firewall denials', x => { x.tracks.C03.optionA.directDenied = 3; }, /TRACK_STATUS/u],
  ['one of six unobserved DPI cells hidden', x => { x.tracks.C03.optionA.insufficientCells--; }, /TRACK_STATUS/u],
  ['rejected C03 pack presented as sufficient', x => { x.tracks.C03.optionA.evidencePack.exitCode = 0; }, /TRACK_STATUS/u],
  ['missing auxiliary receipt hidden', x => { x.tracks.C03.optionA.evidencePack.missingRoles.pop(); }, /TRACK_STATUS/u],
  ['same-candidate C01 and C02 dependencies cleared by B07 alone', x => { x.tracks.C04.c01c02Dependencies = 'CLEARED'; }, /TRACK_STATUS/u],
  ['one formal G blocker hidden', x => { x.tracks.C04.p5.gBlockers.pop(); }, /TRACK_STATUS/u],
  ['separate full authorization hidden', x => { x.tracks.C04.p5.fullBlockers.pop(); }, /TRACK_STATUS/u],
  ['G enabled', x => { x.tracks.C04.gAllowed = true; }, /TRACK_STATUS/u],
  ['full enabled', x => { x.tracks.C04.fullAllowed = true; }, /TRACK_STATUS/u],
  ['start count changed', x => { x.tracks.C04.starts.g = 1; }, /TRACK_STATUS/u],
  ['R4-37 widened to formal acceptance', x => { x.baseline.scope = 'FORMAL_ACCEPTANCE'; }, /BASELINE_SCOPE/u],
  ['required reference omitted', x => { x.referenceGroups.C01.report.pop(); }, /REQUIRED_REFERENCE/u],
  ['reference removed from machine index', x => { x.references.pop(); }, /REFERENCE_SET_MISMATCH/u],
  ['reference duplicated', x => { x.references.push(x.references[0]); }, /REFERENCE_SET_MISMATCH/u],
  ['reference redirects to traversal', x => { x.references[0].path = '../outside.json'; }, /REFERENCE_SET_MISMATCH/u],
  ['input rebound to another report', x => { x.inputs.licenseAudit = x.inputs.formalPreflight; }, /PRESERVED_INPUT_BINDING/u],
];
for (const [label, mutate, error] of mutations) {
  test('fail closed: ' + label, async () => {
    const index = clone(); mutate(index);
    await assert.rejects(verifyHandoffIndex(index), error);
  });
}

for (const path of ['../escape', 'a/../../escape', '/absolute', 'C:/absolute', 'C:relative', '\\\\server\\share',
  'a\\..\\escape', 'a//b', './a', 'a/./b', 'a/../b', 'file:stream', 'a/%2e%2e/b', 'a?x', 'a#x', 'a\u0000b', 'a\nb', 'a.', 'a ', 'CON.txt', 'x/NUL']) {
  test('reject unsafe repository path: ' + JSON.stringify(path), () => {
    assert.throws(() => safeRelativePath(path), /UNSAFE_REFERENCE_PATH/u);
  });
}
test('safe repository-relative Chinese report path is supported', () => {
  assert.equal(safeRelativePath('docs/verification/交付草案.md'), 'docs/verification/交付草案.md');
});

for (const ending of ['\n', '\r\n']) {
  test('explicit raw-byte input pins accept Git LF / Windows CRLF checkout: ' + JSON.stringify(ending), async t => {
    const { root } = await fixture(t);
    for (const path of [INPUTS.formalPreflight, INPUTS.engineApplicability, INPUTS.candidateReceipt]) {
      const target = join(root, path);
      await writeFile(target, (await readFile(target, 'utf8')).replaceAll('\r\n', '\n').replaceAll('\n', ending));
    }
    assert.equal((await verifyHandoffIndex(clone(), { repoRoot: root })).status, 'DRAFT_INDEX_CONSISTENT_NOT_SIGNED');
  });
}

test('missing referenced file on disk is refused, not skipped', async t => {
  const omitted = live.referenceGroups.C01.report[0];
  const { root } = await fixture(t, omitted);
  await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), { code: 'ENOENT' });
});
for (const [role, path] of Object.entries(INPUTS)) {
  test('preserved input byte drift is refused: ' + role, async t => {
    const { root } = await fixture(t);
    const target = join(root, path);
    // Test-owned copied evidence only, never the repository's historical artifact.
    await writeFile(target, (await readFile(target, 'utf8')) + '\n');
    await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }),
      role === 'b07Result' ? /B07_RESULT_DIGEST_DRIFT/u : /PRESERVED_INPUT_DIGEST_DRIFT/u);
  });
}

test('B07 VERIFIED requires its independent PASS receipt on disk', async t => {
  const { root } = await fixture(t, INPUTS.b07Verification);
  await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), { code: 'ENOENT' });
});

for (const change of [{ status: 'FAIL' }, { verifyEvidence: false }, { evidencePresent: false }]) {
  test('B07 VERIFIED refuses a non-passing independent receipt: ' + JSON.stringify(change), async t => {
    const { root } = await fixture(t);
    const target = join(root, INPUTS.b07Verification);
    const receipt = JSON.parse(await readFile(target, 'utf8'));
    await writeFile(target, JSON.stringify({ ...receipt, ...change }));
    await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), /B07_INDEPENDENT_PASS_REQUIRED/u);
  });
}

test('B07 PASS receipt must name the archived result bytes', async t => {
  const { root } = await fixture(t);
  const target = join(root, INPUTS.b07Verification);
  const receipt = JSON.parse(await readFile(target, 'utf8'));
  await writeFile(target, JSON.stringify({ ...receipt, resultSha256: '0'.repeat(64) }));
  await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), /B07_RESULT_DIGEST_DRIFT/u);
});

test('host ETW requires the preserved positive record inside the growing journal', async t => {
  const { root } = await fixture(t);
  const target = join(root, 'docs/操作日志.md');
  const journal = await readFile(target, 'utf8');
  await writeFile(target, journal.replace('7300.6 ms', '0 ms'));
  await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), /C02_HOST_LOG_DIGEST_DRIFT/u);
});

test('directory reference is not accepted as a file', async t => {
  const omitted = live.referenceGroups.C01.report[0];
  const { root } = await fixture(t, omitted);
  await mkdir(join(root, omitted));
  await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), /REFERENCE_NOT_REGULAR_FILE/u);
});
test('junction/symlink ancestor escape is refused without following evidence outside repo', async t => {
  const { root, parent } = await fixture(t);
  const outside = join(parent, 'outside');
  await mkdir(outside);
  const documents = join(root, 'docs');
  assert.equal(documents, join(parent, 'repo', 'docs'));
  await rm(documents, { recursive: true });
  await symlink(outside, documents, 'junction');
  await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), /REFERENCE_LINK_REFUSED/u);
});

function assertReadOnlyBuiltins(source) {
  const imports = [...source.matchAll(/^import (.+) from '([^']+)';$/gmu)];
  assert.deepEqual(imports.map(row => [row[1], row[2]]), [
    ['assert', 'node:assert/strict'], ['{ createHash }', 'node:crypto'],
    ['{ lstat, readFile, realpath }', 'node:fs/promises'],
    ['{ isAbsolute, relative, resolve, sep }', 'node:path'], ['{ fileURLToPath }', 'node:url'],
  ]);
  assert.equal((source.replaceAll('import.meta', 'moduleMetadata').match(/\bimport\b/gu) ?? []).length, imports.length);
  assert.doesNotMatch(source, /\b(?:require|fetch|WebSocket|XMLHttpRequest|Worker|SharedWorker|eval|Function|setTimeout|setInterval)\s*\(/u);
  assert.doesNotMatch(source, /\b(?:writeFile|appendFile|createWriteStream|unlink|rename|mkdir|rm|rmdir|chmod|chown|truncate|spawn|exec|execFile|fork|connect|listen|request|open)\s*\(/u);
  assert.doesNotMatch(source, /\b(?:globalThis|global|module|Deno|Bun)\s*[.[]/u);
  assert.doesNotMatch(source, /\bprocess\s*\[/u);
  for (const match of source.matchAll(/\bprocess\.(\w+)/gu)) assert.ok(['argv', 'exitCode'].includes(match[1]));
}
test('static verifier boundary: exact Node builtin imports, read-only fs and no process/network/write APIs', async () => {
  const source = await readFile(join(repo, verifierPath), 'utf8');
  assertReadOnlyBuiltins(source);
  for (const forbidden of ["import x from 'node:child_process';", "import x from 'node:https';", "import x from './product.mjs';",
    "import('node:fs')", "require('node:net')", "fetch('https://example.invalid')", "writeFile('x', 'x')", "process.chdir('x')", "globalThis['fetch']('x')"]) {
    assert.throws(() => assertReadOnlyBuiltins(source + '\n' + forbidden));
  }
});
