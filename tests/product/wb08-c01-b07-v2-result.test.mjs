import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const archive = new URL('../../artifacts/WB-08/', import.meta.url);
const baseline = new URL('c01-b07-guest-v2-prep-20261125/', archive);
const result = new URL('c01-b07-guest-v2-result-20261125/', archive);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('B07 v2 host protection matches the preparation baseline while guest collection is pending', async () => {
  const [baselineBytes, observedBytes, comparisonBytes] = await Promise.all([
    readFile(new URL('host-after.json', baseline)),
    readFile(new URL('host-after.json', result)),
    readFile(new URL('protection-comparison.json', result)),
  ]);
  const comparison = JSON.parse(comparisonBytes);
  assert.deepEqual(observedBytes, baselineBytes);
  assert.equal(comparison.baselineRun, JSON.parse(baselineBytes).run);
  assert.equal(comparison.baselineHostSha256, sha256(baselineBytes));
  assert.equal(comparison.observedHostSha256, sha256(observedBytes));
  assert.equal(comparison.host, 'MATCH');
  assert.equal(comparison.guest, 'UNOBSERVED');
  assert.equal(comparison.guestReason, 'VMWARE_BRIDGE_SESSION_EXPIRED');
});
