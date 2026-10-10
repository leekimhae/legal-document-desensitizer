import assert from 'node:assert/strict';

// Pure checks for this WB-07 run. They consume independently measured evidence.
const SELF = '便携清单.json';
const isObject = (value) => value !== null && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const isSha = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isBytes = (value) => Number.isSafeInteger(value) && value >= 0;

function keysOfSource(value, label) {
  assert.ok(isObject(value), `source ${label} must be a plain object`);
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    assert.ok(typeof key === 'string' && key.length > 0, `source ${label} key must be a nonempty string`);
    assert.ok(isSha(value[key]), `source ${label} raw SHA is invalid: ${key}`);
  }
  return keys.sort();
}

export function assertSourceMap(actual, expected) {
  const actualKeys = keysOfSource(actual, 'actual');
  const expectedKeys = keysOfSource(expected, 'expected');
  assert.deepEqual(actualKeys, expectedKeys, 'source key sets differ');
  for (const key of expectedKeys) assert.equal(actual[key], expected[key], `source raw SHA differs: ${key}`);
  return true;
}

function archivePaths(values, label) {
  assert.ok(Array.isArray(values), `archive ${label} must be a path array`);
  for (const path of values) {
    assert.ok(typeof path === 'string' && path.length > 0
      && !path.includes('\\') && !path.includes('\0') && !/^[a-z]:/i.test(path)
      && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
    `archive ${label} contains an invalid relative path`);
  }
  assert.equal(new Set(values).size, values.length, `archive ${label} contains duplicate paths`);
  return [...values].sort();
}

function archiveRecord(row, label, requireCrc = false) {
  assert.ok(isObject(row), `archive ${label} must be an entry record`);
  assert.ok(isBytes(row.bytes), `archive ${label} bytes are invalid`);
  assert.ok(isSha(row.sha256), `archive ${label} SHA is invalid`);
  if (requireCrc) assert.equal(row.crcAgrees, true, `archive ${label} CRC is unverified`);
}

export function assertArchiveMeasurement(measured, portableManifest, { profile, version, expectedEntries } = {}) {
  assert.ok(isObject(measured), 'archive measurement must be a plain object');
  assert.ok(isObject(portableManifest), 'archive portable manifest must be a plain object');
  assert.ok(typeof profile === 'string' && profile.length > 0, 'archive expected profile is required');
  assert.ok(typeof version === 'string' && version.length > 0, 'archive expected version is required');
  assert.equal(portableManifest.profile, profile, 'archive profile differs');
  assert.equal(portableManifest.appVersion, version, 'archive version differs');
  assert.equal(portableManifest.selfDigestExcluded, SELF, 'archive manifest self exclusion differs');
  assert.ok(Number.isSafeInteger(measured.entryCount) && measured.entryCount > 0, 'archive count is invalid');
  assert.ok(isBytes(measured.unpackedBytes), 'archive unpacked bytes are invalid');
  assert.ok(isSha(measured.sha256), 'archive SHA is invalid');
  assert.equal(portableManifest.declaredEntries, measured.entryCount, 'archive declared count differs');
  assert.equal(portableManifest.declaredBytes, measured.unpackedBytes, 'archive declared bytes differ');
  for (const field of ['unreadable', 'duplicates', 'crcDisagreements', 'sizeDisagreements']) {
    assert.ok(Array.isArray(measured[field]) && measured[field].length === 0, `archive ${field} must be an empty array`);
  }
  const paths = archivePaths(measured.relatives, 'measured paths');
  assert.equal(paths.length, measured.entryCount, 'archive measured path count differs');
  assert.deepEqual(paths, archivePaths(expectedEntries, 'expected selection'), 'archive selection set differs');
  assert.ok(measured.digestByPath instanceof Map, 'archive digests must be a Map');
  assert.deepEqual(paths, archivePaths([...measured.digestByPath.keys()], 'digest paths'), 'archive digest set differs');
  assert.ok(measured.digestByPath.has(SELF), 'archive manifest entry is missing');
  let totalBytes = 0;
  for (const [path, row] of measured.digestByPath) {
    archiveRecord(row, `measured ${path}`, true);
    totalBytes += row.bytes;
    assert.ok(Number.isSafeInteger(totalBytes), 'archive measured byte total is unsafe');
  }
  assert.equal(totalBytes, measured.unpackedBytes, 'archive measured byte total differs');
  assert.ok(Array.isArray(portableManifest.entries), 'archive manifest entries must be an array');
  const listedPaths = archivePaths(portableManifest.entries.map((row) => {
    archiveRecord(row, 'manifest entry');
    return row.path;
  }), 'manifest paths');
  assert.deepEqual(listedPaths, paths.filter((path) => path !== SELF), 'archive manifest entry set differs');
  for (const row of portableManifest.entries) {
    const actual = measured.digestByPath.get(row.path);
    assert.equal(row.bytes, actual.bytes, `archive manifest bytes differ: ${row.path}`);
    assert.equal(row.sha256, actual.sha256, `archive manifest SHA differs: ${row.path}`);
  }
  return true;
}

