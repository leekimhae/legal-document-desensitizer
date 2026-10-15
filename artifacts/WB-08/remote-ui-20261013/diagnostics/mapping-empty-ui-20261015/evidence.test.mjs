import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { actionResource } from '../../../../../desktop/shared/activation-contract.ts';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');

test('received empty-directory screenshot retains its original bytes and PNG dimensions', () => {
  const raw = read(receipt.asset.path);
  assert.deepEqual(raw, readFileSync(receipt.asset.source));
  assert.deepEqual(raw.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(raw.length, 110449);
  assert.equal(raw.length, receipt.asset.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.asset.sha256);
  assert.equal(receipt.asset.sha256, 'f050ef7a95c7b2fa1b4ae807fd8e5db6ef42cab364b69a99a0c7a73fdcfcb915');
  assert.equal(raw.readUInt32BE(16), receipt.asset.width);
  assert.equal(raw.readUInt32BE(20), receipt.asset.height);
});

test('same-case empty mapping successor UI is linked to the existing pre-prompt refusal', () => {
  const previous = json('../audit-integrity-refusal-ui-20261015/receipt.json');
  assert.equal(receipt.workspaceId, previous.workspaceIdContext);
  assert.equal(receipt.releaseIdContext, previous.releaseId);
  assert.equal(receipt.ui.directoryRelative,
    `04_审计与恢复/state-v2/${actionResource('vault.seal')}/successors`);
  assert.equal(receipt.ui.directoryExists, true);
  assert.equal(receipt.ui.emptyMessage, '此文件夹为空。');
  assert.equal(receipt.ui.displayedItemCount, 0);
  assert.equal(receipt.ui.workspaceUuidInBreadcrumbMatches, true);
  assert.equal(previous.ui.integrityErrorCode, 'SENSITIVE_INTEGRITY_INPUT_INVALID');
  assert.equal(previous.userConfirmation.noSecretPromptConfirmed, true);
  assert.equal(receipt.sourceDiagnosis.emptyDirectoryUiConsistentWithNoActivatedMapping, true);
});

test('directory UI and a bounded repair proposal do not become raw state, corruption or implemented-fix proof', () => {
  assert.equal(receipt.sourceDiagnosis.ordinaryUiVaultSealEntryMissing, true);
  assert.equal(receipt.sourceDiagnosis.targetMappingLossOrCorruptionClaimed, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
