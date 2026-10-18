import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveReadiness, reviewReadinessSchema } from '../../desktop/shared/review-readiness-contract.ts';
import { bindCommittedPreview, readinessSourceProblem } from '../../desktop/electron/case/review-readiness.ts';

const sha = 'a'.repeat(64);
const facts = { policyDigest: sha, scanDigest: sha, resolutionDigest: sha,
  finalContextDigest: sha, previewDigest: sha, renderDigest: sha,
  expectedPreviewDigest: sha, imageState: 'current', sourceProblem: null,
  planBlockers: [] };

test('internal confirmation preflight derives current facts without requiring an earlier confirmation', async () => {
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

test('public readiness cannot treat a freshly echoed preview digest as a committed confirmation', async () => {
  const reading = await deriveReadiness(facts);
  const bound = bindCommittedPreview(reading, null);
  assert.equal(bound.ready, false);
  assert.deepEqual(bound.blockers, ['PREVIEW_NOT_CONFIRMED']);
  assert.equal(bound.contextDigest, reading.contextDigest);
  assert.equal(reading.ready, true, 'binding must not mutate internal preflight facts');
});

test('current committed confirmation restores readiness without a caller digest', async () => {
  const reading = await deriveReadiness(facts);
  const witness = { previewDigest: reading.previewDigest, contextDigest: reading.contextDigest,
    renderDigest: reading.renderDigest };
  // Main supplies the saved digest for a status query, as after a remount/restart.
  const queried = await deriveReadiness({ ...facts, expectedPreviewDigest: witness.previewDigest });
  assert.deepEqual(bindCommittedPreview(queried, witness), reading);
  const staleCaller = await deriveReadiness({ ...facts, expectedPreviewDigest: 'b'.repeat(64) });
  assert.deepEqual(bindCommittedPreview(staleCaller, witness).blockers, ['PREVIEW_STALE']);
  assert.equal(staleCaller.contextDigest, reading.contextDigest);
});

for (const field of ['previewDigest', 'contextDigest', 'renderDigest']) {
  test(`committed ${field} must match even when the caller echoes the fresh preview`, async () => {
    const reading = await deriveReadiness(facts);
    const witness = { previewDigest: reading.previewDigest, contextDigest: reading.contextDigest,
      renderDigest: reading.renderDigest, [field]: 'b'.repeat(64) };
    const stale = bindCommittedPreview(reading, witness);
    assert.equal(stale.ready, false);
    assert.deepEqual(stale.blockers, ['PREVIEW_STALE']);
    assert.equal(stale.contextDigest, reading.contextDigest);
  });
}

test('confirmation binding preserves other blockers in contract order', async () => {
  const initial = await deriveReadiness(facts);
  const witness = { previewDigest: initial.previewDigest, contextDigest: initial.contextDigest,
    renderDigest: initial.renderDigest };
  const reading = await deriveReadiness({ ...facts, sourceProblem: 'POLICY_SCAN_STALE',
    planBlockers: ['UNDECIDED'], imageState: 'missing', renderDigest: null });
  assert.deepEqual(bindCommittedPreview(reading, witness).blockers,
    ['POLICY_SCAN_STALE', 'UNDECIDED', 'PREVIEW_STALE', 'IMAGE_NOT_RENDERED']);
  assert.deepEqual(bindCommittedPreview(reading, null).blockers,
    ['POLICY_SCAN_STALE', 'UNDECIDED', 'PREVIEW_NOT_CONFIRMED', 'IMAGE_NOT_RENDERED']);
  assert.equal(reviewReadinessSchema.safeParse(bindCommittedPreview(reading, witness)).success, true);
});

test('damaged case products cannot be downgraded to incomplete blockers', () => {
  assert.equal(readinessSourceProblem('SENSITIVE_REGION_SPAN_SPLIT'), 'MANUAL_SPAN_SPLIT');
  assert.equal(readinessSourceProblem('SENSITIVE_REGION_SOURCE_UNAVAILABLE'), 'OCR_SOURCE_CHANGED');
  assert.equal(readinessSourceProblem('SENSITIVE_REGION_MANIFEST_TAMPERED'), null);
  assert.equal(readinessSourceProblem('SENSITIVE_DECISION_JOURNAL_TAMPERED'), null);
});
