import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');

test('received reopened-status screenshot retains its original bytes and full PNG dimensions', () => {
  const raw = read(receipt.asset.path);
  assert.deepEqual(raw, readFileSync(receipt.asset.source));
  assert.deepEqual(raw.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(raw.length, 460741);
  assert.equal(raw.length, receipt.asset.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.asset.sha256);
  assert.equal(receipt.asset.sha256, '73a673d176065aad2c9fd8db56cf7f9b81caf4261dd20c3109e0d99793174ae5');
  assert.equal(raw.readUInt32BE(16), receipt.asset.width);
  assert.equal(raw.readUInt32BE(20), receipt.asset.height);
});

test('direct restart confirmation and status UI name the original workspace and publication version', () => {
  const manifest = json('../sign-report-raw-20261015/manifest.json');
  const before = json('../agent-body-read-ui-20261015/receipt.json');
  assert.equal(receipt.userConfirmation.normalCloseAndRestartConfirmed, true);
  assert.equal(receipt.userConfirmation.answer, '是，已经关闭并重新启动');
  assert.equal(receipt.workspaceId, manifest.workspaceId);
  assert.equal(receipt.releaseId, manifest.releaseId);
  assert.equal(receipt.releaseId, before.releaseId);
  assert.equal(receipt.ui.message, '已读取当前发布状态。');
  assert.equal(receipt.ui.sameWorkspaceVisible, true);
  assert.equal(receipt.ui.sameReleaseAsBefore, true);
});

test('a status-only UI observation does not promote a new plan or raw restart, audit and recovery proof', () => {
  assert.equal(receipt.ui.safetyCheckLabel, '尚未运行');
  assert.equal(receipt.ui.newPlanShown, false);
  assert.equal(receipt.ui.publishButtonDisabled, true);
  assert.equal(receipt.ui.errorVisible, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
