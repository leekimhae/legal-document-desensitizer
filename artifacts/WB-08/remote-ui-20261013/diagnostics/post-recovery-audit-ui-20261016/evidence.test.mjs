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
const completion = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/controlled-recovery-result-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('post-recovery audit screenshot preserves independent bytes and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  assert.equal(bytes.length, 424958);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  const digest = 'dae6716d1d9541ffa3b105ac178f2a0ecc2fbc81ad10ad60371e7a3ec32b5322';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('fresh UI audit matches completion count and expected operator without promoting raw evidence', () => {
  assert.equal(receipt.observed.auditTotal, 1);
  assert.equal(receipt.observed.auditDisplayed, 1);
  assert.deepEqual(receipt.observed.entry, {
    occurredAt: '2026-10-16T06:58:19.547374Z', actor: 'WB08-reviewer',
    action: 'mapping-recovered', outcome: 'succeeded', recordCount: 1,
  });
  assert.equal(receipt.observed.entry.recordCount, completion.observed.actualRecordCountUi);
  assert.equal(receipt.context.expectedWorkspaceId, completion.observed.workspaceId);
  assert.equal(receipt.observed.workspaceIdentityVisible, false);
  assert.equal(receipt.observed.publishedReleaseIdVisible, false);
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['freshPostRecoveryAuditReadUiObserved', 'recoverySucceededAuditUiObserved',
      'actorAndCountMatchPriorInstructionAndResult'].includes(key), key);
  }
});

test('new audit checkpoint preserves prior unrefreshed state and leaves file evidence pending', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.equal(event.postRecoveryAuditFreshReadObserved, true);
  assert.equal(event.postRecoveryAuditSuccessUiObserved, true);
  const checkpoint = event.checkpoints.find(item => item.id === 'post-recovery-audit-ui');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.deepEqual(checkpoint.entry, receipt.observed.entry);
  assert.equal(checkpoint.recoveredFileIndependentlyChecked, false);
  assert.equal(completion.claims.postRecoveryAuditFreshReadObserved, false);
  assert.equal(event.checkpoints.find(item => item.id === 'controlled-recovery-result-ui')
    .checkpointAtObservation, completion.nextCheckpoint);
});

test('local file check instructions retain privacy and do not invent an absolute workspace path', () => {
  assert.equal(receipt.context.knownWorkspaceAbsolutePath, null);
  assert.match(receipt.nextStep, /Capture the address bar/);
  assert.match(receipt.nextStep, /filename and size only/);
  assert.match(receipt.nextStep, /Do not open, edit or send the recovered JSON yet/);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});
