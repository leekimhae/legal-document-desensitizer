// The T09.5 delivery has to be readable as evidence by someone who was not in
// the room.  This file re-derives, from outside the artifact and from outside
// the tools that produced it, the three deliverables the task book's row names
// and the five readings its acceptance cell asks for:
//
//   压缩包内容 - the archive on disk is the one the documents name, its own
//               portable manifest accounts for every entry but itself, and a
//               sample of its stated digests reproduce from the payload.
//   SHA-256    - the archive, the manifest inside it, the NOTICE and the licence
//               index are hashed here, and the hashes are the ones stated.
//   版本       - the version the documents declare is the version the archive,
//               the release folder and the pin each carry.
//   许可证     - every licence text the manifest claims to have read is present
//               in the archive, and the summary is a recount of the rows.
//   无缓存/测试材料/秘密
//              - every residue hit resolves to a component, none is left over,
//               and none is in a first-party root.
//
// It reads the archive with `tools/portable/zip-read.mjs`, which is *not* the
// reader the generator uses (`inventory.selectEntries`) nor the one the board
// uses (`zip-scan.walkArchive`): a third reading is the only kind that can
// disagree with the other two.
//
// What it deliberately does not do is run the board: walking a 2.3 GB archive
// entry by entry is the acceptance's job, and a contract test that did it would
// report a harness failure as a product failure.  The claims it cannot cheaply
// re-derive - that the payload reproduces *every* digest - it checks for
// coherence (a claim of N verified entries against N listed entries) and
// re-derives on a deterministic sample, and it says so where it does that.
//
// The names below are spelled out rather than imported from the declaration
// table: renaming a delivered file is a contract change, and a test that read
// the new name out of the same table would not notice one.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ARCHIVE_ROOT, PRODUCT_NAME } from '../../tools/portable/profile.mjs';
import { PRODUCT as releaseProduct } from '../../tools/release/manifest.mjs';
import { digestFile } from '../../tools/portable/zip-write.mjs';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const ARTIFACT = 'artifacts/T09.5/release-acceptance.json';
const MUTATIONS = 'artifacts/T09.5/release-mutations.json';
const TASK_BOOK = 'docs/产品设计与分阶段任务书.md';
const PIN = 'contracts/release/portable-delivery-v1.json';
const DRAFT = 'THIRD_PARTY_NOTICES.DRAFT.md';
const MANIFEST_NAME = '发布清单.json';
const NOTICE_NAME = 'THIRD_PARTY_NOTICES.md';
const LICENSE_DIR = 'licenses';
const LICENSE_INDEX = 'licenses/索引.json';
const PORTABLE_MANIFEST = '便携清单.json';
const AXES = ['压缩包内容', 'SHA-256', '版本', '许可证', '无缓存/测试材料/秘密'];
const PROFILES = ['core', 'full'];
const PLACEHOLDER = /\[[A-Z][A-Z0-9 _-]{2,}\]/;

// For a worktree without the ignored originals, point only their directory at a retained copy.
const releasePrefix = 'releases/portable/';
const historicalDir = resolve(process.env.HISTORICAL_PORTABLE_DIR ?? join(root, releasePrefix));
const inputFile = (path) => path.startsWith(releasePrefix)
  ? join(historicalDir, path.slice(releasePrefix.length)) : resolve(root, path);
const read = (path) => readFileSync(inputFile(path), 'utf8').replaceAll('\r\n', '\n');
const frozenCommit = '10489eb9f169cf7edc9aed3b36bbff9fda87ff02';
const frozenSource = (path) => execFileSync('git', ['show', `${frozenCommit}:${path}`],
  { cwd: root, encoding: 'utf8', windowsHide: true }).replaceAll('\r\n', '\n');
const frozenProfile = await import('data:text/javascript;base64,' +
  Buffer.from(frozenSource('tools/portable/profile.mjs')).toString('base64'));
