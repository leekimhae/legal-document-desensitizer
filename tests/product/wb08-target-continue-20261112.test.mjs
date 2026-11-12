import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const evidence = resolve(root, 'artifacts/WB-08/target-continue-20261112');
const json = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const receipt = json(resolve(evidence, 'receipt.json'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

test('original target signature screenshot retains exact bytes and PNG dimensions', () => {
  const bytes = readFileSync(resolve(evidence, receipt.image.path));
  assert.equal(bytes.length, 650119);
  assert.equal(receipt.image.bytes, bytes.length);
  assert.equal(hash(bytes), 'c3edb0eb8f28960ebee6efda332bdde5ded548dfd0104942ce47360ae1fb9f80');
  assert.equal(receipt.image.sha256, hash(bytes));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), receipt.image.width);
  assert.equal(bytes.readUInt32BE(20), receipt.image.height);
});

test('UI signature is scoped to the accepted single TXT release without upgrading persistence or gates', () => {
  assert.equal(receipt.environment, 'original-target-machine-not-clean-machine');
  assert.equal(receipt.case.workspaceId, '36f12f6c-caab-43a4-afe8-70a4ab965483');
  assert.equal(receipt.case.releaseId, 'e4464c6c-8601-4a68-a554-bbda9b676e8c');
  assert.equal(receipt.signature.reviewer, 'WB08-test-001');
  assert.equal(receipt.signature.displayedRecordDigest, '23204378f74b7e482611ee87ccb8da6f');
  assert.equal(receipt.signature.result, 'UI_SUCCESS_RAW_LEDGER_PENDING');
  assert.equal(receipt.signature.ledgerIndependentlyVerified, false);
  assert.equal(receipt.signature.postSignatureRestartVerified, false);
  assert.equal(receipt.initialReopen.afterThisSignature, false);
  for (const [name, value] of Object.entries(receipt.scope)) assert.equal(value, false, name);
});

test('four release tabs remain a deferred color repair in the authoritative task record', () => {
  const issue = receipt.deferredIssue;
  assert.equal(issue.id, 'WB08-UI-03');
  assert.equal(issue.status, 'DEFERRED_UNTIL_CURRENT_TEST_ROUND_ENDS');
  assert.deepEqual(issue.tabs, ['发布', '签署', '授权读取', '恢复']);
  assert.equal(issue.requestedSelectedText, 'white');
  assert.equal(issue.requestedUnselectedText, 'blue');
  assert.equal(issue.productChanged, false);
  const roadmap = readFileSync(resolve(root, 'docs/产品设计与分阶段任务书.md'), 'utf8');
  assert.match(roadmap, /WB08-UI-03[\s\S]*选中白字[\s\S]*未选中蓝字[\s\S]*本轮测试结束后/);
});

test('preexisting tracked changes and deletions retain their captured bytes', () => {
  const originals = json(resolve(evidence, 'preexisting-tracked.json'));
  assert.ok(originals.length > 0);
  for (const entry of originals) {
    const path = resolve(root, entry.path);
    if (entry.sha256 === null) assert.equal(existsSync(path), false, entry.path);
    else assert.equal(hash(readFileSync(path)), entry.sha256, entry.path);
  }
});

test('restart screenshot retains its exact original bytes', () => {
  const restart = json(resolve(evidence, 'restart-receipt.json'));
  const bytes = readFileSync(resolve(evidence, restart.image.path));
  assert.equal(hash(bytes), '34cb764e41e3ce61caf1c82ba4ff8fc84bc454a60b381b36ee5c03b797a13e67');
  assert.equal(restart.image.sha256, hash(bytes));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('restart readback binds the same accepted publication without claiming signature ledger verification', () => {
  const restart = json(resolve(evidence, 'restart-receipt.json'));
  assert.equal(restart.caseName, receipt.case.name);
  assert.equal(restart.releaseId, receipt.case.releaseId);
  assert.equal(restart.manifestDigest, '3958b81dea0190b4e76ca516d9951fd9d33755537bf482fcb3764ae4c98d10f2');
  assert.equal(restart.reportDigest, 'ae18ca063e2be565d82c6915f770b7e19416e116286ae8c9b9822db4652b7824');
  assert.equal(restart.processExitIndependentlyObserved, false);
  assert.equal(restart.signatureLedgerIndependentlyVerified, false);
  assert.equal(restart.gateUpgrades, false);
});

test('authorized TXT read and revocation screenshots retain their separate original bytes', () => {
  const access = json(resolve(evidence, 'access-receipt.json'));
  const expected = new Map([
    ['authorized-txt-read.png', '4a443812020623a6a9b35a541ff9d02bf0d136099a9aa46e2ad785868ddf18f2'],
    ['authorization-revoked.png', 'e1353013fef68a7e01974451015ef40f0443fd6329390f82fe3128763a244ff7'],
  ]);
  assert.equal(access.images.length, expected.size);
  for (const image of access.images) {
    const bytes = readFileSync(resolve(evidence, image.path));
    assert.equal(bytes.length, image.bytes);
    assert.equal(hash(bytes), expected.get(image.path));
    assert.equal(image.sha256, hash(bytes));
  }
});

test('read and revoke UI evidence does not substitute for backend denial, audit or expiry tests', () => {
  const access = json(resolve(evidence, 'access-receipt.json'));
  assert.equal(access.caseName, receipt.case.name);
  assert.equal(access.expectedReleaseId, receipt.case.releaseId);
  assert.equal(access.authorizedRead.material, '01-同名甲-合成.txt');
  assert.deepEqual(access.authorizedRead.aliasesVisible, ['企业1', '姓名1', '邮箱1', '姓名2']);
  assert.equal(access.authorizedRead.rawOutputIndependentlyCompared, false);
  assert.equal(access.revocation.message, '授权已撤销。');
  assert.equal(access.revocation.bodyCleared, true);
  assert.equal(access.revocation.readControlsCleared, true);
  assert.equal(access.revocation.postRevocationReadAttempted, false);
  assert.equal(access.revocation.backendRejectionVerified, false);
  assert.equal(access.revocation.rawAuditIndependentlyVerified, false);
  assert.equal(access.expiryCovered, false);
  assert.equal(access.versionChangeCovered, false);
  assert.equal(access.gateUpgrades, false);
});
