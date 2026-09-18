import test from 'node:test';
import assert from 'node:assert/strict';

// §4.11's state machine, exercised on the registry itself.  The window-level
// readings (a real request refused during a real switch) need a window, and are
// the `case-session-epoch` window case; what is checkable here is the order of the
// steps and what each failure leaves behind.

const registry = () => import('../../desktop/electron/case/session-registry.ts');

test('the sequence closes the door before it sweeps the room', async () => {
  const { CaseSessionRegistry } = await registry();
  const session = new CaseSessionRegistry();
  const events = [];
  session.join(() => events.push('cancel'), async () => { events.push('reclaim'); return true; });
  session.beginDraining();
  // A write that arrives while the reclaim verdict is pending must not be admitted:
  // the earlier design started at "cancel", and a write arriving then would start
  // work on the case that was being torn down.
  assert.equal(session.permits({ writes: true, startsWork: true }), false);
  assert.equal(session.permits({ writes: false, startsWork: true }), true, 'draining refuses writes, not reads');
  await session.reclaimAll();
  await session.settle('case-b');
  assert.deepEqual(events, ['cancel', 'reclaim']);
  assert.equal(session.permits({ writes: true, startsWork: true }), true, 'step 6 reopens the door');
  assert.equal(session.snapshot().workspaceId, 'case-b');
  assert.equal(session.snapshot().epoch, 1);
});

test('an unconfirmed reclaim blocks the session instead of moving the case', async () => {
  const { CaseSessionRegistry } = await registry();
  const session = new CaseSessionRegistry();
  let reclaims = 0;
  session.join(() => {}, async () => { reclaims++; return reclaims > 1; });
  assert.equal(session.beginDraining(), true);
  assert.equal(await session.reclaimAll(), false);
  assert.equal(session.snapshot().state, 'blocked');
  assert.equal(session.snapshot().workspaceId, null, 'the case did not change');
  assert.equal(session.snapshot().epoch, 0);
  // blocked refuses work-starters as well as writes, and leaves side-effect-free
  // reads alone: `decisions.state` and `task.status` have to keep working so the
  // lawyer can see what is still outstanding.
  assert.equal(session.permits({ writes: true, startsWork: true }), false);
  assert.equal(session.permits({ writes: false, startsWork: true }), false);
  assert.equal(session.permits({ writes: false, startsWork: false }), true);
  // Repeating the switch is not a way out, because repeating it while orphans may
  // live is what step 2 exists to prevent.
  assert.equal(session.beginDraining(), false);
  assert.equal(session.snapshot().epoch, 0);
  // Retrying the reclaim is, and it comes back to the *old* case.
  assert.equal(await session.retryReclaim(), true);
  assert.equal(session.snapshot().state, 'open');
  assert.equal(session.snapshot().workspaceId, null);
});

test('a new case that cannot be opened leaves the session on the old one', async () => {
  const { CaseSessionRegistry } = await registry();
  const session = new CaseSessionRegistry();
  await session.switchTo('case-a', { prepare: async () => {} });
  const before = session.snapshot();
  await assert.rejects(session.switchTo('case-b', { prepare: async () => { throw new Error('WORKSPACE_INVALID'); } }));
  const after = session.snapshot();
  assert.equal(after.workspaceId, before.workspaceId, 'the fallback table says the id stays');
  assert.equal(after.epoch, before.epoch, 'and the epoch does not move either');
  assert.equal(after.state, 'open', 'the old case still takes work');
  // A second switch is possible afterwards: the session is not stuck draining.
  const moved = await session.switchTo('case-b', { prepare: async () => {} });
  assert.deepEqual(moved, { ok: true, workspaceId: 'case-b', epoch: before.epoch + 1 });
});

test('a switch already in flight rejects the next one rather than interleaving', async () => {
  const { CaseSessionRegistry } = await registry();
  const session = new CaseSessionRegistry();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  session.join(() => {}, async () => { await held; return true; });
  const first = session.switchTo('case-a', { prepare: async () => {} });
  const second = await session.switchTo('case-b', { prepare: async () => {} });
  assert.deepEqual(second, { ok: false, code: 'WORKSPACE_DRAINING' });
  assert.equal(session.beginDraining(), false);
  release();
  assert.equal((await first).ok, true);
  assert.equal(session.snapshot().workspaceId, 'case-a');
});

test('the epoch and the case identity are separate conditions, and both are checked', async () => {
  const { CaseSessionRegistry } = await registry();
  const session = new CaseSessionRegistry();
  await session.switchTo('case-a', { prepare: async () => {} });
  const start = session.snapshot();
  assert.equal(session.sameEpoch(start), true);
  // Same case id, different epoch: going away and coming back to one case is still
  // a request that started before the round trip.  This is why the two are not one
  // number - the case came back but the request did not survive.
  await session.switchTo('case-b', { prepare: async () => {} });
  await session.switchTo('case-a', { prepare: async () => {} });
  assert.equal(session.snapshot().workspaceId, start.workspaceId);
  assert.equal(session.sameEpoch(start), false);
});

test('a channel that leaves stops being cancelled', async () => {
  const { CaseSessionRegistry } = await registry();
  const session = new CaseSessionRegistry();
  let cancelled = 0;
  const leave = session.join(() => cancelled++, async () => true);
  session.beginDraining();
  await session.reclaimAll();
  assert.equal(cancelled, 1);
  await session.settle('case-a');
  leave();
  session.beginDraining();
  await session.reclaimAll();
  assert.equal(cancelled, 1, 'an unregistered channel is not cancelled again');
});
