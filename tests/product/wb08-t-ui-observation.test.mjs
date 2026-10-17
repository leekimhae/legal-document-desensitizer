import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { MEMBERSHIP } from '../../tools/regression/categories.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const evidenceRoot = resolve(root, 'artifacts/WB-08/t-ui-observation-20261016');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const receipt = json(resolve(evidenceRoot, 'receipt.json'));
const screenshots = json(resolve(evidenceRoot, receipt.evidence.screenshots));
const baseline = json(resolve(evidenceRoot, receipt.evidence.preservationBaseline));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const text = path => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');

test('T observation screenshots retain exact PNG bytes, dimensions and bounded paths', () => {
  assert.equal(screenshots.length, 42);
  assert.equal(receipt.evidence.count, screenshots.length);
  assert.equal(new Set(screenshots.map(item => item.id)).size, screenshots.length);
  assert.equal(new Set(screenshots.map(item => item.file)).size, screenshots.length);
  let total = 0;
  for (const shot of screenshots) {
    const path = resolve(evidenceRoot, shot.file);
    const local = relative(evidenceRoot, path);
    assert.ok(!isAbsolute(local) && local !== '..' && !local.startsWith('../') && !local.startsWith('..\\'));
    assert.match(shot.originalAttachment, /^codex-clipboard-[a-f0-9-]{36}\.png$/);
    const bytes = readFileSync(path);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.length, shot.bytes, shot.id);
    assert.equal(sha256(bytes), shot.sha256, shot.id);
    assert.equal(bytes.readUInt32BE(16), shot.pngWidth, shot.id);
    assert.equal(bytes.readUInt32BE(20), shot.pngHeight, shot.id);
    total += bytes.length;
  }
  assert.equal(total, receipt.evidence.totalBytes);
});

test('every direct screenshot reference resolves without promoting history-only observations', () => {
  const ids = new Set(screenshots.map(item => item.id));
  const entries = [...receipt.display.samples, ...receipt.observations, ...receipt.issues];
  for (const entry of entries) {
    for (const id of entry.proof) assert.ok(ids.has(id), `${entry.id}: missing ${id}`);
    if (entry.proof.length === 0) assert.ok(entry.basis, `${entry.id}: history provenance required`);
  }
  assert.equal(receipt.sourceBinding.tArchiveHashScreenshotInThisArchive, false);
  assert.equal(receipt.evidence.rawCaseFilesCollected, false);
  assert.equal(receipt.evidence.rawPublicationFilesCollected, false);
});

test('T partial observation is bound to the earlier candidate rather than the dirty checkout', () => {
  const identity = json(resolve(evidenceRoot, receipt.sourceBinding.packageIdentity));
  for (const key of ['sourceCommit', 'productCommit', 'archiveSha256', 'archiveBytes', 'manifestSha256']) {
    assert.equal(receipt.sourceBinding[key], identity[key], key);
  }
  assert.equal(identity.tRetest, 'NOT_RUN', 'Candidate-time snapshot must remain historical');
  assert.equal(receipt.tRetest, 'PARTIAL_UI_OBSERVATION');
  assert.equal(receipt.sourceBinding.currentDirtyCheckoutIsCandidateSource, false);
  assert.equal(receipt.sourceBinding.tRuntimeBinaryHashesCollected, false);
});

test('measured outer and CSS content sizes remain distinct from requested matrix sizes', () => {
  const samples = Object.fromEntries(receipt.display.samples.map(sample => [sample.id, sample]));
  for (const [id, outer, inner, dpr] of [
    ['max-150', null, [1280, 658], 1.5],
    ['min-150', [960, 642], [946, 604], 1.5],
    ['ordinary-125', [1153, 769], [1138, 732], 1.25],
    ['max-125', [1538, 826], [1536, 802], 1.25],
    ['max-100', [1920, 1040], [1920, 1017], 1],
  ]) {
    assert.deepEqual(samples[id].outer, outer, id);
    assert.deepEqual(samples[id].inner, inner, id);
    assert.equal(samples[id].dpr, dpr, id);
  }
  assert.equal(receipt.display.finalSystemScalePercent, receipt.display.originalSystemScalePercent);
  assert.equal(receipt.display.finalSystemScalePercent, 100);
  assert.equal(receipt.display.exactRequestedMatrixCompleted, false);
  assert.deepEqual(receipt.display.unexecutedExactContentSizes, [[960, 640], [1366, 768], [1920, 1080]]);
});

