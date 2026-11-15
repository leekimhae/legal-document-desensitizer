// The T09.3 artifact has to be readable as evidence by someone who was not in
// the room.  This file re-derives, from outside the artifact, the three things
// the task book's row asks for and the artifact claims to have measured:
//
//   封装   - the archive on disk is the one the artifact names, and the manifest
//            inside it accounts for every byte and every entry, re-read here by
//            a different reader (`tools/portable/zip-read.mjs`, not the packager).
//   可启动 - the launcher that shipped imports exactly the modules it declares
//            and nothing that opens a socket.
//   文档   - the `使用说明.txt` inside the archive states the archive's own
//            numbers, and the requirements it prints are the declared ones, with
//            the unvalidated ones marked as unvalidated.
//
// What it deliberately does not do is re-run the board: building and extracting
// a 200 MB archive twice, then starting Electron, is the acceptance's job, and a
// contract test that did it would report a harness failure as a product failure.
// The claims it cannot cheaply re-derive - that the payload reproduces every
// digest, that the shipped executables are AMD64 - it checks for *coherence*
// (a claim of N verified entries against N listed entries) and re-derives on one
// sampled executable, and it says so where it does that.
//
// `status` is never accepted as a typed value.  It is recomputed from `checks`,
// and the failure list is compared as a set in both directions.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { dependencyClosureIn, relativeClosureIn, specifiersAcross } from '../../tools/portable/deps.mjs';
import { peImage, readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
// This suite re-reads the frozen T09.3 archive and its original measurements.
// Current Paddle packaging invariants are exercised by paddle-packaging-native.
// Never rewrite the historical ZIP/evidence when the current profile changes.
const HISTORICAL_SOURCE = '10489eb9f169cf7edc9aed3b36bbff9fda87ff02';
const historicalSources = new Map();
function historicalSource(path) {
  if (!historicalSources.has(path)) {
    const result = spawnSync('git', ['show', `${HISTORICAL_SOURCE}:${path}`], { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, `${path}: missing frozen T09.3 source: ${result.stderr}`);
    historicalSources.set(path, result.stdout.replaceAll('\r\n', '\n'));
  }
  return historicalSources.get(path);
}
const P = await import('data:text/javascript;base64,' + Buffer.from(historicalSource('tools/portable/profile.mjs')).toString('base64'));
const artifactPath = join(root, 'artifacts/T09.3/portable-acceptance.json');
const read = (path) => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');
const digest = (path) => createHash('sha256').update(historicalSource(path), 'utf8').digest('hex');
const artifact = existsSync(artifactPath) ? JSON.parse(readFileSync(artifactPath, 'utf8')) : null;

const NEGATIVE = /(未|没有|不是|不能|无|不符|不等|不一致|缺失|低于|拒)/;

/** The archive the artifact names, opened here rather than taken on trust. */
function openArchive() {
  const path = join(root, artifact.archive.path);
  const listing = readCentralDirectory(path);
  return { path, listing };
}

const archive = artifact ? openArchive() : null;
const manifestEntry = artifact ? P.archiveNameFor(P.MANIFEST_NAME) : null;
const manifest = artifact
  ? JSON.parse(readEntry(archive.path, manifestEntry).data.toString('utf8'))
  : null;
const documentText = artifact
  ? readEntry(archive.path, P.archiveNameFor(P.README_NAME)).data.toString('utf8')
  : null;

/** The facts block the packager writes, parsed here rather than by the board. */
function factsOf(text) {
  const lines = text.split('\n');
  const begin = lines.indexOf(P.FACTS_BEGIN);
  const end = lines.indexOf(P.FACTS_END);
  assert.ok(begin !== -1 && end > begin, '使用说明.txt carries no facts block');
  return {
    facts: Object.fromEntries(lines.slice(begin + 1, end)
      .filter((line) => line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])),
    body: lines.slice(0, begin),
  };
}

test('the artifact exists, aggregates its own status and names its failures in both directions', () => {
  assert.ok(artifact, 'missing artifact: artifacts/T09.3/portable-acceptance.json');
  assert.equal(artifact.task, 'T09.3');
  assert.equal(artifact.schemaVersion, 1);
  assert.ok(Number.isFinite(Date.parse(artifact.generatedAt)), 'generatedAt is not a timestamp');
  assert.ok(artifact.elapsedMs >= 0);
  const failed = artifact.checks.filter((entry) => !entry.passed).map((entry) => entry.id);
  assert.equal(artifact.status, failed.length === 0 ? 'passed' : 'failed',
    'status does not equal the aggregation of its checks');
  assert.deepEqual([...artifact.failedCheckIds].sort(), [...failed].sort(),
    'the summary list of failures is not the set of failed checks');
  // The board's own count, so that a check quietly deleted from the runner is a
  // red test rather than a smaller green number.
  assert.ok(artifact.checks.length >= 20, `only ${artifact.checks.length} checks were recorded`);
});

test('the three deliverables are read out of the task book rather than repeated from the runner', () => {
  const row = read(P.TASK_BOOK).split('\n').find((line) => /^\|\s*T09\.3\s*\|/.test(line));
  assert.ok(row, 'the task book no longer has a T09.3 row');
  const cell = row.split('|')[3].trim();
  const derived = cell.slice(cell.indexOf('：') + 1).split('，').map((part) => part.trim()).filter(Boolean);
  assert.equal(artifact.plan.taskCellFromTaskBook, cell, 'the raw task book cell is not recorded verbatim');
  assert.deepEqual(artifact.plan.deliverablesFromTaskBook, derived,
    'the artifact records a different reading of the task book row');
  assert.deepEqual(artifact.plan.deliverablesDeclared, derived,
    'the board declares deliverables the task book does not name');
  assert.deepEqual(derived, ['应用与固定运行时封装', '解压即可启动', '文档说明体积和硬件需求']);
});

test('every declared requirement has exactly one reading, and no reading is an orphan', () => {
  const declaredRequirements = Object.keys(artifact.plan.requirementProbes).sort();
  const measured = artifact.readings.map((reading) => reading.requirementId).sort();
  assert.deepEqual(measured, declaredRequirements,
    'the readings do not answer exactly the declared requirements');
  assert.equal(new Set(measured).size, measured.length, 'a requirement was measured twice');
  assert.deepEqual([...artifact.plan.probeIds].sort(),
    artifact.readings.map((reading) => reading.id).sort(),
    'the readings are not the declared probe set');
  for (const reading of artifact.readings) {
    assert.equal(reading.probe, reading.id, `${reading.id}: the probe name and the reading id differ`);
    assert.equal(artifact.plan.requirementProbes[reading.requirementId], reading.id,
      `${reading.id}: is not the probe its requirement names`);
    assert.equal(artifact.plan.requirementKinds[reading.requirementId], reading.kind,
      `${reading.id}: kind disagrees with the requirement`);
    assert.ok(reading.subject && reading.subject.length > 10, `${reading.id}: no subject`);
    assert.ok(Object.keys(reading.declared).length > 0, `${reading.id}: declares nothing to disagree with`);
    assert.equal(reading.agrees, reading.satisfied, `${reading.id}: satisfied does not follow from agrees`);
  }
});

test('a requirement that is not a floor says so, and one that is a floor names where its number came from', () => {
  for (const reading of artifact.readings) {
    const validated = artifact.plan.requirementFloorValidated[reading.requirementId];
    if (reading.kind === 'advisory') {
      assert.equal(validated, false, `${reading.id}: an advisory is declared as a validated floor`);
      assert.equal(reading.declared.floor, null, `${reading.id}: an advisory carries a floor number`);
    } else {
      assert.equal(validated, true, `${reading.id}: a minimum is declared as never validated`);
    }
  }
  // The one number this board had to invent is labelled as invented, not dressed
  // up as a citation: the task book says "Windows 10/11" and nothing finer.
  assert.equal(artifact.plan.requirementFloorSources.os, 'board-policy');
  const citation = artifact.plan.requirementCitations.os;
  assert.deepEqual(citation, { file: P.TASK_BOOK, contains: '目标平台：Windows 10/11' });
  assert.ok(read(citation.file).includes(citation.contains), 'the quoted line is not in the repository');
  assert.ok(!read(citation.file).includes(artifact.environment.osFloorDeclared),
    'the build number is presented as if the repository stated it');
});

test('the launcher shipped in the archive imports exactly the modules the board declares', () => {
  const shipped = readEntry(archive.path, P.archiveNameFor(P.LAUNCHER_IN_ARCHIVE)).data.toString('utf8');
  const modules = [...shipped.matchAll(/^import\s[^;]*?from\s+'([^']+)';/gm)].map((match) => match[1]).sort();
  assert.deepEqual(modules, [...artifact.launcher.declaredModules].sort(),
    'the shipped launcher and the declared dependency set differ');
  assert.deepEqual(modules, [...P.LAUNCHER_MODULES].sort(),
    'the artifact declares a dependency set the profile does not');
  assert.deepEqual(artifact.launcher.forbiddenFound, [], 'a socket module is imported by the launcher');
  for (const name of modules) {
    assert.ok(!P.FORBIDDEN_LAUNCHER_MODULES.includes(name), `${name}: is a forbidden import`);
  }
  assert.equal(shipped.replaceAll('\r\n', '\n'), historicalSource(P.LAUNCHER_SOURCE),
    'the archived launcher does not match its frozen source revision');
});

test('the manifest inside the archive accounts for every entry and every byte', () => {
  const names = archive.listing.map((entry) => entry.name);
  assert.equal(names.length, artifact.archive.entries,
    'the archive has a different number of entries than the artifact records');
  assert.equal(names.length, new Set(names).size, 'the archive contains a duplicate entry name');
  assert.equal(manifest.declaredEntries, names.length,
    'the manifest declares a different entry count than the archive holds');
  assert.equal(manifest.declaredEntries, manifest.entries.length + 1,
    'the manifest count is not its own list plus itself');
  assert.equal(manifest.selfDigestExcluded, P.MANIFEST_NAME);
  assert.ok(!manifest.entries.some((entry) => entry.path === P.MANIFEST_NAME),
    'the manifest lists itself, so its own digest cannot be trusted');
  // The byte total, re-derived from the central directory rather than from the
  // board's payload walk.  A zip must state the uncompressed size of every entry,
  // which makes this a genuinely independent arithmetic check.
  const unpacked = archive.listing.reduce((total, entry) => total + entry.bytes, 0);
  assert.equal(manifest.declaredBytes, unpacked,
    'the declared byte total is not the sum of the archive entries');
  assert.equal(unpacked, artifact.archive.unpackedBytes,
    'the artifact records a different unpacked size than the archive holds');
  const listed = new Set(manifest.entries.map((entry) => P.archiveNameFor(entry.path)));
  assert.deepEqual(names.filter((name) => !listed.has(name) && name !== manifestEntry), [],
    'the archive carries entries nobody declared');
  assert.deepEqual([...listed].filter((name) => !names.includes(name)), [],
    'the manifest names entries the archive does not carry');
  // Both runtimes have to be represented as *trees*, not as a launcher and an
  // interpreter: an archive that lost the Electron distribution still starts on a
  // machine that happens to have Electron on its PATH, which is the failure this
  // package exists to prevent.
  const under = (prefix) => names.filter((name) => name.startsWith(`${P.archiveNameFor(prefix)}/`)).length;
  assert.ok(under('runtime/electron') >= 50,
    `only ${under('runtime/electron')} files travel with the Electron runtime`);
  assert.ok(under('.runtime/python') >= 30,
    `only ${under('.runtime/python')} files travel with the embedded interpreter`);
  assert.ok(under('python-core/desensitizer_core') >= 40,
    `only ${under('python-core/desensitizer_core')} engine modules shipped`);
});

test('the archive on disk is the archive the artifact measured', () => {
  const path = join(root, artifact.archive.path);
  const bytes = readFileSync(path);
  assert.equal(bytes.length, artifact.archive.bytes, 'the archive changed size after the run');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.archive.sha256,
    'the archive on disk is not the one the artifact digested');
  assert.equal(artifact.archive.profile, artifact.plan.builtProfileIds[0],
    'the built profile is not the one the plan declares');
  assert.equal(artifact.profiles.filter((profile) => profile.built).length, 1,
    'the artifact reports more than one built profile');
  assert.equal(artifact.profiles.length, artifact.plan.measuredProfileIds.length,
    'a profile was measured twice or not at all');
  for (const profile of artifact.profiles) {
    assert.ok(profile.measured, `${profile.id}: no measurement, so the size reading is a guess`);
    assert.ok(profile.entries > 0 && profile.unpackedBytes > 0, `${profile.id}: empty measurement`);
  }
});

