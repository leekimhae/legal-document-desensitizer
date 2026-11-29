import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { activatedPublicationV2Fixture } from './fixtures/activated-publication-v2-fixture.mjs';
import { pointerBytes } from '../../desktop/electron/release/release-pointer-intent.ts';
import { CaseRefusal } from '../../desktop/electron/case/case-controller.ts';
import { EngineRefusal } from '../../desktop/electron/case/engine-session.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { SidecarError } from '../../desktop/electron/sidecar/supervisor.ts';
import { createReleaseController } from '../../desktop/electron/release/release-controller.ts';
import { PublicationLockError } from '../../desktop/electron/release/publication-lock.ts';
import { ReleasePlanCredentialError } from '../../desktop/electron/release/release-plan-controller.ts';
import { SENSITIVE_RECOVERY_WARNING_FACTS, renderRecoveryWarning } from '../../desktop/shared/sensitive-contract.ts';
import { releaseErrorMessages } from '../../desktop/shared/release-contract.ts';

const CASE = 'case-a';
const RELEASE = randomUUID();
const PREVIOUS = randomUUID();
const DIGEST = 'a'.repeat(64);
const view = { current: { releaseId: RELEASE, manifestSha256: 'a'.repeat(64) },
  versions: [RELEASE, PREVIOUS], unclaimed: [], issues: [] };

