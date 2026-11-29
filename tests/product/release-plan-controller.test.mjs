import assert from 'node:assert/strict';
import test from 'node:test';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES } from '../../desktop/shared/atomic-release-contract.ts';
import { releasePlanViewSchema } from '../../desktop/shared/release-actions-contract.ts';
import { blockedPlanFromReadiness, candidateBudget, createReleasePlanController,
  deriveReleasePlanDigest }
  from '../../desktop/electron/release/release-plan-controller.ts';
import { PublicationLockError } from '../../desktop/electron/release/publication-lock.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const DIGEST = 'a'.repeat(64);
const CASE = 'case-2026-001';
const request = { protocolVersion: 1, requestId: ID, action: 'release.plan',
  workspaceId: CASE, expectedPreviewDigest: DIGEST };
const ready = { ready: true, contextDigest: DIGEST, previewDigest: DIGEST,
  renderDigest: DIGEST, blockers: [] };
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);
const D = 'd'.repeat(64);
const FINAL_CONTEXT = 'e'.repeat(64);
const packageRef = { releaseId: ID, contextDigest: FINAL_CONTEXT, reportDigest: D,
  files: [{ name: 'documents/22222222-2222-4222-8222-222222222222.md', bytes: 20,
    sha256: B, identity: 'identity' },
  { name: 'safety-report.json', bytes: 30, sha256: C, identity: 'identity' }] };
const enginePlan = { releaseId: ID, sourcePlanDigest: B, indexDigest: C,
  reportDigest: D, candidateContentDigest: D, manifestDigest: D,
  materialByteSizes: [20, 10], reportBytes: 30, indexBytes: 40 };

test('a current recomputation cannot stand in for lawyer preview confirmation', () => {
  const plan = blockedPlanFromReadiness(ready);
  assert.deepEqual(plan, { publishable: false, releaseId: null, planDigest: null,
    provenance: null, blockers: ['PREVIEW_NOT_CONFIRMED'] });
  assert.ok(releasePlanViewSchema.safeParse(plan).success);
});

test('the caller must echo a shaped preview digest before Main considers release.plan', async () => {
  let reachedCase = false;
  const controller = createReleasePlanController({ caseController: {
    async withReleasePlanSnapshot() { reachedCase = true; throw Error('unexpected'); },
    async handle() { throw Error('unexpected'); },
  }, async planJob() { throw Error('unexpected'); } });
  for (const bad of [{ ...request, expectedPreviewDigest: null },
    { ...request, expectedPreviewDigest: 'bad' },
    (({ expectedPreviewDigest: _drop, ...rest }) => rest)(request)]) {
    const rejected = await controller.plan(bad, () => true);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.error.code, 'INVALID_REQUEST');
  }
  assert.equal(reachedCase, false);
});

test('the candidate budget reserves the report and index without changing the 512-file limit', () => {
  assert.deepEqual(candidateBudget(Array(510).fill(1), 1, 1), { ok: true });
  assert.deepEqual(candidateBudget([PUBLISH_MAX_FILE_BYTES], PUBLISH_MAX_FILE_BYTES,
    PUBLISH_MAX_FILE_BYTES), { ok: true });
  assert.deepEqual(candidateBudget(Array(511).fill(1), 1, 1),
    { ok: false, code: PUBLISH_STAGE_TOO_MANY_ENTRIES });
  assert.equal(510 + 2, PUBLISH_MAX_ENTRIES);
  for (const sizes of [[PUBLISH_MAX_FILE_BYTES + 1], [1]]) {
    const reportBytes = sizes[0] > PUBLISH_MAX_FILE_BYTES ? 1 : PUBLISH_MAX_FILE_BYTES + 1;
    assert.deepEqual(candidateBudget(sizes, reportBytes, 1),
      { ok: false, code: PUBLISH_STAGE_ENTRY_TOO_LARGE });
  }
  assert.deepEqual(candidateBudget([1], 1, PUBLISH_MAX_FILE_BYTES + 1),
    { ok: false, code: PUBLISH_STAGE_ENTRY_TOO_LARGE });
  assert.deepEqual(candidateBudget([Number.NaN], 1, 1),
    { ok: false, code: 'SENSITIVE_RELEASE_PLAN_INVALID' });
});

