// WB-03.  The workspace panel's buttons have to be unusable exactly while the workspace channel is
// running something.
//
// Why this file exists.  In the 15e window run of 2026-09-23 (`runId 6378753b`, archived under
// `artifacts/WB-02/WB-03/run10/`) the board clicked `[data-action="open-workspace"]` with the button's
// own `disabled === "false"`, and Main refused the switch `BUSY` - naming, as the holder, a
// `list-imports` the page itself had left in flight (`holderAction: 'list-imports'`,
// `holderHeldMs: 311`).  So the page offered an action the controller had to refuse.
//
// The button was usable because every term in `App`'s `disabled` expression is a *panel's own claim*
// (`importBusy || recognitionBusy || reviewBusy`), and a panel stops claiming:
//
//   - `ImportPanel` fires `list-imports` from a mount effect, and leaving `#workspace` unmounts it
//     while the request is still running - its unmount cleanup clears the shared flag;
//   - a `list-imports` refused `BUSY` clears its own flag too, although `BUSY` means the guard is
//     still held by somebody else.  In that run the refusal landed 28 ms before the click.
//
// `workspace-inflight.ts` counts the *requests* instead, and each request releases its own count in
// its `finally` - which runs whether or not the panel is still mounted.  This file holds that down
// from two sides, deliberately not mixed: the module is **driven** (it touches no `window`, so it can
// be), and the panels are checked on their **compiled** output, where esbuild has already resolved
// what each release is really conditional on.

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const root = resolve('.');
const MODULE = 'desktop/renderer/src/workspace-inflight.ts';
const IMPORT_PANEL = 'desktop/renderer/src/ImportPanel.tsx';
const WORKSPACE_PANEL = 'desktop/renderer/src/WorkspacePanel.tsx';
const APP = 'desktop/renderer/src/App.tsx';
const OUT = join(root, 'artifacts', 'WB-03', 'panel');

/** Compile one source file the way the acceptance board's own tooling does, and hand back the
 *  compiled text - the panel's *declared* shape is not what this file asks about, so the source is
 *  only read for `App`, which is checked as wiring rather than as behaviour. */
async function compile(sourcePath, loader) {
  const url = (path) => pathToFileURL(join(root, path)).href;
  const prepared = (await readFile(join(root, sourcePath), 'utf8'))
    .replaceAll("'../../shared/workspace-contract.ts'", `'${url('desktop/shared/workspace-contract.ts')}'`)
    .replaceAll("'../../shared/import-contract.ts'", `'${url('desktop/shared/import-contract.ts')}'`)
    .replaceAll("'./workspace-inflight.ts'", `'${url(MODULE)}'`);
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, sourcePath,
    { loader, jsx: 'automatic', format: 'esm', target: 'esnext' });
  await mkdir(OUT, { recursive: true });
  const written = join(OUT, sourcePath.split('/').pop().replace(/\.tsx?$/u, '.mjs'));
  await writeFile(written, code);
  return { code, module: await import(pathToFileURL(written).href) };
}

/** Fresh module state per test: the count is module-level, so a cached copy would leak across tests -
 *  and a leaked count would make the next test's expectation read as a product failure. */
const freshModule = async () => import(`${pathToFileURL(join(root, MODULE)).href}?fresh=${Math.random()}`);

test('the count follows the requests themselves, and every release is idempotent', async () => {
  const m = await freshModule();
  assert.equal(m.workspaceRequestsInFlight(), 0, 'the count does not start empty');
  let wakes = 0;
  const stop = m.subscribeWorkspaceRequests(() => { wakes += 1; });

  m.noteWorkspaceRequestStarted('a');
  assert.equal(m.workspaceRequestsInFlight(), 1, 'a started request is not counted');
  assert.equal(wakes, 1, 'the start did not wake the listeners once: ' + wakes);
  m.noteWorkspaceRequestStarted('a');
  assert.equal(m.workspaceRequestsInFlight(), 1, 'the same request was counted twice');
  assert.equal(wakes, 1, 'a request that was already counted woke the listeners again: ' + wakes);
  m.noteWorkspaceRequestStarted('b');
  assert.equal(m.workspaceRequestsInFlight(), 2, 'a second request was not counted');
  assert.equal(wakes, 2, 'the second start did not wake the listeners: ' + wakes);

  m.noteWorkspaceRequestFinished('a');
  assert.equal(m.workspaceRequestsInFlight(), 1, 'a finished request was not released');
  assert.equal(wakes, 3, 'the release did not wake the listeners: ' + wakes);
  m.noteWorkspaceRequestFinished('a');
  assert.equal(m.workspaceRequestsInFlight(), 1, 'a double release changed the count');
  // A release for something that was never counted must not decrement a live request's slot: that is
  // the shape that would leave the buttons usable while Main is still running a request.
  m.noteWorkspaceRequestFinished('never-started');
  assert.equal(m.workspaceRequestsInFlight(), 1, 'an unknown release changed the count');
  assert.equal(wakes, 3, 'a release that changed nothing still woke the listeners: ' + wakes);

  m.noteWorkspaceRequestFinished('b');
  assert.equal(m.workspaceRequestsInFlight(), 0, 'the count did not return to empty');
  assert.equal(wakes, 4, 'the last release did not wake the listeners: ' + wakes);
  stop();
});

