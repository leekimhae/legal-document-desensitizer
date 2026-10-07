import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {historical,frozen,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';

const ARTIFACT = 'artifacts/T09.4/journey-acceptance.json';
const load = async () => historical(ARTIFACT);
const digestOf = async (path) => createHash('sha256')
  .update(frozen(path).toString('utf8').replace(/\r\n/g, '\n'), 'utf8').digest('hex');
const checkOf = (artifact, id) => artifact.checks.find((check) => check.id === id);

test('T09.4 historical v1 the packaged journey recorded all six steps in one fresh directory', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T09.4');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.ipcConnected, false);
  // The six steps the task names, each with its own check, and each one green.
  for (const id of [
    'step-1-the-material-was-imported-and-carries-the-digest-the-ocr-policy-allows',
    'step-2-the-ocr-ran-in-the-package-and-the-engine-that-did-it-is-named',
    'step-3-every-finding-was-decided-and-the-replay-stands-ready-to-publish',
    'step-4-a-version-was-published-and-the-release-area-says-so-with-no-objection',
    'step-5-the-workspace-was-reopened-in-a-second-process-before-any-publish',
    'step-6-the-agent-read-back-the-release-the-publisher-had-handed-over',
  ]) assert.ok(checkOf(artifact, id)?.ok, `${id}: ${checkOf(artifact, id)?.detail ?? 'not recorded'}`);
  assert.ok(checkOf(artifact, 'every-session-ran-to-its-own-conclusion').ok);
});

test('T09.4 historical v1 the published case can still be opened, which is what BUG-14 was', async () => {
  const artifact = await load();
  // The journey's own restart session runs *before* the publish, so the check above
  // is green without ever meeting a published folder.  This is the one that meets it.
  const reopened = checkOf(artifact, 'the-application-can-still-open-the-case-the-publisher-has-published-into');
  assert.ok(reopened?.ok, reopened?.detail ?? 'not recorded');
  assert.match(reopened.detail, /workspaceRecovered=true/);
  // And the pointer it had to accept is the three-key shape, read off the disk
  // rather than out of the report that the code under test produced.
  assert.deepEqual(artifact.measurements.engine.pointerKeys, ['manifestSha256', 'releaseId', 'schemaVersion']);
  assert.ok(artifact.measurements.engine.ledger, 'the version relations are recorded outside the Agent folder');
  assert.ok(artifact.measurements.engine.versionEntries.length >= 2);
});

test('T09.4 historical v1 package measured had no recorded build drift', async () => {
  const artifact = await load();
  // A package one revision behind would print `passed` about a program nobody ships.
  assert.deepEqual(artifact.measurements.packageDrift.engine, [], 'the shipped engine is not this checkout');
  assert.deepEqual(artifact.measurements.packageDrift.bundle, [], 'the shipped application bundle is not this checkout');
  assert.ok(artifact.measurements.packageDrift.bundleFileCount > 0);
  // The extraction point is a variable of every reading below it: a package unpacked
  // inside the checkout reaches this repository's `node_modules`.
  assert.equal(artifact.measurements.extraction.insideRepository, false);
  assert.equal(artifact.measurements.archive.sha256.length, 64);
});

test('T09.4 historical v1 the Agent side was refused by name and handed nothing it should not have', async () => {
  const artifact = await load();
  const read = checkOf(artifact, 'step-6-the-prohibited-marks-are-absent-from-every-material-and-the-required-ones-are-present');
  assert.ok(read?.ok, read?.detail ?? 'not recorded');
  assert.deepEqual(artifact.measurements.engine.boundaryRoles, ['index', 'report']);
  assert.equal(artifact.measurements.engine.refusedCodes.length, 4);
  assert.ok(artifact.measurements.engine.refusedCodes.every((code) => /^SENSITIVE_ACCESS_/.test(code)));
});

test('T09.4 historical v1 every check explains itself, no two share a name, and the sweep is last', async () => {
  const artifact = await load();
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'a check id appears twice');
  assert.deepEqual(artifact.checks.filter((check) => !String(check.detail).trim()).map((check) => check.id), [],
    'a check explains itself with nothing');
  // The sweep walks the checks written above it, so one that ran first would look at
  // an empty list and always be green.
  assert.equal(ids[ids.length - 1], 'every-check-explains-itself-in-one-line-and-no-two-share-a-name');
  for (const detail of artifact.checks.map((check) => check.detail))
    assert.ok(!/[\r\n]/.test(detail), 'a check explanation is not one line');
  assert.ok(artifact.knownLimitations.length >= 3);
});

test('T09.4 historical v1 the artefact carries no material text', async () => {
  const artifact = await load();
  const material = await readFile('tests/fixtures/T04.3/synthetic-scan.pdf', 'utf8');
  const serialised = JSON.stringify(artifact);
  assert.ok(!serialised.includes(material.slice(0, 40)), 'the artefact quotes the material it measured');
});

test('T09.4 historical v1 bound sources match their frozen accepted version', async () => {
  const artifact = await load();
  const bound = Object.keys(artifact.sourceSha256);
  for (const required of [
    'tools/portable/run-journey-acceptance.mjs',
    'tools/portable/journey/main.mjs',
    'tools/portable/journey/engine_journey.py',
    'desktop/electron/workspace/workspace-store.ts',
    'python-core/desensitizer_core/publish/atomic_release.py',
    'python-core/desensitizer_core/publish/agent_index.py',
    'python-core/desensitizer_core/publish/agent_access.py',
    'tests/product/journey-acceptance-contract.test.mjs',
  ]) assert.ok(bound.includes(required), `${required}: is not bound by the artefact`);
  for (const [path, recorded] of Object.entries(artifact.sourceSha256)) {
    assert.ok(recorded !== null, `${path}: bound but missing when the artefact was written`);
    assert.equal(await digestOf(path), recorded, `${path}: the journey is not evidence about this file any more`);
  }
});

test('WB05 current v2 journey independently requires complete delivered-source binding and real IPC/UI',async()=>{await verifyCurrentV2Package();});