test('the compression policy that shipped is the declared one, measured family by family', () => {
  const stored = archive.listing.filter((entry) => entry.method === 0);
  const families = [...new Set(stored
    .map((entry) => `.${(/\.([A-Za-z0-9]+)$/.exec(entry.name)?.[1] ?? '').toLowerCase()}`))].sort();
  assert.deepEqual(families, [...P.STORE_EXTENSIONS].sort(),
    'the archive stores families the policy does not declare');
  for (const [extension, expected] of Object.entries(P.STORE_FAMILY_MEASUREMENTS)) {
    const family = archive.listing.filter((entry) => entry.name.toLowerCase().endsWith(extension));
    assert.equal(family.length, expected.files, `${extension}: a different number of files than recorded`);
    assert.equal(family.reduce((total, entry) => total + entry.bytes, 0), expected.bytes,
      `${extension}: a different byte total than recorded`);
  }
  // The largest decision in the archive: the executables are deflated, because
  // they were measured to shrink by more than half.  Asserted, because a change
  // here is the difference between a 200 MB and a 390 MB download.
  const electron = archive.listing.find((entry) => entry.name.endsWith('runtime/electron/electron.exe'));
  assert.ok(electron, 'the packaged electron runtime is not in the archive');
  assert.equal(electron.method, 8, 'the packaged electron runtime is stored, not deflated');
  assert.ok(electron.compressedBytes < electron.bytes * 0.6,
    `the packaged electron runtime only shrank to ${Math.round(electron.compressedBytes / electron.bytes * 1000)}/1000`);
  assert.ok(artifact.payload.crcMismatch.length === 0 && artifact.payload.unreadable.length === 0,
    'the board could not read some entries, so the digest claim is not about the whole payload');
});

