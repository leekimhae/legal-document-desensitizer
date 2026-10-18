import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const base = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(base, '../../../..');
const read = file => readFileSync(resolve(root, file), 'utf8').replaceAll('\r\n', '\n');
const observations = JSON.parse(readFileSync(resolve(base, 'observations.json'), 'utf8'));
const expectedScreenshots = [
  {
    "file": "t-repair-applied.png",
    "bytes": 59858,
    "sha256": "e7e710074da048009f01d542d6c612c230fa3943ab0c278b761e7b66a1469a35",
    "width": 1177,
    "height": 619
  },
  {
    "file": "t-batch-pdf-details.png",
    "bytes": 378752,
    "sha256": "4bfd9ebe16e7a6b0d2b582fe932bc24e097b7f0e6a7fb9abef8c35bb668130ff",
    "width": 1365,
    "height": 901
  }
];
const prefix = 'artifacts/WB-08/ocr-integrity-source-fix-20261018/t-performance-20261018/';

test('both supplied PNG files retain their original bytes, SHA and dimensions', () => {
  assert.equal(observations.screenshots.length, 2);
  for (const expected of expectedScreenshots) {
    const recorded = observations.screenshots.find(item => item.file === expected.file);
    const raw = readFileSync(resolve(base, expected.file));
    for (const key of ['file', 'bytes', 'sha256', 'width', 'height']) assert.equal(recorded[key], expected[key]);
    assert.equal(raw.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(raw.length, expected.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), expected.sha256);
    assert.equal(raw.readUInt32BE(16), expected.width);
    assert.equal(raw.readUInt32BE(20), expected.height);
    assert.equal(recorded.originalBytesPreserved, true);
    if (existsSync(recorded.source)) assert.deepEqual(raw, readFileSync(recorded.source));
  }
});

test('Git preserves PNG, JSON and log bytes using local and inherited attributes', () => {
  const paths = [prefix + 't-batch-pdf-details.png', prefix + 'observations.json', prefix + 'evidence-validation.log'];
  const result = spawnSync('git', ['check-attr', 'text', '--', ...paths], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const file of paths) assert.ok(result.stdout.includes(file + ': text: unset'));
});

test('installation success stays a screenshot observation, with no raw report substituted', () => {
  assert.equal(observations.installation.displayedResult, 'APPLIED');
  assert.equal(observations.installation.displayedExitCode, 0);
  assert.equal(observations.installation.evidenceType, 'UI_USER_SCREENSHOT');
  assert.equal(observations.installation.rawReportCollected, false);
});

test('four successful items and about ten minutes remain bounded user report evidence', () => {
  assert.equal(observations.batch.userReportedSucceeded, 4);
  assert.equal(observations.batch.userReportedApproxElapsedMinutes, 10);
  assert.equal(observations.batch.screenshotProcessed, 4);
  assert.equal(observations.batch.screenshotTotal, 4);
  assert.deepEqual(observations.batch.screenshotVisibleResultNames, ['synthetic-small-scan.pdf']);
  assert.equal(observations.batch.remainingThreeResultsIndividuallyVisible, false);
  assert.equal(observations.batch.rawBatchReceiptCollected, false);
});

test('PDF timing, one visible attempt and auto mode do not invent retry or stage timings', () => {
  const pdf = observations.pdf;
  assert.equal(pdf.completedAt, '2026-10-18T09:50:50.974Z');
  assert.equal(pdf.totalElapsedMs, 455983);
  assert.deepEqual(pdf.visibleAttempts, [{ engine: 'MinerU', version: '3.4.5', elapsedMs: 400218, state: 'succeeded' }]);
  assert.equal(pdf.routeMode, 'auto');
  assert.equal(pdf.routeModeLabelProvesActualRetry, false);
  assert.deepEqual(pdf.sampledPages, [1, 2]);
  assert.deepEqual(pdf.routeReasons, ['IMAGE_DOMINANT', 'NO_TEXT_LAYER']);
  assert.equal(pdf.timing.totalMinusMineruMs, pdf.totalElapsedMs - pdf.visibleAttempts[0].elapsedMs);
  assert.equal(pdf.timing.totalMinusMineruMs, 55765);
  assert.equal(pdf.timing.mineruSharePercent, 400218 / 455983 * 100);
  assert.equal(pdf.timing.mineruSharePercentRounded, 87.77);
  assert.equal(pdf.timing.residualSharePercentRounded, 12.23);
  assert.match(pdf.timing.residualAttribution, /UNRESOLVED/);
});

test('quality metrics remain confidence observations, without claiming OCR accuracy', () => {
  const quality = observations.pdf.quality;
  assert.equal(quality.blankPageRatePercent, 0);
  assert.equal(quality.garbledRatePercent, 0);
  assert.equal(quality.characters, 94);
  assert.equal(quality.abnormalCharacters, 0);
  assert.equal(quality.scoredBlocks, 12);
  assert.equal(quality.totalBlocks, 12);
  assert.equal(quality.averageTokenProbabilityPercent, 99.8);
  assert.equal(quality.leastCertainTokenProbabilityPercent, 91.4);
  assert.equal(quality.perplexity, 1);
  assert.deepEqual(quality.lowConfidencePages, []);
  assert.deepEqual(quality.pages.map(page => page.ocrCharacters), [49, 45]);
  assert.equal(quality.pages.reduce((sum, page) => sum + page.ocrCharacters, 0), quality.characters);
  assert.equal(quality.ocrAccuracyMeasured, false);
});

test('T raw stages, cleanup and all overall acceptance gates remain unverified', () => {
  for (const key of ['rawTProcessReceipt', 'tModelStageTimings', 'tRuntimeAclProfileAndProcessCleanup', 'tBinaryAndSourceHashes']) assert.equal(observations.remainingEvidence[key], 'NOT_COLLECTED');
  assert.equal(observations.hardwareObservation.cpu, 'Intel Core i5-10400 CPU @ 2.90GHz');
  assert.equal(observations.hardwareObservation.installedRamDisplayGB, 8);
  assert.equal(observations.hardwareObservation.usableRamDisplayGB, 7.84);
  assert.equal(observations.hardwareObservation.systemArchitecture, '64-bit OS, x64-based processor');
  assert.match(observations.hardwareObservation.scope, /not performance monitoring or evidence of paging/);
  for (const flag of Object.values(observations.acceptance)) assert.equal(flag, false);
  assert.equal(observations.history.nativeOrModelOrFullSuiteRunInThisRecordTask, false);
  assert.equal(observations.history.previousFailureEvidencePreserved, true);
  assert.equal(observations.history.priorTRetestPendingSnapshotsPreserved, true);
});

test('current documents continue the T observation while retaining the prior history', () => {
  assert.equal(observations.status, 'T_INSTALL_AND_BATCH_UI_OBSERVED_PERFORMANCE_PENDING');
  for (const file of ['docs/verification/WB08-OCR完整性误报修复-20261018.md', 'docs/verification/WB08-批量解析与整案容量-20261018.md', 'docs/产品设计与分阶段任务书.md', 'docs/操作日志.md']) {
    const document = read(file);
    assert.ok(document.includes('T_INSTALL_AND_BATCH_UI_OBSERVED_PERFORMANCE_PENDING'), file);
    assert.ok(document.includes('455,983 ms'), file);
    assert.ok(document.includes('400,218 ms'), file);
    assert.ok(document.includes('T_RETEST_PENDING'), file + ': prior snapshot lost');
    assert.ok(document.includes('functionalAcceptance=false') || document.includes('功能/正式/分发/生产/断电/干净环境门禁仍 false'), file);
  }
});