test('only the bounded UI observation round completes while all acceptance gates remain closed', () => {
  assert.equal(receipt.roundCompleted, true);
  assert.equal(receipt.status, 'T_UI_READONLY_OBSERVATION_ROUND_COMPLETED');
  for (const [gate, value] of Object.entries(receipt.gates)) assert.equal(value, false, gate);
  assert.ok(receipt.remaining.length >= 6);
  for (const flag of ['mappingRecreatedThisRound', 'mappingRestoredThisRound', 'newPublicationPerformedThisRound',
    'rollbackPerformedThisRound', 'signingPerformedThisRound', 'rawMutationAuditCompleted']) {
    assert.equal(receipt.originalCase[flag], false, flag);
  }
  assert.equal(receipt.originalCase.importedMaterialsVisibleAtEnd, 4);
  assert.equal(receipt.noGithubPush, true);
});

test('product CSP and launcher anomalies remain open independently of the attributed DevTools error', () => {
  const issues = Object.fromEntries(receipt.issues.map(issue => [issue.id, issue]));
  assert.equal(issues['T-CSP-01'].status, 'OPEN');
  assert.equal(issues['T-CMD-01'].status, 'OPEN');
  assert.equal(issues['T-DEVTOOLS-INP-01'].status, 'ATTRIBUTED_TOOL_SIDE_NOT_PRODUCT_FIX');
  assert.match(issues['T-DEVTOOLS-INP-01'].summary, /entries\[0\]\.startTime/);
  assert.ok(issues['T-DEVTOOLS-INP-01'].proof.includes('devtools-inp-source'));
});

test('pre-existing dirty files and four historical failure records retain their original bytes', () => {
  assert.equal(baseline.trackedDirtyPaths.length, 25);
  assert.equal(baseline.historicalFailures.length, 4);
  for (const entry of [...baseline.trackedDirtyPaths, ...baseline.historicalFailures]) {
    const path = resolve(root, entry.path);
    if (entry.exists === false) assert.equal(existsSync(path), false, entry.path);
    else assert.equal(sha256(readFileSync(path)), entry.sha256, entry.path);
  }
  assert.deepEqual(receipt.historicalFullSuite, { tests: 1947, pass: 1883, fail: 64, exitCode: 1, preserved: true, rerun: false });
});