test('the shipped executables are 64-bit AMD64 images, re-derived on one of them', () => {
  const images = archive.listing.filter((entry) => entry.name.toLowerCase().endsWith('.exe'));
  assert.deepEqual(images.map((entry) => entry.name).sort(),
    artifact.payload.peImages.map((image) => image.path).map((path) => P.archiveNameFor(path)).sort(),
    'the artifact describes a different set of executables than the archive carries');
  for (const image of artifact.payload.peImages) {
    assert.equal(image.name, P.MACHINE_NAME, `${image.path}: machine type ${image.name}`);
    assert.equal(image.bits, 64, `${image.path}: ${image.bits}-bit`);
    assert.equal(image.flavour, 'PE32+', `${image.path}: optional header ${image.flavour}`);
  }
  assert.deepEqual(artifact.payload.peErrors, [], 'an executable header could not be read');
  // Re-derived here on one executable rather than all of them: reading the
  // 234 MB runtime a second time would double the run for one bit of evidence.
  const sample = images.slice().sort((left, right) => left.bytes - right.bytes)[0];
  const head = readEntry(archive.path, sample.name).data.subarray(0, 4096);
  const parsed = peImage(head);
  assert.equal(parsed.name, P.MACHINE_NAME, `${sample.name}: this reader sees ${parsed.name}`);
  assert.equal(parsed.bits, 64, `${sample.name}: this reader sees ${parsed.bits}-bit`);
});

