// The artifact of T09.2 has to be readable as evidence by someone who does not
// trust the run that produced it.
//
// This file therefore re-derives the things it can from outside the artifact -
// the task book's own wording, the disk's own digests, the shape of a
// self-describing check - and refuses the artifact when the two disagree.  What
// it deliberately does *not* do is re-run the five scenarios: a contract test
// that re-ran them would need the same privileges and the same hostile
// conditions, and would report a harness failure as a product failure.
//
// The one property worth stating explicitly: `status` is never accepted as a
// typed value.  It is recomputed from `checks`, and `failedCheckIds` is compared
// as a *set* in both directions, so an artifact whose summary outran its
// evidence - or whose evidence outran its summary - is rejected either way.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T09.2/offline-permission-acceptance.json');
const read = (path) => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');
const digest = (path) => createHash('sha256').update(read(path), 'utf8').digest('hex');
const artifact = existsSync(artifactPath) ? JSON.parse(readFileSync(artifactPath, 'utf8')) : null;

const REQUIRED_PROBES_PER_SCENARIO = { condition: 1, behaviour: 1 };
const NEGATIVE = /(未|没有|不是|不能|拒写|无)/;

test('the artifact exists, aggregates its own status and names its failures in both directions', () => {
  assert.ok(artifact, `missing artifact: artifacts/T09.2/offline-permission-acceptance.json`);
  assert.equal(artifact.task, 'T09.2');
  assert.equal(artifact.schemaVersion, 1);
  assert.ok(Number.isFinite(Date.parse(artifact.generatedAt)), 'generatedAt is not a timestamp');
  assert.ok(artifact.elapsedMs >= 0);
  const failed = artifact.checks.filter((entry) => !entry.passed).map((entry) => entry.id);
  const recomputed = failed.length === 0 ? 'passed' : 'failed';
  assert.equal(artifact.status, recomputed, 'status does not equal the aggregation of its checks');
  assert.deepEqual([...artifact.failedCheckIds].sort(), [...failed].sort(),
    'the summary list of failures is not the set of failed checks');
  assert.ok(artifact.checks.length >= 12, `only ${artifact.checks.length} checks were recorded`);
});

test('the five scenario names are read out of the task book rather than repeated from the runner', () => {
  const row = read('docs/产品设计与分阶段任务书.md').split('\n').find((line) => /^\|\s*T09\.2\s*\|/.test(line));
  assert.ok(row, 'the task book no longer has a T09.2 row');
  const cell = row.split('|')[3].trim();
  const derived = cell.match(/[^、和\s]+/g).map((phrase) => phrase.trim())
    .map((phrase, index, all) => (index === all.length - 1 ? phrase.replace(/场景$/, '') : phrase));
  assert.equal(artifact.plan.scenarioCellFromTaskBook, cell, 'the raw task book cell is not recorded verbatim');
  assert.deepEqual(artifact.plan.scenarioNamesFromTaskBook, derived, 'the artifact records a different task book reading');
  assert.deepEqual(artifact.plan.scenarioNamesRequired, derived, 'the board declares scenarios the task book does not name');
  assert.deepEqual(artifact.plan.scenarioNamesRequired, ['断网', '普通用户权限', '中文长路径', '磁盘不足', '杀毒拦截']);
});

test('every scenario carries both a condition probe and a behaviour reading, and every probe has one reading', () => {
  const byScenario = artifact.plan.probesByScenario;
  for (const name of artifact.plan.scenarioNamesRequired) {
    assert.ok(Array.isArray(byScenario[name]) && byScenario[name].length > 0, `${name}: no probes declared`);
    const kinds = artifact.readings.filter((entry) => entry.scenario === name).map((entry) => entry.kind);
    for (const [kind, minimum] of Object.entries(REQUIRED_PROBES_PER_SCENARIO)) {
      assert.ok(kinds.filter((entry) => entry === kind).length >= minimum,
        `${name}: ${kinds.filter((entry) => entry === kind).length} ${kind} readings, at least ${minimum} needed`);
    }
  }
  const declared = [...artifact.plan.probeIds].sort();
  const measured = artifact.readings.map((entry) => entry.id).sort();
  assert.deepEqual(measured, declared, 'the readings are not the declared probe set');
  assert.equal(new Set(measured).size, measured.length, 'a probe was measured twice');
  for (const reading of artifact.readings) {
    assert.ok(artifact.plan.scenarioNamesRequired.includes(reading.scenario), `${reading.id}: unknown scenario`);
    assert.ok(byScenario[reading.scenario].includes(reading.id), `${reading.id} is not declared under ${reading.scenario}`);
    assert.ok(reading.subject && reading.subject.length > 0, `${reading.id}: no subject`);
    assert.ok(reading.declared.length > 0, `${reading.id}: declares no expectation, so it cannot disagree with anything`);
  }
});

