import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { pointerBytes } from '../../desktop/electron/release/release-pointer-intent.ts';
import { createReleaseRollbackController }
  from '../../desktop/electron/release/release-rollback-controller.ts';
import { createReleaseAccessController }
  from '../../desktop/electron/release/release-access-controller.ts';

const current = { releaseId: randomUUID(), manifestSha256: 'a'.repeat(64) };
const target = { releaseId: randomUUID(), manifestSha256: 'b'.repeat(64) };
const request = { protocolVersion: 1, requestId: randomUUID(),
  action: 'release.rollback', workspaceId: 'case-a', releaseId: target.releaseId,
  clientToken: randomUUID() };

async function fixture(t, { initialTarget = false, errorAfterSwitch = false } = {}) {
  const disk = await releaseIntentFixture(t);
  for (const version of [target, current]) {
    const manifest = Buffer.from(JSON.stringify({ releaseId: version.releaseId }) + '\n');
    version.manifestSha256 = disk.sha(manifest);
    await mkdir(join(disk.publishRoot, 'versions', version.releaseId));
    await writeFile(join(disk.publishRoot, 'versions', version.releaseId, 'manifest.json'), manifest);
  }
  const calls = [];
  let pointer = initialTarget ? target : current;
  await writeFile(join(disk.publishRoot, 'current.json'), pointerBytes(pointer));
  return { calls, publishRoot: disk.publishRoot, controller: createReleaseRollbackController({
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

test('V2 rollback preserves both version manifests and a live V2 grant cannot read its old material', async t => {
  const { controller, publishRoot } = await fixture(t);
  const pointer = join(publishRoot, 'current.json');
  const manifest = id => readFile(join(publishRoot, 'versions', id, 'manifest.json'));
  const manifests = await Promise.all([manifest(current.releaseId), manifest(target.releaseId)]);
  const documentId = randomUUID();
  let reads = 0;
  const access = createReleaseAccessController({ now: () => 1000,
    issue: async () => JSON.parse(await readFile(pointer, 'utf8')),
    read: async ({ releaseId }) => {
      reads++;
      const heading = releaseId === current.releaseId ? 'V2' : 'V1';
      return { headingOrigin: 'markdown', material: { documentId, path: `documents/${documentId}.md`,
        digest: 'a'.repeat(64), byteSize: 6, heading, paragraphs: ['合成'] } };
    },
  });
  const signal = new AbortController().signal;
  const envelope = action => ({ protocolVersion: 1, workspaceId: request.workspaceId,
    action, requestId: randomUUID() });
  const grant = async () => (await access.grant({ ...envelope('access.grant'), ttlMs: 5000,
    clientToken: randomUUID() }, signal)).result;
  const material = grant => ({ ...envelope('access.read'), grantId: grant.grantId,
    path: `versions/${grant.releaseId}/documents/${documentId}.md` });
  const old = await grant();
  assert.equal(old.releaseId, current.releaseId);
  assert.equal((await access.read(material(old), signal)).result.material.heading, 'V2');
  const rolledBack = await controller.rollback(request, signal);
  assert.equal(rolledBack.ok, true);
  assert.equal(controller.wasApplied(rolledBack), true);
  access.publicationChanged(); // Same successful-switch notification as the Main dispatcher.
  assert.deepEqual(await readFile(pointer), pointerBytes(target));
  assert.deepEqual(await Promise.all([manifest(current.releaseId), manifest(target.releaseId)]), manifests);
  const refused = await access.read(material(old), signal);
  assert.deepEqual(Object.keys(refused).sort(), ['error', 'ok', 'protocolVersion', 'requestId']);
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'PUBLICATION_CHANGED');
  assert.equal(reads, 1, 'old authorization must fail before the material reader');

  const fresh = await grant();
  assert.equal(fresh.releaseId, target.releaseId);
  assert.equal((await access.read(material(fresh), signal)).result.material.heading, 'V1');
  access.invalidateAll();
  assert.equal(await access.reclaim(), true);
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
