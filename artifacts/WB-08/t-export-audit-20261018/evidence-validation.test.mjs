import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const referenceRepo = process.env.WB08_AUDIT_REFERENCE_REPO || repo;
const json = name => JSON.parse(fs.readFileSync(path.join(here, name), 'utf8'));
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const strictText = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const identity = json('source-identity.json');
const uploadBytes = fs.readFileSync(path.join(here, identity.uploaded.filename));
const referenceBytes = fs.readFileSync(path.join(referenceRepo, identity.reference.path));
const crc32 = bytes => {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
function readZip(bytes) {
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert(end >= 0, 'EOCD exists');
  assert.equal(bytes.readUInt16LE(end + 4), 0);
  assert.equal(bytes.readUInt16LE(end + 6), 0);
  const count = bytes.readUInt16LE(end + 10);
  let cursor = bytes.readUInt32LE(end + 16);
  const files = new Map();
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(cursor), 0x02014b50);
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    assert.equal(flags & 1, 0, 'not encrypted');
    const crc = bytes.readUInt32LE(cursor + 16);
    const compressedLength = bytes.readUInt32LE(cursor + 20);
    const rawLength = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const local = bytes.readUInt32LE(cursor + 42);
    const rawName = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'gb18030', { fatal: true }).decode(rawName);
    assert(!name.startsWith('/') && !name.includes('..') && !name.includes('\\'));
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    assert.equal(bytes.readUInt16LE(local + 8), method);
    const localNameLength = bytes.readUInt16LE(local + 26);
    const start = local + 30 + localNameLength + bytes.readUInt16LE(local + 28);
    const encoded = bytes.subarray(start, start + compressedLength);
    assert.equal(encoded.length, compressedLength);
    const body = method === 0 ? encoded : method === 8 ? zlib.inflateRawSync(encoded) : null;
    assert(body, 'supported compression');
    assert.equal(body.length, rawLength, 'uncompressed length: ' + name);
    assert.equal(crc32(body), crc, 'CRC: ' + name);
    if (!name.endsWith('/')) {
      assert(!files.has(name), 'unique path');
      files.set(name, body);
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}
const uploaded = readZip(uploadBytes);
const prefix = identity.releaseId + '/';
const release = new Map([...uploaded].map(([name, bytes]) => {
  assert(name.startsWith(prefix), 'expected root');
  return [name.slice(prefix.length), bytes];
}));
const reference = readZip(referenceBytes);
const manifest = JSON.parse(strictText(release.get('manifest.json')));
const textAudit = json('text-audit.json');
const integrity = json('integrity-audit.json');
const observations = json('review-observations.json');

test('original ZIP and external reference identity remain bound without copying reference ZIP', () => {
  assert.equal(uploadBytes.length, 43527);
  assert.equal(digest(uploadBytes), 'a877a04c3b2f44a21c12e9cd7aa35b4ae02190043cd11d396eba52025da41b5e');
  assert.equal(uploadBytes.length, identity.uploaded.bytes);
  assert.equal(digest(uploadBytes), identity.uploaded.sha256);
  assert.equal(referenceBytes.length, identity.reference.bytes);
  assert.equal(digest(referenceBytes), identity.reference.sha256);
  assert.equal(identity.reference.copied, false);
  assert.equal(fs.readdirSync(here).filter(name => name.endsWith('.zip')).length, 1);
});

test('every actual ZIP member passes CRC and matches eight manifest entries plus manifest', () => {
  assert.equal(release.size, 9);
  assert.equal(manifest.releaseId, identity.releaseId);
  assert.equal(manifest.workspaceId, identity.workspaceId);
  assert.deepEqual([...release.keys()].sort(), [...manifest.entries.map(entry => entry.path), 'manifest.json'].sort());
  for (const entry of manifest.entries) {
    const bytes = release.get(entry.path);
    assert.equal(bytes.length, entry.byteSize);
    assert.equal(digest(bytes), entry.digest);
  }
  assert.equal(manifest.entries.reduce((sum, entry) => sum + entry.byteSize, 0), 53395);
  assert.equal(manifest.counts.byteCount, 53395);
  assert.equal(manifest.entries.length, 8);
  assert.equal(integrity.verified, true);
  assert.deepEqual(integrity.missing, []);
  assert.deepEqual(integrity.extraExcludingManifest, []);
});

test('three TXT exports equal the original prepared input bytes', () => {
  assert.equal(textAudit.txtChecks.length, 3);
  for (const row of textAudit.txtChecks) {
    const source = reference.get('materials/' + row.sourceName);
    const exported = release.get(row.exportPath);
    assert(source && exported);
    assert(source.equals(exported), row.sourceName);
    assert.equal(digest(source), row.sourceSha256);
    assert.equal(digest(exported), row.exportSha256);
    assert.equal(row.byteForByteIdentical, true);
    assert(!strictText(exported).includes('\uFFFD'));
  }
});

