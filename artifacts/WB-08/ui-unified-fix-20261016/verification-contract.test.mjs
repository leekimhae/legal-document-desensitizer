import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

const base = 'artifacts/WB-08/ui-unified-fix-20261016';
const read = path => JSON.parse(readFileSync(`${base}/${path}`, 'utf8').replace(/^\uFEFF/u, ''));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

test('ready-for-T is backed by actual checks while all acceptance gates remain pending', () => {
  const summary = read('verification-summary.json');
  assert.equal(summary.candidateReadyForTManualRetest, true);
  assert.deepEqual(summary.initialIsolatedRelatedRun, { tests: 238, pass: 237, fail: 1, cancelled: 0, skipped: 0, exitCode: 1, suiteFiles: 32 });
  assert.equal(summary.resolvedRelatedFailure.freshWindowBenchExit, 0);
  assert.equal(summary.resolvedRelatedFailure.pass, 16);
  assert.equal(summary.resolvedRelatedFailure.exitCode, 0);
  assert.equal(summary.remainingRelatedFailures, 0);
  assert.equal(summary.fullPnpmTestRun, false);
  assert.equal(summary.oldFullResult.fail, 64);
  assert.equal(summary.oldFullResult.exitCode, 1);
  assert.equal(summary.tRetestStatus, 'NOT_RUN');
  for (const gate of ['systemDpiValidated', 'cleanEnvironmentVerified', 'functionalAcceptance',
    'formalAcceptance', 'distributionAllowed', 'productionReady', 'powerLossTested', 'wb09FreezeAllowed', 'pushedToGitHub']) assert.equal(summary[gate], false, gate);
  const python = read('python-related-exit.json');
  assert.equal(python.reduce((sum, item) => sum + item.tests, 0), 91);
  assert.ok(python.every(item => item.exitCode === 0));
  const layout = read('layout/layout-report.json');
  assert.equal(layout.scenarios.length, 36); assert.deepEqual(layout.failures, []);
});

test('full ZIP, extracted package and actual process markers agree', () => {
  const identity = read('package-identity.json'), zip = read('full-zip-verification.json');
  assert.equal(identity.sourceCommit, 'a6979c1e475bf694e4bff40d9d1fceec12364bc0');
  assert.equal(identity.productCommit, '8a0187a3a34b1f685a784aac50bccf8f7a8b66a0');
  assert.equal(zip.status, 'passed'); assert.equal(zip.crcAndShaAllMembers, true);
  assert.equal(zip.entries, 30448); assert.equal(identity.archiveSha256, zip.archiveSha256);
  assert.equal(statSync(identity.archive).size, 2386298089);
  assert.equal(read('packaged-input-binding.json').matched, 74);
  for (const mode of ['self-check', 'smoke']) {
    const probe = read(`package-${mode}-exit.json`);
    assert.equal(probe.status, 'passed'); assert.equal(probe.exitCode, 0);
    assert.equal(probe.timedOut, false); assert.equal(probe.successMarkerObserved, true);
  }
  assert.match(readFileSync(`${base}/package-self-check.log`, 'utf8'), /PORTABLE-SELF-CHECK-OK/u);
  assert.match(readFileSync(`${base}/package-smoke.log`, 'utf8'), /"event":"t01.1-ready","mode":"production"/u);
});

test('existing dirty files and the old 64-failure evidence remain untouched', () => {
  const prior = read('pre-existing-status.json');
  assert.equal(prior.tracked.length, 25);
  for (const item of prior.tracked) {
    assert.equal(existsSync(item.path), item.exists, item.path);
    if (item.exists) assert.equal(hash(item.path), item.sha256.toLowerCase(), item.path);
  }
  for (const item of read('retained-64-failure-records.json'))
    assert.equal(hash(item.path), item.sha256.toLowerCase(), item.path);
});

test('new handoff links resolve without changing the historical evidence paths', () => {
  const path = 'docs/verification/WB08-UI-统一修复与T复测-20261016.md';
  for (const [, destination] of readFileSync(path, 'utf8').matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/gu))
    assert.equal(existsSync(resolve(dirname(path), destination.split('#')[0])), true, destination);
  for (const item of read('isolated-evidence-map.json'))
    assert.equal(hash(`${base}/${item.savedRelativePath}`), item.sha256, item.recordedRelativePath);
});
