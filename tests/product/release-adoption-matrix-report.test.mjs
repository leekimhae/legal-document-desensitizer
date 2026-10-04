import assert from 'node:assert/strict';
import test from 'node:test';
import { adoptionMatrixIds, adoptionMatrixOutcome, adoptionMatrixSources }
  from '../../tools/acceptance/release-adoption-matrix-report.mjs';
const digest = 'a'.repeat(64), external = 'b'.repeat(64);
const releaseId = '11111111-2222-4333-8444-555555555555';
const report = () => {
  const sourceHashes = Object.fromEntries(adoptionMatrixSources.map((path) => [path, digest]));
  sourceHashes['desktop/electron/case/region-artifact-store.ts'] = digest;
  sourceHashes['desktop/electron/workspace/recovery-io.ts'] = digest;
  return { status: 'passed', failure: null, releaseId, sourceHashes, compiledSha256: digest,
    phases: [{ phase: 'prepare', pid: 100, exitCode: 0, signal: null, timedOut: false,
      reviewedCasePrepared: true }, { phase: 'matrix', pid: 200, exitCode: 0,
      signal: null, timedOut: false }],
    sourceHashesAfter: { ...sourceHashes }, cleanup: { absent: true, nativeJournalCount: 0 },
    positive: { pointerRepaired: true, statusCurrentId: releaseId, actions: [`repaired-pointer:${releaseId}`] },
    rows: adoptionMatrixIds.map((id) => ({ id, mutation: { changedFiles: 1 }, nativeJournalCount: 0,
      response: { ok: false, error: { code: ['decision', 'policy', 'safe-image'].includes(id)
        ? 'SENSITIVE_RELEASE_PLAN_STALE' : id === 'pointer'
          ? 'SENSITIVE_PUBLISH_POINTER_DRIFT' : 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT',
      ...(id === 'safe-image' ? { blockers: ['IMAGE_STALE'] } : {}) } },
      candidate: { present: true, before: digest, after: digest },
      pointer: { before: digest, after: id === 'pointer' ? external : digest,
        externalWrites: id === 'pointer' ? 1 : 0, ...(id === 'pointer' ? { external } : {}) } })) };
};
test('adoption refuses bounded recovery IO omitted from both snapshots', () => {
  const good = report(); assert.equal(adoptionMatrixOutcome(good).ok, true);
  delete good.sourceHashes['desktop/electron/workspace/recovery-io.ts'];
  delete good.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'];
  assert.equal(adoptionMatrixOutcome(good).ok, false);
});
test('adoption refuses a region artifact source omitted from both snapshots', () => {
  const good = report(); assert.equal(adoptionMatrixOutcome(good).ok, true);
  delete good.sourceHashes['desktop/electron/case/region-artifact-store.ts'];
  delete good.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'];
  assert.equal(adoptionMatrixOutcome(good).ok, false);
});
test('seven named refusals require independent injections and unchanged candidate bytes', () => {
  const good = report(); assert.equal(adoptionMatrixOutcome(good).ok, true);
  for (const id of adoptionMatrixIds) {
    const bad = structuredClone(good), row = bad.rows.find((row) => row.id === id);
    row.candidate.after = external; assert.equal(adoptionMatrixOutcome(bad).ok, false, id);
  }
  const combined = report(); combined.rows[1].id = 'decision';
  assert.equal(adoptionMatrixOutcome(combined).ok, false);
  const wrong = report(); wrong.rows[3].response.error.code = 'SENSITIVE_PUBLISH_CANDIDATE_INVALID';
  assert.equal(adoptionMatrixOutcome(wrong).ok, false);
});
test('external pointer injection cannot disguise product writes, skipped cleanup or a missing positive adoption', () => {
  for (const mutate of [
    (r) => { r.rows[6].pointer.externalWrites = 0; },
    (r) => { r.rows[6].pointer.after = 'c'.repeat(64); },
    (r) => { r.rows[2].response.error.blockers = ['PREVIEW_STALE']; },
    (r) => { r.rows[0].nativeJournalCount = 1; },
    (r) => { r.positive.pointerRepaired = false; },
    (r) => { r.sourceHashesAfter[adoptionMatrixSources[0]] = external; },
    (r) => { r.phases[1].timedOut = true; },
    (r) => { r.phases[1].pid = r.phases[0].pid; },
    (r) => { delete r.sourceHashes[adoptionMatrixSources[0]]; },
  ]) { const bad = report(); mutate(bad); assert.equal(adoptionMatrixOutcome(bad).ok, false); }
});
