import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as evidenceChecks from './checks.mjs';
import {
  assertArchiveMeasurement,
  assertDistributionConditions,
  assertProcessStep,
  assertSourceMap,
} from './checks.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const VERSION = '1.0.2';
const SELF = '便携清单.json';
const emptyDistribution = () => ({
  unknownComponents: [], missingLicenseComponents: [], failedGates: [],
  unattributedResidue: [], firstPartyResidue: [],
});
const completedStep = () => ({ exitCode: 0, signal: null, timedOut: false, launchError: null });
const sources = () => ({ 'desktop/main.ts': digest('main raw bytes'), 'contracts/pin.json': digest('pin raw bytes') });

// Synthetic measured bytes exercise the checker directly; no packager verdict is used.
function archiveFixture(profile = 'core') {
  const payloads = [
    ['package.json', Buffer.from('{"version":"1.0.2"}\n')],
    ['out/main/index.js', Buffer.from('export const built = true;\n')],
  ];
  if (profile === 'full') payloads.push(['runtime/python/python.exe', Buffer.from('embedded fixture bytes')]);
  const entries = payloads.map(([path, data]) => ({ path, bytes: data.length, sha256: digest(data) }));
  const payloadBytes = entries.reduce((total, row) => total + row.bytes, 0);
  const manifest = {
    profile, appVersion: VERSION, selfDigestExcluded: SELF,
    declaredEntries: entries.length + 1, declaredBytes: payloadBytes, entries,
  };
  let manifestBytes;
  for (let attempts = 0; attempts < 10; attempts += 1) {
    manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`);
    const total = payloadBytes + manifestBytes.length;
    if (manifest.declaredBytes === total) break;
    manifest.declaredBytes = total;
  }
  manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`);
  assert.equal(manifest.declaredBytes, payloadBytes + manifestBytes.length);
  const digestByPath = new Map(entries.map((row) => [row.path, {
    bytes: row.bytes, sha256: row.sha256, crcAgrees: true,
  }]));
  digestByPath.set(SELF, { bytes: manifestBytes.length, sha256: digest(manifestBytes), crcAgrees: true });
  const expectedEntries = [...digestByPath.keys()];
  return {
    measured: {
      entryCount: expectedEntries.length, unpackedBytes: manifest.declaredBytes,
      sha256: digest('independent archive fixture'), unreadable: [], duplicates: [],
      crcDisagreements: [], sizeDisagreements: [], digestByPath,
      relatives: [...expectedEntries],
    },
    manifest,
    options: { profile, version: VERSION, expectedEntries },
  };
}

for (const profile of ['core', 'full']) {
  test(`accepts complete ${profile} evidence with empty distribution blockers`, () => {
    const expected = sources();
    const actual = Object.fromEntries(Object.entries(expected).reverse());
    const { measured, manifest, options } = archiveFixture(profile);
    assert.equal(assertSourceMap(actual, expected), true);
    assert.equal(assertArchiveMeasurement(measured, manifest, options), true);
    assert.equal(assertProcessStep(completedStep(), 'CHECKED', 'prefix CHECKED suffix'), true);
    assert.equal(assertDistributionConditions({ ...emptyDistribution(), status: 'passed' }), true);
  });
}