const digestOfText = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
// Text files only.  For an archive the digest is the chunked fold the writer and
// the board both use: `readFileSync` refuses anything over 2 GiB, and the full
// archive is 2.39 GB, so hashing it through this helper is not a style question.
const digestOfFile = (path) => digestOfText(read(path));
const hex64 = /^[0-9a-f]{64}$/;

const artifact = existsSync(join(root, ARTIFACT)) ? JSON.parse(read(ARTIFACT)) : null;
const pin = existsSync(join(root, PIN)) ? JSON.parse(read(PIN)) : null;

/** Each profile's own documents, read here rather than taken from the artifact. */
const deliveries = artifact
  ? Object.fromEntries(artifact.profiles.map((row) => {
    const folder = row.releaseFolder;
    const manifest = JSON.parse(read(`${folder}/${MANIFEST_NAME}`));
    const archivePath = inputFile(row.archive);
    return [row.profile, {
      row, folder, manifest, archivePath,
      archiveBytes: statSync(archivePath).size,
      archiveSha256: digestFile(archivePath),
      notice: read(`${folder}/${NOTICE_NAME}`),
      index: read(`${folder}/${LICENSE_INDEX}`),
      indexJson: JSON.parse(read(`${folder}/${LICENSE_INDEX}`)),
    }];
  }))
  : {};

const entriesOf = (delivery) => readCentralDirectory(delivery.archivePath);
const inArchive = (name) => `${frozenProfile.ARCHIVE_ROOT}/${name}`;

test('current release metadata uses the approved product name and stable archive root', () => {
  assert.equal(PRODUCT_NAME, '材料脱敏助手');
  assert.equal(releaseProduct, PRODUCT_NAME);
  assert.equal(ARCHIVE_ROOT, 'CaseRedactor-Paddle');
});

test('the artifact exists, aggregates its own status, and names its failures in both directions', () => {
  assert.ok(artifact, `missing artifact: ${ARTIFACT}`);
  assert.equal(artifact.task, 'T09.5');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.tool, 'tools/release/run-release-acceptance.mjs');
  assert.ok(Number.isFinite(Date.parse(artifact.generatedAt)), 'generatedAt is not a timestamp');
  assert.ok(artifact.elapsedMs >= 0);
  const failed = artifact.checks.filter((entry) => !entry.ok).map((entry) => entry.id);
  assert.equal(artifact.status, failed.length === 0 ? 'passed' : 'failed',
    'status does not equal the aggregation of its checks');
  assert.deepEqual([...artifact.failedCheckIds].sort(), [...failed].sort(),
    'the summary list of failures is not the set of failed checks');
  // A floor, so that a check quietly deleted from the runner is a red test
  // rather than a smaller green number.
  assert.ok(artifact.checks.length >= 60, `only ${artifact.checks.length} checks were recorded`);
  assert.deepEqual(artifact.profiles.map((row) => row.profile).sort(), [...PROFILES].sort(),
    'the artifact does not carry exactly the two selector profiles');
});

test('the task book row is recorded verbatim, and the axes it names are the ones the artifact binds', () => {
  const row = read(TASK_BOOK).split('\n').find((line) => /^\|\s*T09\.5\s*\|/.test(line));
  assert.ok(row, 'the task book no longer has a T09.5 row');
  assert.equal(artifact.taskBookRow, row, 'the recorded row is not the row on disk');
  assert.deepEqual(artifact.verificationAxes, AXES, 'the artifact binds axes the task book does not name');
  // Containment and count rather than a re-implemented split: the split itself is
  // the board's reading and is recorded verbatim, so re-doing it here would test
  // the copy rather than the source.
  const acceptance = row.split('|')[3].trim();
  assert.ok(acceptance.startsWith('验证'), `the acceptance cell does not start with 验证: ${acceptance}`);
  for (const axis of AXES) assert.ok(acceptance.includes(axis), `${axis}: is not named in the acceptance cell`);
  const named = acceptance.replace('验证', '').split('、').map((part) => part.trim()).filter(Boolean);
  assert.equal(named.length, AXES.length, 'the acceptance cell names a different number of axes');
  const titled = row.split('|')[2].trim();
  for (const required of ['发布清单', 'NOTICE']) {
    assert.ok(titled.includes(required), `${required}: is not named in the task column of the row`);
  }
});

