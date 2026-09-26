import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { SidecarError } from '../../desktop/electron/sidecar/supervisor.ts';
import { createReleaseController } from '../../desktop/electron/release/release-controller.ts';

const CASE = 'case-a';
const RELEASE = randomUUID();
const PREVIOUS = randomUUID();
const view = { current: { releaseId: RELEASE, manifestSha256: 'a'.repeat(64) },
  versions: [RELEASE, PREVIOUS], unclaimed: [], issues: [] };
const request = (action = 'release.status', workspaceId = CASE) => ({
  protocolVersion: 1, requestId: randomUUID(), action, workspaceId,
});
async function fixture(statusJob, caseController = { handle: async () => { throw Error('plan only'); } }) {
  const session = new CaseSessionRegistry();
  await session.settle(CASE);
  const controller = createReleaseController({ store: {}, session, installRoot: 'unused',
    recoveryRoot: 'unused', caseController,
    statusJob });
  return { session, controller };
}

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

test('unimplemented release actions fail closed without entering the status job', async () => {
  let calls = 0;
  const { controller } = await fixture(async () => { calls++; return view; });
  const input = { ...request('release.recover'), adopt: false, clientToken: randomUUID() };
  assert.equal((await controller.handle(input, () => true)).error.code, 'UNKNOWN_METHOD');
  assert.equal((await controller.handle({ ...request(), unexpected: true }, () => true)).error.code,
    'INVALID_REQUEST');
  assert.equal(calls, 0);
});

test('release.plan uses its existing fail-closed case-readiness helper', async () => {
  let statusCalls = 0, caseCalls = 0;
  const { controller } = await fixture(async () => { statusCalls++; return view; },
    { handle: async () => { caseCalls++; return { ok: false,
      error: { code: 'WORKSPACE_CONFLICT' } }; } });
  const answer = await controller.handle(request('release.plan'), () => true);
  assert.equal(answer.error.code, 'WORKSPACE_CONFLICT');
  assert.equal(statusCalls, 0);
  assert.equal(caseCalls, 1);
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
