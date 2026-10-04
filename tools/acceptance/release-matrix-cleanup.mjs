import assert from 'node:assert/strict';
import { finishReleaseWindow } from './release-window-cleanup.mjs';

/** Assess every matrix assertion while its case evidence is still available. */
export async function finishReleaseMatrix(root, report, outcome) {
  const retained = await finishReleaseWindow(root, false);
  const verdict = outcome({ ...report, cleanup: { ...retained, absent: true } });
  if (!verdict.ok) return { cleanup: retained, verdict };
  assert.equal(retained.caseLeaseCount, 0,
    'Incomplete case permission recovery; preserve the acceptance tree');
  // Recheck the existing recovery guards immediately before removal.
  const cleanup = await finishReleaseWindow(root, true);
  return { cleanup, verdict };
}
