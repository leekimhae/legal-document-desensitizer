import assert from 'node:assert/strict';
import test from 'node:test';
import { createCaseController } from '../../desktop/electron/case/case-controller.ts';

const CASE = '11111111-1111-4111-8111-111111111111';
const RELEASE = '22222222-2222-4222-8222-222222222222';
const DIGEST = 'a'.repeat(64);

test('production CaseController cannot enter publisher callback without a durable witness verifier',
  async () => {
    const calls = [];
    const controller = createCaseController({
      store: { async importContext(workspaceId) {
        calls.push(['case', workspaceId]);
        return { caseRoot: 'C:\\unread-case' };
      } },
      session: { permits: () => true,
        snapshot: () => ({ workspaceId: CASE, epoch: 1, state: 'open' }),
        sameEpoch: () => true },
      installRoot: 'C:\\unused-install', recoveryRoot: 'C:\\unused-recovery',
      scanTimeoutMs: 60_000,
    });
    assert.equal(typeof controller.withPublicationLock, 'function');
    let published = false;
    let pointerObserved = false;
    await assert.rejects(controller.withPublicationLock({ workspaceId: CASE,
      releaseId: RELEASE, expectedContextDigest: DIGEST }, async () => {
      published = true;
      return { current: { releaseId: RELEASE, manifestSha256: DIGEST } };
    }, async () => {
      pointerObserved = true;
      return null;
    }), (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && error.blockers?.includes('PREVIEW_NOT_CONFIRMED'));
    assert.equal(published, false);
    assert.equal(pointerObserved, false);
    assert.deepEqual(calls, [['case', CASE]]);
  });
