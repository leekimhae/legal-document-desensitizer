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
const prior = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/post-mapping-audit-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('warning screenshot preserves independent byte binding and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  assert.equal(bytes.length, 348299);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  const digest = 'd6661ec612e9489bfe1e0114c6766f2741d89e79d2c1aebef03e671509182b18';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('all five facts and expected counts remain distinct from acknowledgement and actual recovery', () => {
  assert.equal(receipt.observed.warningFacts.length, 5);
  assert.equal(receipt.observed.expectedRecordCount, 1);
  assert.equal(receipt.observed.expectedValueCount, 1);
  assert.deepEqual(receipt.observed.warningCheckboxesChecked, [false, false, false, false, false]);
  assert.equal(receipt.observed.operatorValue, '');
  assert.equal(receipt.observed.confirmWarningButtonAppearsDisabled, true);
  assert.equal(receipt.observed.runRecoveryButtonAppearsDisabled, true);
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['allFiveWarningFactsUiObserved', 'expectedCountsUiObserved'].includes(key), key);
  }
  assert.match(receipt.observed.warningFacts[2], /04_审计与恢复/);
  assert.match(receipt.observed.warningFacts[3], /记入审计/);
});

test('visible release matches context and new warning event preserves earlier audit-only snapshot', () => {
  assert.equal(receipt.observed.currentPublishedReleaseId, prior.context.expectedPublishedReleaseId);
  assert.equal(receipt.observed.workspaceIdentityVisible, false);
  assert.equal(receipt.observed.unclaimedCandidates, 0);
  assert.equal(event.recoveryWarningsReadObserved, true);
  assert.equal(prior.claims.recoveryWarningsReadObserved, false);
  const checkpoint = event.checkpoints.find(item => item.id === 'recovery-warning-ui');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.equal(checkpoint.warningAcknowledgedAtObservation, false);
  assert.equal(checkpoint.recoveryRunObserved, false);
  assert.equal(event.checkpoints.find(item => item.id === 'post-mapping-audit-ui')
    .checkpointAtObservation, prior.nextCheckpoint);
});

test('current instructions progress through UI acknowledgement without claiming recovery or acceptance', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  assert.match(receipt.nextStep, /WB08-reviewer/);
  assert.match(receipt.nextStep, /after the confirmation message click 输入口令并恢复映射 once/);
  assert.match(receipt.nextStep, /never send it to chat/);
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});
