import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createReleasePlanController }
  from '../../desktop/electron/release/release-plan-controller.ts';
import { createReleaseController }
  from '../../desktop/electron/release/release-controller.ts';
import { runPublicationInLock }
  from '../../desktop/electron/release/publication-lock.ts';
import { cleanupReleasePlanJob }
  from '../../desktop/electron/release/plan-job-cleanup.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';

// No application, Native broker, package or output tree is created. Node's
// TypeScript stripping loads the real lock, cleanup helper and controllers.

const CASE = 'case-priority';
const DIGEST = 'a'.repeat(64);
const CONTEXT = 'b'.repeat(64);
const REPORT = 'c'.repeat(64);
const JOB = '11111111-2222-4333-8444-555555555555';
const ready = { ready: true, contextDigest: DIGEST, previewDigest: DIGEST,
  renderDigest: DIGEST, blockers: [] };
const request = () => ({ protocolVersion: 1, requestId: randomUUID(),
  action: 'release.plan', workspaceId: CASE, expectedPreviewDigest: DIGEST });

function fixture(onCleanup = () => {}, cleanupFails = true) {
  const facts = { cleanupEntered: false, removeAttempted: false, plans: 0 };
  const caseRoot = join(tmpdir(), 'wb04a-pure-uncreated-case');
  const packagePath = join(caseRoot, '02_解析中间产物', JOB, 'publish-safe-text');
  const broker = {
    async inspect(path) {
      return { directory: true, identity: path === caseRoot ? 'case-id' : 'job-id' };
    },
    async remove() {
      facts.removeAttempted = true;
      if (cleanupFails) throw Error('simulated removal refusal');
    },
  };
  const caseController = {
    async handle() { throw Error('failed cleanup must not trigger a readiness fallback'); },
    async withReleasePlanSnapshot(input, callback) {
      const prepared = { safeText: { releaseId: input.releaseId,
        contextDigest: CONTEXT, reportDigest: REPORT, packagePath, jobIdentity: 'job-id',
        files: [{ name: 'documents/22222222-2222-4222-8222-222222222222.md', bytes: 20 },
          { name: 'safety-report.json', bytes: 30 }] }, manifest: { renderDigest: DIGEST } };
      return await runPublicationInLock({
        withLock: async (inside) => await inside(broker),
        verifyPreviewWitnessInLock: async () => ({ expectedPreviewDigest: DIGEST }),
        readinessInLock: async () => ready,
        prepareInLock: async () => prepared,
        bindPagesInLock: async () => [],
        beforePublishInLock: async () => {},
        cleanupPreparedInLock: async (sameBroker, current) => {
          facts.cleanupEntered = true;
          onCleanup();
          await cleanupReleasePlanJob(sameBroker, caseRoot, current.safeText);
        },
      }, async (snapshot) => await callback({ ...snapshot, finalContextDigest: CONTEXT },
        new AbortController().signal));
    },
  };
  const planJob = async (input) => {
    facts.plans++;
    return { releaseId: input.releaseId, sourcePlanDigest: DIGEST, indexDigest: CONTEXT,
      reportDigest: REPORT, candidateContentDigest: DIGEST, manifestDigest: DIGEST,
      materialByteSizes: [20], reportBytes: 30, indexBytes: 40 };
  };
  const store = { async importContext(workspaceId) {
    assert.equal(workspaceId, CASE);
    return { caseRoot, publishRoot: join(caseRoot, 'published') };
  } };
  return { facts, caseController, planJob, store };
}

function assertCleanupRan(facts) {
  assert.deepEqual(facts, { cleanupEntered: true, removeAttempted: true, plans: 1 });
}

test('a plan cleanup refusal retains its isolation error while the caller remains current', async () => {
  const f = fixture();
  const controller = createReleasePlanController(f);
  const response = await controller.plan(request(), () => true);
  assertCleanupRan(f.facts);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'ISOLATION_REQUIRED');
});

test('a concurrent outer cancellation cannot disguise a failed plan cleanup as cancelled', async () => {
  const outer = new AbortController();
  const f = fixture(() => outer.abort());
  const controller = createReleasePlanController(f);
  const response = await controller.plan(request(), () => true, outer.signal);
  assertCleanupRan(f.facts);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'ISOLATION_REQUIRED');
});

test('a retired renderer cannot hide a failed plan cleanup from the outer release controller', async () => {
  let alive = true;
  const f = fixture(() => { alive = false; });
  const controller = createReleasePlanController(f);
  const response = await controller.plan(request(), () => alive);
  assertCleanupRan(f.facts);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'ISOLATION_REQUIRED');
});

test('an ordinary cancellation remains cancellable after the prepared job was removed', async () => {
  const outer = new AbortController();
  const f = fixture(() => outer.abort(), false);
  const controller = createReleasePlanController(f);
  const response = await controller.plan(request(), () => true, outer.signal);
  assertCleanupRan(f.facts);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'CANCELLED');
});

for (const retired of [false, true]) {
  test(`failed plan cleanup closes reclaim even when ${retired ? 'the renderer retires' : 'the release is cancelled'}`, async () => {
    let alive = true, release;
    const f = fixture(() => {
      if (retired) alive = false;
      else release.cancelActive();
    });
    const session = new CaseSessionRegistry();
    await session.settle(CASE);
    release = createReleaseController({ ...f, session,
      installRoot: 'unused', recoveryRoot: 'unused',
      statusJob: async () => { throw Error('plan must not start an inspector'); } });
    const response = await release.handle(request(), () => alive);
    const reclaimed = await release.reclaim();
    assertCleanupRan(f.facts);
    assert.deepEqual({ code: response.error?.code, reclaimed }, {
      code: retired ? 'FORBIDDEN' : 'ISOLATION_REQUIRED', reclaimed: false,
    });
  });
}
