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
const prior = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/post-recovery-audit-ui-20261016/receipt.json'));
const event = JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json'))
  .mappingBootstrapTargetRetest20261016;

test('Explorer listing screenshot preserves independent bytes and PNG dimensions', () => {
  const bytes = readFileSync(resolve(here, receipt.screenshot.file));
  assert.equal(bytes.length, 206682);
  assert.equal(receipt.screenshot.bytes, bytes.length);
  const digest = '6fc9680a4ea23e2dd15b3afde1c0994bb5034a453dfae35ed29f76ef7c57c8c2';
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(receipt.screenshot.sha256, digest);
  assert.equal(bytes.readUInt32BE(16), 1920);
  assert.equal(bytes.readUInt32BE(20), 1080);
});

test('new workspace path is a case-bound Explorer observation without rewriting prior unknown path', () => {
  const id = prior.context.expectedWorkspaceId;
  assert.equal(receipt.observed.workspaceId, id);
  assert.equal(receipt.observed.workspaceAbsolutePath,
    `C:\\Users\\T\\AppData\\Local\\CaseRedactor\\workspaces\\${id}`);
  assert.equal(receipt.observed.directoryAbsolutePath,
    receipt.observed.workspaceAbsolutePath + '\\04_审计与恢复');
  assert.equal(prior.context.knownWorkspaceAbsolutePath, null);
  assert.equal(receipt.observed.recoveredFile.name, 'recovered-mapping.json');
  assert.equal(receipt.observed.auditFile.name, 'audit-log.jsonl');
  assert.equal(receipt.observed.recoveredFile.sizeDisplay, '1 KB');
  assert.equal(receipt.observed.auditFile.sizeDisplay, '1 KB');
});

test('rounded size and empty preview do not become exact file bytes or local content confirmation', () => {
  assert.equal(receipt.observed.previewPaneEnabledButEmpty, true);
  assert.equal(receipt.observed.fileContentsVisible, false);
  for (const [key, value] of Object.entries(receipt.claims)) {
    assert.equal(value, ['workspacePathDirectlyObserved', 'recoveredFileListingUiObserved',
      'auditFileListingUiObserved'].includes(key), key);
  }
  const checkpoint = event.checkpoints.find(item => item.id === 'recovered-file-listing-ui');
  assert.equal(checkpoint.checkpointAtObservation, receipt.nextCheckpoint);
  assert.equal(checkpoint.fileContentLocallyChecked, false);
  assert.equal(checkpoint.exactBytesKnown, false);
  assert.equal(event.recoveredFileExistsIndependentlyVerified, true);
});

test('local-only consistency review leaves this round and acceptance pending', () => {
  assert.ok(event.checkpoints.some(item => item.checkpointAtObservation === event.checkpoint));
  for (const p of ['docs/产品设计与分阶段任务书.md', 'docs/WorkBuddy交付收口任务书.md',
    'docs/verification/WB-08-验收.md', 'docs/verification/WB-08-本轮恢复复验交接-20261016.md', 'docs/操作日志.md']) {
    assert.ok(read(p).includes(event.checkpoint), p);
  }
  assert.match(receipt.nextStep, /Close without saving/);
  assert.match(receipt.nextStep, /do not send the original value, JSON, screenshot of content or passphrase/);
  for (const key of ['currentRoundCompleted', 'productCodeChangedByThisObservation',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(receipt[key], false, key);
  }
});
