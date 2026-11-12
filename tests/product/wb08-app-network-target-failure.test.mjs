import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const base = 'artifacts/WB-08/app-network-setup-20261112/returned-failure-01';
const read = file => readFileSync(resolve(root, file));
const json = file => JSON.parse(read(file).toString('utf8'));

test('the actual target error screenshot retains the uploaded bytes', () => {
  const raw = read(`${base}/original-error.png`);
  assert.equal(raw.length, 162234);
  assert.equal(createHash('sha256').update(raw).digest('hex'), 'c34bc073ce9520ecb3d82adc709296231425f8af26889e396fb79f649513395d');
});

test('target Apply failure cannot become a no-change claim, successful block or permission to launch', () => {
  const receipt = json(`${base}/failure-scope.json`);
  assert.equal(receipt.status, 'TARGET_APPLY_FAILED_RAW_STATE_PENDING');
  assert.equal(receipt.observedStage, 'persistent-created-readback');
  assert.equal(receipt.observedStatus, 'ERROR');
  assert.equal(receipt.observedExit, 1);
  assert.equal(receipt.createdRuleCount, null);
  assert.equal(receipt.partialFirewallChangePossible, true);
  assert.equal(receipt.rawTargetReportReceived, false);
  assert.equal(receipt.targetRootCauseUniquelyVerified, false);
  for (const key of ['mayLaunchProduct', 'mayRepeatApply', 'mayRunOriginalRestore', 'actualTrafficDenialVerified']) assert.equal(receipt[key], false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});

test('the shipped receipt stays historical while current instructions stop and collect the complete tool folder', () => {
  const shipped = json('artifacts/WB-08/app-network-setup-20261112/delivery-receipt.json');
  assert.equal(shipped.status, 'TOOL_READY_TARGET_APPLY_PENDING');
  assert.equal(shipped.actualApplyOrRestoreExecuted, false);
  const current = read('docs/verification/WB08-剩余缺口与干净环境调查-20261112.md').toString('utf8');
  assert.match(current, /原T实际Apply失败/);
  assert.match(current, /不重跑设置或恢复/);
  assert.match(current, /整个.*WB08-App-Network-Setup.*文件夹/);
});