test('the check table is unique, self-describing, and partitioned into axes and contract checks', () => {
  const ids = artifact.checks.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'two checks share a name, so one can stand in for the other');
  const silent = artifact.checks.filter((entry) => !entry.detail || entry.detail.includes('\n')
    || entry.detail.length < 12);
  assert.deepEqual(silent.map((entry) => entry.id), [], 'a check does not explain itself in one line');
  const negative = artifact.checks.filter((entry) => !entry.ok
    && !/(未|没有|不是|不能|无|不符|不等|不一致|缺失|低于|拒|缺|差)/.test(entry.detail));
  assert.deepEqual(negative.map((entry) => entry.id), [], 'a failing check reads like a success sentence');

  const bases = new Set(artifact.checks.map((entry) => entry.base));
  assert.deepEqual(Object.keys(artifact.axisChecks).sort(), [...AXES].sort(),
    'the axis map does not cover exactly the declared axes');
  const bound = new Set(Object.values(artifact.axisChecks).flat());
  for (const name of bound) assert.ok(bases.has(name), `${name}: bound to an axis but no such check exists`);
  for (const name of artifact.unboundChecks) {
    assert.ok(bases.has(name), `${name}: declared as a contract check but no such check exists`);
    assert.ok(!bound.has(name), `${name}: is classified both as axis evidence and as a contract check`);
  }
  const unclassified = [...bases].filter((name) => !bound.has(name) && !artifact.unboundChecks.includes(name));
  assert.deepEqual(unclassified, [], 'a check is evidence for nothing and is declared as such nowhere');
  // Every axis has to be backed by at least one check that passed, and the
  // per-profile checks count for their own profile: a shared name would let one
  // profile's pass stand in for the other's failure.
  const failed = new Set(artifact.checks.filter((entry) => !entry.ok).map((entry) => entry.base));
  for (const axis of AXES) {
    const names = artifact.axisChecks[axis];
    assert.ok(names.length > 0, `${axis}: no check is bound to this axis`);
    for (const name of names) {
      assert.ok(!failed.has(name), `${axis}: ${name} did not pass, so the axis is not covered`);
    }
  }
  // Every check is either per-profile or contract-level, and the contract-level
  // ones are exactly the axis-bound ones plus the declared unbound set - no third
  // kind, and no check that is both.  `delivery-pin-restates-the-declarations` is
  // the interesting member: it runs once, outside the profile loop, and is still
  // evidence for the version axis.
  const scoped = artifact.checks.filter((entry) => entry.profile !== null);
  const contractLevel = artifact.checks.filter((entry) => entry.profile === null);
  assert.equal(scoped.length + contractLevel.length, ids.length,
    'the per-profile checks and the contract checks do not account for the whole table');
  const contractBases = new Set(contractLevel.map((entry) => entry.base));
  const unboundHere = [...contractBases].filter((name) => !bound.has(name)).sort();
  assert.deepEqual(unboundHere, [...artifact.unboundChecks].sort(),
    'the declared contract checks are not the contract-level checks outside the axis map');
  for (const entry of scoped) {
    assert.ok(PROFILES.includes(entry.profile), `${entry.id}: carries a profile no selector has`);
    assert.equal(entry.id, `${entry.profile}/${entry.base}`, `${entry.id}: the scoped name is not its profile and base`);
  }
});

