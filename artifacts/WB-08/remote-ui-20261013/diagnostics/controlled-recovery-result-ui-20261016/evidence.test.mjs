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
const warning = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/recovery-warning-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('both partial and completion screenshots retain independent byte bindings', () => {
  const expected = [
    ['result-outside-frame.png', 380966, 'f3e86d9b9d70a102f6aa14d77307cba9e059a4808bb86d2846a941f9989541dd'],
    ['recovery-complete.png', 440377, '7c86fbf976675076c6b33261f8c488ea630661b209a3bf9c84f9d4e592614d8c'],
  ];
  assert.equal(receipt.screenshots.length, expected.length);
  for (const [file, size, digest] of expected) {
    const shot = receipt.screenshots.find(item => item.file === file);
    const bytes = readFileSync(resolve(here, file));
    assert.equal(bytes.length, size);
    assert.equal(shot.bytes, size);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
    assert.equal(shot.sha256, digest);
    assert.equal(bytes.readUInt32BE(16), 1920);
    assert.equal(bytes.readUInt32BE(20), 1080);
  }
});

test('actual completion counts match the warning while staying UI-only and case-bound', () => {
  assert.equal(receipt.observed.actualRecordCountUi, warning.observed.expectedRecordCount);
  assert.equal(receipt.observed.actualValueCountUi, warning.observed.expectedValueCount);
  assert.equal(receipt.observed.workspaceId, warning.context.expectedWorkspaceId);
  assert.equal(receipt.observed.currentReleaseIdInPriorPartialScreenshot,
    warning.observed.currentPublishedReleaseId);
  assert.equal(receipt.observed.workspaceIdentityVisibleInCompletionScreenshot, true);
  assert.equal(receipt.observed.currentReleaseIdVisibleInCompletionScreenshot, false);
  assert.equal(receipt.observed.targetUi, '04_审计与恢复/recovered-mapping.json');
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['controlledRecoveryCompletionUiObserved', 'actualCountsAndPathUiObserved',
      'completionCaseUuidDirectlyVisible'].includes(key), key);
  }
});

test('old zero audit and retry label are not converted into a failed or fully verified recovery', () => {
  assert.equal(receipt.observed.retryButtonVisibleInPriorPartialScreenshot, true);
  assert.equal(receipt.observed.auditTotalStillDisplayed, 0);
  assert.equal(receipt.claims.postRecoveryAuditFreshReadObserved, false);
  assert.match(receipt.context.retryButtonInterpretation, /after success as well as failure/);
  assert.equal(warning.claims.controlledRecoveryObserved, false);
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});

test('current tracking advances to refreshed audit while retaining pre-run warning history', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.equal(event.controlledRecoveryObserved, true);
  const checkpoint = event.checkpoints.find(item => item.id === 'controlled-recovery-result-ui');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.equal(checkpoint.rawRecoveredFileReceived, false);
  assert.equal(checkpoint.freshPostRecoveryAuditObserved, false);
  assert.equal(event.checkpoints.find(item => item.id === 'recovery-warning-ui')
    .checkpointAtObservation, warning.nextCheckpoint);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  assert.match(read('README.md'), /WB-08：\[复验中\][^\n]+UI[^\n]+distributionAllowed=false/);
  assert.match(receipt.nextStep, /读取审计记录 once/);
});
