// WB-03.  Why "open another case" is refused `BUSY` even though nothing forbade it.
//
// The window run's own record (`artifacts/WB-02/case-window-review-step-failure.json`, run 8) shows
// the switch's four steps as `received -> beginDraining: ok -> reclaimAll: ok -> open: refused/BUSY`,
// with the page's trace showing the click was sent and the refusal came back in the same millisecond.
// An instant refusal means the workspace controller's single-flight guard was already held when the
// click arrived - and the panel's own trace shows no panel-issued `open`/`create` outstanding.
//
// The holder is whatever else the *workspace channel* currently has inside the guard.  This file
// measures that contention without a window, so the window's `BUSY` has a named cause.
//
// **What this file does not say** (2026-09-23 correction).  An earlier revision of this header named
// `RecognitionPanel` as the holder.  That was an inference about the producer, and the route check
// refutes it: `RecognitionPanel` mounts only when `stage.id === 'recognize'` (`App.tsx:88`), and 15e
// only ever visits `#workspace` and `#review` - `stageFromHash('#workspace')` falls through to
// `stages[0]`, which is `import` (`shell-model.ts:27`).  So `RecognitionPanel` is *never mounted*
// during 15e and cannot be its holder.  The holder is read from the guard's own variable and
// asserted in `workspace-switch-guard-holder.test.mjs`; this file only proves the guard is shared.
//
// The listing is held deterministically through the routing seam the controller already awaits
// (`list-routes` -> `routing.list`), rather than by racing a fast local read: a race would pass or
// fail depending on the machine, which is exactly the kind of reading this file must not produce.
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

const request = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), action, ...extra });

async function oneCase(label) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-guard-'));
  const internal = join(root, 'internal'); const parent = join(root, 'publish-' + label);
  await mkdir(internal, { recursive: true }); await mkdir(parent, { recursive: true });
  const store = new WorkspaceStore(internal, '1.0.0');
  const created = await store.create(parent, label);
  const { caseRoot } = await store.importContext(created.workspaceId);
  return { root, store, created, caseRoot };
}

test('a listing in flight refuses a concurrent open with the same BUSY the window saw', async (t) => {
  const jia = await oneCase('甲');
  t.after(async () => { await rm(jia.root, { recursive: true, force: true }); });

  // Hold `list-routes` on a gate the test owns; the controller awaits it with `busy` set.
  let releaseListing = () => undefined;
  const gate = new Promise((done) => { releaseListing = done; });
  const controller = createWorkspaceController(jia.store, async () => jia.caseRoot, undefined, {
    list: async () => { await gate; return []; },
    route: async () => { throw new Error('unused'); },
  });

  // Enter the active case first: `list-routes` refuses without one, and so would the open.
  assert.equal((await controller.handle(request('open'))).ok, true, 'the first open was refused');

  const held = controller.handle(request('list-routes'));
  // The very next request - the lawyer's "open another case" - meets the guard.
  const during = await controller.handle(request('open'));
  assert.equal(during.ok, false, `a concurrent open was answered, so no guard is held: ${JSON.stringify(during)}`);
  assert.equal(during.error.code, 'BUSY',
    `the concurrent open was refused ${JSON.stringify(during.error)} rather than BUSY`);

  // Releasing the listing lets the *same* kind of open through: the refusal was about the guard,
  // not about the request.
  releaseListing();
  await held.catch(() => undefined);
  assert.equal((await controller.handle(request('open'))).ok, true,
    'after the listing settled the open was still refused, so the cause is not the guard');
});

test('the guard is shared: create is refused too, while a listing is in flight', async (t) => {
  const jia = await oneCase('甲');
  t.after(async () => { await rm(jia.root, { recursive: true, force: true }); });
  let releaseListing = () => undefined;
  const gate = new Promise((done) => { releaseListing = done; });
  const controller = createWorkspaceController(jia.store, async () => jia.caseRoot, undefined, {
    list: async () => { await gate; return []; },
    route: async () => { throw new Error('unused'); },
  });
  await controller.handle(request('open'));
  const held = controller.handle(request('list-routes'));
  const refused = await controller.handle(request('create', { caseLabel: '乙' }));
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'BUSY',
    'a different action met the same guard, so one component\'s listing blocks the whole channel');
  releaseListing();
  await held.catch(() => undefined);
});