test('the three deliverables are on disk under each release folder, and the manifest lists them', () => {
  assert.deepEqual(pin.deliverables, [MANIFEST_NAME, NOTICE_NAME, `${LICENSE_DIR}/`],
    'the pin names different deliverables than the ones delivered');
  for (const profile of PROFILES) {
    const delivery = deliveries[profile];
    const { row, folder } = delivery;
    assert.match(folder, new RegExp(`^releases/portable/release-${profile}-\\d+\\.\\d+\\.\\d+$`),
      `${profile}: the release folder is not named after the profile and version`);
    for (const name of [MANIFEST_NAME, NOTICE_NAME, LICENSE_INDEX]) {
      assert.ok(existsSync(inputFile(`${folder}/${name}`)), `${folder}/${name}: missing from the delivery`);
    }
    assert.ok(delivery.indexJson.carried.length >= 0 && Array.isArray(delivery.indexJson.carried),
      `${profile}: the licence index has no carried list`);
    // The deliverable rows the manifest states, re-measured here.
    const stated = new Map(delivery.manifest.deliverables.map((entry) => [entry.id, entry]));
    assert.equal(stated.size, delivery.manifest.deliverables.length, `${profile}: a deliverable id is stated twice`);
    assert.deepEqual([...stated.keys()].sort(), ['license-directory', 'notice', 'release-manifest'],
      `${profile}: the manifest states a different deliverable set`);
    assert.equal(stated.get('notice').bytes, Buffer.byteLength(delivery.notice, 'utf8'),
      `${profile}: the stated NOTICE size is not the file on disk`);
    assert.equal(stated.get('notice').sha256, digestOfText(delivery.notice),
      `${profile}: the stated NOTICE digest is not the file on disk`);
    assert.equal(stated.get('license-directory').bytes, Buffer.byteLength(delivery.index, 'utf8'),
      `${profile}: the stated index size is not the file on disk`);
    assert.equal(stated.get('license-directory').sha256, digestOfText(delivery.index),
      `${profile}: the stated index digest is not the file on disk`);
    // A document cannot state its own size while it is being written, so that
    // cell is null by construction and the board measures it instead - and this
    // reading is the reason the null is not simply a hole.
    assert.equal(stated.get('release-manifest').bytes, null, `${profile}: the manifest states its own size`);
    assert.equal(stated.get('release-manifest').sha256, null, `${profile}: the manifest states its own digest`);
    assert.equal(row.manifestSha256, digestOfFile(`${folder}/${MANIFEST_NAME}`),
      `${profile}: the board's reading of the manifest is not the file on disk`);
    assert.equal(row.manifestBytes, statSync(inputFile(`${folder}/${MANIFEST_NAME}`)).size,
      `${profile}: the board's size for the manifest is not the file on disk`);
  }
});

test('the final NOTICE is a document the draft was not, and no shipped file carries a placeholder', () => {
  const draft = read(DRAFT);
  const sample = PLACEHOLDER.exec(draft);
  assert.ok(sample, 'the draft no longer contains a placeholder token, so this check proves nothing');
  for (const profile of PROFILES) {
    const delivery = deliveries[profile];
    assert.ok(delivery.notice.startsWith('# 第三方软件声明'),
      `${profile}: the NOTICE does not start with its heading`);
    assert.ok(!PLACEHOLDER.test(delivery.notice),
      `${profile}: the shipped NOTICE still contains a placeholder`);
    assert.ok(!delivery.notice.includes(sample[0]),
      `${profile}: the shipped NOTICE contains the draft's placeholder token`);
    assert.ok(!PLACEHOLDER.test(delivery.index), `${profile}: the licence index contains a placeholder`);
    assert.ok(!PLACEHOLDER.test(read(`${delivery.folder}/${MANIFEST_NAME}`)),
      `${profile}: the manifest contains a placeholder`);
    assert.ok(delivery.notice.includes(delivery.manifest.version),
      `${profile}: the NOTICE does not state the version it belongs to`);
  }
});

