import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const read = p => readFileSync(resolve(root, p), 'utf8');
const receipt = JSON.parse(readFileSync(resolve(here, 'receipt.json'), 'utf8'));
const prior = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/recovered-file-listing-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('continuation screenshot preserves independent bytes and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  assert.equal(bytes.length, 205431);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  const digest = '01a8a363f5e36d40aa76b9b5e8505597c955790f73218bbd377217e4e037aab2';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('reported shutdown remains unclassified and last content check is still pending', () => {
  assert.equal(receipt.userReport.text, '我还没操作，但是刚刚电脑不小心关机了，现在应该怎么办');
  assert.equal(receipt.userReport.shutdownReported, true);
  assert.equal(receipt.userReport.shutdownType, 'unknown');
  assert.equal(receipt.userReport.lastNotepadContentCheckNotPerformed, true);
  assert.equal(receipt.userReport.physicalPowerLossProven, false);
  assert.equal(receipt.powerLossTested, false);
  assert.equal(prior.claims.recoveredFileContentLocallyChecked, false);
});

test('same visible file metadata does not imply byte identity or verified content', () => {
  assert.deepEqual(receipt.observed, prior.observed);
  assert.equal(receipt.comparison.sameCaseDirectoryAndFilenames, true);
  assert.equal(receipt.comparison.sameRoundedSizesAndModifiedDisplay, true);
  assert.equal(receipt.comparison.exactFileBytesUnchangedProven, false);
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['continuationScreenshotAfterShutdownReportReceived',
      'bothFilesStillListedInOriginalCaseUi'].includes(key), key);
  }
});

test('current checkpoint resumes local inspection without repeating recovery or promoting gates', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  const checkpoint = event.checkpoints.find(item => item.id === 'post-shutdown-file-listing-ui');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.equal(checkpoint.shutdownType, 'unknown');
  assert.equal(checkpoint.powerLossTested, false);
  assert.equal(event.checkpoints.find(item => item.id === 'recovered-file-listing-ui')
    .checkpointAtObservation, prior.nextCheckpoint);
  assert.match(receipt.nextStep, /Close without saving/);
  assert.match(receipt.nextStep, /do not repeat recovery/);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});
