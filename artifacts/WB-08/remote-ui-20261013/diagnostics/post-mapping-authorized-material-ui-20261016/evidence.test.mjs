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
const previous = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/post-mapping-release-status-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('authorized-material screenshot preserves independent byte binding and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  assert.equal(bytes.length, 416536);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  const digest = 'de0dfddc6aaad31bdfe9e881c7ceb0fed3f8bca1e75f16b0138f5aeb70ac5e09';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('one selected material grant matches prior release without claiming fresh case UUID visibility', () => {
  assert.equal(receipt.observed.authorizedReleaseId, previous.observed.publishedReleaseId);
  assert.equal(receipt.context.expectedWorkspaceId, previous.observed.workspaceId);
  assert.equal(receipt.observed.workspaceIdentityVisible, false);
  assert.equal(receipt.observed.selectedMaterial, 'synthetic-small-scan.pdf');
  assert.equal(receipt.observed.message, '已读取这一版的授权材料。');
  assert.equal(receipt.observed.redactedPartyToken, '【企业1】');
  assert.equal(receipt.observed.materialTextVisible, true);
});

test('single UI read and duplicate display are not promoted to stored-file proof or acceptance', () => {
  assert.equal(receipt.observed.repeatedTextBlocksVisible, 2);
  assert.equal(receipt.context.knownUiIssue, 'UI-R07');
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['oneAuthorizedMaterialReadAfterCreationUiObserved', 'samePublishedReleaseGrantUiObserved'].includes(key), key);
  }
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
  assert.equal(previous.claims.authorizedMaterialReadAfterCreationObserved, false);
});

test('tracking advances to audit while preserving the status-only event and its next checkpoint', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.equal(event.authorizedMaterialReadAfterCreationObserved, true);
  assert.equal(receipt.claims.postMappingAuditReadObserved, false);
  assert.equal(receipt.claims.grantRevokedAfterThisReadObserved, false);
  const checkpoint = event.checkpoints.find(item => item.id === 'post-mapping-authorized-material-ui');
  assert.equal(checkpoint.authorizedReleaseId, receipt.observed.authorizedReleaseId);
  assert.equal(checkpoint.selectedMaterial, receipt.observed.selectedMaterial);
  assert.equal(event.checkpoints.find(item => item.id === 'post-mapping-release-status-ui')
    .checkpointAtObservation, previous.nextCheckpoint);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  assert.match(receipt.nextStep, /revoke the just-used Agent read grant once/);
  assert.match(receipt.nextStep, /读取审计记录/);
});