test('top-level recovery dispatch retains its worker between calls and awaits verified cleanup', async () => {
  let reclaimed = false, cleanup;
  const done = new Promise(resolve => { cleanup = resolve; });
  const facts = [...SENSITIVE_RECOVERY_WARNING_FACTS];
  const warning = { warningSha256: DIGEST, warningText: facts.map(fact => renderRecoveryWarning(1, 1)[fact]).join('\n'), facts, recordCount: 1, valueCount: 1 };
  let opens = 0, reads = 0;
  const { controller } = await fixture(async () => { reads++; return view; }, undefined, undefined, undefined, {
    recoveryOpen: async () => { opens++; return { warning, checkBinding: async () => {},
      confirm: async () => ({ grantId: 'd'.repeat(32), warningSha256: DIGEST }),
      run: async () => { throw Error('not requested'); }, cancel: () => {},
      reclaim: async () => { await done; reclaimed = true; return true; } }; }, recoveryReplay: async () => null,
  });
  assert.equal((await controller.handle(request('recovery.warning'), () => true)).ok, true);
  const confirmation = await controller.handle({ ...request('recovery.confirm'), actor: 'lawyer.01',
    warningSha256: DIGEST, warningText: warning.warningText }, () => true);
  assert.equal(confirmation.ok, true); assert.equal(opens, 1);
  assert.equal((await controller.handle(request(), () => true)).error.code, 'BUSY'); assert.equal(reads, 0);
  controller.cancelActive(); const draining = controller.reclaim();
  await new Promise(resolve => setTimeout(resolve, 25)); assert.equal(reclaimed, false);
  cleanup(); assert.equal(await draining, true);
  assert.equal((await controller.handle(request(), () => true)).ok, true);
});
test('audit dispatch waits for owned native cleanup and prevents an old-case response', async () => {
  let finish, started, observedSignal;
  const completion = new Promise(resolve => { finish = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  const { controller, session } = await fixture(async () => view, undefined, undefined, undefined, {
    auditVerify: async (_input, signal) => { observedSignal = signal; started(); await completion;
      return { ok: true, claims: { tokens: null, envelope: true, binding: true }, issues: [] }; },
  });
  const pending = controller.handle(request('audit.verify'), () => true); await ready;
  controller.cancelActive(); assert.equal(observedSignal.aborted, true);
  let drained = false; const reclaim = controller.reclaim().then(result => { drained = true; return result; });
  await new Promise(resolve => setTimeout(resolve, 25)); assert.equal(drained, false);
  await session.settle('case-other'); finish();
  assert.equal((await pending).error.code, 'FORBIDDEN'); assert.equal(await reclaim, true);
});
const request = (action = 'release.status', workspaceId = CASE) => ({
  protocolVersion: 1, requestId: randomUUID(), action, workspaceId,
});
async function fixture(statusJob, caseController = {
  handle: async () => { throw Error('plan only'); },
  withReleasePlanSnapshot: async () => { throw Error('plan only'); },
}, planJob = async () => { throw Error('plan only'); },
publishJob = async () => { throw Error('publish only'); }, accessJobs = {}) {
  const disk = await releaseIntentFixture();
  after(() => disk.cleanup());
  const session = new CaseSessionRegistry();
  await session.settle(CASE);
  const controller = createReleaseController({ store: disk.store, session, installRoot: 'unused',
    recoveryRoot: 'unused', caseController: {
      withReleasePointerScope: async (workspaceId, operation) => await operation({
        broker: disk.broker, workspaceId, signal: new AbortController().signal }),
      ...caseController },
    statusJob, planJob, publishJob, ...accessJobs });
  return { session, controller };
}

test('copy publish root waits for the clipboard and keeps both success and failure replies path-free', async t => {
  const { context, deps } = await activatedPublicationV2Fixture(t);
  const session = new CaseSessionRegistry();
  await session.settle(context.workspaceId);

  for (const succeeds of [true, false]) {
    const started = Promise.withResolvers();
    const write = Promise.withResolvers();
    const controller = createReleaseController({ ...deps, session, caseController: {},
      writeClipboardText(path) {
        started.resolve(path);
        return write.promise;
      } });
    const input = request('release.copy-publish-root', context.workspaceId);
    const reply = controller.handle(input, () => true);
    assert.equal(await Promise.race([started.promise, reply]), context.publishRoot);
    const pending = Symbol('clipboard pending');
    const nextTurn = new Promise(resolve => setImmediate(resolve, pending));
    assert.equal(await Promise.race([reply, nextTurn]), pending);

    if (succeeds) {
      write.resolve();
      assert.deepEqual(await reply, { protocolVersion: 1, requestId: input.requestId,
        ok: true, result: { copied: true } });
    } else {
      write.reject(new Error('Cannot write ' + context.publishRoot));
      assert.deepEqual(await reply, { protocolVersion: 1, requestId: input.requestId,
        ok: false, error: { code: 'INTERNAL_ERROR', message: releaseErrorMessages.INTERNAL_ERROR } });
    }
  }
});

test('release.status reads the current and unclaimed version facts through one read-only job', async () => {
  const called = [];
  const { controller } = await fixture(async (workspaceId, signal) => {
    called.push({ workspaceId, signal });
    return view;
  });
  const input = request();
  const answer = await controller.handle(input, () => true);
  assert.deepEqual(answer, { protocolVersion: 1, requestId: input.requestId,
    ok: true, result: view });
  assert.equal(called.length, 1);
  assert.equal(called[0].workspaceId, CASE);
  assert.equal(called[0].signal.aborted, false);
  // An older published version is in `versions` but is not an unclaimed
  // candidate. Main must preserve the worker's ledger-aware answer.
  assert.deepEqual(answer.result.unclaimed, []);
});

test('release.sign dispatches to signing and never to the status fallback', async () => {
  let signed = 0, inspected = 0;
  const input = { ...request('release.sign'), releaseId: RELEASE, manifestSha256: DIGEST,
    safetyReportDigest: 'b'.repeat(64), reviewer: 'lawyer-001', clientToken: randomUUID() };
  const result = { releaseId: RELEASE, manifestSha256: DIGEST, safetyReportDigest: 'b'.repeat(64),
    reviewer: 'lawyer-001', signedAt: '2026-10-04T01:00:00Z', recordDigest: 'c'.repeat(32) };
  const { controller } = await fixture(async () => { inspected++; return view; }, undefined,
    undefined, undefined, { signJob: async received => { signed++; assert.deepEqual(received, input); return result; } });
  const answer = await controller.handle(input, () => true);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.result, result);
  assert.equal(signed, 1);
  assert.equal(inspected, 0);
});

test('status carries a genuine unclaimed candidate and bounded engine issue', async () => {
  const candidate = randomUUID();
  const reading = { ...view, versions: [...view.versions, candidate],
    unclaimed: [candidate], issues: ['staging:incomplete'] };
  const { controller } = await fixture(async () => reading);
  const answer = await controller.handle(request(), () => true);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.result, reading);
});

test('status rejects a different case and a blocked session before starting a worker', async () => {
  let calls = 0;
  const { session, controller } = await fixture(async () => { calls++; return view; });
  const foreign = await controller.handle(request('release.status', 'case-b'), () => true);
  assert.equal(foreign.error.code, 'WORKSPACE_CONFLICT');
  session.beginDraining();
  const draining = await controller.handle(request(), () => true);
  assert.equal(draining.error.code, 'WORKSPACE_DRAINING');
  assert.equal(calls, 0);
});