const sourceMutations = [
  ['missing path', (actual) => { delete actual['desktop/main.ts']; }],
  ['extra path', (actual) => { actual['extra.ts'] = digest('extra'); }],
  ['same count with different keys', (actual) => { actual['replacement.ts'] = actual['desktop/main.ts']; delete actual['desktop/main.ts']; }],
  ['raw SHA drift', (actual) => { actual['desktop/main.ts'] = digest('changed raw bytes'); }],
  ['raw SHA case change', (actual) => { actual['desktop/main.ts'] = actual['desktop/main.ts'].toUpperCase(); }],
  ['null SHA', (actual) => { actual['desktop/main.ts'] = null; }],
  ['short SHA', (actual) => { actual['desktop/main.ts'] = 'abc'; }],
  ['SHA record instead of raw string', (actual) => { actual['desktop/main.ts'] = { sha256: actual['desktop/main.ts'] }; }],
  ['invalid expected SHA', (_actual, expected) => { expected['desktop/main.ts'] = 'not-a-sha'; }],
];
for (const [name, mutate] of sourceMutations) {
  test(`source rejects ${name}`, () => {
    const actual = sources(); const expected = sources();
    mutate(actual, expected);
    assert.throws(() => assertSourceMap(actual, expected), /source/i);
  });
}
for (const value of [null, undefined, [], new Map()]) {
  test(`source rejects invalid map shape ${String(value)}`, () => {
    assert.throws(() => assertSourceMap(value, sources()), /source/i);
    assert.throws(() => assertSourceMap(sources(), value), /source/i);
  });
}

const archiveMutations = [
  ['profile mismatch', ({ manifest }) => { manifest.profile = 'full'; }],
  ['version mismatch', ({ manifest }) => { manifest.appVersion = '0.0.0'; }],
  ['missing profile', ({ manifest }) => { delete manifest.profile; }],
  ['missing version', ({ manifest }) => { delete manifest.appVersion; }],
  ['invalid expected profile', ({ options }) => { options.profile = ''; }],
  ['invalid expected version', ({ options }) => { options.version = ''; }],
  ['declared count mismatch', ({ manifest }) => { manifest.declaredEntries += 1; }],
  ['declared bytes mismatch', ({ manifest }) => { manifest.declaredBytes += 1; }],
  ['numeric string count', ({ measured }) => { measured.entryCount = String(measured.entryCount); }],
  ['missing count', ({ measured }) => { delete measured.entryCount; }],
  ['NaN count', ({ measured }) => { measured.entryCount = NaN; }],
  ['negative count', ({ measured }) => { measured.entryCount = -1; }],
  ['numeric string bytes', ({ measured }) => { measured.unpackedBytes = String(measured.unpackedBytes); }],
  ['missing bytes', ({ measured }) => { delete measured.unpackedBytes; }],
  ['NaN bytes', ({ measured }) => { measured.unpackedBytes = NaN; }],
  ['negative bytes', ({ measured }) => { measured.unpackedBytes = -1; }],
  ['missing archive SHA', ({ measured }) => { delete measured.sha256; }],
  ['invalid archive SHA', ({ measured }) => { measured.sha256 = 'invalid'; }],
  ['digest object instead of Map', ({ measured }) => { measured.digestByPath = Object.fromEntries(measured.digestByPath); }],
  ['missing measured digest', ({ measured }) => { measured.digestByPath.delete('package.json'); }],
  ['extra measured digest', ({ measured }) => { measured.digestByPath.set('extra', { bytes: 0, sha256: digest(''), crcAgrees: true }); }],
  ['measured entry bytes drift', ({ measured }) => { measured.digestByPath.get('package.json').bytes += 1; }],
  ['measured entry SHA drift', ({ measured }) => { measured.digestByPath.get('package.json').sha256 = digest('changed'); }],
  ['measured entry null SHA', ({ measured }) => { measured.digestByPath.get('package.json').sha256 = null; }],
  ['measured entry CRC false', ({ measured }) => { measured.digestByPath.get('package.json').crcAgrees = false; }],
  ['measured entry CRC missing', ({ measured }) => { delete measured.digestByPath.get('package.json').crcAgrees; }],
  ['manifest bytes string', ({ manifest }) => { manifest.entries[0].bytes = String(manifest.entries[0].bytes); }],
  ['manifest bytes negative', ({ manifest }) => { manifest.entries[0].bytes = -1; }],
  ['manifest SHA invalid', ({ manifest }) => { manifest.entries[0].sha256 = 'invalid'; }],
  ['manifest entry duplicate', ({ manifest }) => { manifest.entries.push({ ...manifest.entries[0] }); }],
  ['manifest entry missing', ({ manifest }) => { manifest.entries.pop(); }],
  ['manifest entry unknown', ({ manifest }) => { manifest.entries[0].path = 'unknown'; }],
  ['manifest contains its own digest', ({ measured, manifest }) => { manifest.entries.push({ path: SELF, ...measured.digestByPath.get(SELF) }); }],
  ['manifest entries missing', ({ manifest }) => { delete manifest.entries; }],
  ['manifest entries wrong type', ({ manifest }) => { manifest.entries = {}; }],
  ['changed self exclusion', ({ manifest }) => { manifest.selfDigestExcluded = 'package.json'; }],
  ['missing self exclusion', ({ manifest }) => { delete manifest.selfDigestExcluded; }],
  ['missing manifest in measurement', ({ measured }) => { measured.digestByPath.delete(SELF); }],
  ['relatives missing', ({ measured }) => { delete measured.relatives; }],
  ['relatives wrong type', ({ measured }) => { measured.relatives = new Set(measured.relatives); }],
  ['relatives duplicate', ({ measured }) => { measured.relatives[1] = measured.relatives[0]; }],
  ['relatives unknown', ({ measured }) => { measured.relatives[0] = 'unknown'; }],
  ['relatives omitted path', ({ measured }) => { measured.relatives.pop(); }],
  ['selection missing', ({ options }) => { delete options.expectedEntries; }],
  ['selection wrong type', ({ options }) => { options.expectedEntries = new Set(options.expectedEntries); }],
  ['selection duplicate', ({ options }) => { options.expectedEntries[1] = options.expectedEntries[0]; }],
  ['selection missing path', ({ options }) => { options.expectedEntries.pop(); }],
  ['selection extra path', ({ options }) => { options.expectedEntries.push('extra'); }],
  ['selection rooted path', ({ options }) => { options.expectedEntries[0] = '/package.json'; }],
  ['selection traversal path', ({ options }) => { options.expectedEntries[0] = '../package.json'; }],
  ['agreeing forged count', ({ measured, manifest }) => { measured.entryCount += 1; manifest.declaredEntries += 1; }],
  ['agreeing forged bytes', ({ measured, manifest }) => { measured.unpackedBytes += 1; manifest.declaredBytes += 1; }],
];
for (const field of ['unreadable', 'duplicates', 'crcDisagreements', 'sizeDisagreements']) {
  archiveMutations.push([`${field} nonempty`, ({ measured }) => { measured[field] = ['bad']; }]);
  archiveMutations.push([`${field} missing`, ({ measured }) => { delete measured[field]; }]);
  archiveMutations.push([`${field} wrong type`, ({ measured }) => { measured[field] = ''; }]);
}
for (const [name, mutate] of archiveMutations) {
  test(`archive rejects ${name}`, () => {
    const fixture = archiveFixture(); mutate(fixture);
    assert.throws(() => assertArchiveMeasurement(fixture.measured, fixture.manifest, fixture.options), /archive/i);
  });
}

