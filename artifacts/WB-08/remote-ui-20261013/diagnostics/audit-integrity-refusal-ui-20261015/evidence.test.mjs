import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { actionResource } from '../../../../../desktop/shared/activation-contract.ts';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');

test('received integrity-refusal screenshot retains its source bytes and full PNG dimensions', () => {
  const raw = read(receipt.asset.path);
  assert.deepEqual(raw, readFileSync(receipt.asset.source));
  assert.equal(raw.length, 465558);
  assert.equal(raw.length, receipt.asset.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.asset.sha256);
  assert.equal(receipt.asset.sha256, '42e1e37b8e44a270e373b44ee9de44662e391ced6f6d9307b5f7d7056df4d77c');
  assert.deepEqual(raw.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(raw.readUInt32BE(16), receipt.asset.width);
  assert.equal(raw.readUInt32BE(20), receipt.asset.height);
});

test('zero audit and pre-prompt refusal remain separate from completed integrity claims', () => {
  const manifest = json('../sign-report-raw-20261015/manifest.json');
  assert.equal(receipt.releaseId, manifest.releaseId);
  assert.equal(receipt.workspaceIdContext, manifest.workspaceId);
  assert.equal(receipt.ui.auditTotal, 0);
  assert.equal(receipt.ui.auditDisplayed, 0);
  assert.equal(receipt.ui.integrityErrorCode, 'SENSITIVE_INTEGRITY_INPUT_INVALID');
  assert.equal(receipt.ui.integrityClaimsVisible, false);
  assert.equal(receipt.userConfirmation.noSecretPromptConfirmed, true);
  assert.equal(receipt.userConfirmation.answer, '没有弹出口令窗口，直接报错');
});

test('metadata locator uses the actual mapping resource and a literal Windows path without control characters', () => {
  const guide = read('./next-step.md').toString('utf8');
  const locator = guide.match(/```text\r?\n([^\r\n]+)\r?\n```/)[1];
  assert.equal(actionResource('vault.seal'), 'mapping');
  assert.equal(receipt.sourceFindings.mappingSuccessorDirectory,
    `04_审计与恢复/state-v2/${actionResource('vault.seal')}/successors`);
  assert.equal(locator, String.raw`%LOCALAPPDATA%\CaseRedactor\workspaces\6c0b6283-3d31-4ec1-addc-cdc81b1176fc\04_审计与恢复\state-v2\mapping\successors`);
  assert.doesNotMatch(guide, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u);
});

test('candidate missing mapping and zero privacy audit do not become target corruption or loss claims', () => {
  assert.equal(receipt.sourceFindings.firstMappingSnapshotPrecedesSecretPrompt, true);
  assert.equal(receipt.sourceFindings.v2MappingReadAlreadySupported, true);
  assert.equal(receipt.sourceFindings.ordinaryRendererVaultSealEntryFound, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
