import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const referenceRepo = process.env.WB08_FOLLOWUP_REFERENCE_REPO || repo;
const json = name => JSON.parse(fs.readFileSync(path.join(here, name), 'utf8'));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const facts = json('observations.json');
const evidence = json('evidence-manifest.json');

test('three original screenshots retain exact bytes, SHA256 and PNG dimensions', () => {
  assert.deepEqual(facts.images.map(image => image.path).sort(), ['authorization-revoked.png', 'authorized-read.png', 'signing.png']);
  for (const image of facts.images) {
    const bytes = fs.readFileSync(path.join(here, image.path));
    assert.equal(bytes.length, image.bytes);
    assert.equal(hash(bytes), image.sha256);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], image.size);
  }
});

test('signature, authorized text and revocation remain screenshot-level observations', () => {
  assert.equal(facts.releaseId, 'e1792137-b26b-45aa-8963-a779e716c70b');
  assert.equal(facts.reviewerId, 'T01');
  assert.equal(facts.signature.basis, 'screenshot');
  assert.equal(facts.signature.visibleReleaseId, facts.releaseId);
  assert.equal(facts.signature.visibleReviewerId, facts.reviewerId);
  assert.equal(facts.signature.uiReportsSigned, true);
  assert.equal(facts.signature.rawSignatureRecordObtained, false);
  assert.equal(facts.signature.signatureRecordAfterRestartVerified, false);
  assert.equal(facts.authorizedRead.basis, 'screenshot');
  assert.equal(facts.authorizedRead.selectedMaterial, 'synthetic-small-scan.pdf');
  assert.equal(facts.authorizedRead.twoCompanyTokensVisible, true);
  assert.equal(facts.authorizedRead.originalCompanyNameVisible, false);
  assert.equal(facts.authorizedRead.materialListCountVisible, null);
  assert.equal(facts.authorizedRead.rawGrantReceiptObtained, false);
  assert.equal(facts.revocation.basis, 'screenshot');
  assert.equal(facts.revocation.visibleMessage, '授权已撤销。');
  assert.equal(facts.revocation.readTextPanelCleared, true);
  assert.equal(facts.revocation.readControlsHidden, true);
  assert.equal(facts.revocation.newGrantButtonVisible, true);
  assert.equal(facts.revocation.rawRevokeReceiptObtained, false);
  assert.equal(facts.revocation.oldGrantBackendRejectionIndependentlyTested, false);
});

test('restart and 33-material reopen remain user reports without precise timing or T byte proof', () => {
  assert.equal(facts.restart.basis, 'user_report');
  assert.equal(facts.restart.caseOpenedNormallyReported, true);
  assert.equal(facts.restart.samePublishedVersionReported, true);
  assert.equal(facts.restart.beforeReleaseId, facts.releaseId);
  assert.equal(facts.restart.independentAfterRestartReceiptObtained, false);
  assert.equal(facts.capacity.basis, 'user_report');
  assert.equal(facts.capacity.importedFilesReported, 33);
  assert.equal(facts.capacity.reopenedFilesReported, 33);
  assert.equal(facts.capacity.approximateSecondsReported, 60);
  assert.equal(facts.capacity.preciseElapsedMs, null);
  assert.equal(facts.capacity.tActualFileHashesObtained, false);
  assert.equal(facts.capacity.tActualByteCountIndependentlyVerified, false);
  assert.equal(facts.capacity.parsingRecognitionExportTested, false);
});

test('local prepared capacity ZIP hash and central-directory shape are bound without decompression or copying', () => {
  const reference = facts.capacity.preparedReference;
  const bytes = fs.readFileSync(path.join(referenceRepo, reference.referencePackagePath));
  assert.equal(bytes.length, 8060081);
  assert.equal(bytes.length, reference.referencePackageBytes);
  assert.equal(hash(bytes), reference.referencePackageSha256);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert(end >= 0, 'ZIP EOCD exists');
  const count = bytes.readUInt16LE(end + 10);
  let cursor = bytes.readUInt32LE(end + 16);
  const materialSizes = [];
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(cursor), 0x02014b50);
    const flags = bytes.readUInt16LE(cursor + 8);
    const size = bytes.readUInt32LE(cursor + 24);
    const names = bytes.readUInt16LE(cursor + 28);
    const extra = bytes.readUInt16LE(cursor + 30);
    const comment = bytes.readUInt16LE(cursor + 32);
    const filename = new TextDecoder(flags & 0x800 ? 'utf-8' : 'gb18030', { fatal: true }).decode(bytes.subarray(cursor + 46, cursor + 46 + names));
    if (filename.startsWith('materials/') && !filename.endsWith('/')) materialSizes.push(size);
    cursor += 46 + names + extra + comment;
  }
  assert.equal(materialSizes.length, 33);
  assert.deepEqual([...new Set(materialSizes)], [33554432]);
  assert.equal(materialSizes.reduce((sum, size) => sum + size, 0), 1107296256);
  assert.equal(reference.declaredMaterialFiles, 33);
  assert.equal(reference.declaredMaterialBytes, 1107296256);
  assert.deepEqual(reference.declaredPerFileBytes, [33554432]);
  assert.equal(fs.readdirSync(here).filter(name => name.endsWith('.zip')).length, 0);
});

test('three known issues and all overall gates remain unresolved and false', () => {
  assert.equal(facts.status, 'T_BASIC_FLOW_UI_OBSERVED_AND_CAPACITY_REOPEN_USER_REPORTED');
  assert.deepEqual(facts.pendingIssues.map(issue => issue.id).sort(), ['IMAGE_MASK_PRECISION', 'OCR_PERFORMANCE', 'READINESS_CONFIRMATION_HINT']);
  assert(facts.pendingIssues.every(issue => issue.status === 'unresolved'));
  assert(Object.values(facts.acceptance).every(value => value === false));
  assert(Object.values(facts.execution).every(value => value === false));
  assert.equal(facts.productSourceHead, '03084d28851028a22f92416a5da5444e835ec3ea');
  const doc = fs.readFileSync(path.join(repo, 'docs/verification/WB08-批量解析与整案容量-20261018.md'), 'utf8');
  for (const phrase of ['## T 基础复测接续记录', '用户报告', '约 1 分钟', '未独立验证', '不等同于 WB-08 整体验收完成']) assert(doc.includes(phrase), phrase);
  const roadmap = fs.readFileSync(path.join(repo, 'docs/产品设计与分阶段任务书.md'), 'utf8');
  const historical = roadmap.split(/\r?\n/).find(line => line.startsWith('交付收口按 '));
  assert.equal(hash(Buffer.from(historical, 'utf8')), evidence.preservedHistoricalTaskLineSha256);
});

test('selected evidence manifest verifies all archived input and checker bytes', () => {
  const excluded = new Set(['evidence-manifest.json', 'evidence-validation.log', 'evidence-validation.json', 'navigation-validation.log', 'navigation-validation.json']);
  assert.deepEqual(evidence.files.map(file => file.path).sort(), fs.readdirSync(here).filter(name => !excluded.has(name)).sort());
  for (const file of evidence.files) {
    const bytes = fs.readFileSync(path.join(here, file.path));
    assert.equal(bytes.length, file.bytes);
    assert.equal(hash(bytes), file.sha256);
  }
  assert.equal(evidence.baseCommit, facts.productSourceHead);
  assert.equal(evidence.sourceHeadScope, 'local repository record only; not verified T package/source binding');
  assert.equal(evidence.fullWb08Acceptance, false);
});