test('status refuses a stale epoch, malformed receipt and named engine failure', async () => {
  let finish;
  const { session, controller } = await fixture(async () => await new Promise((resolve) => { finish = resolve; }));
  const pending = controller.handle(request(), () => true);
  await new Promise((resolve) => setImmediate(resolve));
  await session.settle('case-b');
  finish(view);
  assert.equal((await pending).error.code, 'FORBIDDEN');

  const malformed = await fixture(async () => ({ ...view, ledger: { entries: [] } }));
  assert.equal((await malformed.controller.handle(request(), () => true)).error.code,
    'INVALID_RESPONSE');
  const failed = await fixture(async () => { throw new SidecarError('SENSITIVE_PUBLISH_LEDGER_INVALID'); });
  assert.equal((await failed.controller.handle(request(), () => true)).error.code,
    'SENSITIVE_PUBLISH_LEDGER_INVALID');
});

test('04b actions fail closed without entering the status job', async () => {
  let calls = 0;
  const { controller } = await fixture(async () => { calls++; return view; });
  const input = { ...request('release.sign'), reviewer: '律师',
    clientToken: randomUUID() };
  assert.equal((await controller.handle(input, () => true)).error.code, 'INVALID_REQUEST');
  assert.equal((await controller.handle({ ...request(), unexpected: true }, () => true)).error.code,
    'INVALID_REQUEST');
  assert.equal(calls, 0);
});

test('access grant, boundary read, material read and revoke use the release channel', async () => {
  const documentId = randomUUID();
  const material = { documentId, path: `documents/${documentId}.md`,
    digest: DIGEST, byteSize: 2, heading: '标题', paragraphs: ['正文'] };
  const display = { material, headingOrigin: 'markdown' };
  const calls = [];
  const { controller } = await fixture(async () => view, undefined, undefined,
    undefined, {
      accessIssue: async (workspaceId) => {
        calls.push(['issue', workspaceId]);
        return { releaseId: RELEASE, manifestSha256: DIGEST };
      },
      accessRead: async (input) => { calls.push(['material', input]); return display; },
      accessBoundary: async (input) => { calls.push(['boundary', input]);
        return Buffer.from('# Agent\n'); },
    });
  const granted = await controller.handle({ ...request('access.grant'),
    ttlMs: 5000, clientToken: randomUUID() }, () => true);
  assert.equal(granted.ok, true);
  const grantId = granted.result.grantId;
  const boundary = await controller.handle({ ...request('access.read'),
    grantId, path: 'AGENTS.md' }, () => true);
  assert.equal(boundary.ok, true);
  assert.equal(boundary.result.text, '# Agent\n');
  const read = await controller.handle({ ...request('access.read'), grantId,
    path: `versions/${RELEASE}/documents/${documentId}.md` }, () => true);
  assert.equal(read.ok, true);
  assert.deepEqual(read.result, display);
  const revoked = await controller.handle({ ...request('access.revoke'), grantId,
    clientToken: randomUUID() }, () => true);
  assert.deepEqual(revoked.result, { revoked: true });
  assert.deepEqual(calls.map(([kind]) => kind), ['issue', 'boundary', 'material']);
});

test('release.plan uses the case-locked witness and safe-input snapshot', async () => {
  let statusCalls = 0, caseCalls = 0, planCalls = 0;
  const { controller } = await fixture(async () => { statusCalls++; return view; },
    { handle: async () => { throw Error('unexpected second read'); },
      withReleasePlanSnapshot: async (input, callback) => {
        caseCalls++;
        return await callback({ readiness: { ready: true, contextDigest: DIGEST,
          previewDigest: DIGEST, renderDigest: DIGEST, blockers: [] },
        safeText: { releaseId: input.releaseId, contextDigest: 'b'.repeat(64),
          reportDigest: 'c'.repeat(64), files: [
            { name: `documents/${RELEASE}.md`, bytes: 10,
              sha256: DIGEST, identity: 'file' },
            { name: 'safety-report.json', bytes: 20,
              sha256: DIGEST, identity: 'report' }] },
        safePages: [], renderDigest: DIGEST,
        finalContextDigest: 'b'.repeat(64) }, new AbortController().signal);
      } },
    async (input) => { planCalls++; return { releaseId: input.releaseId,
      sourcePlanDigest: DIGEST, indexDigest: 'b'.repeat(64),
      reportDigest: 'c'.repeat(64), candidateContentDigest: DIGEST, manifestDigest: DIGEST, materialByteSizes: [10],
      reportBytes: 20, indexBytes: 30 }; });
  const answer = await controller.handle({ ...request('release.plan'),
    expectedPreviewDigest: DIGEST }, () => true);
  assert.equal(answer.ok, true);
  assert.equal(answer.result.publishable, true);
  assert.equal(statusCalls, 0);
  assert.equal(caseCalls, 1);
  assert.equal(planCalls, 1);
});