const processMutations = [
  ['missing exit', (step) => { delete step.exitCode; }],
  ...[null, '0', NaN, Infinity, 1, -1, 0.5, false].map((value) => [`exit ${String(value)}`, (step) => { step.exitCode = value; }]),
  ['missing signal', (step) => { delete step.signal; }],
  ['signal set', (step) => { step.signal = 'SIGTERM'; }],
  ['empty signal', (step) => { step.signal = ''; }],
  ['missing timeout state', (step) => { delete step.timedOut; }],
  ['timeout true', (step) => { step.timedOut = true; }],
  ['timeout null', (step) => { step.timedOut = null; }],
  ['timeout string', (step) => { step.timedOut = 'false'; }],
  ['missing launch state', (step) => { delete step.launchError; }],
  ['launch Error', (step) => { step.launchError = new Error('launch failed'); }],
  ['empty launch string', (step) => { step.launchError = ''; }],
];
for (const [name, mutate] of processMutations) {
  test(`process rejects ${name} even with passed status`, () => {
    const step = { ...completedStep(), status: 'passed' }; mutate(step);
    assert.throws(() => assertProcessStep(step), /process/i);
  });
}
for (const [name, marker, output] of [
  ['missing output', 'CHECKED', undefined], ['missing marker in output', 'CHECKED', 'not done'],
  ['empty required marker', '', 'output'], ['non-string marker', /CHECKED/, 'CHECKED'],
  ['non-string output', 'CHECKED', 0],
]) {
  test(`process rejects ${name}`, () => {
    assert.throws(() => assertProcessStep(completedStep(), marker, output), /process/i);
  });
}