test('the document inside the archive states the archive own numbers', () => {
  const { facts, body } = factsOf(documentText);
  assert.deepEqual(Object.keys(facts).sort(), [...P.INSTRUCTION_FACT_KEYS].sort(),
    'the facts block has keys the board does not declare, or is missing some');
  assert.equal(facts.entries, String(manifest.declaredEntries));
  assert.equal(facts['unpacked-bytes'], String(manifest.declaredBytes));
  assert.equal(facts.profile, manifest.profile);
  assert.equal(facts['archive-root'], P.ARCHIVE_ROOT);
  assert.equal(facts['electron-version'], manifest.runtime.electron);
  assert.equal(facts['python-version'], manifest.runtime.python);
  assert.equal(facts['app-version'], manifest.appVersion);
  // The number is not only in the machine-readable block: a reader who never
  // scrolls to the bottom has to see the size in prose.
  assert.ok(body.some((line) => line.includes(String(manifest.declaredBytes))),
    'the unpacked size never appears in the document body');
  const requirementLines = body.filter((line) => line.startsWith('- '));
  for (const requirement of P.REQUIREMENTS) {
    const statement = requirement.statement.replace('<unpacked-bytes>', String(manifest.declaredBytes));
    const line = requirementLines.find((candidate) => candidate.includes(statement));
    assert.ok(line, `${requirement.id}: its statement is not in the document`);
    if (requirement.kind === 'minimum') {
      assert.ok(!/不构成下限/.test(line), `${requirement.id}: a floor is marked as not a floor`);
    } else {
      assert.match(line, /不构成下限/, `${requirement.id}: an unvalidated measurement is printed as a requirement`);
    }
  }
  // The template is *meant* to carry a hole: that hole is how the sentence
  // cannot drift away from the bytes that shipped, so forbidding it on the
  // template would forbid the mechanism.  What has to be hole-free is the file
  // the reader opens, so the guard sits on the rendered lines - and the hole
  // itself has to name a fact the board declares, because a misspelled key is
  // filled with nothing and ships as a literal `<unpacked-byte>` under 硬件需求.
  for (const requirement of P.REQUIREMENTS) {
    for (const hole of requirement.statement.match(/<[a-z-]+>/g) ?? []) {
      assert.ok(P.INSTRUCTION_FACT_KEYS.includes(hole.slice(1, -1)),
        `${requirement.id}: ${hole} is not a fact the board declares, so nothing would fill it`);
    }
  }
  for (const line of requirementLines) {
    assert.ok(!/<[a-z-]+>/.test(line), `a requirement line shipped an unfilled hole: ${line}`);
  }
  for (const item of P.profileById(manifest.profile).without) {
    assert.ok(body.some((line) => line.includes(item.path)),
      `${manifest.profile}: the document does not say it omits ${item.path}`);
  }
  assert.ok(body.some((line) => line.includes('完整档')), 'the document does not point at the full archive');
});

