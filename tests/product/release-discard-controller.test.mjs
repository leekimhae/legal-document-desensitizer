import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createReleaseDiscardController }
  from '../../desktop/electron/release/release-discard-controller.ts';

const releaseId = randomUUID();
const candidate = randomUUID();
const pointer = Buffer.from(JSON.stringify({ schemaVersion: 1, releaseId,
  manifestSha256: 'a'.repeat(64) }) + '\n');
const request = { protocolVersion: 1, requestId: randomUUID(),
  action: 'release.recover', workspaceId: 'case-a', adopt: false,
  expectedPreviewDigest: null, clientToken: randomUUID() };
function fixture(changes = {}) {
  const calls = [];
  const status = [{ current: { releaseId, manifestSha256: 'a'.repeat(64) },
    versions: [releaseId, candidate], unclaimed: [candidate], issues: [] },
  { current: { releaseId, manifestSha256: 'a'.repeat(64) },
    versions: [releaseId, candidate], unclaimed: [candidate], issues: [] }];
  return { calls, controller: createReleaseDiscardController({
    store: { importContext: async () => ({ caseRoot: 'C:\\case' }) },
    withLock: async (_root, callback) => await callback({}),
    readPointer: async () => Buffer.from(pointer),
    statusJob: async () => status.shift(),
    recoverJob: async (input) => { calls.push(input); return {
      pointerRepaired: false, current: { releaseId,
        manifestSha256: 'a'.repeat(64) }, actions: ['nothing-to-do'],
      unreferenced: [candidate] }; },
    ...changes,
  }) };
}

test('explicit discard leaves current pointer and version set unchanged', async () => {
  const { controller, calls } = fixture();
  const answer = await controller.discard(request, new AbortController().signal);
  assert.equal(answer.ok, true);
  assert.equal(answer.result.pointerRepaired, false);
  assert.deepEqual(answer.result.actions, ['nothing-to-do']);
  assert.deepEqual(calls, [{ workspaceId: 'case-a', adopt: false }]);
});

test('discard acknowledges removal of named staging while preserving current and both formed versions', async () => {
  const job = randomUUID();
  const published = { releaseId, manifestSha256: 'a'.repeat(64) };
  const { controller } = fixture({ recoverJob: async (input) => {
    assert.deepEqual(input, { workspaceId: 'case-a', adopt: false });
    return { pointerRepaired: false, current: published,
      actions: [`removed-staging:${job}`], unreferenced: [candidate] };
  } });
  const answer = await controller.discard(request, new AbortController().signal);
  assert.equal(answer.ok, true);
  assert.equal(answer.result.pointerRepaired, false);
  assert.deepEqual(answer.result.current, published);
  assert.deepEqual(answer.result.unreferenced, [candidate]);
});

test('discard refuses an altered pointer and a missing version after recovery', async () => {
  let reads = 0;
  const drift = fixture({ readPointer: async () => (++reads === 1
    ? pointer : Buffer.from(pointer.toString() + '\n')) });
  await assert.rejects(drift.controller.discard(request, new AbortController().signal),
    (error) => error.code === 'ISOLATION_REQUIRED');
  let statusReads = 0;
  const missing = fixture({ statusJob: async () => (++statusReads === 1
    ? { current: { releaseId, manifestSha256: 'a'.repeat(64) },
      versions: [releaseId, candidate], unclaimed: [candidate], issues: [] }
    : { current: null, versions: [], unclaimed: [], issues: [] }) });
  await assert.rejects(missing.controller.discard(request, new AbortController().signal),
    (error) => error.code === 'ISOLATION_REQUIRED');
});
