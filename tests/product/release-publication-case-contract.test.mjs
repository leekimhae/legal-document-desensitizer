import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCaseController } from '../../desktop/electron/case/case-controller.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';

const RELEASE = '22222222-2222-4222-8222-222222222222';
const DIGEST = 'a'.repeat(64);

test('production CaseController cannot enter publisher callback without a durable witness verifier',
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-missing-witness-'));
    t.after(async () => { await rm(root, { recursive: true, force: true }); });
    const internal = join(root, 'internal'), publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    const actualStore = new WorkspaceStore(internal, '0.1.0');
    const { workspaceId } = await actualStore.create(publication, '合成见证缺失');
    const calls = [];
    const controller = createCaseController({
      store: { async businessContext(workspaceId) {
        calls.push(['case', workspaceId]);
        return await actualStore.businessContext(workspaceId);
      } },
      session: { permits: () => true,
        snapshot: () => ({ workspaceId, epoch: 1, state: 'open' }),
        sameEpoch: () => true },
      installRoot: 'C:\\unused-install', recoveryRoot: 'C:\\unused-recovery',
      scanTimeoutMs: 60_000,
    });
    assert.equal(typeof controller.withPublicationLock, 'function');
    let published = false;
    let pointerObserved = false;
    await assert.rejects(controller.withPublicationLock({ workspaceId,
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
    assert.deepEqual(calls, [['case', workspaceId]]);
  });