test('a reading that declares an expectation must show that it was measured, and agreement means agreement', () => {
  for (const reading of artifact.readings) {
    assert.deepEqual(reading.missingKeys, [], `${reading.id}: declared keys with no measurement`);
    const disagrees = reading.disagreedKeys.length > 0;
    assert.equal(reading.agrees, !disagrees, `${reading.id}: agrees does not follow from disagreedKeys`);
    if (!reading.finished) assert.ok(reading.agrees === false, `${reading.id}: an unfinished probe claims agreement`);
  }
  const unfinished = artifact.readings.filter((entry) => !entry.finished).map((entry) => entry.id);
  assert.deepEqual(unfinished, [], 'a probe that never reached its conclusion is not a passing measurement');
});

test('an injected condition names the operating system error it injects, and the set matches the plan', () => {
  const injected = artifact.readings.filter((entry) => entry.method === 'injected');
  assert.ok(injected.length > 0, 'no reading records an injected condition, yet this machine cannot produce a full disk');
  for (const reading of injected) {
    assert.ok(typeof reading.injectedCode === 'string' && reading.injectedCode.length > 0,
      `${reading.id}: injected without naming the code`);
  }
  assert.deepEqual(injected.map((entry) => entry.id).sort(), [...artifact.plan.injectedProbeIds].sort(),
    'the injected readings are not the declared injected probes');
  for (const reading of artifact.readings) {
    assert.ok(['real', 'injected'].includes(reading.method), `${reading.id}: method is not one of the two words`);
  }
});

test('the three readings a reader must be able to check by hand carry the values they claim', () => {
  const find = (id) => artifact.readings.find((entry) => entry.id === id);
  const pythonOffline = find('offline-python-engine-completes-with-sockets-denied').observed;
  const nodeOffline = find('offline-node-workspace-completes-with-sockets-denied').observed;
  assert.equal(pythonOffline.connectionAttemptsDuringWork, 0, 'the Python engine was not measured with sockets denied');
  assert.equal(nodeOffline.connectionAttemptsDuringWork, 0, 'the Node workspace was not measured with sockets denied');
  assert.equal(pythonOffline.connectionAttemptsAfterControl, 1, 'the Python guard was never tripped, so its zero is unproven');
  assert.equal(nodeOffline.connectionAttemptsAfterControl, 1, 'the Node guard was never tripped, so its zero is unproven');
  const longCondition = find('longpath-condition-exceeds-the-legacy-limit').observed;
  assert.ok(longCondition.pathLength > 260, `the path measured ${longCondition.pathLength} characters`);
  assert.equal(longCondition.componentsWithChinese, 'all');
  const token = find('permission-token-holds-no-administrator-rights').observed;
  assert.ok(['S-1-16-4096', 'S-1-16-8192'].includes(token.integritySid), `integrity level ${token.integritySid}`);
  assert.equal(token.writeToProgramFilesRefused, true);
});

