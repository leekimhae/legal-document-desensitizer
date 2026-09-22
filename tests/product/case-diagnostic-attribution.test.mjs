// WB-03.  What the switch scenario rests on, driven without a window.
//
// A record must name the case its request was about.  Without that field, a scenario that reads two
// cases in turn cannot say whose request it saw - the single-case phase slice assumes one active
// case, which is exactly what a switch removes.  `countAttemptsByWorkspace` reads the field, and
// treats a record that names no case as **incomplete evidence** rather than as "the other case".
//
// The ordering half of the scenario is not tested here: the product already carries the seam for it
// (`faultInjection.holdSnapshotInLock`, called inside the case lock before the read), and
// `case-review-snapshot.test.mjs` already drives it.  A second seam would have been a second answer
// to "how a read is held", so this file has none.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { readCaseFailureDiagnostics } from '../../desktop/electron/case/case-controller.ts';
import { countAttemptsByWorkspace } from '../../desktop/electron/acceptance-timeout.ts';
import { makeReviewCase as makeCase, makeReviewController as makeController, send } from './fixtures/review-channel-case.mjs';

test('every record names the case its request was about', async () => {
  const info = await makeCase('归属甲');
  const controller = await makeController(info);
  const mineId = randomUUID();
  await send(controller, { protocolVersion: 1, requestId: mineId, workspaceId: info.workspaceId,
    action: 'review.snapshot' });
  const mine = readCaseFailureDiagnostics().filter((row) => row.requestId === mineId);
  assert.ok(mine.length >= 2, `expected the two ends of the request, saw ${mine.length}`);
  assert.deepEqual([...new Set(mine.map((row) => row.workspaceId))], [info.workspaceId],
    'a record of this case names another case, or none');

  // A request for a case this controller is not on is still attributable: the field says which case
  // it was about, so a switch scenario can see it as *that* case's request rather than as noise.
  const other = randomUUID();
  await send(controller, { protocolVersion: 1, requestId: other, workspaceId: randomUUID(),
    action: 'review.snapshot' });
  const foreign = readCaseFailureDiagnostics().filter((row) => row.requestId === other);
  assert.ok(foreign.length >= 1, 'the refused request left no record at all');
  assert.equal(new Set(foreign.map((row) => row.workspaceId)).size, 1);
  assert.ok(foreign.every((row) => typeof row.workspaceId === 'string' && row.workspaceId !== info.workspaceId),
    'a request naming another case was recorded as this one');
});

test('a phase counts one case, and refuses to count what it cannot attribute', () => {
  const records = [
    { seq: 1, action: 'review.snapshot', requestId: 'a1', workspaceId: 'A' },
    { seq: 2, action: 'review.snapshot', requestId: 'a1', workspaceId: 'A' },
    { seq: 3, action: 'review.snapshot', requestId: 'b1', workspaceId: 'B' },
    { seq: 4, action: 'review.snapshot', requestId: 'a2', workspaceId: 'A' },
  ];
  const phase = { mark: 0, action: 'review.snapshot', workspaceId: 'A' };
  const forA = countAttemptsByWorkspace(records, phase);
  assert.equal(forA.attempts, 2, 'the received and the answered record of one request are one attempt');
  assert.deepEqual(forA.requestIds, ['a1', 'a2']);
  assert.deepEqual(forA.foreign, ['B'], 'the other case is reported, not silently dropped');
  assert.equal(forA.complete, true,
    'another case\'s record is attributable, so a switch does not by itself spoil the reading');

  const laterPhase = countAttemptsByWorkspace(records, { ...phase, mark: 3 });
  assert.equal(laterPhase.attempts, 1, 'a phase mark excludes what came before it');

  const anonymous = countAttemptsByWorkspace([...records,
    { seq: 5, action: 'review.snapshot', requestId: 'x', workspaceId: null }], phase);
  assert.equal(anonymous.withoutWorkspace, 1);
  assert.equal(anonymous.complete, false, '"no case named" is not the same as "the other case"');

  const noId = countAttemptsByWorkspace([...records,
    { seq: 5, action: 'review.snapshot', workspaceId: 'A' }], phase);
  assert.equal(noId.withoutId, 1);
  assert.equal(noId.complete, false);

  const gapped = countAttemptsByWorkspace(records.filter((row) => row.seq !== 2), phase);
  assert.equal(gapped.gapless, false, 'a missing sequence in the window is a truncated phase');
  assert.equal(gapped.complete, false);
});