test('a verified witness and bound safe inputs issue a plan from the engine digests', async () => {
  const calls = [];
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot(input, callback) {
        calls.push(['snapshot', input]);
        return await callback({ readiness: ready,
          safeText: { ...packageRef, releaseId: input.releaseId },
          safePages: [{ sha256: B, bytes: 10, identity: 'page-id' }],
          renderDigest: DIGEST, finalContextDigest: FINAL_CONTEXT },
        new AbortController().signal);
      },
      async handle() { throw new Error('ready plan must not use a second case read'); },
    },
    async planJob(input) {
      calls.push(['worker', input]);
      return { ...enginePlan, releaseId: input.releaseId };
    },
  });
  const response = await controller.plan(request, () => true);
  assert.equal(response.ok, true);
  assert.equal(response.result.publishable, true);
  assert.ok(response.result.releaseId);
  assert.match(response.result.planDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(response.result.provenance,
    { sourcePlanDigest: B, indexDigest: C, reportDigest: D });
  assert.deepEqual(response.result.blockers, []);
  assert.deepEqual(response.result.materialFiles, [packageRef.files[0].name, `assets/${B}.png`]);
  for (const path of ['documents/原案名称.md', 'assets/原图.png', '../内部映射.json']) {
    assert.equal(releasePlanViewSchema.safeParse({ ...response.result, materialFiles: [path] }).success, false);
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1].workspaceId, CASE);
  assert.equal(calls[0][1].releaseId, response.result.releaseId);
  assert.equal(calls[1][1].releaseId, response.result.releaseId);
  assert.equal(calls[1][1].safeText.releaseId, response.result.releaseId);
  assert.ok(!('safeText' in response.result));
  const issued = { workspaceId: CASE, releaseId: response.result.releaseId,
    planDigest: response.result.planDigest };
  const fresh = { readiness: ready, provenance: response.result.provenance };
  assert.equal(controller.peekFinalContextDigest(issued), FINAL_CONTEXT);
  controller.consumeInLock(issued, fresh);
  assert.throws(() => controller.consumeInLock(issued, fresh),
    { code: 'SENSITIVE_RELEASE_PLAN_STALE' }, 'one credential is used once');
  assert.throws(() => controller.peekFinalContextDigest(issued),
    { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
});

test('a caller preview digest that differs from the verified disk witness issues no plan', async () => {
  let jobStarted = false;
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot(input, callback) {
        return await callback({ readiness: ready,
          safeText: { ...packageRef, releaseId: input.releaseId },
          safePages: [{ sha256: B, bytes: 10, identity: 'page-id' }],
          renderDigest: DIGEST, finalContextDigest: FINAL_CONTEXT },
        new AbortController().signal);
      },
      async handle() { throw Error('unexpected'); },
    },
    async planJob() { jobStarted = true; return enginePlan; },
  });
  const response = await controller.plan({ ...request, expectedPreviewDigest: B }, () => true);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'SENSITIVE_RELEASE_PLAN_STALE');
  assert.equal(jobStarted, false);
});

test('missing durable witness reports named blockers without starting a plan job', async () => {
  let started = false;
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot() { throw new PublicationLockError(['PREVIEW_NOT_CONFIRMED']); },
      async handle(raw) { return { protocolVersion: 1, requestId: raw.requestId,
        ok: true, result: { ...ready, ready: false,
          blockers: ['UNDECIDED', 'PREVIEW_NOT_CONFIRMED'] } }; },
    },
    async planJob() { started = true; return enginePlan; },
  });
  const response = await controller.plan(request, () => true);
  assert.equal(response.ok, true);
  assert.deepEqual(response.result.blockers, ['UNDECIDED', 'PREVIEW_NOT_CONFIRMED']);
  assert.equal(response.result.planDigest, null);
  assert.equal(started, false);
});

test('plan rejects a legal safe page over the publisher budget before worker access', async () => {
  let started = false;
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot(input, callback) {
        return await callback({ readiness: ready,
          safeText: { ...packageRef, releaseId: input.releaseId },
          safePages: [{ sha256: B, bytes: PUBLISH_MAX_FILE_BYTES + 1,
            identity: 'page-id' }], renderDigest: DIGEST,
          finalContextDigest: FINAL_CONTEXT }, new AbortController().signal);
      },
      async handle() { throw new Error('unexpected'); },
    },
    async planJob() { started = true; return enginePlan; },
  });
  const response = await controller.plan(request, () => true);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, PUBLISH_STAGE_ENTRY_TOO_LARGE);
  assert.equal(started, false);
});

test('a safe package from another final region context cannot issue a plan', async () => {
  let started = false;
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot(input, callback) {
        return await callback({ readiness: ready,
          safeText: { ...packageRef, releaseId: input.releaseId },
          safePages: [{ sha256: B, bytes: 10, identity: 'page-id' }],
          renderDigest: DIGEST, finalContextDigest: B },
        new AbortController().signal);
      },
      async handle(raw) { return { protocolVersion: 1, requestId: raw.requestId,
        ok: true, result: { ...ready, ready: false,
          blockers: ['PREVIEW_NOT_CONFIRMED'] } }; },
    },
    async planJob() { started = true; return enginePlan; },
  });
  const response = await controller.plan(request, () => true);
  assert.equal(response.ok, true);
  assert.deepEqual(response.result.blockers, ['IMAGE_STALE']);
  assert.equal(response.result.releaseId, null);
  assert.equal(started, false);
});