test('release.publish routes the issued plan through lock preflight before the writer', async t => {
  const disk = await releaseIntentFixture(t);
  let publishedPointer;
  let releaseBoundaryRead;
  const events = [];
  let indeterminate = false;
  const readiness = { ready: true, contextDigest: DIGEST,
    previewDigest: DIGEST, renderDigest: DIGEST, blockers: [] };
  const safeText = (releaseId) => ({ releaseId, contextDigest: 'b'.repeat(64),
    reportDigest: 'c'.repeat(64), files: [
      { name: `documents/${RELEASE}.md`, bytes: 10, sha256: DIGEST, identity: 'text' },
      { name: 'safety-report.json', bytes: 20, sha256: DIGEST, identity: 'report' },
    ] });
  const caseController = {
    withReleasePointerScope: async (workspaceId, operation) => await operation({
      broker: disk.broker, workspaceId, signal: new AbortController().signal }),
    handle: async () => { throw Error('unexpected'); },
    withReleasePlanSnapshot: async (input, callback) => await callback({ readiness,
      safeText: safeText(input.releaseId), safePages: [], renderDigest: DIGEST,
      finalContextDigest: 'b'.repeat(64) }, new AbortController().signal),
    withPublicationLock: async (input, publish, observe, preflight) => {
      events.push('case-lock');
      assert.equal(input.expectedContextDigest, 'b'.repeat(64));
      const snapshot = { readiness, safeText: safeText(input.releaseId),
        safePages: [], renderDigest: DIGEST };
      await preflight(snapshot, new AbortController().signal);
      events.push('preflight-done');
      const value = await publish(snapshot, new AbortController().signal);
      assert.equal(typeof observe, 'function');
      if (indeterminate) return { state: 'indeterminate', releaseId: input.releaseId,
        callback: { kind: 'returned', value }, observedPointer: null };
      return { state: 'complete', releaseId: input.releaseId, value,
        observedPointer: value.current };
    },
  };
  const { controller } = await fixture(async () => view, caseController,
    async (input) => { events.push('plan-job'); return { releaseId: input.releaseId,
      sourcePlanDigest: DIGEST, indexDigest: 'b'.repeat(64),
      reportDigest: 'c'.repeat(64), candidateContentDigest: DIGEST, manifestDigest: DIGEST, materialByteSizes: [10],
      reportBytes: 20, indexBytes: 30 }; },
    async (input) => { events.push('publish-job');
      publishedPointer = { releaseId: input.releaseId, manifestSha256: DIGEST };
      await writeFile(join(disk.publishRoot, 'current.json'), pointerBytes({
        releaseId: input.releaseId, manifestSha256: DIGEST }));
      return { current: { releaseId: input.releaseId, manifestSha256: DIGEST }, reached: [] };
    }, { store: disk.store, accessIssue: async () => publishedPointer,
      accessBoundary: async (_input, signal) => {
        if (releaseBoundaryRead) return await releaseBoundaryRead(signal);
        return Buffer.from('# Agent\n');
      } });
  const planned = await controller.handle({ ...request('release.plan'),
    expectedPreviewDigest: DIGEST }, () => true);
  assert.equal(planned.ok, true);
  const publishIntent = { ...request('release.publish'),
    releaseId: planned.result.releaseId, planDigest: planned.result.planDigest,
    expectedPreviewDigest: DIGEST, reviewer: 'reviewer-1', clientToken: randomUUID() };
  const published = await controller.handle(publishIntent, () => true);
  assert.equal(published.ok, true, JSON.stringify(published));
  assert.deepEqual(events, ['plan-job', 'case-lock', 'plan-job',
    'preflight-done', 'publish-job']);
  const granted = await controller.handle({ ...request('access.grant'), ttlMs: 600_000,
    clientToken: randomUUID() }, () => true);
  assert.equal(granted.ok, true);
  let resumeRead;
  let boundarySignal;
  releaseBoundaryRead = signal => {
    boundarySignal = signal;
    return new Promise(resolve => { resumeRead = resolve; });
  };
  const inFlightRead = controller.handle({ ...request('access.read'),
    grantId: granted.result.grantId, path: 'AGENTS.md' }, () => true);
  while (resumeRead === undefined) await new Promise(resolve => setImmediate(resolve));
  const replay = await controller.handle({ ...publishIntent, requestId: randomUUID() }, () => true);
  assert.equal(replay.ok, true);
  assert.equal(boundarySignal.aborted, false, 'replaying a committed intent does not cancel an active read');
  resumeRead(Buffer.from('# Agent\n'));
  assert.equal((await inFlightRead).ok, true);
  releaseBoundaryRead = undefined;
  const stillGranted = await controller.handle({ ...request('access.read'),
    grantId: granted.result.grantId, path: 'AGENTS.md' }, () => true);
  assert.equal(stillGranted.ok, true, JSON.stringify(stillGranted));
  const next = await controller.handle({ ...request('release.plan'),
    expectedPreviewDigest: DIGEST }, () => true);
  assert.equal(next.ok, true);
  const writesBeforeNavigation = events.filter((event) => event === 'publish-job').length;
  controller.cancelActive();
  const stale = await controller.handle({ ...request('release.publish'),
    releaseId: next.result.releaseId, planDigest: next.result.planDigest,
    expectedPreviewDigest: DIGEST, reviewer: 'reviewer-1',
    clientToken: randomUUID() }, () => true);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, 'SENSITIVE_RELEASE_PLAN_STALE');
  assert.equal(events.filter((event) => event === 'publish-job').length,
    writesBeforeNavigation);
  const uncertainPlan = await controller.handle({ ...request('release.plan'),
    expectedPreviewDigest: DIGEST }, () => true);
  assert.equal(uncertainPlan.ok, true);
  indeterminate = true;
  const uncertain = await controller.handle({ ...request('release.publish'),
    releaseId: uncertainPlan.result.releaseId,
    planDigest: uncertainPlan.result.planDigest, expectedPreviewDigest: DIGEST,
    reviewer: 'reviewer-1', clientToken: randomUUID() }, () => true);
  assert.equal(uncertain.ok, false);
  assert.equal(uncertain.error.code, 'ISOLATION_REQUIRED');
  assert.equal(await controller.reclaim(), false,
    'an unproved pointer keeps the session closed');
  const afterUncertainty = await controller.handle(request(), () => true);
  assert.equal(afterUncertainty.error.code, 'ISOLATION_REQUIRED',
    'a blocked release session cannot start another job');
});