test('the archive excludes what the profile says it excludes, and nothing forbidden slipped in', () => {
  const names = archive.listing.map((entry) => entry.name);
  // The residue rule forbids `node_modules` wholesale and the declared dependency
  // closure is subtracted by name, exactly as the board does it.  Re-derived here
  // so the allowance cannot be a hole the runner writes into the pattern.
  const allowedPrefixes = P.ALLOWED_ENTRY_PREFIXES.map((prefix) => P.archiveNameFor(prefix));
  const allowed = names.filter((name) => allowedPrefixes.some((prefix) => name.startsWith(prefix)));
  assert.ok(allowed.length > 0, 'the allowance matched nothing, so it is not an allowance');
  for (const pattern of P.FORBIDDEN_ENTRY_PATTERNS) {
    const hits = names
      .filter((name) => !allowedPrefixes.some((prefix) => name.startsWith(prefix)))
      .filter((name) => pattern.pattern.test(name));
    assert.deepEqual(hits, [], `${pattern.id}: forbidden entries shipped (${hits.slice(0, 3).join('、')})`);
  }
  assert.deepEqual(artifact.payload.forbiddenHits, [], 'the artifact records forbidden entries it also called clean');
  assert.equal(artifact.dependencies.allowedEntries, allowed.length,
    'the artifact reports a different number of allowed entries than the archive holds');
  for (const required of P.REQUIRED_ENTRIES) {
    assert.ok(names.includes(P.archiveNameFor(required)), `${required}: a declared seam is missing`);
  }
  for (const item of P.profileById(artifact.plan.builtProfileIds[0]).without) {
    const prefix = `${P.archiveNameFor(item.path)}/`;
    const shipped = names.filter((name) => name === P.archiveNameFor(item.path) || name.startsWith(prefix));
    assert.deepEqual(shipped, [], `${item.path}: shipped although the profile omits it`);
  }
});

