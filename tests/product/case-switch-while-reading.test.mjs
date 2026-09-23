// WB-03.  Does opening another case complete while a read of the first case holds its lock?
//
// The switch scenario's order depends on the answer, and the answer must be measured rather than
// inferred from the lock's name.  Two things are measured here, both without a window:
//
// 1. **That the lock really is held** while the read is paused - shown by a second read of the same
//    case being refused `BUSY`, not by the fact that the seam is documented as running inside the
//    lock.
// 2. **That the open completes anyway**, with each step of `installWorkspaceIpc`'s sequence timed
//    separately (`beginDraining` -> `reclaimAll` -> the workspace action -> `settle`), so a step
//    that waits names itself instead of turning into a hang.
//
// What this file is not: the window path.  It drives the same primitives in the same order against
// the real store, session and controllers, but the IPC wrapper and the page are absent, so it is
// evidence about *where* the wait would be, not a substitute for the window reading.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { createCaseController, readCaseFailureDiagnostics } from '../../desktop/electron/case/case-controller.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { WorkspaceError } from '../../desktop/electron/workspace/layout.ts';
import { makeReviewCase, repoRoot } from './fixtures/review-channel-case.mjs';

/** Every wait has a bound; a step that never answers becomes a failure that names it. */
async function withDeadline(work, ms, label) {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`step never answered within ${ms}ms: ${label}`)), ms);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

const waitUntil = async (condition, ms, label) => {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error(`condition never held within ${ms}ms: ${label}`);
    await new Promise((done) => setTimeout(done, 20));
  }
};

async function twoCasesOnOneStore() {
  const jia = await makeReviewCase('持锁甲');
  // A second publication parent: the first already holds 甲's publication tree, and `create`
  // refuses a parent that does.
  const secondParent = join(jia.base, 'publish-yi');
  await mkdir(secondParent, { recursive: true });
  const yi = await jia.store.create(secondParent, '乙');
  const { caseRoot: yiCaseRoot } = await jia.store.importContext(yi.workspaceId);
  return { jia, yi, yiCaseRoot };
}

test('opening another case completes while a read of the first holds its lock', async () => {
  const { jia, yi, yiCaseRoot } = await twoCasesOnOneStore();
  const session = new CaseSessionRegistry();
  const opened = await session.switchTo(jia.workspaceId, {
    prepare: async (next) => { await jia.store.importContext(next); },
  });
  assert.equal(opened.ok, true, JSON.stringify(opened));

  let release = () => undefined;
  const gate = new Promise((done) => { release = done; });
  let held = 0;
  const cases = createCaseController({ store: jia.store, session, installRoot: repoRoot,
    recoveryRoot: join(jia.base, 'recovery'), scanTimeoutMs: 180_000,
    faultInjection: { holdSnapshotInLock: async (inLock) => {
      assert.equal(inLock.requestId, snapshot.requestId);
      assert.equal(inLock.workspaceId, jia.workspaceId);
      held += 1; await gate;
    } } });
  const workspaces = createWorkspaceController(jia.store,
    async (kind) => (kind === 'open' ? yiCaseRoot : undefined));

  const snapshot = { protocolVersion: 1, requestId: randomUUID(), workspaceId: jia.workspaceId,
    action: 'review.snapshot' };
  const heldAnswer = cases.handle(snapshot, () => true);
  let answered = false;
  void heldAnswer.then(() => { answered = true; }, () => { answered = true; });
  try {
    await waitUntil(() => held === 1, 20_000, 'the read never reached the lock');
    assert.equal(answered, false, 'the read answered before the pause, so nothing was in flight');

    // The lock is held - shown by behaviour, not by the seam's documentation: a second read of the
    // same case is refused by the mutex.
    const second = await cases.handle({ ...snapshot, requestId: randomUUID() }, () => true);
    assert.equal(second.ok, false, 'a second read of the locked case was answered, so no lock is held');
    assert.equal(second.error?.code, 'BUSY', `the second read was refused ${JSON.stringify(second.error)}`);

    // `installWorkspaceIpc`'s sequence, step by step, each with its own bound.
    const steps = [];
    const timed = async (step, work) => {
      const started = Date.now();
      await withDeadline(work(), 20_000, step);
      steps.push({ step, ms: Date.now() - started });
    };
    assert.equal(session.beginDraining(), true, 'the session refused to start draining');
    await timed('reclaimAll', () => session.reclaimAll());
    const request = { protocolVersion: 1, requestId: randomUUID(), action: 'open' };
    const response = await withDeadline(workspaces.handle(request, () => true), 20_000, 'open');
    assert.equal(response.ok, true, `open was refused: ${JSON.stringify(response)}`);
    assert.equal(response.workspace?.workspaceId, yi.workspaceId, 'open answered with another case');
    await timed('settle', () => session.settle(yi.workspaceId));
    assert.equal(session.snapshot().workspaceId, yi.workspaceId, 'the session did not move to 乙');
    // Reported for the record: how long each step took while the other case's lock was held.
    assert.ok(steps.length >= 2);
  } finally {
    release();
    await heldAnswer.catch(() => undefined);
  }
  // What the switch does to the paused read, measured: the controller re-checks the session epoch
  // on the way out, so a read that was in flight across a switch is answered `FORBIDDEN` rather than
  // delivered.  The late answer therefore cannot carry the old case's data anywhere - a stronger
  // statement than "the page chose not to draw it".
  const late = await heldAnswer;
  assert.equal(late.ok, false, `the read paused across the switch was answered with a result: ${JSON.stringify(late)}`);
  assert.equal(late.error?.code, 'FORBIDDEN', `the late read was refused ${JSON.stringify(late.error)}`);
  // And the refusal is **on the record**: a request that ends after the case moved has a terminal
  // record, so "the request ended" is answerable from the channel instead of from the board's own
  // bookkeeping.  Without it, a scenario could not tell "it finally answered" from "it was lost".
  const records = readCaseFailureDiagnostics().filter((row) => row.requestId === snapshot.requestId);
  assert.ok(records.some((row) => row.kind === 'thrown' && row.code === 'FORBIDDEN'),
    `the refused request left no terminal record: ${JSON.stringify(records)}`);
  assert.ok(records.every((row) => row.workspaceId === jia.workspaceId),
    'the terminal record does not name the case the request was about');
});