for (const field of Object.keys(emptyDistribution())) {
  for (const kind of ['nonempty', 'missing', 'wrong type']) {
    test(`distribution rejects ${field} ${kind} even with passed status`, () => {
      const conditions = { ...emptyDistribution(), status: 'passed' };
      if (kind === 'missing') delete conditions[field];
      else conditions[field] = kind === 'nonempty' ? ['blocker'] : '';
      assert.throws(() => assertDistributionConditions(conditions), /distribution/i);
    });
  }
}
test('distribution rejects passed status without measured conditions', () => {
  assert.throws(() => assertDistributionConditions({ status: 'passed' }), /distribution/i);
});

function supplementaryFixture() {
  const path = 'references/mineru/licenses/openpyxl/LICENCE.rst';
  const data = readFileSync(new URL(`../../../${path}`, import.meta.url));
  const row = {
    package: 'openpyxl', version: '3.1.5', path,
    declaredSha256: '0c84bb42f5d367e5ebf9fc2dde35b16141df5ee0fdc189250858bc6c5560f69e',
    sha256: digest(data), bytes: data.length, present: true, agrees: true,
    sourceUrl: 'https://files.pythonhosted.org/packages/3d/f9/88d94a75de065ea32619465d2f77b29a0469500e99012523b91cc4141cd1/openpyxl-3.1.5.tar.gz',
  };
  return {
    component: { name: row.package, version: row.version }, rows: [row],
    digestByPath: new Map([[path, { bytes: data.length, sha256: digest(data), crcAgrees: true }]]),
  };
}

test('supplementary verifies actual pinned original text and returns row copies', () => {
  const { component, rows, digestByPath } = supplementaryFixture();
  const result = evidenceChecks.verifiedSupplementaryFor(component, rows, digestByPath);
  assert.deepEqual(result, rows);
  assert.notEqual(result, rows);
  assert.notEqual(result[0], rows[0]);
  result[0].sourceUrl = 'changed returned copy';
  assert.notEqual(result[0].sourceUrl, rows[0].sourceUrl);
});

test('supplementary keeps two versions of one package distinct', () => {
  const { component, rows, digestByPath } = supplementaryFixture();
  const otherVersion = { ...rows[0], version: '3.0.10' };
  const both = [...rows, otherVersion];
  assert.deepEqual(evidenceChecks.verifiedSupplementaryFor(component, both, digestByPath), rows);
  assert.deepEqual(evidenceChecks.verifiedSupplementaryFor({ ...component, version: '3.0.10' }, both, digestByPath), [otherVersion]);
});

test('supplementary preserves README or template as evidence without adding a license verdict', () => {
  const { component, rows, digestByPath } = supplementaryFixture();
  const row = rows[0];
  const path = 'references/mineru/licenses/cobble/BSD-2-Clause-template.txt';
  const data = readFileSync(new URL(`../../../${path}`, import.meta.url));
  Object.assign(row, { path, declaredSha256: digest(data), sha256: digest(data), bytes: data.length });
  digestByPath.clear();
  digestByPath.set(path, { bytes: data.length, sha256: digest(data), crcAgrees: true });
  assert.deepEqual(evidenceChecks.verifiedSupplementaryFor(component, rows, digestByPath), rows);
});