test('the application imports only packages the archive carries, re-derived from the archive', () => {
  // `out/` is not self-contained: electron-vite leaves `dependencies` as bare
  // specifiers.  An archive without them still starts *inside this repository*,
  // because Node walks up from `out/main/index.js` into the repository's own
  // `node_modules` - which is why the board unpacks into the system temporary
  // directory and why this test re-derives the closure from the payload.
  const names = archive.listing.map((entry) => entry.name);
  const has = new Set(names);
  const fs = {
    has: (path) => has.has(P.archiveNameFor(path)),
    read: (path) => readEntry(archive.path, P.archiveNameFor(path)).data,
  };
  const outJs = names.filter((name) => name.startsWith(`${P.archiveNameFor('out')}/`))
    .filter((name) => /\.(js|mjs|cjs)$/.test(name))
    .map((name) => name.slice(P.ARCHIVE_ROOT.length + 1));
  assert.ok(outJs.length > 0, 'no application JavaScript was found in the archive');
  const imported = specifiersAcross(fs, outJs);
  assert.deepEqual(imported.names, [...P.APP_RUNTIME_DEPENDENCIES].sort(),
    'the archive imports packages the board does not declare, or is missing some it does');
  const closure = dependencyClosureIn(fs, imported.names);
  assert.deepEqual(closure.missing, [], 'a declared dependency does not resolve inside the archive');
  const relative = relativeClosureIn(fs, closure.runtimeModules);
  assert.deepEqual(relative.missing, [], 'a module the package names imports something the archive lacks');
  assert.ok(relative.files.length >= closure.runtimeModules.length,
    'the relative closure is smaller than its own roots, so it was not walked');
  assert.equal(artifact.dependencies.scannedFiles, outJs.length,
    'the board scanned a different number of files than the archive holds');
  assert.deepEqual(artifact.dependencies.closure, closure.names,
    'the artifact records a different closure than the archive gives');
  assert.deepEqual(artifact.environment.scratchIsOutsideRepository, true,
    'the board unpacked inside the repository, where a missing dependency is invisible');
  assert.ok(!artifact.dependencies.reachableNodeModules.includes('node_modules'),
    'the extraction root can reach this repositorys node_modules');
});

test('the run put back everything it touched and left no temporary tree behind', () => {
  assert.equal(artifact.temporaryRemoved, true, 'the run left a scratch directory behind');
  assert.deepEqual(artifact.redactions, [], 'a field carried an absolute path and was replaced');
  const text = readFileSync(artifactPath, 'utf8');
  assert.doesNotMatch(text, /[A-Za-z]:[\\/]/, 'the artifact contains a drive-qualified path');
  assert.doesNotMatch(text, /\\\\\?\\|\\\\\.[\\/]/, 'the artifact contains a device or UNC path');
  assert.ok(artifact.knownLimitations.length >= 8,
    `${artifact.knownLimitations.length} limitations is fewer than this board needs`);
  assert.ok(artifact.environment.channel, 'the artifact does not name the channel it was run in');
  // The two-build comparison is the one check whose input can move underneath it:
  // this is where the artifact says whether that happened.
  assert.ok(artifact.purity.movedSources.length > 0 || artifact.purity.secondArchiveSha256 === artifact.archive.sha256,
    'two builds of one tree differ and no source is named as the cause');
  assert.deepEqual(artifact.purity.unexplained, [],
    'the archive is not a function of its inputs, and nothing explains the difference');
  assert.equal(artifact.purity.nameOrderAgrees, true, 'the two builds disagree about entry order');
});