test('one listener that throws does not leave the others unwoken', async () => {
  const m = await freshModule();
  const heard = [];
  const stopBad = m.subscribeWorkspaceRequests(() => { throw new Error('observer'); });
  const stopGood = m.subscribeWorkspaceRequests(() => { heard.push(m.workspaceRequestsInFlight()); });
  m.noteWorkspaceRequestStarted('x');
  assert.deepEqual(heard, [1], 'the second listener never heard the change: ' + JSON.stringify(heard));
  m.noteWorkspaceRequestFinished('x');
  assert.deepEqual(heard, [1, 0], 'the second listener lost the release: ' + JSON.stringify(heard));
  stopBad(); stopGood();
});

test('the import panel counts after its suppression guard, and releases outside `live()`', async () => {
  const { code } = await compile(IMPORT_PANEL, 'tsx');
  const request = code.slice(code.indexOf('async function request'));
  const guardAt = request.indexOf('pending.current) {');
  const startAt = request.indexOf('noteWorkspaceRequestStarted');
  assert.ok(guardAt !== -1, 'the suppression guard is gone, so this check no longer watches it');
  assert.ok(startAt !== -1, 'the import panel does not count its requests');
  assert.ok(startAt > guardAt,
    'a request the panel swallowed is counted, so the count no longer means "Main was asked to run it"');

  const finallyAt = request.search(/finally\s*\{/u);
  assert.ok(finallyAt !== -1, 'the request has no finally, so nothing releases the count');
  const finallyBody = request.slice(finallyAt, finallyAt + 300);
  const releaseAt = finallyBody.indexOf('noteWorkspaceRequestFinished');
  assert.ok(releaseAt !== -1, 'the count is never released in the finally: ' + finallyBody);
  const liveAt = finallyBody.indexOf('live()');
  assert.ok(liveAt === -1 || releaseAt < liveAt,
    'the release is conditioned on this instance being alive, so a panel unmounted mid-request drops '
    + 'it and leaves the buttons usable while the request still holds the guard: ' + finallyBody);
});

test('the workspace panel counts its own requests the same way', async () => {
  const { code } = await compile(WORKSPACE_PANEL, 'tsx');
  const run = code.slice(code.indexOf('async function run'));
  const guardAt = run.indexOf('pending.current || disabled');
  const startAt = run.indexOf('noteWorkspaceRequestStarted');
  assert.ok(guardAt !== -1, 'the suppression guard is gone, so this check no longer watches it');
  assert.ok(startAt > guardAt, 'a suppressed click is counted, so the count is not "asked of Main"');
  const finallyAt = run.search(/finally\s*\{/u);
  const finallyBody = run.slice(finallyAt, finallyAt + 300);
  assert.ok(finallyBody.includes('noteWorkspaceRequestFinished'),
    'the workspace panel never releases its own count: ' + finallyBody);
});

test('App decides the buttons\' usability from the channel count as well as the panels', async () => {
  const app = await readFile(join(root, APP), 'utf8');
  assert.ok(app.includes('useSyncExternalStore(subscribeWorkspaceRequests, workspaceRequestsInFlight)'),
    'App does not derive the channel term from the count');
  const panel = app.slice(app.indexOf('<WorkspacePanel'));
  const disabled = panel.slice(panel.indexOf('disabled={'), panel.indexOf('} />'));
  assert.ok(disabled.includes('workspaceChannelBusy'),
    'the buttons are still decided only by the panels\' own claims: ' + disabled);
  // The count is a state source, not an observation record: it must not be fed from, or read back
  // out of, the acceptance traces - those stay observation-only (see `import-panel-trace.test.mjs`) -
  // and it must not need a `window` to work.  Checked on the code with the comments removed: the
  // file's own prose names the traces when it explains why they are *not* used.
  const module = await readFile(join(root, MODULE), 'utf8');
  const code = module.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.equal(/__wb02|window\./u.test(code), false,
    'the state source reaches for an acceptance trace or for `window`');
});

test('the count is released for a panel that unmounted, since the request outlives it', async () => {
  // The reading this reproduces is the 15e one: a `list-imports` sent from a mount effect, whose panel
  // is gone by the time Main answers.  The released count is what keeps the buttons honest, so the
  // release must not depend on the caller still being interested.
  const { code } = await compile(IMPORT_PANEL, 'tsx');
  const request = code.slice(code.indexOf('async function request'));
  const finallyAt = request.search(/finally\s*\{/u);
  const finallyBody = request.slice(finallyAt, finallyAt + 300);
  assert.ok(/noteWorkspaceRequestFinished\(id\)/u.test(finallyBody),
    'the release does not name the request it releases: ' + finallyBody);
  // Negative half: the panel's own flag may still be tied to `live()` - that flag is per-instance and
  // is not what the buttons are drawn from once the channel term exists.
  assert.ok(finallyBody.includes('if (live()) setBusy(false)'),
    'the panel\'s own flag changed shape; re-check which flag App reads: ' + finallyBody);
});