test('a read paused in the lock answers only after the release', async () => {
  const jia = await makeReviewCase('只读甲');
  const session = new CaseSessionRegistry();
  await session.switchTo(jia.workspaceId, { prepare: async (next) => { await jia.store.importContext(next); } });
  let release = () => undefined;
  const gate = new Promise((done) => { release = done; });
  let held = 0;
  const cases = createCaseController({ store: jia.store, session, installRoot: repoRoot,
    recoveryRoot: join(jia.base, 'recovery'), scanTimeoutMs: 180_000,
    faultInjection: { holdSnapshotInLock: async () => { held += 1; await gate; } } });
  const pending = cases.handle({ protocolVersion: 1, requestId: randomUUID(),
    workspaceId: jia.workspaceId, action: 'review.snapshot' }, () => true);
  let settled = false;
  void pending.then(() => { settled = true; }, () => { settled = true; });
  try {
    await waitUntil(() => held === 1, 20_000, 'the read never reached the lock');
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(settled, false, 'the read answered while it was still paused');
  } finally { release(); }
  const answered = await pending;
  assert.equal(settled, true);
  assert.equal(answered.ok, true, JSON.stringify(answered));
  // The value is the ordinary one: the seam never supplies or alters it.
  const ordinary = await cases.handle({ protocolVersion: 1, requestId: randomUUID(),
    workspaceId: jia.workspaceId, action: 'review.snapshot' }, () => true);
  assert.deepEqual(answered.result, ordinary.result, 'the paused read answered with a different value');
});

test('a late BUSY failure after case switch is reported as FORBIDDEN', async () => {
  const { jia, yi } = await twoCasesOnOneStore();
  const session = new CaseSessionRegistry();
  await session.switchTo(jia.workspaceId, { prepare: async (next) => { await jia.store.importContext(next); } });
  let release = () => undefined;
  const gate = new Promise((done) => { release = done; });
  let held = false;
  const cases = createCaseController({ store: jia.store, session, installRoot: repoRoot,
    recoveryRoot: join(jia.base, 'recovery'), scanTimeoutMs: 180_000,
    faultInjection: { holdSnapshotInLock: async () => {
      held = true; await gate; throw new WorkspaceError('BUSY');
    } } });
  const requestId = randomUUID();
  const pending = cases.handle({ protocolVersion: 1, requestId,
    workspaceId: jia.workspaceId, action: 'review.snapshot' }, () => true);
  try {
    await waitUntil(() => held, 20_000, 'the read never reached the lock');
    const switched = await session.switchTo(yi.workspaceId,
      { prepare: async (next) => { await jia.store.importContext(next); } });
    assert.equal(switched.ok, true);
  } finally { release(); }
  const answered = await pending;
  assert.equal(answered.ok, false);
  assert.equal(answered.error?.code, 'FORBIDDEN');
  const terminal = readCaseFailureDiagnostics().find((row) => row.requestId === requestId && row.kind === 'thrown');
  assert.equal(terminal?.code, 'FORBIDDEN');
});
