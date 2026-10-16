import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const read = p => readFileSync(resolve(root, p), 'utf8');
const json = p => JSON.parse(read(p));
const receipt = JSON.parse(readFileSync(resolve(here, 'receipt.json'), 'utf8'));
const base = 'artifacts/WB-08/remote-ui-20261013/diagnostics/';
const run = json('artifacts/WB-08/remote-ui-20261013/observed-run.json');
const event = run.mappingBootstrapTargetRetest20261016;

test('both final readback screenshots preserve independent bytes and PNG dimensions', () => {
  const expected = [
    ['release-status.png', 400679, '3e29c397a36333151c115db12979f355b3a74cd67f8ddbbfd6bb6deea635af8d'],
    ['persisted-audit.png', 417403, 'c18a2a3857103f3d409e70590d9d7b3acb1dd91970a95a3c312771923cbd25e7'],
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

test('post-shutdown case, release and audit match their earlier target observations', () => {
  const release = json(base + 'post-mapping-release-status-ui-20261016/receipt.json');
  const audit = json(base + 'post-recovery-audit-ui-20261016/receipt.json');
  assert.equal(receipt.observed.workspaceId, release.observed.workspaceId);
  assert.equal(receipt.observed.workspaceName, release.observed.workspaceName);
  assert.equal(receipt.observed.currentReleaseId, release.observed.publishedReleaseId);
  assert.equal(receipt.observed.workspaceIdentityVisibleInReleaseScreenshot, true);
  assert.equal(receipt.observed.workspaceIdentityVisibleInAuditScreenshot, false);
  assert.deepEqual(receipt.observed.auditEntry, audit.observed.entry);
  assert.equal(receipt.observed.auditTotal, audit.observed.auditTotal);
  assert.equal(receipt.observed.auditDisplayed, audit.observed.auditDisplayed);
});

test('new-session unread mapping status is not promoted to missing mapping or a fresh integrity check', () => {
  assert.equal(receipt.observed.mappingStateLabelInNewSession, '尚未读取');
  assert.equal(receipt.observed.recoveryRunButtonAppearsDisabled, true);
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['postShutdownOriginalCaseReleaseUiReadbackObserved',
      'postShutdownOriginalSuccessAuditUiReadbackObserved'].includes(key), key);
  }
});

test('only the bounded UI and user-local round closes while prior snapshots and global gates stay intact', () => {
  assert.equal(receipt.currentRoundCompleted, true);
  assert.equal(event.currentRoundCompleted, true);
  assert.match(receipt.currentRoundScope, /Not full WB-08 or independent raw\/hash acceptance/);
  assert.equal(event.currentRoundHandoffReady, true);
  for (const id of ['mapping-prompt-processes-ui', 'mapping-prompt-cancelled-ui',
    'prompt-visibility-patch-applied-created-integrity-ui', 'post-mapping-authorized-material-ui',
    'recovery-warning-ui', 'controlled-recovery-result-ui', 'post-recovery-audit-ui',
    'recovered-file-listing-ui', 'post-shutdown-file-listing-ui', 'recovered-content-user-confirmation']) {
    assert.ok(event.checkpoints.some(item => item.id === id), id);
  }
  const previous = json(base + 'recovered-content-user-confirmation-20261016/receipt.json');
  assert.equal(previous.currentRoundCompleted, false);
  assert.equal(previous.claims.fullRecoveredFileReceived, false);
  for (const key of ['functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) {
    assert.equal(receipt[key], false, key);
    assert.equal(event[key], false, key);
  }
  for (const key of ['productCodeChangedByThisObservation', 'powerLossTested', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});

test('handoff and current tracking agree on scoped completion and keep UI work and WB-09 gates pending', () => {
  assert.equal(event.checkpoint, receipt.nextCheckpoint);
  const checkpoint = event.checkpoints.find(item => item.id === 'post-shutdown-app-readback-ui');
  assert.equal(checkpoint.currentRoundCompleted, true);
  assert.equal(checkpoint.overallWb08Acceptance, false);
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(receipt.nextCheckpoint), p);
  }
  const handoff = read('docs/verification/WB-08-本轮恢复复验交接-20261016.md');
  assert.match(handoff, /状态：本轮原案映射补丁的UI＋用户本机人工操作复验已结束/);
  assert.match(handoff, /WB-08整体验收未完成/);
  assert.match(receipt.nextStep, /UI-R07\/WB08-UI-01\/02/);
  assert.match(receipt.nextStep, /before WB-09 freeze/);
});
