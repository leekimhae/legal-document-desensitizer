import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { observePublishedPointer } from '../../desktop/electron/release/release-publish-controller.ts';
import { createReleasePlanController } from '../../desktop/electron/release/release-plan-controller.ts';
import { createReleasePublishController } from '../../desktop/electron/release/release-publish-controller.ts';
import { pointerBytes } from '../../desktop/electron/release/release-pointer-intent.ts';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';

const RELEASE = '11111111-1111-4111-8111-111111111111';
const DIGEST = 'a'.repeat(64);
const CASE = 'case-2026-001';
const FINAL_CONTEXT = 'e'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);
const D = 'd'.repeat(64);

async function publishFixture(t, { changedPreview = false, changedPlan = false,
  outcomeState = 'complete', pointerMismatch = false,
  malformedPlan = false, failBeforeWriteOnce = false } = {}) {
  const disk = await releaseIntentFixture(t);
  const events = [];
  const readiness = { ready: true, contextDigest: DIGEST,
    previewDigest: DIGEST, renderDigest: DIGEST, blockers: [] };
  const packageFor = (releaseId) => ({ releaseId, contextDigest: FINAL_CONTEXT,
    reportDigest: D, files: [
      { name: `documents/${RELEASE}.md`, bytes: 20, sha256: B, identity: 'text-id' },
      { name: 'safety-report.json', bytes: 30, sha256: C, identity: 'report-id' },
    ] });
  const planJob = async (input) => {
    events.push('plan-job');
    return { releaseId: input.releaseId, sourcePlanDigest: changedPlan &&
      events.filter((event) => event === 'plan-job').length > 1 ? C : B,
    indexDigest: C, reportDigest: D, candidateContentDigest: D, manifestDigest: DIGEST, materialByteSizes: [20],
    reportBytes: 30, indexBytes: malformedPlan &&
      events.filter((event) => event === 'plan-job').length > 1 ? -1 : 40 };
  };
  const plan = createReleasePlanController({ caseController: {
    async withReleasePlanSnapshot(input, callback) {
      return await callback({ readiness, safeText: packageFor(input.releaseId),
        safePages: [], renderDigest: DIGEST, finalContextDigest: FINAL_CONTEXT },
      new AbortController().signal);
    },
    async handle() { throw Error('unexpected'); },
  }, planJob });
  const planned = await plan.plan({ protocolVersion: 1, requestId: RELEASE,
    action: 'release.plan', workspaceId: CASE,
    expectedPreviewDigest: DIGEST }, () => true);
  assert.equal(planned.ok, true);
  const request = { protocolVersion: 1, requestId: RELEASE,
    action: 'release.publish', workspaceId: CASE,
    releaseId: planned.result.releaseId, planDigest: planned.result.planDigest,
    expectedPreviewDigest: DIGEST, reviewer: '律师', clientToken: RELEASE };
  const caseController = {
    async withReleasePointerScope(workspaceId, operation) {
      assert.equal(workspaceId, CASE);
      return await operation({ broker: disk.broker, workspaceId, signal: new AbortController().signal });
    },
    async withPublicationLock(input, publish, observe, preflight, scope) {
      assert.equal(scope.broker, disk.broker);
      events.push('case-lock');
      assert.equal(input.expectedContextDigest, FINAL_CONTEXT);
      const snapshot = { readiness: changedPreview
        ? { ...readiness, previewDigest: B } : readiness,
      safeText: packageFor(input.releaseId), safePages: [], renderDigest: DIGEST };
      await preflight(snapshot, new AbortController().signal);
      events.push('preflight-done');
      const value = await publish(snapshot, new AbortController().signal);
      events.push('publish-done');
      if (outcomeState === 'indeterminate') return { state: 'indeterminate',
        releaseId: input.releaseId, callback: { kind: 'returned', value },
        observedPointer: null };
      assert.equal(typeof observe, 'function');
      return { state: 'complete', releaseId: input.releaseId, value,
        observedPointer: pointerMismatch
          ? { ...value.current, manifestSha256: B } : value.current };
    },
  };
  const controller = createReleasePublishController({ store: disk.store, caseController,
    plan, planJob, publishJob: async (input) => {
      events.push('publish-job');
      if (failBeforeWriteOnce) { failBeforeWriteOnce = false; throw Error('not started'); }
      await writeFile(join(disk.publishRoot, 'current.json'), pointerBytes({
        releaseId: input.releaseId, manifestSha256: DIGEST }));
      return { current: { releaseId: input.releaseId,
        manifestSha256: DIGEST }, reached: [] };
    } });
  return { controller, request, events, plan };
}

