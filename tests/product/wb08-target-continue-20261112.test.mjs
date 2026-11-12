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

test('mapping state, integrity, warning, recovery and audit originals retain all six byte identities', () => {
  const mapping = json(resolve(evidence, 'mapping-receipt.json'));
  const expected = new Map([
    ['mapping-missing.png', '8ae17b77824f4082e612a350e02e2f5676fcd2b7b65b3e1627cf960dc539d051'],
    ['mapping-created.png', 'aac96f41119fcf85328f5a032be385c3c60c19dcdafc005cff436ff18f1fdc99'],
    ['mapping-integrity.png', '455dc62d19e1257de51b0d0f962af37ae3fbc89a7227522c2f92c1eb6a775bb8'],
    ['mapping-warning.png', '6ef0d07e79f5a335ce3195245b6dc0259c9ef67edfa6974584d13e5652135b56'],
    ['mapping-recovered.png', '9278296b3be8edb2752f6344bbf1008edfae8c153dee929dc76053c4e5600ba8'],
    ['mapping-audit.png', 'be6ae1225c9f0d6eba26d933828042c86d16b39d1033f6d686d5b8309cd2b62d'],
  ]);
  assert.equal(mapping.images.length, expected.size);
  for (const image of mapping.images) {
    const bytes = readFileSync(resolve(evidence, image.path));
    assert.equal(bytes.length, image.bytes);
    assert.equal(hash(bytes), expected.get(image.path));
    assert.equal(image.sha256, hash(bytes));
  }
});

test('mapping warning, restoration counts and audit actor bind the same single TXT case', () => {
  const mapping = json(resolve(evidence, 'mapping-receipt.json'));
  assert.equal(mapping.caseName, receipt.case.name);
  assert.equal(mapping.workspaceId, receipt.case.workspaceId);
  assert.deepEqual(mapping.integrityUiClaims, { tokens: true, envelope: true, binding: true });
  assert.equal(mapping.warning.recordCount, 4);
  assert.equal(mapping.warning.valueCount, 4);
  assert.equal(mapping.warning.recordCount, mapping.recovery.recordCount);
  assert.equal(mapping.warning.valueCount, mapping.recovery.valueCount);
  assert.equal(mapping.recovery.target, '04_审计与恢复/recovered-mapping.json');
  assert.equal(mapping.auditUi.actor, receipt.signature.reviewer);
  assert.equal(mapping.auditUi.action, 'mapping-recovered');
  assert.equal(mapping.auditUi.outcome, 'succeeded');
  assert.equal(mapping.auditUi.total, 1);
  assert.equal(mapping.auditUi.displayed, 1);
  assert.equal(mapping.auditUi.recordCount, mapping.recovery.recordCount);
});

test('mapping UI chain does not claim raw verification, password observation or overall acceptance', () => {
  const mapping = json(resolve(evidence, 'mapping-receipt.json'));
  for (const field of ['passwordCollected', 'passwordWindowsIndependentlyObserved',
    'vaultCryptoIndependentlyVerified', 'rawRecoveryFileIndependentlyVerified',
    'rawAuditIndependentlyVerified', 'gateUpgrades']) assert.equal(mapping[field], false, field);
  assert.equal(mapping.warning.allFiveUncheckedInReceivedFrame, true);
  assert.equal(mapping.warning.separateConfirmationFrameReceived, false);
  assert.equal(mapping.recovery.result, 'UI_COMPLETED_RAW_PENDING');
  assert.deepEqual(mapping.collectionScope, {
    workspaceOnly: true, authorizationLedgerExpected: false, repeatExternalPublicationCopy: false,
  });
});
