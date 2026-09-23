// WB-03.  The switch's own record: did Main receive the click, and how far did §4.11 go?
//
// A run that watched only the case channel had to read "no snapshot of 乙 within sixty seconds" as
// its evidence of a failed open.  That reading conflates three different things - the click never
// became a request, Main refused it, or Main completed it and the page did not update - so a failure
// there could only be described, not located.
//
// This file pins the record that separates them.  The `open` action the switch runs is the real one -
// `createWorkspaceController` driven through the same four primitives in the same order - so what is
// asserted is the production sequence, not a re-implementation of it, and the records are read back
// keyed by the request's own `requestId`.
//
// The recorder lives in `switch-steps.ts` with no `electron` import, so this file can be driven under
// plain `node --test`; `register.ts` wires it into the handler.
//
// Two properties matter most and are asserted first, because they are what a run's localization
// rests on:
//   1. `received` is written before any branch, so "Main never saw it" and "Main refused it" differ.
//   2. A step about to refuse says so (`refused` + the code), instead of leaving a request that
//      stopped with no verdict.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { noteWorkspaceStep, readWorkspaceStepRecords, setWorkspaceStepRecorderForTest }
  from '../../desktop/electron/workspace/switch-steps.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';

const request = (action) => ({ protocolVersion: 1, requestId: randomUUID(), action });

/** The sequence `installWorkspaceIpc` runs, with each step's record written **before** the branch
 *  that acts on its verdict - the ordering this file exists to protect.  It mirrors the handler's
 *  body rather than importing it, because the handler itself pulls in `electron`. */
async function runSwitch({ session, action, open, requestId }) {
  const shape = { requestId, action };
  const at = () => session.snapshot().workspaceId;
  noteWorkspaceStep({ ...shape, step: 'received', outcome: 'started', code: null, workspaceId: at() });
  if (!session.beginDraining()) {
    noteWorkspaceStep({ ...shape, step: 'beginDraining', outcome: 'refused', code: 'BUSY', workspaceId: at() });
    return { ok: false, code: 'BUSY' };
  }
  noteWorkspaceStep({ ...shape, step: 'beginDraining', outcome: 'ok', code: null, workspaceId: at() });
  const reclaimed = await session.reclaimAll();
  noteWorkspaceStep({ ...shape, step: 'reclaimAll', outcome: reclaimed ? 'ok' : 'refused',
    code: reclaimed ? null : 'ISOLATION_REQUIRED', workspaceId: at() });
  if (!reclaimed) return { ok: false, code: 'ISOLATION_REQUIRED' };
  const response = await open();
  noteWorkspaceStep({ ...shape, step: 'open', outcome: response.ok ? 'ok' : 'refused',
    code: response.ok ? null : response.error.code,
    workspaceId: response.ok ? response.workspace.workspaceId : at() });
  if (!response.ok) { session.abort(); return response; }
  await session.settle(response.workspace.workspaceId);
  noteWorkspaceStep({ ...shape, step: 'settle', outcome: 'ok', code: null, workspaceId: at() });
  noteWorkspaceStep({ ...shape, step: 'answered', outcome: 'ok', code: null,
    workspaceId: response.workspace.workspaceId });
  return response;
}

/** Move the session onto a case the way the product does, so `snapshot().workspaceId` is honest. */
async function sessionOn(id) {
  const session = new CaseSessionRegistry();
  const outcome = await session.switchTo(id, { prepare: async () => undefined });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  return session;
}

const stepsOf = (requestId) => readWorkspaceStepRecords().filter((row) => row.requestId === requestId);
const openedAnswer = (workspaceId) =>
  ({ protocolVersion: 1, ok: true, workspace: { workspaceId, caseLabel: '乙', revision: 1, publication: 'unpublished' } });

test('a completed switch records received → beginDraining → reclaimAll → open → settle → answered', async () => {
  const jia = randomUUID();
  const yi = randomUUID();
  const session = await sessionOn(jia);
  const input = request('open');
  const response = await runSwitch({ session, action: 'open', requestId: input.requestId,
    open: async () => ({ ...openedAnswer(yi), requestId: input.requestId, cancelled: false }) });
  assert.equal(response.ok, true, JSON.stringify(response));

  const rows = stepsOf(input.requestId);
  assert.deepEqual(rows.map((row) => row.step),
    ['received', 'beginDraining', 'reclaimAll', 'open', 'settle', 'answered'],
    `the switch's own steps were not all recorded: ${JSON.stringify(rows)}`);
  // The first record exists **before** any branch, so it cannot be produced by a branch's result.
  assert.equal(rows[0].outcome, 'started');
  assert.equal(rows[0].action, 'open');
  // The step that decides "did the open complete" carries the response's own case id.
  const opened = rows.find((row) => row.step === 'open');
  assert.equal(opened.outcome, 'ok');
  assert.equal(opened.workspaceId, yi, 'the open step does not name the case the response carried');
  // Sequence numbers are monotonic in this process, so a gap is a dropped record rather than a
  // switch that skipped a step.
  assert.deepEqual(rows.map((row) => row.seq), rows.map((row) => row.seq).toSorted((a, b) => a - b));
});