export function assertProcessStep(step, requiredMarker, output) {
  assert.ok(isObject(step), 'process evidence must be a plain object');
  assert.ok(Object.hasOwn(step, 'exitCode') && Number.isInteger(step.exitCode)
    && step.exitCode === 0, 'process exitCode must be an explicit integer zero');
  assert.equal(step.signal, null, 'process signal must be explicitly null');
  assert.equal(step.timedOut, false, 'process timedOut must be explicitly false');
  assert.equal(step.launchError, null, 'process launchError must be explicitly null');
  if (requiredMarker !== undefined) {
    assert.ok(typeof requiredMarker === 'string' && requiredMarker.length > 0, 'process required marker is invalid');
    assert.ok(typeof output === 'string' && output.includes(requiredMarker), 'process output lacks the required marker');
  }
  return true;
}

export function assertDistributionConditions(conditions) {
  assert.ok(isObject(conditions), 'distribution conditions must be a plain object');
  for (const field of ['unknownComponents', 'missingLicenseComponents', 'failedGates', 'unattributedResidue', 'firstPartyResidue']) {
    assert.ok(Array.isArray(conditions[field]) && conditions[field].length === 0, `distribution ${field} must be an empty array`);
  }
  return true;
}

// Matching and raw-byte verification do not confer a license classification.
export function verifiedSupplementaryFor(component, rows, digestByPath) {
  assert.ok(isObject(component), 'supplementary component must be a plain object');
  assert.ok(typeof component.name === 'string' && component.name.length > 0, 'supplementary component name is required');
  assert.ok(typeof component.version === 'string' && component.version.length > 0, 'supplementary component version is required');
  assert.ok(Array.isArray(rows), 'supplementary rows must be an array');
  assert.ok(digestByPath instanceof Map, 'supplementary digests must be an independent Map');
  const matched = rows.filter((row) => {
    assert.ok(isObject(row), 'supplementary row must be a plain object');
    return row.package === component.name && row.version === component.version;
  });
  archivePaths(matched.map((row) => row.path), 'supplementary matching paths');
  for (const row of matched) {
    assert.equal(row.present, true, 'supplementary original text must be present');
    assert.equal(row.agrees, true, 'supplementary declaration must agree');
    assert.ok(isSha(row.declaredSha256), 'supplementary declared SHA is invalid');
    archiveRecord(row, 'supplementary declared row');
    const measured = digestByPath.get(row.path);
    archiveRecord(measured, 'supplementary independently measured original');
    assert.equal(row.sha256, row.declaredSha256, 'supplementary declared SHA differs from row SHA');
    assert.equal(row.sha256, measured.sha256, 'supplementary SHA differs from independently measured bytes');
    assert.equal(row.bytes, measured.bytes, 'supplementary bytes differ from independent measurement');
  }
  return matched.map((row) => ({ ...row }));
}