test('publication lock and issued-plan failures keep their named release code', async () => {
  for (const error of [new PublicationLockError(['PREVIEW_STALE']),
    new ReleasePlanCredentialError()]) {
    const { controller } = await fixture(async () => { throw error; });
    const answer = await controller.handle(request(), () => true);
    assert.equal(answer.ok, false);
    assert.equal(answer.error.code, 'SENSITIVE_RELEASE_PLAN_STALE');
  }
});

test('adoption returns every current readiness blocker before starting recovery', async () => {
  const blockers = ['PREVIEW_STALE', 'IMAGE_STALE'];
  let recoverCalls = 0;
  const { controller } = await fixture(async () => view,
    { handle: async () => { throw Error('unexpected'); },
      withReleasePlanSnapshot: async () => { throw new PublicationLockError(blockers); } },
    undefined, undefined, { recoverJob: async () => { recoverCalls++; } });
  const answer = await controller.handle({ ...request('release.recover'), adopt: true,
    releaseId: RELEASE, expectedPreviewDigest: DIGEST,
    clientToken: randomUUID() }, () => true);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_RELEASE_PLAN_STALE');
  assert.deepEqual(answer.error.blockers, blockers);
  assert.equal(recoverCalls, 0);
});

test('adoption preserves trusted case and engine refusal codes before recovery', async () => {
  for (const error of [new EngineRefusal('SENSITIVE_RELEASE_PLAN_STALE'),
    new CaseRefusal('SENSITIVE_REGION_OUTPUT_INVALID')]) {
    let recoverCalls = 0;
    const { controller } = await fixture(async () => view,
      { handle: async () => { throw Error('unexpected'); },
        withReleasePlanSnapshot: async () => { throw error; } },
      undefined, undefined, { recoverJob: async () => { recoverCalls++; } });
    const answer = await controller.handle({ ...request('release.recover'), adopt: true,
      releaseId: RELEASE, expectedPreviewDigest: DIGEST,
      clientToken: randomUUID() }, () => true);
    assert.equal(answer.ok, false);
    assert.equal(answer.error.code, error.code);
    assert.equal(recoverCalls, 0);
  }
});

