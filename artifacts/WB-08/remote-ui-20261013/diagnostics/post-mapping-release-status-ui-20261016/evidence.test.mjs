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
const prior = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-created-integrity-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('original published-status screenshot retains its independent hash and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  const digest = 'e7a9ba06bfc96c6a7d56e4289e5a70eabc78617df56f77768da298122e3a3894';
  assert.equal(bytes.length, 397407);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('new visible case and version match earlier context without changing earlier visibility claims', () => {
  assert.equal(receipt.observed.workspaceName, prior.context.expectedWorkspaceName);
  assert.equal(receipt.observed.workspaceId, prior.context.expectedWorkspaceId);
  assert.equal(receipt.observed.publishedReleaseId, prior.context.expectedPublishedReleaseId);
  assert.equal(receipt.comparison.identityNowDirectlyVisible, true);
  assert.equal(prior.observed.workspaceIdentityVisibleInScreenshots, false);
  assert.equal(prior.observed.publishedReleaseIdVisibleInScreenshots, false);
  assert.equal(receipt.observed.statusMessage, '已读取当前发布状态。');
  assert.equal(receipt.observed.safetyPlanLabel, '尚未运行');
});

test('status readback is separate from authorized material reads, raw evidence and recovery', () => {
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['publishedStatusReadbackUiObserved', 'sameCaseAndCurrentReleaseUiObserved'].includes(key), key);
  }
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
  assert.match(receipt.nextStep, /select one material filename rather than the default Agent 使用说明/);
  assert.match(receipt.nextStep, /No passphrase is required/);
});

test('current tracking advances to material read while keeping prior UI checkpoint evidence intact', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.equal(event.publishedReleaseStatusReadbackAfterCreationObserved, true);
  assert.equal(receipt.claims.authorizedMaterialReadAfterCreationObserved, false);
  const current = event.checkpoints.find(item => item.id === 'post-mapping-release-status-ui');
  assert.equal(current.workspaceId, receipt.observed.workspaceId);
  assert.equal(current.publishedReleaseId, receipt.observed.publishedReleaseId);
  const previous = event.checkpoints.find(item => item.id === 'prompt-visibility-patch-applied-created-integrity-ui');
  assert.equal(previous.checkpointAtObservation, prior.nextCheckpoint);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
});
