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
const previous = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/post-mapping-authorized-material-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('audit screenshot preserves independent byte binding and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  assert.equal(bytes.length, 424809);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  const digest = '63a8b4fd395fe90dc1fe78601e5c382d31332ad17bf06eb1af87198b30189656';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('zero audit rows and retained integrity labels do not imply a fresh check or grant revocation', () => {
  assert.equal(receipt.observed.auditTotal, 0);
  assert.equal(receipt.observed.auditDisplayed, 0);
  assert.deepEqual(receipt.observed.integrityClaimsStillDisplayed,
    { tokens: '通过', envelope: '通过', binding: '通过' });
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['auditReadUiObserved', 'priorIntegrityPassLabelsStillVisible'].includes(key), key);
  }
  assert.equal(receipt.observed.workspaceIdentityVisible, false);
  assert.equal(receipt.observed.publishedReleaseIdVisible, false);
  assert.equal(receipt.observed.revokeSuccessMessageVisible, false);
});

test('audit observation advances immutable history while retaining previous read-only scope', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.equal(event.postMappingAuditReadObserved, true);
  const checkpoint = event.checkpoints.find(item => item.id === 'post-mapping-audit-ui');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.equal(checkpoint.auditTotalAtObservation, 0);
  assert.equal(checkpoint.auditDisplayedAtObservation, 0);
  assert.equal(checkpoint.grantRevocationObserved, false);
  assert.equal(event.checkpoints.find(item => item.id === 'post-mapping-authorized-material-ui')
    .checkpointAtObservation, previous.nextCheckpoint);
  assert.equal(previous.claims.postMappingAuditReadObserved, false);
  assert.equal(receipt.context.expectedPublishedReleaseId, previous.observed.authorizedReleaseId);
});

test('current instructions read warnings only and keep recovery and overall acceptance pending', () => {
  assert.equal(receipt.observed.recoveryWarningFactsVisible, false);
  assert.match(receipt.nextStep, /click 读取恢复警示 once/);
  assert.match(receipt.nextStep, /do not confirm warnings or enter a passphrase/);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});
