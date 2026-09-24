import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { casePayloadDigest } from '../../desktop/shared/case-digest.ts';

test('renderer digest names the same canonical receipt as Main', async () => {
  const receipt = { documents: [{ textSha256: '0'.repeat(64), documentId: 'a' }],
    enabled: ['phone'], stats: { count: 1, ready: false } };
  const expected = createHash('sha256').update(canonicalJson(receipt)).digest('hex');
  assert.equal(await casePayloadDigest(receipt), expected);
  assert.equal(await casePayloadDigest({ stats: { ready: false, count: 1 }, enabled: ['phone'],
    documents: [{ documentId: 'a', textSha256: '0'.repeat(64) }] }), expected);
});
