import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');

test('four received body-read screenshots retain their original bytes and PNG sizes', () => {
  assert.equal(receipt.assets.length, 4);
  assert.equal(new Set(receipt.assets.map(asset => asset.sha256)).size, 4);
  for (const asset of receipt.assets) {
    const raw = read(asset.path);
    assert.deepEqual(raw, readFileSync(asset.source));
    assert.equal(raw.length, asset.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), asset.sha256);
    assert.deepEqual(raw.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
    assert.equal(raw.readUInt32BE(16), asset.width);
    assert.equal(raw.readUInt32BE(20), asset.height);
  }
});

test('four distinct names and local expected bodies bind to the same received manifest', () => {
  const manifest = json('../sign-report-raw-20261015/manifest.json');
  const projection = json('./projection.json');
  assert.equal(receipt.workspaceId, manifest.workspaceId);
  assert.equal(receipt.releaseId, manifest.releaseId);
  assert.equal(projection.releaseId, manifest.releaseId);
  assert.equal(new Set(receipt.assets.map(asset => asset.sourceName)).size, 4);
  assert.equal(projection.documents.length, 4);
  for (const asset of receipt.assets) {
    const proof = projection.documents.find(document => document.sourceName === asset.sourceName);
    assert.ok(proof);
    assert.equal(proof.path, `documents/${asset.safeDocumentId}.md`);
    const entry = manifest.entries.find(item => item.path === proof.path);
    assert.equal(proof.safeBodySha256, entry.digest);
    assert.equal(proof.safeBodyBytes, entry.byteSize);
  }
  assert.equal(receipt.ui.distinctImportedDocumentBodyReadsObserved, 4);
  assert.equal(receipt.ui.eachSelectionMatchesReturnedContent, true);
});

test('visible reads retain the duplicate display issue and independent acceptance limits', () => {
  const projection = json('./projection.json');
  assert.deepEqual(projection.documents.filter(row => row.headingEqualsFirstParagraph)
    .map(row => row.sourceName).sort(), receipt.ui.duplicateDisplaySourceNames.toSorted());
  assert.equal(receipt.ui.duplicateDisplayObserved, true);
  assert.equal(receipt.ui.revocationObserved, false);
  assert.equal(receipt.ui.oldGrantRefusalObserved, false);
  assert.equal(projection.targetReadResponseBytesReceived, false);
  assert.equal(projection.productModified, false);
  assert.equal(projection.duplicateDisplayFixed, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
