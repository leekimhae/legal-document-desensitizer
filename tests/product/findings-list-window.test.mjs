// The P06 findings list as a screen: the engine's own receipt, driven through
// the real renderer bundle in a real window, graded from the states the window
// measured rather than from what the panel said about itself.
//
// Three separate claims are held here, and they fail independently.
//
//   * The receipt the window renders is the engine's answer *now*.  It is
//     re-resolved from `findings-case.mjs` on every run and compared with the
//     frozen file, so a frozen receipt that has drifted from the engine shows up
//     as a failing test instead of as a window that renders an obsolete list.
//   * The panel behaves when it is driven.  It is compiled into a real bundle
//     and clicked in a real window, including the states a filter is most
//     tempted to get wrong.
//   * The evidence is bound.  `status` is the aggregate of its own checks, every
//     bound source is re-hashed from disk, and the invariants the window claims
//     are re-derived here from the receipt - so a state table cannot be edited
//     into agreement with itself.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {access, mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join, resolve} from 'node:path';
import test from 'node:test';
import electronPath from 'electron';
import {buildSensitiveReviewList, SENSITIVE_REVIEW_RISKS} from '../../desktop/shared/review-contract.ts';
import {findingsDocumentNames, findingsDocuments} from './fixtures/findings-case.mjs';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const receiptPath = join(root, 'tests/product/fixtures/findings-case-receipt.json');
const artifactPath = join(root, 'artifacts/T06.1/findings-window.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');

const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
const list = buildSensitiveReviewList(receipt);
const awaitingRows = list.rows.filter((row) => row.risk !== 'verified').map((row) => row.rowId);

