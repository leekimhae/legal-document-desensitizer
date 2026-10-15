import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parsePublicationManifest } from '../../../../../desktop/electron/release/publication-manifest.ts';

const bytes = name => readFileSync(new URL(name, import.meta.url));
const sha = raw => createHash('sha256').update(raw).digest('hex');
test('actual publication v2 parser accepts the received UI-bound manifest and rejects changed entries', () => {
  const raw = bytes('manifest.json');
  const manifest = parsePublicationManifest(raw);
  assert.equal(manifest.workspaceId, '6c0b6283-3d31-4ec1-addc-cdc81b1176fc');
  assert.equal(manifest.releaseId, '17bfe905-f281-42bd-8c3a-c7badd2115ec');
  assert.equal(manifest.entries.length, 8);
  assert.equal(sha(raw), 'f487cabc642d465946555531cfc8fac2149f0ee5258b3a47f7d7ef20533af712');
  const changed = structuredClone(manifest);
  changed.entries[0].digest = '0'.repeat(64);
  assert.throws(() => parsePublicationManifest(Buffer.from(JSON.stringify(changed))));
});
test('received report file is bound by bytes while its internal digest is separately bound', () => {
  const manifest = parsePublicationManifest(bytes('manifest.json'));
  const raw = bytes('safety-report.json');
  const report = JSON.parse(raw.toString('utf8'));
  const entry = manifest.entries.find(item => item.path === 'safety-report.json');
  assert.equal(entry.digest, sha(raw));
  assert.equal(entry.byteSize, raw.length);
  assert.equal(manifest.provenance.reportDigest, report.reportDigest);
  assert.notEqual(entry.digest, report.reportDigest);
});
test('confirmed report cause does not promote signature, full payload or broad acceptance', () => {
  const receipt = JSON.parse(bytes('receipt.json').toString('utf8'));
  assert.equal(receipt.reportFullyReproducedFromReceivedTexts, true);
  assert.equal(receipt.safeTextExpectedHashesMatchManifest, true);
  assert.equal(receipt.converged, true);
  assert.equal(receipt.refusedReferenceCount, 1);
  assert.equal(receipt.publishedPayloadBytesAllReceived, false);
  assert.equal(receipt.targetRuntimeOrPublicationHeadDirectlyObserved, false);
  assert.equal(receipt.successfulSignatureVerified, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
