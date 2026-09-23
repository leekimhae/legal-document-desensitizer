// WB-03.  Who was inside the single-flight guard when the switch was refused `BUSY`.
//
// The window's reading (`artifacts/WB-02/case-window-review-step-failure.json`, run 8) ends the
// question "which component holds the guard" with a *refusal*: `open: refused/BUSY`, arriving in the
// same millisecond the click was sent.  A refusal names the wrong party by construction - it is the
// request that could not start.  The holder is the *other* request, so it has to be read from the
// guard itself, at the moment of the refusal.
//
// This file drives that record.  It asserts three things the window board then relies on:
//   1. a refusal carries the holder's **own** `action` and `requestId`, not a guess;
//   2. the holder's identity is only readable while it holds - after it releases, a refusal that
//      should not have happened still says so honestly instead of naming a stale request;
//   3. the records stay identifiers and timing: no message, no path, nothing from a material.
//
// What this is not: the window reading.  It drives the real controller, but the page, the switch's
// session sequence and the timing belong to the window run.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { readWorkspaceGuardRecords, setWorkspaceGuardRecorderForTest }
  from '../../desktop/electron/workspace/switch-steps.ts';

const request = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), action, ...extra });

async function oneCase(label) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-holder-'));
  const internal = join(root, 'internal'); const parent = join(root, 'publish-' + label);
  await mkdir(internal, { recursive: true }); await mkdir(parent, { recursive: true });
  const store = new WorkspaceStore(internal, '1.0.0');
  const created = await store.create(parent, label);
  const { caseRoot } = await store.importContext(created.workspaceId);
  return { root, store, created, caseRoot };
}

/** The records this test made, cut from the process-wide buffer so a parallel test's writes cannot
 *  be read as this one's.  Filtered by a marker requestId rather than by a length snapshot: the
 *  buffer is bounded, so a length can be shifted out from under the slice. */
const since = (marker) => {
  const rows = readWorkspaceGuardRecords();
  const at = rows.findIndex((row) => row.requestId === marker);
  return at === -1 ? rows : rows.slice(at);
};

test('a BUSY refusal names the request that was inside the guard', async (t) => {
  const jia = await oneCase('甲');
  t.after(async () => { await rm(jia.root, { recursive: true, force: true }); });

  let releaseListing = () => undefined;
  const gate = new Promise((done) => { releaseListing = done; });
  const controller = createWorkspaceController(jia.store, async () => jia.caseRoot, undefined, {
    list: async () => { await gate; return []; },
    route: async () => { throw new Error('unused'); },
  });

  assert.equal((await controller.handle(request('open'))).ok, true, 'the first open was refused');

  const listing = request('list-routes');
  const held = controller.handle(listing);
  const click = request('open');
  const refused = await controller.handle(click);
  assert.equal(refused.error.code, 'BUSY', 'the refusal was not BUSY, so this is not the guard');

  const rows = since(listing.requestId);
  const refusal = rows.find((row) => row.kind === 'refused' && row.requestId === click.requestId);
  assert.ok(refusal, 'the refusal was not recorded, so the holder is unknowable: '
    + JSON.stringify(rows));
  // The point of the record: the holder is the *listing*, read from the guard, not inferred from
  // whichever panel happens to be mounted.
  assert.equal(refusal.holderRequestId, listing.requestId,
    'the refusal did not name the request that was inside the guard: ' + JSON.stringify(refusal));
  assert.equal(refusal.holderAction, 'list-routes',
    'the holder\'s action was not recorded: ' + JSON.stringify(refusal));
  assert.equal(refusal.code, 'BUSY', 'the refusal record must carry its own code');
  assert.equal(typeof refusal.holderHeldMs, 'number',
    'the holder\'s elapsed time must be a reading, not null, while it holds');

  // The guard's other end: the listing was recorded as the holder when it took the guard, and as
  // released when it left.  A `held` without a matching `released` would leave the holder readable
  // after the fact, which is the failure mode this record exists to avoid.
  const took = rows.find((row) => row.kind === 'held' && row.requestId === listing.requestId);
  assert.ok(took, 'the holder never recorded that it took the guard');
  assert.equal(took.action, 'list-routes', 'the `held` record did not name the holder\'s action');

  releaseListing();
  await held.catch(() => undefined);
  const released = since(listing.requestId)
    .find((row) => row.kind === 'released' && row.requestId === listing.requestId);
  assert.ok(released, 'the holder never recorded that it left the guard');
  assert.equal(typeof released.holderHeldMs, 'number', 'the hold interval was not measured');
});

