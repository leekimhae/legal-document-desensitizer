import assert from 'node:assert/strict';
import test from 'node:test';
import { readAdoptionFacts } from '../../desktop/electron/release/release-adoption-io.ts';
import { SidecarError } from '../../desktop/electron/sidecar/supervisor.ts';
import { ReleaseAdoptionError } from '../../desktop/electron/release/release-adoption-gate.ts';

const releaseId = '22222222-2222-4222-8222-222222222222';
test('adoption names a worker-rejected candidate as drift before reading or writing it', async () => {
  let pathReads = 0;
  const deps = {
    store: { async importContext() { pathReads++; throw Error('must not read candidate'); } },
    async statusJob() { throw new SidecarError('SENSITIVE_PUBLISH_CANDIDATE_INVALID'); },
  };
  await assert.rejects(readAdoptionFacts(deps, 'workspace', releaseId, new AbortController().signal),
    error => error instanceof ReleaseAdoptionError && error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  assert.equal(pathReads, 0);
});

test('adoption preserves cancellation and security failures instead of disguising them as candidate drift', async () => {
  for (const code of ['CANCELLED', 'ISOLATION_REQUIRED', 'PATH_CHANGED', 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT']) {
    const original = new SidecarError(code);
    let pathReads = 0;
    await assert.rejects(readAdoptionFacts({
      store: { async importContext() { pathReads++; throw Error('must not read candidate'); } },
      async statusJob() { throw original; },
    }, 'workspace', releaseId, new AbortController().signal), error => error === original);
    assert.equal(pathReads, 0);
  }
});