test('plan digest binds the case, release, preview, context, image and engine plans', () => {
  const base = { workspaceId: CASE, releaseId: ID, readiness: ready,
    provenance: { sourcePlanDigest: B, indexDigest: C, reportDigest: D } };
  const digest = deriveReleasePlanDigest(base);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(digest, deriveReleasePlanDigest(base));
  for (const variant of [
    { ...base, workspaceId: 'case-2026-002' },
    { ...base, releaseId: '33333333-3333-4333-8333-333333333333' },
    { ...base, readiness: { ...ready, contextDigest: B } },
    { ...base, readiness: { ...ready, previewDigest: B } },
    { ...base, readiness: { ...ready, renderDigest: B } },
    { ...base, provenance: { ...base.provenance, sourcePlanDigest: C } },
    { ...base, provenance: { ...base.provenance, indexDigest: B } },
    { ...base, provenance: { ...base.provenance, reportDigest: B } },
  ]) assert.notEqual(deriveReleasePlanDigest(variant), digest);
});

test('a changed plan invalidates its issued credential even if old facts later return', async () => {
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot(input, callback) {
        return await callback({ readiness: ready,
          safeText: { ...packageRef, releaseId: input.releaseId },
          safePages: [{ sha256: B, bytes: 10, identity: 'page-id' }],
          renderDigest: DIGEST, finalContextDigest: FINAL_CONTEXT },
        new AbortController().signal);
      },
      async handle() { throw Error('unexpected'); },
    },
    async planJob(input) { return { ...enginePlan, releaseId: input.releaseId }; },
  });
  const response = await controller.plan(request, () => true);
  assert.equal(response.ok, true);
  const credential = { workspaceId: CASE, releaseId: response.result.releaseId,
    planDigest: response.result.planDigest };
  assert.throws(() => controller.peekFinalContextDigest({ ...credential,
    workspaceId: 'case-2026-002' }), { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  assert.throws(() => controller.peekFinalContextDigest({ ...credential,
    planDigest: B }), { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  const original = { readiness: ready, provenance: response.result.provenance };
  assert.throws(() => controller.consumeInLock(credential, {
    ...original, readiness: { ...ready, previewDigest: B },
  }), { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  assert.throws(() => controller.consumeInLock(credential, original),
    { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  const afterRestart = createReleasePlanController({ caseController: {},
    async planJob() { throw Error('unexpected'); } });
  assert.throws(() => afterRestart.consumeInLock(credential, original),
    { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
});

test('a stale or malformed worker receipt never becomes a publishable plan', async () => {
  async function run(receipt) {
    const controller = createReleasePlanController({
      caseController: {
        async withReleasePlanSnapshot(input, callback) {
          return await callback({ readiness: ready,
            safeText: { ...packageRef, releaseId: input.releaseId },
            safePages: [{ sha256: B, bytes: 10, identity: 'page-id' }],
            renderDigest: DIGEST, finalContextDigest: FINAL_CONTEXT },
          new AbortController().signal);
        },
        async handle() { throw Error('unexpected'); },
      },
      async planJob(input) { return { ...receipt, releaseId: receipt.releaseId ?? input.releaseId }; },
    });
    return await controller.plan(request, () => true);
  }
  const changedSource = await run({ ...enginePlan, releaseId: null,
    materialByteSizes: [20, 11] });
  assert.equal(changedSource.ok, false);
  assert.equal(changedSource.error.code, 'SENSITIVE_RELEASE_PLAN_STALE');
  const malformed = await run({ ...enginePlan, releaseId: null,
    indexDigest: 'not-a-digest' });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error.code, 'INVALID_RESPONSE');
});

test('a changed preview witness is a named blocked plan, never a new credential', async () => {
  const controller = createReleasePlanController({
    caseController: {
      async withReleasePlanSnapshot() { throw new PublicationLockError(['PREVIEW_STALE']); },
      async handle(raw) { return { protocolVersion: 1, requestId: raw.requestId,
        ok: true, result: { ...ready, ready: false,
          blockers: ['PREVIEW_NOT_CONFIRMED', 'IMAGE_STALE'] } }; },
    },
    async planJob() { throw Error('unexpected'); },
  });
  const response = await controller.plan(request, () => true);
  assert.equal(response.ok, true);
  assert.deepEqual(response.result.blockers, ['PREVIEW_STALE', 'IMAGE_STALE']);
  assert.equal(response.result.releaseId, null);
});