test('a refusal after the holder released does not name a stale holder', async (t) => {
  const jia = await oneCase('甲');
  t.after(async () => { await rm(jia.root, { recursive: true, force: true }); });

  let releaseListing = () => undefined;
  const gate = new Promise((done) => { releaseListing = done; });
  const controller = createWorkspaceController(jia.store, async () => jia.caseRoot, undefined, {
    list: async () => { await gate; return []; },
    route: async () => { throw new Error('unused'); },
  });
  await controller.handle(request('open'));
  const listing = request('list-routes');
  const held = controller.handle(listing);
  await controller.handle(request('open'));   // the refusal the first test reads
  releaseListing();
  await held.catch(() => undefined);

  // A second refusal, made while nothing holds the guard, can only come from the `seen` set.  Its
  // holder fields must be `null`: naming the just-released listing would make "who holds it" read as
  // a value that is simply the last one seen.
  const replay = { protocolVersion: 1, requestId: listing.requestId, action: 'list-routes' };
  const again = await controller.handle(replay);
  assert.equal(again.ok, false, 'a replayed requestId was answered, so this is not the refusal');
  const refusal = since(listing.requestId)
    .find((row) => row.kind === 'refused' && row.requestId === listing.requestId && row.code === 'BUSY');
  assert.equal(refusal, undefined,
    'the replay was refused BUSY, so it is not the duplicate-request path: ' + JSON.stringify(again));
  const duplicates = since(listing.requestId)
    .filter((row) => row.kind === 'refused' && row.requestId === listing.requestId);
  assert.equal(duplicates.length, 0,
    'a refusal was recorded for a request that never met the guard: ' + JSON.stringify(duplicates));
});

test('the guard record carries identifiers and timing only', async (t) => {
  const jia = await oneCase('甲');
  t.after(async () => { await rm(jia.root, { recursive: true, force: true }); });

  let releaseListing = () => undefined;
  const gate = new Promise((done) => { releaseListing = done; });
  const controller = createWorkspaceController(jia.store, async () => jia.caseRoot, undefined, {
    list: async () => { await gate; return []; },
    route: async () => { throw new Error('unused'); },
  });
  // A label that would be a material-level value if it leaked: it is deliberately distinctive so a
  // substring search over the whole record set is conclusive.
  const distinctive = '当事人姓名不应出现在记录中';
  await controller.handle(request('create', { caseLabel: distinctive }));
  const listing = request('list-routes');
  const held = controller.handle(listing);
  await controller.handle(request('open'));
  releaseListing();
  await held.catch(() => undefined);

  const rows = since(listing.requestId);
  assert.ok(rows.length >= 2, 'the record set is empty, so this check proves nothing');
  const serialised = JSON.stringify(rows);
  assert.equal(serialised.includes(distinctive), false,
    'the guard record carried a case label: ' + serialised);
  // The record's own keys, so a future field has to be a deliberate decision rather than an
  // accident: identifiers, timing, the guard's verdict - nothing else.
  const allowed = new Set(['seq', 'kind', 'action', 'requestId', 'holderAction', 'holderRequestId',
    'holderHeldMs', 'code', 'at']);
  for (const key of Object.keys(rows[0]))
    assert.ok(allowed.has(key), `the guard record grew a field that was not accounted for: ${key}`);
});

test('the recorder is a seam, and a throwing recorder cannot change the answer', async (t) => {
  const jia = await oneCase('甲');
  t.after(async () => { await rm(jia.root, { recursive: true, force: true }); setWorkspaceGuardRecorderForTest(); });

  let releaseListing = () => undefined;
  const gate = new Promise((done) => { releaseListing = done; });
  const controller = createWorkspaceController(jia.store, async () => jia.caseRoot, undefined, {
    list: async () => { await gate; return []; },
    route: async () => { throw new Error('unused'); },
  });
  await controller.handle(request('open'));

  // A recorder that throws is the sharpest test of "observation only": the busy refusal the guard
  // produces must be the same `BUSY` it produces without one.
  setWorkspaceGuardRecorderForTest(() => { throw new Error('recorder exploded'); });
  const listing = request('list-routes');
  const held = controller.handle(listing);
  const refused = await controller.handle(request('open'));
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'BUSY',
    'a throwing recorder changed the refusal, so the record is not observation-only: '
    + JSON.stringify(refused));
  releaseListing();
  await held.catch(() => undefined);
  setWorkspaceGuardRecorderForTest();
  assert.equal((await controller.handle(request('open'))).ok, true,
    'after the holder released the guard the open was still refused');
});
