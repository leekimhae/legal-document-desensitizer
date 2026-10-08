import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createReleaseController } from '../../desktop/electron/release/release-controller.ts';
import { SidecarError } from '../../desktop/electron/sidecar/supervisor.ts';

const workspaceId = randomUUID(), releaseId = randomUUID(), manifestSha256 = 'a'.repeat(64);
const request = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId, action, ...extra });
const grantRequest = () => request('access.grant', { ttlMs: 10_000, clientToken: randomUUID() });
const path = (id) => `versions/${releaseId}/documents/${id}.md`;
const readRequest = (grantId, documentId) => request('access.read', { grantId, path: path(documentId) });
function fixture(extra) {
  return createReleaseController({ store: {}, installRoot: '.', recoveryRoot: '.',
    session: { snapshot: () => ({ state: 'open', workspaceId, generation: 1 }), sameEpoch: () => true },
    caseController: {}, accessIssue: async () => ({ releaseId, manifestSha256 }), ...extra });
}

for (const kind of ['thrown cleanup failure', 'returned cleanup failure']) {
  test(`closed release session aborts an existing material lease after ${kind}`, async (t) => {
    const documentId = randomUUID(), failedId = randomUUID();
    let entered, stopped;
    const started = new Promise((done) => { entered = done; });
    const ended = new Promise((done) => { stopped = done; });
    const controller = fixture({
      statusJob: async () => { throw new SidecarError('PATH_RECOVERY'); },
      accessRead: async (input, signal) => {
        if (input.path.endsWith(`${failedId}.md`)) throw new SidecarError('ISOLATION_REQUIRED');
        entered();
        await new Promise((done) => {
          if (signal.aborted) done(); else signal.addEventListener('abort', done, { once: true });
        });
        stopped(); throw new SidecarError('CANCELLED');
      },
    });
    const granted = await controller.handle(grantRequest(), () => true);
    assert.equal(granted.ok, true);
    const reading = controller.handle(readRequest(granted.result.grantId, documentId), () => true);
    t.after(async () => { controller.cancelActive(); await reading; });
    await started;
    const failure = await controller.handle(kind === 'thrown cleanup failure'
      ? request('release.status') : readRequest(granted.result.grantId, failedId), () => true);
    assert.equal(failure.ok, false);
    assert.equal(failure.error.code, kind === 'thrown cleanup failure' ? 'PATH_RECOVERY' : 'ISOLATION_REQUIRED');
    assert.equal(await Promise.race([ended.then(() => true), delay(1000).then(() => false)]), true,
      'session blocked new requests but left the existing Agent read alive');
    assert.equal((await reading).ok, false);
  });
}

test('an authority issue already in flight cannot create a lease after the session closes', async (t) => {
  let finishIssue, entered;
  let issueCalls = 0;
  const started = new Promise((done) => { entered = done; });
  const held = new Promise((done) => { finishIssue = done; });
  const controller = fixture({ accessIssue: async () => { issueCalls++; entered(); return await held; },
    statusJob: async () => { throw new SidecarError('PATH_RECOVERY'); } });
  const pending = controller.handle(grantRequest(), () => true);
  t.after(async () => { controller.cancelActive(); finishIssue({ releaseId, manifestSha256 }); await pending; });
  await started;
  const failed = await controller.handle(request('release.status'), () => true);
  assert.equal(failed.error.code, 'PATH_RECOVERY');
  finishIssue({ releaseId, manifestSha256 });
  const granted = await pending;
  assert.equal(granted.ok, false, 'grant was issued after the session became unsafe');
  assert.equal(granted.error.code, 'PATH_REVOKED');
  assert.equal((await controller.handle(grantRequest(), () => true)).ok, false,
    'an unsafe session must also refuse a new authority issue');
  assert.equal(issueCalls, 1, 'the refused request must not call the authority again');
});
