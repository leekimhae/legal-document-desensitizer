import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { verifyAdoptionCandidate, verifyAdoptionPointer }
  from '../../desktop/electron/release/release-adoption-gate.ts';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const releaseId = randomUUID();
const report = Buffer.from('{"safe":true}\n');
const provenance = { sourcePlanDigest: 'a'.repeat(64),
  indexDigest: 'b'.repeat(64), reportDigest: sha(report) };
const entries = [
  { path: 'safety-report.json', byteSize: report.length, digest: sha(report) },
  { path: '案件材料索引.md', byteSize: 2, digest: sha(Buffer.from('#\n')) },
];
const manifest = { schemaVersion: 1, releaseVersion: 'atomic-release-v1', releaseId,
  entries, counts: { entryCount: entries.length,
    byteCount: entries.reduce((sum, item) => sum + item.byteSize, 0) },
  contentDigest: sha(JSON.stringify(entries.map((entry) => ({
    byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))), provenance };
const bytes = (value) => Buffer.from(JSON.stringify(value));
const facts = { releaseId, unclaimed: [releaseId], manifestBytes: bytes(manifest),
  reportBytes: report, freshPlan: { ...provenance,
    candidateContentDigest: manifest.contentDigest } };

test('adoption gate binds one unclaimed candidate to fresh plan and report', () => {
  const verified = verifyAdoptionCandidate(facts);
  assert.equal(verified.releaseId, releaseId);
  assert.equal(verified.manifestSha256, sha(facts.manifestBytes));
});

test('adoption gate rejects changed plan, report, incomplete or ambiguous candidate', () => {
  const refusal = (input, code) => assert.throws(() => verifyAdoptionCandidate(input),
    (error) => error.code === code);
  refusal({ ...facts, unclaimed: [] }, 'SENSITIVE_PUBLISH_NO_VERSION');
  refusal({ ...facts, freshPlan: { ...facts.freshPlan, sourcePlanDigest: 'c'.repeat(64) } },
    'SENSITIVE_RELEASE_PLAN_STALE');
  refusal({ ...facts, reportBytes: Buffer.from('changed') },
    'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  refusal({ ...facts, manifestBytes: bytes({ ...manifest,
    provenance: { ...provenance, indexDigest: null } }) },
  'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  refusal({ ...facts, manifestBytes: bytes({ ...manifest, releaseId: randomUUID() }) },
    'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  refusal({ ...facts, manifestBytes: bytes({ ...manifest, contentDigest: '0'.repeat(64) }) },
    'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
});

test('adoption checks the pointer as bytes immediately before the writer', () => {
  const before = Buffer.from('{"schemaVersion":1,"releaseId":null,"manifestSha256":null}');
  verifyAdoptionPointer(before, Buffer.from(before));
  assert.throws(() => verifyAdoptionPointer(before, Buffer.from(before.toString() + '\n')),
    (error) => error.code === 'SENSITIVE_PUBLISH_POINTER_DRIFT');
});

test('a rewritten report and internally consistent manifest cannot reuse old provenance', () => {
  const changedReport = Buffer.from('{"safe":false}\n');
  const changedEntries = entries.map((entry) => entry.path === 'safety-report.json'
    ? { ...entry, byteSize: changedReport.length, digest: sha(changedReport) } : entry);
  const rewritten = { ...manifest, entries: changedEntries,
    counts: { entryCount: changedEntries.length,
      byteCount: changedEntries.reduce((sum, entry) => sum + entry.byteSize, 0) },
    contentDigest: sha(JSON.stringify(changedEntries.map((entry) => ({
      byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))),
  };
  assert.throws(() => verifyAdoptionCandidate({ ...facts,
    manifestBytes: bytes(rewritten), reportBytes: changedReport }),
  (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
});

test('a rewritten index cannot reuse the approved candidate content', () => {
  const changedEntries = entries.map((entry) => entry.path === '案件材料索引.md'
    ? { ...entry, digest: sha(Buffer.from('!\n')) } : entry);
  const rewritten = { ...manifest, entries: changedEntries,
    contentDigest: sha(JSON.stringify(changedEntries.map((entry) => ({
      byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))),
  };
  assert.throws(() => verifyAdoptionCandidate({ ...facts,
    manifestBytes: bytes(rewritten) }),
  (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
});

test('an adoption plan without an independent candidate content digest refuses', () => {
  assert.throws(() => verifyAdoptionCandidate({ ...facts, freshPlan: provenance }),
    (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
});
