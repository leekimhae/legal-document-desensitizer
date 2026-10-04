import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { pointerBytes } from '../../desktop/electron/release/release-pointer-intent.ts';
import { createReleaseRollbackController }
  from '../../desktop/electron/release/release-rollback-controller.ts';

const current = { releaseId: randomUUID(), manifestSha256: 'a'.repeat(64) };
const target = { releaseId: randomUUID(), manifestSha256: 'b'.repeat(64) };
const request = { protocolVersion: 1, requestId: randomUUID(),
  action: 'release.rollback', workspaceId: 'case-a', releaseId: target.releaseId,
  clientToken: randomUUID() };

async function fixture(t, { initialTarget = false, errorAfterSwitch = false } = {}) {
  const disk = await releaseIntentFixture(t);
  const manifest = Buffer.from(JSON.stringify({ releaseId: target.releaseId }) + '\n');
  target.manifestSha256 = disk.sha(manifest);
  await mkdir(join(disk.publishRoot, 'versions', target.releaseId));
  await writeFile(join(disk.publishRoot, 'versions', target.releaseId, 'manifest.json'), manifest);
  const calls = [];
  let pointer = initialTarget ? target : current;
  await writeFile(join(disk.publishRoot, 'current.json'), pointerBytes(pointer));
  return { calls, controller: createReleaseRollbackController({
    store: disk.store,
    withLock: async (_root, callback) => await callback(disk.broker),
    observePointer: async () => pointer,
    rollbackJob: async (input) => {
      calls.push(input);
      pointer = target;
      await writeFile(join(disk.publishRoot, 'current.json'), pointerBytes(target));
      if (errorAfterSwitch) throw Error('worker disappeared after switch');
      return { current: target, previousReleaseId: current.releaseId };
    },
  }) };
}

test('rollback switches only to the selected version and re-reads the pointer', async t => {
  const { controller, calls } = await fixture(t);
  const answer = await controller.rollback(request, new AbortController().signal);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.result, { current: target,
    previousReleaseId: current.releaseId });
  assert.deepEqual(calls, [{ workspaceId: 'case-a', releaseId: target.releaseId }]);
});

test('same rollback intent replays after the target became current', async t => {
  const { controller, calls } = await fixture(t);
  const first = await controller.rollback(request, new AbortController().signal);
  const repeated = await controller.rollback({ ...request, requestId: randomUUID() },
    new AbortController().signal);
  assert.equal(repeated.ok, true);
  assert.deepEqual(repeated.result, first.result);
  assert.equal(calls.length, 1);
  assert.equal(controller.wasApplied(first), true);
  assert.equal(controller.wasApplied(repeated), false, 'a replay must preserve current grants');
});

test('rollback refuses a current target and isolates an uncertain switch', async t => {
  const same = await fixture(t, { initialTarget: true });
  await assert.rejects(same.controller.rollback(request, new AbortController().signal),
    (error) => error.code === 'SENSITIVE_PUBLISH_ALREADY_CURRENT');
  assert.equal(same.calls.length, 0);

  const changed = await fixture(t, { errorAfterSwitch: true });
  await assert.rejects(changed.controller.rollback(request, new AbortController().signal),
    (error) => error.code === 'ISOLATION_REQUIRED');
});
