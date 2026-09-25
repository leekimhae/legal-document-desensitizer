import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveReadiness, reviewReadinessSchema } from '../../desktop/shared/review-readiness-contract.ts';
import { readinessSourceProblem } from '../../desktop/electron/case/review-readiness.ts';

const sha = 'a'.repeat(64);
const facts = { policyDigest: sha, scanDigest: sha, resolutionDigest: sha,
  finalContextDigest: sha, previewDigest: sha, renderDigest: sha,
  expectedPreviewDigest: sha, imageState: 'current', sourceProblem: null,
  planBlockers: [] };

test('readiness uses current case facts, fixed blocker order and never trusts the confirmation', async () => {
  const ready = await deriveReadiness(facts);
  assert.equal(reviewReadinessSchema.safeParse(ready).success, true);
  assert.equal(ready.ready, true);
  assert.deepEqual(ready.blockers, []);
  assert.deepEqual((await deriveReadiness({ ...facts, expectedPreviewDigest: null })).blockers,
    ['PREVIEW_NOT_CONFIRMED']);
  assert.deepEqual((await deriveReadiness({ ...facts, expectedPreviewDigest: 'b'.repeat(64) })).blockers,
    ['PREVIEW_STALE']);
  assert.deepEqual((await deriveReadiness({ ...facts, sourceProblem: 'POLICY_SCAN_STALE',
    planBlockers: ['UNDECIDED', 'UNRESOLVED_CONFLICT'], imageState: 'stale',
    expectedPreviewDigest: null })).blockers,
  ['POLICY_SCAN_STALE', 'UNRESOLVED_CONFLICT', 'UNDECIDED',
    'PREVIEW_NOT_CONFIRMED', 'IMAGE_STALE']);
  assert.deepEqual((await deriveReadiness({ ...facts, imageState: 'missing', renderDigest: null })).blockers,
    ['IMAGE_NOT_RENDERED']);
  assert.deepEqual((await deriveReadiness({ ...facts, sourceProblem: 'MANUAL_SPAN_SPLIT' })).blockers,
    ['MANUAL_SPAN_SPLIT']);
  assert.equal((await deriveReadiness({ ...facts, expectedPreviewDigest: null })).contextDigest,
    ready.contextDigest, 'a caller confirmation must not change the case context');
  assert.notEqual((await deriveReadiness({ ...facts, policyDigest: 'b'.repeat(64) })).contextDigest,
    ready.contextDigest);
  assert.notEqual((await deriveReadiness({ ...facts, renderDigest: null, imageState: 'missing' })).contextDigest,
    ready.contextDigest);
  assert.equal(reviewReadinessSchema.safeParse({ ...ready, ready: false }).success, false);
});

test('damaged case products cannot be downgraded to incomplete blockers', () => {
  assert.equal(readinessSourceProblem('SENSITIVE_REGION_SPAN_SPLIT'), 'MANUAL_SPAN_SPLIT');
  assert.equal(readinessSourceProblem('SENSITIVE_REGION_SOURCE_UNAVAILABLE'), 'OCR_SOURCE_CHANGED');
  assert.equal(readinessSourceProblem('SENSITIVE_REGION_MANIFEST_TAMPERED'), null);
  assert.equal(readinessSourceProblem('SENSITIVE_DECISION_JOURNAL_TAMPERED'), null);
});