for (const [name, change] of [
  ['other package', (row) => { row.package = 'loguru'; }],
  ['other version', (row) => { row.version = '3.0.10'; }],
  ['null version', (row) => { row.version = null; }],
  ['name case change', (row) => { row.package = 'OpenPyXL'; }],
  ['unmatched invalid digest', (row) => { row.version = '3.0.10'; row.sha256 = null; row.declaredSha256 = null; }],
]) {
  test(`supplementary does not bind ${name}`, () => {
    const { component, rows, digestByPath } = supplementaryFixture(); change(rows[0]);
    assert.deepEqual(evidenceChecks.verifiedSupplementaryFor(component, rows, digestByPath), []);
  });
}

const supplementaryMutations = [
  ['false present', ({ rows }) => { rows[0].present = false; }],
  ['missing present', ({ rows }) => { delete rows[0].present; }],
  ['string present', ({ rows }) => { rows[0].present = 'true'; }],
  ['false agrees', ({ rows }) => { rows[0].agrees = false; }],
  ['missing agrees', ({ rows }) => { delete rows[0].agrees; }],
  ['string agrees', ({ rows }) => { rows[0].agrees = 'true'; }],
  ['fake agrees with changed declared SHA', ({ rows }) => { rows[0].declaredSha256 = digest('changed'); }],
  ['fake agrees with changed measured-row SHA', ({ rows }) => { rows[0].sha256 = digest('changed'); }],
  ['missing bytes', ({ rows }) => { delete rows[0].bytes; }],
  ...[null, '0', NaN, -1].map((value) => [`invalid bytes ${String(value)}`, ({ rows }) => { rows[0].bytes = value; }]),
  ['missing real path', ({ digestByPath }) => { digestByPath.clear(); }],
  ['independent bytes drift', ({ rows, digestByPath }) => { digestByPath.get(rows[0].path).bytes += 1; }],
  ['independent SHA drift', ({ rows, digestByPath }) => { digestByPath.get(rows[0].path).sha256 = digest('changed independent bytes'); }],
  ['independent bytes missing', ({ rows, digestByPath }) => { delete digestByPath.get(rows[0].path).bytes; }],
  ['independent SHA null', ({ rows, digestByPath }) => { digestByPath.get(rows[0].path).sha256 = null; }],
  ['duplicate matching path', ({ rows }) => { rows.push({ ...rows[0] }); }],
  ['missing relative path', ({ rows }) => { delete rows[0].path; }],
  ...[null, '', '/absolute/LICENSE', 'C:/absolute/LICENSE', '../LICENSE', 'x/../LICENSE', 'x\\LICENSE'].map((value) => [`invalid path ${String(value)}`, ({ rows }) => { rows[0].path = value; }]),
  ['digest object instead of Map', (fixture) => { fixture.digestByPath = Object.fromEntries(fixture.digestByPath); }],
  ['rows missing', (fixture) => { fixture.rows = undefined; }],
  ['rows object', (fixture) => { fixture.rows = {}; }],
  ['null row', ({ rows }) => { rows.push(null); }],
  ['component name missing', ({ component }) => { delete component.name; }],
  ['component version missing', ({ component }) => { delete component.version; }],
  ['component version empty', ({ component }) => { component.version = ''; }],
];
for (const field of ['declaredSha256', 'sha256']) {
  supplementaryMutations.push([`${field} missing`, ({ rows }) => { delete rows[0][field]; }]);
  for (const value of [null, 'bad', 'g'.repeat(64)]) {
    supplementaryMutations.push([`${field} invalid ${String(value)}`, ({ rows }) => { rows[0][field] = value; }]);
  }
  supplementaryMutations.push([`${field} case change`, ({ rows }) => { rows[0][field] = rows[0][field].toUpperCase(); }]);
}
for (const [name, mutate] of supplementaryMutations) {
  test(`supplementary rejects ${name}`, () => {
    const fixture = supplementaryFixture(); mutate(fixture);
    assert.throws(() => evidenceChecks.verifiedSupplementaryFor(fixture.component, fixture.rows, fixture.digestByPath), {
      code: 'ERR_ASSERTION',
    });
  });
}