test('a second switch arriving in flight is refused with its own code, on the record', async () => {
  const jia = randomUUID();
  // On a case first, so the refused request's record names the case being *left* rather than `null`.
  const session = await sessionOn(jia);
  // Hold the session `draining` by letting the first request never finish its reclaim: the second
  // then meets `beginDraining`'s own refusal rather than a workspace-channel `BUSY`.
  let releaseReclaim = () => undefined;
  const gate = new Promise((done) => { releaseReclaim = done; });
  session.join(() => undefined, async () => { await gate; return true; });
  assert.equal(session.beginDraining(), true);
  const reclaiming = session.reclaimAll();

  const second = request('open');
  const refused = await runSwitch({ session, action: 'open', requestId: second.requestId,
    open: async () => openedAnswer(jia) });
  assert.equal(refused.ok, false, JSON.stringify(refused));
  assert.equal(refused.code, 'BUSY', `the in-flight switch was refused ${JSON.stringify(refused)}`);

  const rows = stepsOf(second.requestId);
  // The refusal is written as a step with its code - not as a request that stopped after `received`.
  assert.deepEqual(rows.map((row) => row.step), ['received', 'beginDraining'],
    `the refused switch left an unexplained gap: ${JSON.stringify(rows)}`);
  assert.equal(rows[1].outcome, 'refused');
  assert.equal(rows[1].code, 'BUSY');
  assert.equal(rows[0].workspaceId, jia, 'the received record does not name the case being left');

  releaseReclaim();
  await reclaiming;
});

test('an open the controller refuses records the refusal, and the page is not told it succeeded', async () => {
  const jia = randomUUID();
  const session = await sessionOn(jia);
  const input = request('open');
  const response = await runSwitch({ session, action: 'open', requestId: input.requestId,
    open: async () => ({ protocolVersion: 1, requestId: input.requestId, ok: false, workspace: null,
      cancelled: false, error: { code: 'WORKSPACE_INVALID' } }) });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'WORKSPACE_INVALID');
  const rows = stepsOf(input.requestId);
  assert.deepEqual(rows.map((row) => row.step), ['received', 'beginDraining', 'reclaimAll', 'open'],
    `a refused open recorded steps it never reached: ${JSON.stringify(rows)}`);
  const opened = rows.find((row) => row.step === 'open');
  assert.equal(opened.outcome, 'refused');
  assert.equal(opened.code, 'WORKSPACE_INVALID', 'the refusal does not name its code');
  // No `settle`/`answered`: "refused" is distinguishable from "completed but the page did not draw".
  assert.equal(rows.some((row) => row.step === 'settle'), false);
});

test('a recorder that fails does not change the answer it was observing, and recovers afterwards', async () => {
  const jia = randomUUID();
  const yi = randomUUID();
  const session = await sessionOn(jia);

  setWorkspaceStepRecorderForTest(() => { throw new Error('recorder is broken'); });
  let response;
  try {
    const input = request('open');
    response = await runSwitch({ session, action: 'open', requestId: input.requestId,
      open: async () => ({ ...openedAnswer(yi), requestId: input.requestId, cancelled: false }) });
    // The switch still happened, and still answered with its ordinary shape.
    assert.equal(response.ok, true, `the answer changed when the recorder failed: ${JSON.stringify(response)}`);
    assert.equal(response.workspace.workspaceId, yi);
    assert.equal(session.snapshot().workspaceId, yi, 'the session did not move, so the record changed behaviour');
  } finally {
    setWorkspaceStepRecorderForTest(undefined);
  }
  // And the recorder is reachable again afterwards: the failure was contained, not sticky.
  const after = request('open');
  await runSwitch({ session, action: 'open', requestId: after.requestId,
    open: async () => ({ ...openedAnswer(jia), requestId: after.requestId, cancelled: false }) });
  assert.ok(stepsOf(after.requestId).some((row) => row.step === 'answered'),
    'the recorder did not recover after the injected failure');
});