test('the archive on disk is the one the documents name, re-read by a third reader', () => {
  for (const profile of PROFILES) {
    const delivery = deliveries[profile];
    const { row, manifest } = delivery;
    assert.match(row.archive, new RegExp(`legal-redactor-portable-${profile}-\\d+\\.\\d+\\.\\d+\\.zip$`),
      `${profile}: the archive is not named after the profile and version`);
    assert.ok(delivery.archiveSha256 === row.archiveSha256,
      `${profile}: the artifact states a digest the archive does not have`);
    assert.equal(manifest.archive.sha256, row.archiveSha256,
      `${profile}: the manifest and the artifact disagree about the archive digest`);
    assert.equal(manifest.archive.sha256, delivery.archiveSha256, `${profile}: the stated digest is not the file`);
    assert.ok(hex64.test(row.archiveSha256), `${profile}: the stated digest is not a sha256`);
    assert.equal(manifest.archive.bytes, delivery.archiveBytes, `${profile}: the stated size is not the file`);
    assert.equal(row.archiveBytes, delivery.archiveBytes, `${profile}: the artifact's size is not the file`);
    // The entry count, from a reader that never sees the generator's listing.
    const entries = entriesOf(delivery);
    assert.equal(entries.length, row.entries, `${profile}: the central directory holds a different count`);
    assert.equal(manifest.archive.entries, row.entries,
      `${profile}: the manifest and the artifact disagree about the entry count`);
    assert.equal(new Set(entries.map((entry) => entry.name)).size, entries.length,
      `${profile}: the archive carries a duplicate entry name`);
    const unpacked = entries.reduce((total, entry) => total + entry.bytes, 0);
    assert.equal(unpacked, row.unpackedBytes, `${profile}: the unpacked total is not the sum of the entries`);
    assert.equal(manifest.archive.unpackedBytes, row.unpackedBytes,
      `${profile}: the manifest's unpacked total is not the sum of the entries`);
    assert.equal(manifest.archive.nameAgrees, true, `${profile}: the archive name disagrees with the version`);
    assert.equal(manifest.version, row.releaseFolder.slice(row.releaseFolder.lastIndexOf('-') + 1),
      `${profile}: the folder version and the declared version differ`);
  }
});

test('the portable manifest inside the archive accounts for every entry but itself, and its digests reproduce', () => {
  for (const profile of PROFILES) {
    const delivery = deliveries[profile];
    const { manifest } = delivery;
    const entries = entriesOf(delivery);
    const stated = readEntry(delivery.archivePath, inArchive(PORTABLE_MANIFEST)).data.toString('utf8');
    const listing = JSON.parse(stated);
    assert.equal(listing.entries.length, entries.length - 1,
      `${profile}: the archive's own manifest lists a different number of entries than it holds`);
    assert.equal(listing.entries.length, manifest.archive.portableManifest.listedEntries,
      `${profile}: the manifest inside the archive is not the one the delivery describes`);
    assert.equal(manifest.archive.portableManifest.listedEntries, entries.length - 1,
      `${profile}: the stated "entries except itself" is not the archive's own count minus one`);
    assert.equal(stated.includes(PORTABLE_MANIFEST), true, `${profile}: the archive's manifest does not name itself`);
    const names = new Set(entries.map((entry) => entry.name));
    const absent = listing.entries.filter((entry) => !names.has(inArchive(entry.path))).map((entry) => entry.path);
    assert.deepEqual(absent.slice(0, 5), [], `${profile}: the archive's manifest lists entries the archive lacks`);
    // Every digest cannot be reproduced without inflating 2.3 GB, so the whole
    // list is checked for coherence and a deterministic sample for content: the
    // three smallest listed entries, which are also the ones a truncated read
    // would be most likely to get away with.
    const sample = listing.entries.slice().sort((a, b) => (a.bytes - b.bytes) || (a.path < b.path ? -1 : 1)).slice(0, 3);
    assert.equal(sample.length, 3, `${profile}: too few listed entries to sample`);
    for (const entry of sample) {
      const payload = readEntry(delivery.archivePath, inArchive(entry.path));
      assert.equal(payload.bytes, entry.bytes, `${profile}: ${entry.path}: the stated size is not the payload`);
      assert.equal(payload.sha256, entry.sha256, `${profile}: ${entry.path}: the stated digest is not the payload`);
      assert.ok(payload.crcAgrees !== false, `${profile}: ${entry.path}: the payload does not match the stated CRC`);
    }
    assert.equal(manifest.archive.portableManifest.entriesAgree, true, `${profile}: the stated entry count disagrees`);
    assert.equal(manifest.archive.portableManifest.bytesAgree, true, `${profile}: the stated byte total disagrees`);
    assert.equal(manifest.archive.portableManifest.listedAgree, true, `${profile}: the stated listing disagrees`);
  }
});