test('current handoff points to partial T evidence and does not retain a current NOT_RUN claim', () => {
  const handoff = text('docs/verification/WB08-UI-统一修复与T复测-20261016.md');
  assert.match(handoff.split('\n')[2], /T.*有限.*观察.*结束/);
  assert.doesNotMatch(handoff, /T 复测尚未执行|T 尚未核验新包|复测单（待执行）/);
  assert.match(handoff, /t-ui-observation-20261016\/receipt\.json/);
  assert.match(handoff, /64.*失败|旧64项/);
  assert.match(handoff, /UI-A14\/15.*未完成/);
  const log = text('docs/操作日志.md');
  assert.match(log, /^# 2026-10-16（WB-08：T新包有限只读UI观察结束，完整复测仍待）$/m);
  const report = text('artifacts/WB-08/t-ui-observation-20261016/README.md');
  assert.match(report, /不是.*完整.*验收/);
});

test('new observation report, handoff and latest operation-log links resolve to real evidence', () => {
  const documents = [
    ['artifacts/WB-08/t-ui-observation-20261016/README.md', null],
    ['docs/verification/WB08-UI-统一修复与T复测-20261016.md', null],
    ['docs/操作日志.md', text('docs/操作日志.md').split('\n# ')[0]],
  ];
  for (const [document, excerpt] of documents) {
    const contents = excerpt ?? text(document);
    const links = [...contents.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)];
    assert.ok(links.length > 0, document);
    for (const [, href] of links) {
      if (/^https?:\/\//.test(href)) continue;
      const target = resolve(root, dirname(document), decodeURIComponent(href.split('#')[0]));
      const local = relative(root, target);
      assert.ok(!isAbsolute(local) && local !== '..' && !local.startsWith('../') && !local.startsWith('..\\'));
      assert.ok(existsSync(target), `${document}: ${href}`);
    }
  }
});

test('explicit user pause records an uncreated synthetic case without inventing shutdown completion', () => {
  const pauseRoot = resolve(root, 'artifacts/WB-08/t-ui-synthetic-pause-20261016');
  const pause = json(resolve(pauseRoot, 'checkpoint.json'));
  assert.equal(pause.status, 'PAUSED_BY_USER');
  assert.equal(pause.pauseRequestedByUser, true);
  assert.equal(pause.workspaceCreationCompleted, false);
  assert.equal(pause.newWorkspaceId, null);
  assert.equal(pause.newPublicationParent, null);
  assert.equal(pause.directorySelectionCancelled, null);
  assert.equal(pause.tShutdownConfirmed, false);
  assert.equal(pause.newCaseCodeDraft, 'WB08-UI合成复测-20261016');
  assert.equal(pause.originalWorkspaceId, receipt.originalCase.workspaceId);
  assert.equal(pause.candidateArchiveSha256, receipt.sourceBinding.archiveSha256);
  for (const flag of ['syntheticInputsPrepared', 'originalMappingRecreated', 'originalMappingRestored',
    'wb08Passed', 'wb09FreezeAllowed', 'functionalAcceptance', 'formalAcceptance', 'distributionAllowed',
    'productionReady', 'cleanEnvironmentVerified', 'powerLossTested', 'backgroundWorkContinues', 'automationCreated']) {
    assert.equal(pause[flag], false, flag);
  }
  assert.equal(pause.screenshots.length, 3);
  for (const shot of pause.screenshots) {
    const path = resolve(pauseRoot, shot.file);
    assert.ok(relative(pauseRoot, path).replaceAll('\\', '/').startsWith('screens/'));
    const bytes = readFileSync(path);
    assert.equal(bytes.length, shot.bytes);
    assert.equal(sha256(bytes), shot.sha256);
  }
  assert.match(text('docs/verification/WB08-UI-统一修复与T复测-20261016.md'), /用户暂停[\s\S]*未完成创建/);
});

test('resumed T run records a different created workspace with no material import claimed', () => {
  const runRoot = resolve(root, 'artifacts/WB-08/t-ui-synthetic-run-20261017');
  const run = json(resolve(runRoot, 'case-created.json'));
  assert.equal(run.status, 'SYNTHETIC_CASE_CREATED_UI_ONLY');
  assert.equal(run.newWorkspaceId, '9228e43e-f276-4161-aeba-64d01d699ab6');
  assert.notEqual(run.newWorkspaceId, receipt.originalCase.workspaceId);
  assert.equal(run.originalWorkspaceId, receipt.originalCase.workspaceId);
  assert.equal(run.caseCreationObserved, true);
  assert.equal(run.visibleImportedCount, 0);
  for (const flag of ['publicationParentVerified', 'inputsTransferredVerified', 'inputImportExecuted',
    'originalMappingRecreated', 'originalMappingRestored', 'wb08Passed', 'wb09FreezeAllowed',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady',
    'cleanEnvironmentVerified', 'powerLossTested']) assert.equal(run[flag], false, flag);
  const bytes = readFileSync(resolve(runRoot, run.screenshot.file));
  assert.equal(bytes.length, run.screenshot.bytes);
  assert.equal(sha256(bytes), run.screenshot.sha256);
});

test('T evidence and synthetic-input suites are each registered once as contracts', () => {
  for (const suite of ['wb08-t-ui-observation', 'wb08-t-ui-synthetic-inputs']) {
    const file = `tests/product/${suite}.test.mjs`;
    const claims = Object.entries(MEMBERSHIP).flatMap(([category, members]) =>
      members.filter(member => member === file).map(() => category));
    assert.deepEqual(claims, ['契约'], file);
  }
});