function harness(request) {
  const result = spawnSync(python, ['-X', 'utf8', '-B', 'tools/review/review_harness.py', 'review'],
    {cwd: root, input: JSON.stringify(request), encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024});
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('the frozen receipt is what the engine resolves from the case it names', () => {
  const answer = harness({documents: findingsDocuments});
  assert.equal(answer.refused, null);
  assert.equal(answer.listRefusal, null);
  // Deep equality on the parsed document: the frozen file is the engine's
  // output, and this is the assertion that keeps it that way.
  assert.deepEqual(answer.receipt, receipt);
  assert.deepEqual(answer.list, JSON.parse(JSON.stringify(list)));
});

test('the case carries all three levels at once and both kinds of open question', () => {
  assert.deepEqual(Object.keys(list.stats.riskCounts).sort(), [...SENSITIVE_REVIEW_RISKS].sort());
  assert.equal(list.resolved, false);
  assert.equal(list.stats.rowCount, 6);
  assert.equal(list.stats.documentCount, 4);
  assert.equal(awaitingRows.length, 2);
  // The two held rows are of different kinds - one waits because the engine
  // abstained, one because an integrity check failed - which is exactly why a
  // workbench must not let a filter near either of them.
  assert.deepEqual(list.rows.filter((row) => row.risk !== 'verified').map((row) => row.risk),
    ['pending-decision', 'unverified']);
  // A name no identifier speaks for keeps its label map entry, and the labels
  // cover every document, so the file axis can never show a bare id here.
  for (const documentId of Object.keys(list.stats.byDocument))
    assert.equal(typeof findingsDocumentNames[documentId], 'string', documentId);
});

test('the panel drives the real bundle in a native window', {timeout: 120000}, async () => {
  await access('desktop/renderer/src/FindingsPanel.tsx');
  const {build} = await import('vite');
  const dir = resolve('artifacts/T06.1/findings-ui/task3');
  await mkdir(dir, {recursive: true});
  await build({configFile: false, logLevel: 'error', esbuild: {jsx: 'automatic'},
    define: {'process.env.NODE_ENV': '"production"'},
    build: {outDir: dir, emptyOutDir: false, lib: {entry: resolve('tests/product/fixtures/findings-browser.tsx'),
      name: 'FindingsTest', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel'}}});
  await writeFile(join(dir, 'index.html'),
    '<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const output = await new Promise((done, reject) => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const runner = spawn(electronPath, [resolve('tests/product/fixtures/findings-electron.cjs'), dir,
      resolve('.runtime/t06.1-window-profile')],
      {env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let collected = '';
    runner.stdout.on('data', (data) => collected += data);
    runner.stderr.on('data', (data) => collected += data);
    const timer = setTimeout(() => { runner.kill(); reject(new Error('Findings UI timeout')); }, 90000);
    runner.on('error', reject);
    runner.on('close', (code) => { clearTimeout(timer); if (code === 0) done(collected); else reject(new Error(collected)); });
  });
  assert.match(output, /findings-ui-passed/);
});

test('the window evidence is the aggregate of its own checks and is source-bound', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  assert.equal(artifact.task, 'T06.1');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  const failed = Object.entries(artifact.checks).filter(([, passed]) => passed !== true).map(([name]) => name);
  assert.deepEqual(failed, [], 'every recorded check must be true');
  assert.equal(artifact.status, 'passed');
  for (const [path, hash] of Object.entries(artifact.sourceSha256))
    assert.equal(digest(await readFile(path, 'utf8')), hash, path);
  assert.ok(Object.keys(artifact.sourceSha256).length >= 12);
  // The bindings have to include the screen itself, the engine it mirrors and
  // the frozen receipt it renders, or the evidence would describe a different
  // program than the one that ran.
  for (const path of ['desktop/renderer/src/FindingsPanel.tsx', 'desktop/shared/review-contract.ts',
    'python-core/desensitizer_core/sensitive/review.py', 'tests/product/fixtures/findings-case-receipt.json'])
    assert.ok(path in artifact.sourceSha256, `missing binding: ${path}`);
  assert.equal(artifact.viewport.width, 1366);
  assert.equal(artifact.viewport.height, 900);
  assert.ok(!/:\/|[A-Za-z]:\\/.test(JSON.stringify(artifact)), 'evidence must not contain absolute paths');
});

test('the recorded states keep the awaiting rows visible and are re-derived from the receipt', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  const {states, measurements, screenshotStates} = artifact;
  assert.equal(states.length, 12, 'every driven state must be recorded');
  assert.deepEqual(measurements.heldRowsDiscovered, [...awaitingRows].sort());
  for (const state of states) {
    const granted = state.refusal === null;
    assert.equal(granted, state.stats !== null, state.label);
    if (!granted) continue;
    assert.equal(state.stats['row-count'], list.stats.rowCount, state.label);
    assert.equal(state.stats.pending, list.stats.pendingCount, state.label);
    // The promise of T06.1, re-derived here rather than taken on trust: the rows
    // the case is still waiting on are on screen, marked, in every single state.
    assert.equal(state.stats['pending-visible'], state.stats.pending, state.label);
    assert.equal(state.stats['pending-hidden'], 0, state.label);
    assert.equal(state.awaitingBadges, state.stats.pending, state.label);
    assert.equal(state.hiddenAlert, false, state.label);
    assert.equal(state.stats.visible, state.stats.matched + state.stats.pinned, state.label);
    assert.equal(state.stats.visible, state.rowIds.length, state.label);
    assert.equal(state.pinnedIds.length, state.stats.pinned, state.label);
    for (const rowId of state.pinnedIds) assert.ok(awaitingRows.includes(rowId), `${state.label}: ${rowId}`);
    assert.equal(state.empty, false, state.label);
  }
  // At least one state names something that matches nothing, and the held rows
  // are still there: the sharpest form of "a filter cannot hide them".
  const zeroMatch = states.filter((state) => state.stats !== null && state.stats.matched === 0);
  assert.ok(zeroMatch.length >= 1, 'the sweep must include a filter that matches nothing');
  for (const state of zeroMatch) {
    assert.equal(state.stats.visible, state.stats.pending);
    assert.deepEqual([...state.rowIds].sort(), [...awaitingRows].sort());
  }
  // The screenshots are labelled with the states they were taken in, and those
  // states are measured like the rest.
  assert.deepEqual(Object.values(screenshotStates).sort(), ['final-unconstrained', 'pinned-final']);
  for (const label of Object.values(screenshotStates))
    assert.ok(states.some((state) => state.label === label), `${label} must be a measured state`);
  const pinned = states.find((state) => state.label === 'pinned-final');
  assert.equal(pinned.stats.pinned, 2);
  assert.equal(pinned.pinnedBadges, 2);
  // The banner that explains why the case is not done yet is on every state that
  // has a list: an unresolved case must not look like a finished one.
  for (const state of states.filter((state) => state.stats !== null))
    assert.equal(state.unresolved, true, state.label);
});

test('the bench catches exactly what it declared, and the panel is restored afterwards', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  // A first all-green run is not evidence on its own, so the artifact carries a
  // tampering table: six edits, each naming beforehand which checks must catch
  // it.  One of them targets the stylesheet, because a list whose rows are in the
  // wrong column is broken in a way no count would notice.
  assert.equal(artifact.mutations.length, 6);
  assert.equal(new Set(artifact.mutations.map((entry) => entry.id)).size, 6);
  assert.equal(artifact.panelFailure, null);
  assert.ok(artifact.mutations.some((entry) => entry.id.includes('second-column')), 'the layout tampering must be carried');
  const control = artifact.mutations.find((entry) => entry.verdict === 'clean-control');
  assert.ok(control, 'the no-op control must be carried, or "nothing tripped" means nothing');
  assert.deepEqual(control.observed, []);
  const caught = artifact.mutations.filter((entry) => entry !== control);
  assert.equal(caught.length, 5);
  for (const entry of caught) {
    assert.equal(entry.verdict, 'caught-as-declared', entry.id);
    // Every failure that happened was declared in advance - the strict form of
    // the claim, so "it failed for some reason" cannot pass as attribution.
    assert.deepEqual(entry.unexpected, [], entry.id);
    assert.ok(entry.observed.length > 0, entry.id);
  }
  // And the four are diagnosed differently: a bench that failed the same way for
  // every tampering would be unable to say what broke.
  const observed = caught.map((entry) => entry.observed.join('|'));
  assert.equal(new Set(observed).size, observed.length, 'each tampering must be attributed distinctly');
  // The published run is act one again, on the restored panel: the restoration is
  // byte-compared by the runner, and the green pass is re-derived here.
  assert.equal(artifact.status, 'passed');
  assert.equal(Object.values(artifact.checks).every((passed) => passed === true), true);
  assert.equal(artifact.checks.theBenchIsBackToGreenAfterTheMutations, true);
});

test('the refusal control, the tab order and the pictures are real', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  const refusal = artifact.states.find((state) => state.label === 'refusal-unreadable-receipt');
  // This is the positive control for every "no refusal was shown" measurement:
  // the panel can reach exactly one refusal by itself, and it is named.
  assert.equal(refusal.refusal, 'SENSITIVE_REVIEW_INPUT_INVALID');
  assert.equal(refusal.stats, null);
  assert.deepEqual(refusal.rowIds, []);
  assert.equal(refusal.refusalFocused, true);
  assert.equal(artifact.states.at(-2).label, 'pinned-final');
  assert.equal(artifact.states.at(-1).label, 'final-unconstrained');
  assert.deepEqual(artifact.tabOrder, ['unverified', 'verified']);
  assert.match(artifact.bridge, /IPC/);
  assert.ok(artifact.limitations.length >= 5);
  const limitations = artifact.limitations.join('\n');
  for (const message of ['T06.3', 'findings-list-acceptance.json', 'shell-model'])
    assert.ok(limitations.includes(message), `the limitations must name ${message}`);
  for (const path of [artifact.screenshot, artifact.pinnedScreenshot]) {
    const bytes = await readFile(path);
    assert.ok(bytes.length > 20000, path);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} must be a PNG`);
    assert.equal((await stat(path)).size, bytes.length);
  }
  assert.notEqual(artifact.screenshot, artifact.pinnedScreenshot);
});