test('every licence text the manifest claims to have read is in the archive, and the summary recounts the rows', () => {
  for (const profile of PROFILES) {
    const delivery = deliveries[profile];
    const { manifest } = delivery;
    const names = new Set(entriesOf(delivery).map((entry) => entry.name));
    const components = manifest.components;
    assert.ok(components.length > 0, `${profile}: the manifest has no components`);
    assert.equal(new Set(components.map((row) => row.id)).size, components.length,
      `${profile}: a component id is used twice`);
    let texts = 0;
    for (const component of components) {
      assert.ok(component.licenseReading, `${profile}: ${component.id}: carries no licence reading`);
      for (const text of component.licenseTexts ?? []) {
        if (component.outsideTheArchive) continue;
        texts += 1;
        assert.ok(names.has(inArchive(text.path)),
          `${profile}: ${component.id}: the licence text ${text.path} is not in the archive`);
        // Half a reading - a size with no digest - is the shape that makes a row
        // look measured while verifying nothing.
        assert.ok(Number.isFinite(text.bytes) && hex64.test(text.sha256 ?? ''),
          `${profile}: ${component.id}: ${text.path} carries no digest`);
      }
    }
    assert.ok(texts > 0, `${profile}: no licence text is claimed to be in the archive`);
    const summary = manifest.licenseSummary;
    assert.equal(summary.components, components.length, `${profile}: the summary counts different components`);
    assert.equal(summary.inArchiveTexts, texts, `${profile}: the summary counts different licence texts`);
    assert.equal(summary.declaredAgreements,
      components.filter((row) => row.declaredAgreesWithShipped === true).length,
      `${profile}: the summary's agreement count is not a recount of the rows`);
    assert.equal(summary.declaredDisagreements.length,
      components.filter((row) => row.declaredAgreesWithShipped === false).length,
      `${profile}: the summary's disagreement count is not a recount of the rows`);
    // The licence directory carries only what the archive does not, and says so.
    for (const row of delivery.indexJson.carried) {
      assert.ok(existsSync(inputFile(`${delivery.folder}/${row.path}`)),
        `${profile}: the licence directory promises ${row.path} and does not carry it`);
      assert.equal(digestOfFile(`${delivery.folder}/${row.path}`), row.sha256,
        `${profile}: ${row.path}: the carried text is not the one the index describes`);
    }
  }
});

test('every residue hit resolves to a component, and none of them is this project\'s', () => {
  for (const profile of PROFILES) {
    const { manifest } = deliveries[profile];
    const rules = [...manifest.residue.nameRules, ...manifest.residue.contentRules];
    assert.equal(rules.length, 6, `${profile}: a residue rule is missing from the manifest`);
    for (const rule of rules) {
      const attributed = rule.byComponent.reduce((total, entry) => total + entry.count, 0);
      assert.equal(attributed + rule.firstParty, rule.files,
        `${profile}: ${rule.id}: the attributed and first-party counts do not add up to the hits`);
      assert.equal(rule.unattributed, 0, `${profile}: ${rule.id}: ${rule.unattributed} hits belong to nobody`);
      assert.equal(rule.firstParty, 0, `${profile}: ${rule.id}: ${rule.firstParty} hits are in a first-party root`);
      assert.ok(rule.byComponent.every((entry) => entry.id !== 'unattributed'),
        `${profile}: ${rule.id}: the attribution table carries an "unattributed" bucket`);
      assert.ok(hex64.test(rule.pathsDigest ?? ''),
        `${profile}: ${rule.id}: the path set is described by no digest`);
      // A rule with no hits has nothing to attribute, and the core selector's
      // rules are all empty - so the claim is per rule, not across the profile.
      if (rule.files > 0) {
        assert.ok(rule.byComponent.length > 0, `${profile}: ${rule.id}: ${rule.files} hits and no component named`);
      }
    }
    // The findings are upstream runtime material, not the product: every named
    // component is one the manifest lists.
    const owners = new Set(rules.flatMap((rule) => rule.byComponent.map((entry) => entry.id)));
    for (const owner of owners) {
      assert.ok(manifest.components.some((row) => row.id === owner),
        `${profile}: ${owner}: residue is attributed to a component the manifest does not list`);
    }
  }
});