test('every check says what it measured in one line, and a failed check does not read like a success', () => {
  for (const entry of artifact.checks) {
    assert.ok(typeof entry.detail === 'string' && entry.detail.trim().length >= 12,
      `${entry.id}: no self-description`);
    assert.ok(!entry.detail.includes('\n'), `${entry.id}: the self-description is not one line`);
    assert.ok(/[0-9]|没有|未|不是/.test(entry.detail), `${entry.id}: the self-description carries no measurement`);
    if (!entry.passed) {
      assert.match(entry.detail, NEGATIVE, `${entry.id}: the failure branch reads like a success sentence`);
    }
  }
  const ids = artifact.checks.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'a check id appears twice');
  // The meta-check has to be present and has to be *last*: it walks the checks
  // written above it, and a meta-check that ran first would sweep an empty list.
  assert.equal(ids[ids.length - 1], 'every-check-explains-itself-in-one-line',
    'the self-description sweep is not the last check, so it cannot see the checks written after it');
});

test('the artifact carries no absolute path, no case corpus and no silent redaction', () => {
  assert.deepEqual(artifact.redactions, [], 'a field carried an absolute path and was replaced');
  const text = readFileSync(artifactPath, 'utf8');
  assert.doesNotMatch(text, /[A-Za-z]:[\\/]/, 'the artifact contains a drive-qualified path');
  assert.doesNotMatch(text, /\\\\\?\\|\\\\\.[\\/]/, 'the artifact contains a device or UNC path');
  // Synthetic material only ever appears as a count, a byte length or a digest:
  // the corpus used by the probes must not be quotable from the evidence.
  assert.doesNotMatch(text, /13800138000|zhangsan|11010119850305008X|6222020200112233/,
    'the artifact carries synthetic corpus values');
  assert.ok(artifact.knownLimitations.length >= 5, 'fewer limitations than scenarios: at least one is missing');
  assert.equal(artifact.temporaryRemoved, true, 'the run did not clean up after itself');
  assert.ok(artifact.environment.channel, 'the artifact does not name the channel it was run in');
});

test('every bound source is the file on disk, including the code that took the readings', () => {
  const bound = Object.keys(artifact.sourceSha256);
  for (const required of [
    'tools/environment/run-environment-acceptance.mjs',
    'tools/environment/scenarios.mjs',
    'tools/environment/guards/net_guard.cjs',
    'tools/environment/guards/fault_guard.py',
    'tools/environment/probes/node-work-probe.mjs',
    'tools/environment/probes/python_work_probe.py',
    'tools/environment/probes/hold-exclusive.ps1',
    'desktop/electron/workspace/atomic-file.ts',
    'desktop/electron/paths/native-broker.ts',
  ]) {
    assert.ok(bound.includes(required), `${required}: is not bound by the artifact`);
  }
  for (const [path, recorded] of Object.entries(artifact.sourceSha256)) {
    assert.ok(existsSync(resolve(root, path)), `${path}: bound but missing from the checkout`);
    assert.equal(digest(path), recorded, `${path}: the bound digest is not the file on disk`);
  }
  assert.ok(bound.includes('tests/product/environment-acceptance-contract.test.mjs'),
    'the contract test that reads this artifact is not itself bound by it');
});

test('the mutation report shows the harness would have gone red, on a tree it put back', () => {
  const path = join(root, 'artifacts/T09.2/offline-permission-mutations.json');
  assert.ok(existsSync(path), 'missing artifacts/T09.2/offline-permission-mutations.json');
  const report = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(report.task, 'T09.2');
  assert.equal(report.role, 'mutation-attribution-report');
  // Four is the floor that covers the three mutating surfaces: product code, a
  // guard, and the harness's own construction of the hostile condition.
  assert.ok(report.mutations.length >= 4, `only ${report.mutations.length} mutations were attributed`);
  const kinds = new Set(report.mutations.map((entry) => entry.kind));
  for (const required of ['product', 'guard', 'harness']) {
    assert.ok(kinds.has(required), `no mutation attacks the ${required} surface`);
  }
  // Both ends have to be green, otherwise a red inside a mutation run could be
  // the tree rather than the mutation.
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
  // The mutations edit files that took the readings, so the report has to show
  // they are back on disk.  A report is never allowed to be the last writer.
  for (const [file, recorded] of Object.entries(report.sourceSha256)) {
    assert.ok(existsSync(resolve(root, file)), `${file}: bound by the report but missing`);
    assert.equal(digest(file), recorded, `${file}: the report's digest is not the file on disk`);
  }
});