test('every check says what it measured in one line, and a failed check does not read like a success', () => {
  for (const entry of artifact.checks) {
    assert.ok(typeof entry.detail === 'string' && entry.detail.trim().length >= 12,
      `${entry.id}: no self-description`);
    assert.ok(!entry.detail.includes('\n'), `${entry.id}: the self-description is not one line`);
    assert.ok(/[0-9]|没有|未|不是/.test(entry.detail), `${entry.id}: the self-description carries no measurement`);
    if (!entry.passed) assert.match(entry.detail, NEGATIVE, `${entry.id}: the failure branch reads like a success`);
  }
  const ids = artifact.checks.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'a check id appears twice');
  // The meta-check has to be last: it walks the checks written above it, and one
  // that ran first would sweep an empty list and always be green.
  assert.equal(ids[ids.length - 1], 'every-check-explains-itself-in-one-line',
    'the self-description sweep is not the last check, so it cannot see the checks after it');
});

test('every historically bound source matches the frozen revision, including its original contract test', () => {
  const bound = Object.keys(artifact.sourceSha256);
  for (const required of [
    'tools/portable/profile.mjs',
    'tools/portable/walk.mjs',
    'tools/portable/deps.mjs',
    'tools/portable/zip-write.mjs',
    'tools/portable/zip-read.mjs',
    'tools/portable/build-portable.mjs',
    'tools/portable/portable-start.mjs',
    'tools/portable/run-portable-acceptance.mjs',
    'tests/product/portable-package-contract.test.mjs',
  ]) {
    assert.ok(bound.includes(required), `${required}: is not bound by the artifact`);
  }
  for (const [path, recorded] of Object.entries(artifact.sourceSha256)) {
    assert.ok(recorded !== null, `${path}: bound but missing when the artifact was written`);
    assert.ok(existsSync(resolve(root, path)), `${path}: bound but missing from the checkout`);
    assert.equal(digest(path), recorded, `${path}: the bound digest does not match the frozen source`);
  }
  assert.deepEqual(artifact.launcher.missingBindingSources, [], 'a bound source was absent during the run');
});

test('the mutation report shows the board would have gone red, on a tree it put back', () => {
  const path = join(root, 'artifacts/T09.3/portable-mutations.json');
  assert.ok(existsSync(path), 'missing artifacts/T09.3/portable-mutations.json');
  const report = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(report.task, 'T09.3');
  assert.equal(report.role, 'mutation-attribution-report');
  // Four surfaces have to be attacked: the packager, the launcher, the
  // exclusions profile, and the harness's own reading of the archive.
  assert.ok(report.mutations.length >= 4, `only ${report.mutations.length} mutations were attributed`);
  const kinds = new Set(report.mutations.map((entry) => entry.kind));
  for (const required of ['packager', 'launcher', 'profile', 'harness']) {
    assert.ok(kinds.has(required), `no mutation attacks the ${required} surface`);
  }
  // Both ends green, otherwise a red inside a mutation run could be the tree.
  assert.deepEqual(report.control.failedChecksBeforeAnyMutation, [], 'the tree was already red before the first mutation');
  assert.deepEqual(report.control.failedChecksAfterAllMutations, [], 'the tree was left red after the last mutation');
  assert.equal(report.restored, true, 'the runner did not put back every file it touched');
  assert.deepEqual(report.unrestored, [], 'files are named as unrestored');
  assert.deepEqual(report.disagreements, [], 'a mutation did not land where it was declared');
  assert.equal(report.status, 'passed');
  for (const mutation of report.mutations) {
    assert.ok(mutation.declared.length > 0, `${mutation.id}: declares no expected failure, so it proves nothing`);
    assert.deepEqual([...mutation.observed].sort(), [...mutation.declared].sort(),
      `${mutation.id}: the observed failure set is not the declared set`);
    assert.deepEqual(mutation.unexpected, [], `${mutation.id}: a check nobody declared went red`);
    assert.deepEqual(mutation.unreached, [], `${mutation.id}: a declared check stayed green`);
    assert.equal(mutation.error, null, `${mutation.id}: ${mutation.error}`);
    assert.ok(Object.keys(mutation.observedDetail).length > 0,
      `${mutation.id}: no failing check explains itself, so the red is unattributable`);
  }
  // Mutation restoration was measured against this same frozen source tree.
  for (const [file, recorded] of Object.entries(report.sourceSha256)) {
    assert.ok(existsSync(resolve(root, file)), `${file}: bound by the report but missing`);
    assert.equal(digest(file), recorded, `${file}: the report's digest does not match the frozen source`);
  }
});
