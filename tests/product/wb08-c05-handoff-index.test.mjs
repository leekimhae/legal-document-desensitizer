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
    openGates: 13, wb09Signed: false, independentFinalReview: 'PENDING', distributionAllowed: false,
    productionReady: false, gAllowed: false, fullAllowed: false,
  });
  assert.ok(result.referencesChecked >= 50);
});

const mutations = [
  ['premature WB09 signature with open gates', x => { x.wb09.wb09Signed = true; }, /WB09_PREMATURE_SIGNOFF/u],
  ['signature with self-reported blockers deleted', x => { x.wb09.wb09Signed = true; x.openGates = []; }, /WB09_PREMATURE_SIGNOFF/u],
  ['claimed final review', x => { x.wb09.independentFinalReview.status = 'APPROVED'; }, /WB09_PREMATURE_SIGNOFF/u],
  ['missing open gate', x => { x.openGates.pop(); }, /OPEN_GATE_OMITTED/u],
  ['ZIP SHA drift', x => { x.identity.originalZipSha256 = 'a'.repeat(64); }, /CANDIDATE_09_IDENTITY_DRIFT/u],
  ['portable manifest SHA drift', x => { x.identity.portableManifestSha256 = 'b'.repeat(64); }, /CANDIDATE_09_IDENTITY_DRIFT/u],
  ['source commit drift', x => { x.identity.productSourceCommit = 'c'.repeat(40); }, /CANDIDATE_09_IDENTITY_DRIFT/u],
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
  ['B07 falsely closed', x => { x.tracks.C01.b07 = 'VERIFIED'; }, /TRACK_STATUS/u],
  ['B09 falsely closed', x => { x.tracks.C02.b09 = 'VERIFIED'; }, /TRACK_STATUS/u],
  ['network falsely verified', x => { x.tracks.C03.network = 'VERIFIED'; }, /TRACK_STATUS/u],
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
    for (const [role, path] of Object.entries(INPUTS)) {
      if (role === 'licenseAudit') continue; // -text artifact stays byte-exact.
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
    await assert.rejects(verifyHandoffIndex(clone(), { repoRoot: root }), /PRESERVED_INPUT_DIGEST_DRIFT/u);
  });
}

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
