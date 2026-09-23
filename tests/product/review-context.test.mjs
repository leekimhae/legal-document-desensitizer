import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { applySensitiveReviewFilter, buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { decisionReceipt } from './fixtures/decision-case.mjs';

const full = buildSensitiveReviewList(decisionReceipt());

test('review context digest is stable for the same unfiltered case and changes with its result', async () => {
  const digest = await reviewContextDigest(full);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(await reviewContextDigest(structuredClone(full)), digest);

  const changed = structuredClone(full);
  const row = changed.rows.find((item) => item.suggestedToken !== null);
  row.suggestedToken = '【姓名999】';
  assert.notEqual(await reviewContextDigest(changed), digest);
});

test('a filtered review view cannot stand in for the full-case context', async () => {
  const allRows = applySensitiveReviewFilter(full);
  assert.equal(await reviewContextDigest(allRows), await reviewContextDigest(full));
  const local = applySensitiveReviewFilter(full, { documentIds: [full.documents[0].documentId] });
  await assert.rejects(reviewContextDigest(local));
});
