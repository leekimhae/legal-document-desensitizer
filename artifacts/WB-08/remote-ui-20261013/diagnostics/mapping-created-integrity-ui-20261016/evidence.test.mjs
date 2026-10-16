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
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('all three original screenshots retain independent byte and PNG dimension bindings', () => {
  const expected = [
    ['patch-applied.png', 591468, '8c215443df8c96175a9c313433fa6a7a2c0d6e6756e73eeeb5faf72236f414c1'],
    ['mapping-created.png', 415600, '86cfe84c4e94b133a2aa5eef32195bdb84f94a6bdede97d1430f16929084fd1a'],
    ['integrity-passed.png', 398611, '85fb5c969b8ca030e0a343c2162e01fa78ef7e8a7f72da94771ffd136a66de9b'],
  ];
  assert.equal(receipt.screenshots.length, expected.length);
  for (const [file, bytes, digest] of expected) {
    const shot = receipt.screenshots.find(item => item.file === file);
    const saved = readFileSync(resolve(here, file));
    assert.equal(saved.length, bytes);
    assert.equal(shot.bytes, bytes);
    assert.equal(createHash('sha256').update(saved).digest('hex'), digest);
    assert.equal(shot.sha256, digest);
    assert.equal(saved.readUInt32BE(16), shot.width);
    assert.equal(saved.readUInt32BE(20), shot.height);
    assert.equal(shot.width, 1920);
    assert.equal(shot.height, 1080);
  }
});

test('creation and all three integrity claims are UI evidence with unobserved raw checks separated', () => {
  assert.equal(receipt.observed.installerResult, 'APPLIED');
  assert.equal(receipt.observed.installerExitCode, 0);
  assert.equal(receipt.observed.mappingStateLabel, '已创建');
  assert.deepEqual(receipt.observed.integrityClaims, { tokens: '通过', envelope: '通过', binding: '通过' });
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['patchAppliedUiObserved', 'mappingCreatedUiObserved',
      'integrityAllThreePassedUiObserved'].includes(key), key);
  }
  assert.equal(receipt.observed.workspaceIdentityVisibleInScreenshots, false);
  assert.equal(receipt.observed.publishedReleaseIdVisibleInScreenshots, false);
});

test('context identity is consistent with the earlier case without being promoted to this screenshot', () => {
  const prior = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-missing-ready-ui-20261016/receipt.json'));
  assert.equal(receipt.context.expectedWorkspaceId, prior.observed.workspaceId);
  assert.equal(receipt.context.expectedWorkspaceName, prior.observed.workspaceName);
  assert.equal(receipt.context.expectedPublishedReleaseId, '17bfe905-f281-42bd-8c3a-c7badd2115ec');
  assert.match(receipt.context.identitySource, /not visible/);
  assert.equal(receipt.observed.releaseStatusLabel, '尚未读取发布状态');
});

test('current checkpoint advances while package-ready and old refusal history stay at their observation', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  assert.equal(event.mappingCreatedObserved, true);
  assert.equal(event.mappingIntegrityAllThreePassedUiObserved, true);
  const newest = event.checkpoints.find(item => item.id === 'prompt-visibility-patch-applied-created-integrity-ui');
  assert.equal(newest.checkpointAtObservation, receipt.nextCheckpoint);
  assert.ok(newest.evidence.endsWith('/mapping-created-integrity-ui-20261016/receipt.json'));
  const ready = event.checkpoints.find(item => item.id === 'prompt-visibility-patch-ready-local');
  assert.equal(ready.targetInstalledAtObservation, false);
  const cancelled = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-prompt-cancelled-ui-20261016/receipt.json'));
  assert.equal(cancelled.claims.mappingCreatedObserved, false);
  assert.equal(cancelled.claims.targetPromptVisibilityPatchInstalled, false);
});

test('current entry points agree on release readback and retain incomplete recovery and acceptance', () => {
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  assert.match(read('README.md'), /WB-08：\[复验中\][^\n]+UI[^\n]+distributionAllowed=false/);
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
  assert.match(receipt.nextStep, /读取发布状态/);
  assert.match(receipt.nextStep, /Do not republish/);
});
