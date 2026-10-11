import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../..');
const read = path => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');
const json = name => {
  const path = resolve(here, name);
  assert.ok(existsSync(path), `Preparation evidence missing: ${name}`);
  return JSON.parse(readFileSync(path, 'utf8'));
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('existing full ZIP identity remains bound to the original WB-07 candidate', () => {
  const identity = json('package-identity.json');
  assert.equal(identity.archive.profile, 'full');
  assert.equal(identity.archive.bytes, 2386286425);
  assert.equal(statSync(identity.archive.path).size, identity.archive.bytes);
  assert.equal(identity.archive.sha256, '70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9');
  assert.equal(identity.archive.matchesHistoricalReceipt, true);
  assert.equal(identity.fixCandidate.candidateHead, 'bf3eba37b71fced6e63605201e47f1f4412a8cf2');
  assert.equal(identity.fixCandidate.sourceMapInventoryDigestVerified, true);
  for (const evidence of [identity.originalFinalAcceptance, identity.fixCandidate]) {
    const bytes = readFileSync(evidence.path);
    assert.equal(bytes.length, evidence.bytes);
    assert.equal(sha(bytes), evidence.sha256);
  }
});

test('current source differences are reported without inheriting historical acceptance', () => {
  const identity = json('package-identity.json');
  const comparison = identity.currentSourceComparison;
  assert.equal(comparison.frozenSourceCount, 1319);
  assert.equal(comparison.currentSourceCount, 1323);
  assert.equal(comparison.addedCount, 4);
  assert.equal(comparison.changedCount, 3);
  assert.equal(comparison.removedCount, 0);
  assert.equal(comparison.currentDesktopPythonAndGeneratedAppPayloadMatchFrozen, true);
  assert.equal(identity.gitReportedDirtyFile.rawEqualsHead, true);
  assert.equal(identity.gitReportedDirtyFile.rawEqualsIndex, true);
  assert.equal(identity.gitReportedDirtyFile.rawEqualsFrozen, true);
  assert.equal(identity.protectedHistoricalEvidence.count, 9);
  assert.equal(identity.protectedHistoricalEvidence.allAgree, true);
  assert.equal(identity.boundary.functionalTestsRun, false);
  assert.equal(identity.boundary.packageExecuted, false);
});

test('development-host inventory is never labeled a clean functional acceptance environment', () => {
  const host = json('environment-preflight.json');
  assert.equal(host.role, 'development-host-only');
  assert.equal(host.observed.os, 'Microsoft Windows 11 家庭版');
  assert.equal(host.observed.build, '26200');
  assert.equal(host.observed.repositoryDevelopmentDependencies, true);
  assert.equal(host.cleanMachineOrVmAvailable, false);
  assert.equal(host.cleanEnvironmentVerified, false);
  assert.equal(host.offlineVerified, false);
  assert.equal(host.userReply, '目前没有，先完成包身份核对和验收准备');
  assert.equal(host.initialRestrictedCimProbe.status, 'access-denied');
  assert.equal(host.nativeReadOnlyCimProbe.status, 'measured');
});

test('all mandatory WB-08 actions remain NOT_RUN with no fabricated screenshots or results', () => {
  const plan = json('acceptance-plan.json');
  const required = ['environment', 'start-user-entry', 'create-case', 'import-mixed',
    'text-pdf-route', 'scan-pdf-ocr', 'entity-conflicts', 'review-item', 'review-batch',
    'manual-text', 'manual-image', 'restart-before-publish', 'publish', 'sign',
    'restart-after-publish', 'agent-authorize-read', 'agent-deny-read', 'controlled-restore',
    'cancel-task', 'engine-timeout', 'engine-crash-recover', 'corrupt-input-recover',
    'original-final-integrity', 'exit-cleanup'];
  assert.deepEqual(plan.steps.map(step => step.id), required);
  assert.equal(new Set(required).size, required.length);
  for (const step of plan.steps) {
    assert.equal(step.status, 'NOT_RUN', step.id);
    assert.ok(step.expected.length > 0, step.id);
    assert.equal(step.actual, null, step.id);
    assert.deepEqual(step.evidence, [], step.id);
  }
  assert.equal(plan.results.passed, 0);
  assert.equal(plan.results.failed, 0);
  assert.equal(plan.results.notRun, required.length);
  assert.equal(plan.results.functionalAcceptance, false);
  assert.equal(plan.results.wb09HandoffReady, false);
});

test('unresolved distribution license does not veto functional testing or become permission to distribute', () => {
  const plan = json('acceptance-plan.json');
  assert.equal(plan.functionalTestingAuthorized, true);
  assert.equal(plan.license.status, '分发许可未核定');
  assert.equal(plan.license.distributionAllowed, false);
  assert.equal(plan.license.blocksFunctionalTesting, false);
  assert.deepEqual(plan.blockers.map(blocker => blocker.id), ['CLEAN_ENVIRONMENT_UNAVAILABLE']);
  assert.equal(plan.formalAcceptance, false);
  assert.equal(plan.productionReady, false);
  assert.equal(plan.powerLossTested, false);
});

test('importable synthetic fixtures preserve the original bytes and semantic oracles', () => {
  const fixtures = json('fixture-manifest.json');
  assert.equal(fixtures.syntheticOnly, true);
  assert.equal(fixtures.functionalTestsRun, false);
  assert.equal(fixtures.productExecuted, false);
  assert.equal(fixtures.files.length, 12);
  const corpus = JSON.parse(read('python-core/tests/fixtures/sensitive-case-corpus-v1.json'));
  const decoys = JSON.parse(read('python-core/tests/fixtures/sensitive-corpus-v3.json'));
  for (const source of fixtures.sources) {
    const bytes = readFileSync(resolve(root, source.path));
    assert.equal(bytes.length, source.bytes);
    assert.equal(sha(bytes), source.sha256);
  }
  for (const file of fixtures.files) {
    const bytes = readFileSync(resolve(here, file.path));
    assert.equal(bytes.length, file.bytes, file.path);
    assert.equal(sha(bytes), file.sha256, file.path);
    if (file.transformation === 'byte-copy') {
      assert.deepEqual(bytes, readFileSync(resolve(root, file.source)), file.path);
    } else {
      assert.equal(file.transformation, 'utf8-exact-text');
      const source = JSON.parse(read(file.source));
      const documents = source.documents ?? source.cases.flatMap(item => item.documents);
      const document = documents.find(item => (item.documentId ?? item.id) === file.sourceId);
      assert.ok(document, file.sourceId);
      assert.deepEqual(bytes, Buffer.from(document.text, 'utf8'), file.path);
    }
  }
  for (const id of ['case-b', 'case-c']) {
    const original = corpus.cases.find(item => item.caseId === id);
    assert.deepEqual(fixtures.expectations[id].expect, original.expect);
  }
  const ambiguous = corpus.cases.find(item => item.caseId === 'case-c');
  assert.deepEqual(fixtures.expectations['case-c'].decisions, ambiguous.decisions);
  assert.deepEqual(fixtures.expectations['case-c'].expectAfterDecisions, ambiguous.expectAfterDecisions);
  const decoy = decoys.documents.find(item => item.id === 'doc-08');
  assert.deepEqual(fixtures.expectations.decoys.neverMatch, decoy.neverMatch);
  assert.deepEqual(fixtures.expectations.decoys.labels, decoy.labels);
});

test('Git snapshots retain exact fixture bytes across Windows checkouts', () => {
  const fixtures = json('fixture-manifest.json');
  for (const file of fixtures.files) {
    const path = `artifacts/WB-08/preparation-20261011/${file.path.replaceAll('\\', '/')}`;
    const attribute = execFileSync('git', ['check-attr', '--cached', 'text', '--', path], { cwd: root, encoding: 'utf8' });
    assert.ok(attribute.trim().endsWith(': text: unset'), `Git text conversion is not disabled: ${path}`);
    const blob = execFileSync('git', ['show', `:${path}`], { cwd: root });
    assert.equal(blob.length, file.bytes, path);
    assert.equal(sha(blob), file.sha256, path);
  }
});

test('new status entry points expose the environment blocker and supersede upstream requests', () => {
  const current = read('docs/verification/WB-07-验收.md').split('## 2026-10-10 及此前历史记录')[0];
  assert.match(current, /分发许可未核定/);
  assert.match(current, /停止 GitHub 请求/);
  assert.match(current, /distributionAllowed=false/);
  assert.match(current, /不阻止功能测试/);
  assert.match(read('docs/verification/WB-08-验收.md'), /干净环境缺失/);
  for (const path of ['README.md', 'docs/WorkBuddy交付收口任务书.md']) {
    assert.match(read(path), /WB-08[^\n]*干净环境/);
  }
  assert.match(read('docs/WorkBuddy交付收口任务书.md'), /2026-10-11 用户调整/);
  assert.ok(existsSync(resolve(here, 'ui-checklist.md')));
});