test('adoption does not trust an arbitrary error carrying a public code', async () => {
  const error = Object.assign(new Error('untrusted'),
    { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  const { controller } = await fixture(async () => view,
    { handle: async () => { throw Error('unexpected'); },
      withReleasePlanSnapshot: async () => { throw error; } });
  const answer = await controller.handle({ ...request('release.recover'), adopt: true,
    releaseId: RELEASE, expectedPreviewDigest: DIGEST,
    clientToken: randomUUID() }, () => true);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'INTERNAL_ERROR');
});

test('cancelling an active release plan aborts its read-only worker signal', async () => {
  let workerSignal, releaseWorker;
  const { controller } = await fixture(async () => view,
    { handle: async () => { throw Error('unexpected'); },
      withReleasePlanSnapshot: async (input, callback) =>
        await callback({ readiness: { ready: true, contextDigest: DIGEST,
          previewDigest: DIGEST, renderDigest: DIGEST, blockers: [] },
        safeText: { releaseId: input.releaseId, contextDigest: 'b'.repeat(64),
          reportDigest: 'c'.repeat(64), files: [
            { name: `documents/${RELEASE}.md`, bytes: 10,
              sha256: DIGEST, identity: 'file' },
            { name: 'safety-report.json', bytes: 20,
              sha256: DIGEST, identity: 'report' }] },
        safePages: [], renderDigest: DIGEST,
        finalContextDigest: 'b'.repeat(64) }, new AbortController().signal) },
    async (input, signal) => {
      workerSignal = signal;
      await new Promise((resolve) => { releaseWorker = resolve; });
      return { releaseId: input.releaseId,
        sourcePlanDigest: DIGEST, indexDigest: 'b'.repeat(64),
        reportDigest: 'c'.repeat(64), candidateContentDigest: DIGEST, manifestDigest: DIGEST, materialByteSizes: [10],
        reportBytes: 20, indexBytes: 30 };
    });
  const pending = controller.handle({ ...request('release.plan'),
    expectedPreviewDigest: DIGEST }, () => true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(workerSignal, 'the plan job has started');
  controller.cancelActive();
  const aborted = workerSignal.aborted;
  let reclaimed = false;
  const reclaim = controller.reclaim().then((value) => {
    reclaimed = true;
    return value;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reclaimed, false, 'reclaim waits for the worker to exit');
  releaseWorker();
  await pending;
  assert.equal(aborted, true);
  assert.equal(await reclaim, true);
});

test('an active pointer intent refuses a duplicate or different-content token before another lock', async () => {
  let entered, finish;
  const started = new Promise(resolve => { entered = resolve; });
  const { controller } = await fixture(async () => view, {
    withReleasePointerScope: async () => {
      entered(); await new Promise(resolve => { finish = resolve; });
      throw new ReleasePlanCredentialError();
    },
  });
  const input = { ...request('release.publish'), releaseId: RELEASE, planDigest: DIGEST,
    expectedPreviewDigest: DIGEST, reviewer: 'lawyer', clientToken: randomUUID() };
  const first = controller.handle(input, () => true);
  await started;
  const duplicate = await controller.handle({ ...input, requestId: randomUUID() }, () => true);
  assert.equal(duplicate.error.code, 'DUPLICATE_IN_FLIGHT');
  const different = await controller.handle({ ...input, requestId: randomUUID(), reviewer: 'other' }, () => true);
  assert.equal(different.error.code, 'IDEMPOTENCY_TOKEN_REUSED');
  finish();
  assert.equal((await first).error.code, 'SENSITIVE_RELEASE_PLAN_STALE');
});

test('failed inspector ACL cleanup keeps the case session blocked from switching', async () => {
  const { session, controller } = await fixture(async () => {
    throw new SidecarError('ISOLATION_REQUIRED');
  });
  const answer = await controller.handle(request(), () => true);
  assert.equal(answer.error.code, 'ISOLATION_REQUIRED');
  session.join(() => controller.cancelActive(), () => controller.reclaim());
  assert.equal(await controller.reclaim(), false);
  const switched = await session.switchTo('case-b', { prepare: async () => {} });
  assert.equal(switched.ok, false);
  assert.equal(session.snapshot().state, 'blocked');
});
