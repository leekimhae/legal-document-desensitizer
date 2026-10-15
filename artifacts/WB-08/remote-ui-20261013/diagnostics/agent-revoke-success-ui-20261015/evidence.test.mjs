import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');

test('received revoke-success screenshot preserves its original bytes and PNG dimensions', () => {
  const raw = read(receipt.asset.path);
  assert.deepEqual(raw, readFileSync(receipt.asset.source));
  assert.deepEqual(raw.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(raw.length, 341073);
  assert.equal(raw.length, receipt.asset.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.asset.sha256);
  assert.equal(receipt.asset.sha256, '5c098d599f2c354ee2c61843c3f658d8ddb7c67b9c32a44bf6ed83ca970c13a4');
  assert.equal(raw.readUInt32BE(16), receipt.asset.width);
  assert.equal(raw.readUInt32BE(20), receipt.asset.height);
});

test('later active revoke UI success preserves the earlier refused attempt as a separate observation', () => {
  const previous = json(receipt.previousRefusalEvidence);
  assert.equal(receipt.workspaceId, previous.workspaceId);
  assert.equal(previous.ui.errorCode, 'PATH_REVOKED');
  assert.equal(previous.ui.authorizationVersionAndControlsRetained, true);
  assert.equal(previous.ui.priorBodyRetained, true);
  assert.equal(previous.ui.successfulRevocationObserved, false);
  assert.equal(receipt.ui.message, '授权已撤销。');
  assert.equal(receipt.ui.activeRevocationSuccessObserved, true);
  assert.equal(receipt.ui.grantedVersionAndReadControlsVisible, false);
  assert.equal(receipt.ui.oldBodyVisible, false);
  assert.equal(receipt.ui.grantCurrentVersionButtonVisible, true);
  assert.equal(receipt.ui.errorVisible, false);
  const observations = json('../../observed-run.json').observations;
  assert.ok(observations.some(item => item.id === 'agent-revoke-refusal-ui-20261015'));
  assert.ok(observations.some(item => item.id === 'agent-revoke-success-ui-20261015'));
});

test('the cleared UI uses previous version context without claiming current visibility or full lifecycle proof', () => {
  const priorReads = json(receipt.contextEvidence);
  const manifest = json('../sign-report-raw-20261015/manifest.json');
  assert.equal(receipt.contextReleaseId, priorReads.releaseId);
  assert.equal(receipt.contextReleaseId, manifest.releaseId);
  assert.equal(receipt.workspaceId, manifest.workspaceId);
  assert.equal(receipt.ui.releaseIdVisibleInThisScreenshot, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