test('PDF text is exactly the twelve authored lines with two consistent company substitutions', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(repo, 'tests/fixtures/WB-04/synthetic-small-scan.json'), 'utf8'));
  const pdf = reference.get('materials/synthetic-small-scan.pdf');
  assert.equal(digest(pdf), fixture.sha256);
  const actual = release.get(textAudit.pdfCheck.exportPath);
  const expected = fixture.content.flat().join('\n').replaceAll('星河公司', '【企业1】');
  assert(actual.equals(Buffer.from(expected, 'utf8')));
  assert.equal(expected.split('\n').length, 12);
  assert.equal((strictText(actual).match(/【企业1】/g) || []).length, 2);
  assert(!strictText(actual).includes('星河公司'));
  assert.equal(textAudit.passed, true);
});

test('four safe text digests and seven index facts describe the actual exported files', () => {
  const report = JSON.parse(strictText(release.get('safety-report.json')));
  assert.equal(report.documents.length, 4);
  for (const row of report.documents) {
    const name = 'documents/' + row.documentId + '.md';
    assert.equal(digest(release.get(name)), row.safeDigest);
    assert.equal(row.converged, true);
  }
  const index = strictText(release.get('案件材料索引.md'));
  const facts = index.split('\n').filter(line => line.startsWith('entry: '));
  assert.equal(facts.length, 7);
  for (const fact of facts) {
    const match = /^entry: (.+) (document|asset|table) (\d+) ([a-f0-9]{64})\r?$/.exec(fact);
    assert(match);
    const actual = release.get(match[1]);
    assert.equal(actual.length, Number(match[3]));
    assert.equal(digest(actual), match[4]);
  }
  assert(index.includes('assetCount: 3'));
  assert.equal([...release.keys()].filter(name => name.endsWith('.png')).length, 2);
});

test('visual report binds both PNGs and keeps coarse full-line masking distinct from leakage', () => {
  const visual = json('visual-audit.json');
  assert.equal(visual.releaseId, identity.releaseId);
  assert.equal(visual.companyNameHiddenOnBothPages, true);
  assert.equal(visual.unchangedOutsideKnownMasks, true);
  assert.equal(visual.redactionPrecisionNeedsImprovement, true);
  assert.equal(visual.productCodeChanged, false);
  assert.equal(visual.overallFunctionalAcceptanceClaimed, false);
  assert.equal(visual.pages.length, 2);
  for (const row of visual.pages) {
    const png = release.get(row.exportPath);
    assert.equal(digest(png), row.exportSha256);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], row.size);
    assert.equal(row.maskFullyOpaqueBlack, true);
    assert.equal(row.pixelsOutsideMaskExactlyMatchReferenceRender, true);
    assert.deepEqual(row.maskBox, row.differenceBbox);
    assert.equal(row.manualVisualReview.reviewedWholeOriginalAndSafePage, true);
    assert.equal(row.manualVisualReview.companyNameNotReadable, true);
    assert.equal(row.manualVisualReview.nonSensitiveLabelAlsoHidden, '当事人：');
  }
});

test('scope remains four synthetic exports with historical blocker and all overall gates false', () => {
  assert.equal(observations.workflow.firstPublishPlanBlocker, 'PREVIEW_NOT_CONFIRMED');
  assert.equal(observations.workflow.previewReadinessMessageGapFixed, false);
  assert.equal(observations.workflow.publishedVersion, identity.releaseId);
  assert.equal(observations.scopeConclusions.oneGiBCapacityOnTCompleted, false);
  assert.equal(observations.scopeConclusions.tPerformanceProblemResolved, false);
  assert.equal(observations.scopeConclusions.imageMaskPrecisionIdeal, false);
  for (const name of ['functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady', 'powerLossTested', 'cleanEnvironmentVerified']) {
    assert.equal(identity[name], false);
    assert.equal(observations[name], false);
  }
  const document = fs.readFileSync(path.join(repo, 'docs/verification/WB08-批量解析与整案容量-20261018.md'), 'utf8');
  assert(document.includes('PREVIEW_NOT_CONFIRMED'));
  assert(document.includes('遮挡精度待优化'));
  assert(document.includes('## T 四份合成材料发布内容审核'));
});

test('selected evidence manifest covers and verifies every archived payload file', () => {
  const evidence = json('evidence-manifest.json');
  const excluded = new Set(['evidence-manifest.json', 'evidence-validation.log', 'evidence-validation.json', 'navigation-validation.log', 'navigation-validation.json']);
  const actualNames = fs.readdirSync(here).filter(name => !excluded.has(name)).sort();
  assert.deepEqual(evidence.files.map(row => row.path).sort(), actualNames);
  for (const row of evidence.files) {
    const bytes = fs.readFileSync(path.join(here, row.path));
    assert.equal(bytes.length, row.bytes, row.path);
    assert.equal(digest(bytes), row.sha256, row.path);
  }
  assert.equal(evidence.releaseId, identity.releaseId);
  assert.equal(evidence.fullProductAcceptance, false);
});