test('the T00.2 gates hold, the weights directory is exactly the declared set, and the versions agree', () => {
  const weightGate = 'vlm-weight-directory-is-exactly-declared';
  const weightNames = ['config.json'];
  for (const profile of PROFILES) {
    const delivery = deliveries[profile];
    const { manifest } = delivery;
    const gates = manifest.baselineGates;
    assert.equal(gates.length, 8, `${profile}: a T00.2 gate is missing from the manifest`);
    assert.deepEqual(gates.filter((gate) => !gate.holds).map((gate) => gate.id), [],
      `${profile}: a gate is stated as not holding`);
    const exact = gates.find((gate) => gate.id === weightGate);
    assert.ok(exact, `${profile}: the weights gate is missing`);
    assert.deepEqual(exact.set.undeclared, [], `${profile}: the weights directory holds an undeclared file`);
    assert.deepEqual(exact.set.missing, [], `${profile}: the weights directory is missing a declared file`);
    assert.equal(exact.set.declared, exact.set.found, `${profile}: the declared and found counts differ`);
    // The core selector carries no weights directory at all, and its gate says so
    // rather than declaring thirteen files it was never meant to have.  The
    // reading that the table itself names thirteen is kept alongside.
    const carries = exact.set.found > 0;
    assert.equal(exact.set.appliesTo, carries ? 'present' : 'absent',
      `${profile}: the gate's per-profile expectation is not what the archive shows`);
    assert.equal(exact.set.declaredInTable, 13, `${profile}: the weight declaration table lost its names`);
    assert.equal(exact.set.declared, carries ? 13 : 0,
      `${profile}: the declared set for this profile is not the table's set or the empty set`);
    for (const name of weightNames) {
      assert.ok(carries || !exact.set.undeclared.includes(name),
        `${profile}: ${name}: an undeclared weight slipped past the set reading`);
    }
    // Versions: every reading either has a value or is one of the four the board
    // fills in, and the runtime readings agree across their sources.
    const boardFilled = ['delivery-pin', 'release-manifest', 'notice', 'license-index'];
    for (const row of manifest.versions.rows) {
      assert.ok(row.value !== null || boardFilled.includes(row.id),
        `${profile}: ${row.id}: a version reading is empty and no one is declared to fill it`);
    }
    for (const row of manifest.versions.runtimes) {
      assert.equal(row.agrees, true, `${profile}: ${row.id}: the runtime version disagrees across its sources`);
      assert.ok(row.value, `${profile}: ${row.id}: the runtime version is unread`);
    }
    assert.equal(manifest.versions.application, manifest.version,
      `${profile}: the application version is not the version the document states`);
  }
});