test('publish rederives and consumes an issued plan before starting the writer', async t => {
  const f = await publishFixture(t);
  const answer = await f.controller.publish(f.request, new AbortController().signal);
  assert.equal(answer.ok, true);
  assert.deepEqual(f.events, ['plan-job', 'case-lock', 'plan-job',
    'preflight-done', 'publish-job', 'publish-done']);
  await assert.rejects(() => f.controller.publish({ ...f.request,
    requestId: randomUUID(), clientToken: randomUUID() }, new AbortController().signal),
  { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
});

test('same publication intent replays its first business result without publishing again', async t => {
  const f = await publishFixture(t);
  const first = await f.controller.publish(f.request, new AbortController().signal);
  const repeated = await f.controller.publish({ ...f.request, requestId: randomUUID() },
    new AbortController().signal);
  assert.equal(repeated.ok, true);
  assert.deepEqual(repeated.result, first.result);
  assert.equal(f.events.filter(event => event === 'publish-job').length, 1);
});

test('a proven not-applied intent can resume with its durable context after credentials are lost', async t => {
  const f = await publishFixture(t, { failBeforeWriteOnce: true });
  const interrupted = await f.controller.publish(f.request, new AbortController().signal);
  assert.equal(interrupted.ok, false);
  assert.equal(interrupted.error.code, 'ISOLATION_REQUIRED');
  f.plan.invalidateAll();
  const retried = await f.controller.publish({ ...f.request, requestId: randomUUID() },
    new AbortController().signal);
  assert.equal(retried.ok, true);
  assert.equal(f.events.filter(event => event === 'publish-job').length, 2);
});

test('changed preview or provenance fails before the external writer', async t => {
  for (const changed of [{ changedPreview: true }, { changedPlan: true },
    { malformedPlan: true }]) {
    const f = await publishFixture(t, changed);
    await assert.rejects(() => f.controller.publish(f.request,
      new AbortController().signal), changed.malformedPlan
      ? { code: 'INVALID_RESPONSE' } : { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
    assert.equal(f.events.includes('publish-job'), false);
  }
});

test('a missing independently observed pointer remains indeterminate', async t => {
  const f = await publishFixture(t, { outcomeState: 'indeterminate' });
  const answer = await f.controller.publish(f.request, new AbortController().signal);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'ISOLATION_REQUIRED');
});

test('a mismatched independent pointer cannot turn a worker receipt into success', async t => {
  const f = await publishFixture(t, { pointerMismatch: true });
  const answer = await f.controller.publish(f.request, new AbortController().signal);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'ISOLATION_REQUIRED');
});

test('pointer observer reads native-bound current.json rather than a worker receipt', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb04-pointer-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  const store = { async importContext() { return { publishRoot: root }; } };
  const reads = [];
  const broker = {
    async inspect(path) { assert.equal(path, root); return { directory: true, identity: 'root-id' }; },
    async read(path, check) {
      reads.push({ path, check });
      return await readFile(path);
    },
  };
  assert.equal(await observePublishedPointer(store, broker, 'case-1'), null,
    'missing current.json does not prove publication');
  const pointer = join(root, 'current.json');
  await writeFile(pointer, JSON.stringify({ schemaVersion: 1,
    releaseId: null, manifestSha256: null }));
  assert.equal(await observePublishedPointer(store, broker, 'case-1'), null);
  await writeFile(pointer, JSON.stringify({ schemaVersion: 1,
    releaseId: RELEASE, manifestSha256: DIGEST }));
  assert.deepEqual(await observePublishedPointer(store, broker, 'case-1'),
    { releaseId: RELEASE, manifestSha256: DIGEST });
  assert.deepEqual(reads.at(-1), { path: pointer,
    check: { anchor: root, anchorIdentity: 'root-id', maxBytes: 4096 } });
  await writeFile(pointer, JSON.stringify({ schemaVersion: 1,
    releaseId: RELEASE, manifestSha256: null }));
  await assert.rejects(() => observePublishedPointer(store, broker, 'case-1'),
    { code: 'PATH_CHANGED' });
});
