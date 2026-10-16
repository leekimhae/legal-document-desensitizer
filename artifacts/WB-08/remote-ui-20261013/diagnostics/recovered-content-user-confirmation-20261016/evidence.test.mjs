import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const read = p => readFileSync(resolve(root, p), 'utf8');
const rawReceipt = readFileSync(resolve(here, 'receipt.json'), 'utf8');
const receipt = JSON.parse(rawReceipt);
const run = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'));
const event = run.mappingBootstrapTargetRetest20261016;
const prior = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/post-shutdown-file-listing-ui-20261016/receipt.json'));

test('user search result advances from missing terms to a one-record local fragment', () => {
  assert.deepEqual(receipt.userReports.initialSearch.missingFieldNames,
    ['records', 'token', 'categoryId', 'values']);
  assert.equal(receipt.userReports.initialSearch.otherRequestedFieldsReportedNormal, true);
  const found = receipt.userReports.afterSearchingFromFileStart;
  assert.equal(found.fieldsFound, true);
  assert.equal(found.suppliedRecordFragment, true);
  assert.equal(found.recordCountInFragment, 1);
  assert.equal(found.valueCountInFragment, 1);
  assert.equal(found.categoryId, 'organization');
  assert.equal(found.token, '【企业1】');
});

test('comparison scope is earlier observed UI and the new receipt does not repeat original values', () => {
  const found = receipt.userReports.afterSearchingFromFileStart;
  const row = run.positiveScanUiObservation.rows.find(item =>
    item.categoryId === found.categoryId && item.suggestedToken === found.token);
  assert.ok(row);
  assert.equal(found.originalValueMatchesPriorObservedText, true);
  assert.equal(found.originalValueStoredInThisReceipt, false);
  assert.ok(!rawReceipt.includes(row.text), 'Do not repeat the original value in the new receipt');
  assert.match(receipt.context.comparisonSource, /not independent raw original material/);
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['localContentCheckUserReported', 'recordFragmentShapeMatchesExpected',
      'originalValueMatchesPriorUiObservation'].includes(key), key);
  }
});

test('historical unperformed content check remains at its shutdown checkpoint', () => {
  assert.equal(prior.userReport.lastNotepadContentCheckNotPerformed, true);
  assert.equal(prior.claims.fileContentsLocallyChecked, false);
  assert.equal(event.recoveredFileContentLocallyChecked, true);
  const checkpoint = event.checkpoints.find(item => item.id === 'recovered-content-user-confirmation');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.equal(checkpoint.fullRawFileReceived, false);
  assert.equal(event.checkpoints.find(item => item.id === 'post-shutdown-file-listing-ui')
    .checkpointAtObservation, prior.nextCheckpoint);
});

test('current instructions request only app readback and retain all overall gates', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.match(receipt.nextStep, /neither a new grant nor a passphrase/);
  assert.match(receipt.nextStep, /Do not create, recover, publish or clean anything/);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady',
    'powerLossTested', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});