test('the pin restates the declarations, and its per-profile readings are the delivered ones', () => {
  assert.ok(pin, `missing contract: ${PIN}`);
  assert.equal(pin.task, 'T09.5');
  assert.equal(pin.product, frozenProfile.PRODUCT_NAME);
  assert.equal(pin.schemaVersion, 1);
  assert.deepEqual(pin.verificationAxes, AXES, 'the pin binds axes the task book does not name');
  assert.equal(pin.baselineGates.length, 8, 'the pin does not restate every T00.2 gate');
  assert.equal(pin.archiveRoot, frozenProfile.ARCHIVE_ROOT, 'the pin must identify the frozen delivery');
  for (const profile of PROFILES) {
    const row = pin.profiles.find((candidate) => candidate.profile === profile);
    const delivery = deliveries[profile];
    assert.ok(row, `${profile}: the pin has no row for this profile`);
    assert.equal(row.archiveSha256, delivery.archiveSha256, `${profile}: the pin's digest is not the archive`);
    assert.equal(row.archiveBytes, delivery.archiveBytes, `${profile}: the pin's size is not the archive`);
    assert.equal(row.entries, delivery.row.entries, `${profile}: the pin's entry count is not the archive's`);
    assert.equal(row.unpackedBytes, delivery.row.unpackedBytes, `${profile}: the pin's unpacked total differs`);
    assert.equal(row.manifestSha256, digestOfFile(`${delivery.folder}/${MANIFEST_NAME}`),
      `${profile}: the pin's manifest digest is not the manifest on disk`);
    assert.equal(row.noticeSha256, digestOfText(delivery.notice), `${profile}: the pin's NOTICE digest differs`);
    assert.equal(row.licenseIndexSha256, digestOfText(delivery.index), `${profile}: the pin's index digest differs`);
    assert.equal(row.components, delivery.manifest.components.length, `${profile}: the pin's component count differs`);
    assert.equal(row.releaseFolder, delivery.folder, `${profile}: the pin names a different release folder`);
    assert.equal(pin.appVersion, delivery.manifest.version, `${profile}: the pin's version is not the delivery's`);
  }
});

test('every historical source matches the digest recorded for the frozen delivery', () => {
  const bound = Object.keys(artifact.sourceSha256);
  for (const required of [
    'tools/release/manifest.mjs',
    'tools/release/zip-scan.mjs',
    'tools/release/inventory.mjs',
    'tools/release/build-release-manifest.mjs',
    'tools/release/run-release-acceptance.mjs',
    'tools/release/run-release-mutations.mjs',
    'tests/product/release-manifest-contract.test.mjs',
  ]) {
    assert.ok(bound.includes(required), `${required}: is not bound by the artifact`);
  }
  for (const [path, recorded] of Object.entries(artifact.sourceSha256)) {
    assert.ok(recorded !== null, `${path}: bound but missing when the artifact was written`);
    assert.ok(existsSync(join(root, path)), `${path}: bound but missing from the checkout`);
    assert.equal(digestOfText(frozenSource(path)), recorded, `${path}: the bound digest is not the frozen source`);
  }
});

test('no reading carries an absolute path or corpus content', () => {
  const text = read(ARTIFACT);
  assert.ok(!/[A-Za-z]:\\\\/.test(text), 'the artifact carries a Windows drive path');
  assert.ok(!/[A-Za-z]:\//.test(text), 'the artifact carries a Windows drive path');
  assert.ok(!text.includes(root.replaceAll('\\', '/')), 'the artifact carries this checkout\'s own path');
  assert.ok(!text.includes('Users'), 'the artifact carries a user directory');
  const corpus = ['身份证', '银行卡', '当事人'];
  for (const word of corpus) {
    assert.ok(!text.includes(word), `the artifact carries corpus vocabulary: ${word}`);
  }
});

test('the mutation report shows the board would have gone red, on a tree it put back', () => {
  const path = join(root, MUTATIONS);
  assert.ok(existsSync(path), `missing ${MUTATIONS}`);
  const report = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(report.task, 'T09.5');
  assert.equal(report.role, 'mutation-attribution-report');
  // The five surfaces of this板块: the declaration table, the reader, the
  // generator, the board's own reading, and the documents on disk.
  const kinds = new Set(report.mutations.map((entry) => entry.kind));
  for (const required of ['declarations', 'reader', 'generator', 'harness', 'documents']) {
    assert.ok(kinds.has(required), `no mutation attacks the ${required} surface`);
  }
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
  for (const [file, recorded] of Object.entries(report.sourceSha256)) {
    assert.ok(existsSync(inputFile(file)), `${file}: bound by the report but missing`);
    const source = file.startsWith(releasePrefix) ? read(file) : frozenSource(file);
    assert.equal(digestOfText(source), recorded, `${file}: the report's digest differs from its frozen input`);
  }
});
