// The T06.2 preview as a screen: the engine's own receipts, driven through the
// real renderer bundle in a real window, graded from the states the window
// measured rather than from what the panel said about itself.
//
// Three separate claims are held here, and they fail independently.
//
//   * The receipts the window renders are the engine's answers *now*.  They are
//     re-resolved from `preview-case.mjs` on every run and compared with the
//     frozen files, so a frozen receipt that has drifted from the engine shows up
//     as a failing test instead of as a window that renders an obsolete draft.
//   * The panel behaves when it is driven.  It is compiled into a real bundle and
//     clicked in a real window, and the identities are re-derived *here* from the
//     receipts - the gaps joined with the tokens - rather than taken from the
//     preview layer, which is the layer under test.
//   * The evidence is bound.  `status` is the aggregate of its own checks, every
//     bound source is re-hashed from disk, and the invariants the window claims
//     are recomputed from the receipts, so a state table cannot be edited into
//     agreement with itself.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {access, mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join, resolve} from 'node:path';
import test from 'node:test';
import electronPath from 'electron';
import {previewBlockedDocuments, previewClearedDocuments, previewDocumentNames} from './fixtures/preview-case.mjs';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const artifactPath = join(root, 'artifacts/T06.2/preview-window.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');

const receipts = {
  cleared: JSON.parse(await readFile(join(root, 'tests/product/fixtures/preview-cleared-receipt.json'), 'utf8')),
  blocked: JSON.parse(await readFile(join(root, 'tests/product/fixtures/preview-blocked-receipt.json'), 'utf8')),
};
const documents = {cleared: previewClearedDocuments, blocked: previewBlockedDocuments};

function harness(request) {
  const result = spawnSync(python, ['-B', 'tools/review/preview_harness.py', 'preview'],
    {cwd: root, input: JSON.stringify({requests: [request]}), encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024});
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).results[0];
}

// The oracle, stated a second time and in this file: a row is the raw value the
// engine reported at the offsets it reported, the draft is those gaps joined with
// the suggested tokens, and the Agent coordinate is the source coordinate minus
// exactly what the substitutions before it removed.  Nothing here asks the
// preview layer anything.
const rowsOf = (receipt) => {
  const rows = [];
  for (const document of receipt.documents)
    for (const finding of document.findings)
      rows.push({rowId: `${document.documentId}#${finding.mentionId}`, documentId: document.documentId,
        start: finding.start, end: finding.end, text: finding.text,
        token: finding.suggestedToken, unplaced: finding.entityId === null});
  return rows;
};
const draftOf = (text, rows) => {
  const pieces = [];
  let cursor = 0;
  for (const row of rows) { pieces.push(text.slice(cursor, row.start), String(row.token)); cursor = row.end; }
  pieces.push(text.slice(cursor));
  return pieces.join('');
};
const spansOf = (rows) => {
  let removed = 0;
  return rows.map((row) => {
    const start = row.start - removed;
    removed += row.text.length - String(row.token).length;
    return {rowId: row.rowId, start, end: start + String(row.token).length};
  });
};
const expectedFor = (caseName, documentId) => {
  const text = documents[caseName].find((entry) => entry.documentId === documentId).text;
  const rows = rowsOf(receipts[caseName]).filter((row) => row.documentId === documentId);
  return {text, rows, draft: draftOf(text, rows), spans: spansOf(rows),
    coordinates: rows.map((row) => `${row.rowId}:${row.start}-${row.end}`),
    agentCoordinates: spansOf(rows).map((span) => `${span.rowId}:${span.start}-${span.end}`)};
};

test('the frozen receipts are what the engine resolves from the cases they name', () => {
  for (const [name, list] of [['cleared', previewClearedDocuments], ['blocked', previewBlockedDocuments]]) {
    const answer = harness({id: name, documents: list, layout: 'full'});
    assert.equal(answer.refused, null);
    assert.equal(answer.error, null);
    // Deep equality on the parsed document: the frozen file is the engine's
    // output, and this is the assertion that keeps it that way.
    assert.deepEqual(answer.receipt, receipts[name]);
    assert.equal(answer.preview.publishable, receipts[name].resolved);
  }
});

test('the two cases carry both halves of the task, and one locateable tail each', () => {
  // A finished case, so the Agent pane has something true to show ...
  assert.equal(receipts.cleared.resolved, true);
  assert.equal(receipts.cleared.stats.mentionCount, 9);
  assert.equal(receipts.cleared.stats.unresolvedMentionCount, 0);
  assert.equal(receipts.cleared.documents.length, 3);
  // ... and one the engine cannot finish, so the same pane has nothing it may
  // show: an occurrence no identifier speaks for would stay in clear text.
  assert.equal(receipts.blocked.resolved, false);
  assert.equal(receipts.blocked.stats.mentionCount, 5);
  const unplaced = rowsOf(receipts.blocked).filter((row) => row.unplaced);
  assert.equal(unplaced.length, 1);
  assert.equal(unplaced[0].rowId, 'b3#b3:4');
  assert.equal(unplaced[0].token, null);
  // Every document must have an occurrence near its *tail*, or "the two panes
  // move together" could not be measured: with everything on screen, both panes
  // showing the picked occurrence is true of an implementation that does nothing.
  // The requirement is stated for the finished case, which is the only one whose
  // two panes ever move - an unpublished case has a refused Agent pane and
  // nothing to scroll.
  for (const caseName of ['cleared', 'blocked']) {
    for (const document of documents[caseName]) {
      const rows = rowsOf(receipts[caseName]).filter((row) => row.documentId === document.documentId);
      assert.ok(rows.length > 0, document.documentId);
      assert.ok(document.text.length > 900, `${document.documentId} must be taller than its column`);
      if (caseName === 'cleared')
        assert.ok(rows[rows.length - 1].start > document.text.length * 0.7,
          `${document.documentId}: the last occurrence must sit near the end of the text`);
      // The labels cover every file, so the document axis can never show a bare id.
      assert.equal(typeof previewDocumentNames[document.documentId], 'string', document.documentId);
    }
  }
});

test('the panel drives the real bundle in a native window', {timeout: 120000}, async () => {
  await access('desktop/renderer/src/PreviewPanel.tsx');
  const {build} = await import('vite');
  const dir = resolve('artifacts/T06.2/preview-ui/task3');
  await mkdir(dir, {recursive: true});
  await build({configFile: false, logLevel: 'error', esbuild: {jsx: 'automatic'},
    define: {'process.env.NODE_ENV': '"production"'},
    build: {outDir: dir, emptyOutDir: false, lib: {entry: resolve('tests/product/fixtures/preview-browser.tsx'),
      name: 'PreviewTest', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel'}}});
  await writeFile(join(dir, 'index.html'),
    '<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const output = await new Promise((done, reject) => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const runner = spawn(electronPath, [resolve('tests/product/fixtures/preview-electron.cjs'), dir,
      resolve('.runtime/t06.2-window-profile')],
      {env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let collected = '';
    runner.stdout.on('data', (data) => collected += data);
    runner.stderr.on('data', (data) => collected += data);
    const timer = setTimeout(() => { runner.kill(); reject(new Error('Preview UI timeout')); }, 90000);
    runner.on('error', reject);
    runner.on('close', (code) => { clearTimeout(timer); if (code === 0) done(collected); else reject(new Error(collected)); });
  });
  assert.match(output, /preview-ui-passed/);
});

test('the window evidence is the aggregate of its own checks and is source-bound', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  assert.equal(artifact.task, 'T06.2');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  const failed = Object.entries(artifact.checks).filter(([, passed]) => passed !== true).map(([name]) => name);
  assert.deepEqual(failed, [], 'every recorded check must be true');
  assert.equal(artifact.status, 'passed');
  assert.ok(Object.keys(artifact.checks).length >= 18, 'the window must carry the checks it graded');
  for (const [path, hash] of Object.entries(artifact.sourceSha256))
    assert.equal(digest(await readFile(path, 'utf8')), hash, path);
  assert.ok(Object.keys(artifact.sourceSha256).length >= 12);
  // The bindings have to include the screen itself, the engine it mirrors and the
  // frozen receipts it renders, or the evidence would describe a different
  // program than the one that ran.
  for (const path of ['desktop/renderer/src/PreviewPanel.tsx', 'desktop/renderer/src/preview.css',
    'desktop/shared/preview-contract.ts', 'python-core/desensitizer_core/sensitive/preview.py',
    'tests/product/fixtures/preview-cleared-receipt.json'])
    assert.ok(path in artifact.sourceSha256, `missing binding: ${path}`);
  assert.equal(artifact.viewport.width, 1366);
  assert.equal(artifact.viewport.height, 900);
  assert.ok(!/:\/|[A-Za-z]:\\/.test(JSON.stringify(artifact)), 'evidence must not contain absolute paths');
});

test('the recorded states hold two panes on one document and are re-derived from the receipts', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  const {states} = artifact;
  const withGrid = states.filter((state) => state.grid !== null);
  assert.ok(withGrid.length >= 7, 'every driven state must be recorded');
  assert.deepEqual(artifact.measurements.layouts.sort(), ['focused', 'full']);
  assert.deepEqual(artifact.measurements.columnCounts, [2, 3]);
  assert.ok(artifact.measurements.marksMeasured > 20);
  assert.deepEqual(artifact.measurements.refusedAgentPaneStates.filter((label) => label === 'blocked-full').length, 1);
  for (const state of withGrid) {
    // One child per pane, and the column count is the number of panes: the two
    // screens are one component under a parameter rather than two that drifted.
    assert.equal(state.grid.children, state.grid.columns, state.label);
    assert.equal(state.grid.children, state.panes.length, state.label);
    const agents = state.panes.filter((pane) => pane.audience === 'agent');
    assert.equal(agents.length, 1, state.label);
    assert.equal(state.panes.at(-1).paneId, agents[0].paneId, state.label);
    const source = state.panes.find((pane) => pane.paneId === 'source');
    const agent = state.panes.find((pane) => pane.paneId === 'redacted');
    assert.ok(source && agent, state.label);
    // The reading pair shares a row, and the Agent pane is to its right.
    assert.ok(source.rect.left < agent.rect.left, state.label);
    assert.equal(source.rect.top, agent.rect.top, state.label);
    assert.ok(agent.rect.right <= state.clientWidth + 1, state.label);
    assert.ok(state.scrollWidth <= state.clientWidth + 1, state.label);
    // Every mark, in both panes, occupies the offsets it declares.
    for (const pane of state.panes) {
      assert.equal(pane.holdsItsOwnSlice, true, `${state.label}/${pane.paneId}`);
      assert.equal(pane.ordered, true, `${state.label}/${pane.paneId}`);
    }
    if (state.grid.layout === 'focused') {
      assert.equal(state.panes.some((pane) => pane.paneId === 'findings'), false, state.label);
      continue;
    }
    // The three-column screen keeps the index to the left of the reading pair.
    const findings = state.panes.find((pane) => pane.paneId === 'findings');
    assert.ok(findings.rect.left < source.rect.left, state.label);
  }
  // The states with a publishable case, re-derived: the source pane is the file,
  // the Agent pane is the draft, and neither has drifted.
  const paired = withGrid.filter((state) => state.panes.find((pane) => pane.paneId === 'redacted').state === 'rendered');
  assert.ok(paired.length >= 6);
  for (const state of paired) {
    const expect = expectedFor(state.case, state.panes.find((pane) => pane.paneId === 'source').documentId);
    const source = state.panes.find((pane) => pane.paneId === 'source');
    const agent = state.panes.find((pane) => pane.paneId === 'redacted');
    assert.equal(source.declaredLength, source.textLength, state.label);
    assert.equal(agent.declaredLength, agent.textLength, state.label);
    assert.deepEqual(source.markRowIds, expect.rows.map((row) => row.rowId), state.label);
    assert.deepEqual(agent.markRowIds, expect.spans.map((span) => span.rowId), state.label);
    assert.ok(agent.textLength < source.textLength, state.label);
  }
  // The two panes move together, and only when the picked occurrence is far
  // enough down the document for there to be somewhere to move to.
  for (const label of artifact.measurements.scrolledStates) {
    const state = states.find((entry) => entry.label === label);
    assert.ok(state, label);
    assert.ok(state.panes.find((pane) => pane.paneId === 'source').scrollTop > 0, label);
    assert.ok(state.panes.find((pane) => pane.paneId === 'redacted').scrollTop > 0, label);
  }
  for (const label of artifact.measurements.selectedStates) {
    const state = states.find((entry) => entry.label === label);
    assert.ok(state, label);
    const source = state.panes.find((pane) => pane.paneId === 'source').selectedRowIds;
    const agent = state.panes.find((pane) => pane.paneId === 'redacted').selectedRowIds;
    assert.equal(source.length, 1, label);
    assert.deepEqual(source, agent, label);
    // The index only exists in the wider layout, so it is only asked to agree
    // where it is on screen.
    if (state.grid.layout === 'focused') assert.equal(state.index.rowCount, 0, label);
    else assert.deepEqual(state.index.selected, source, label);
  }
});

test('the unfinished case refuses the Agent pane and the refusal keeps its secrets', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  const state = artifact.states.find((entry) => entry.label === 'blocked-full');
  const agent = state.panes.find((pane) => pane.paneId === 'redacted');
  const source = state.panes.find((pane) => pane.paneId === 'source');
  assert.equal(agent.state, 'refused');
  assert.equal(agent.refusalCode, 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE');
  assert.equal(agent.declaredLength, null);
  assert.equal(agent.markCount, 0);
  assert.equal(source.state, 'rendered');
  assert.ok(source.markCount > 0, 'the source pane keeps rendering');
  assert.equal(state.stats.publishable, 'false');
  assert.equal(state.stats.substituted, '0');
  assert.equal(state.stats['agent-documents'], '0');
  assert.equal(agent.blockingCount, 1);
  assert.deepEqual(state.blockingRowIds, ['b3#b3:4']);
  assert.equal(state.agentRefusalShown, true);
  // The positive control for every "no refusal was shown" measurement: the panel
  // can reach exactly one refusal by itself, and it is named.
  const refusal = artifact.states.find((entry) => entry.label === 'unreadable');
  assert.equal(refusal.refusal, 'SENSITIVE_PREVIEW_INPUT_INVALID');
  assert.equal(refusal.refusalFocused, true);
  assert.equal(refusal.grid, null);
  assert.deepEqual(refusal.panes, []);
});

test('the bench catches exactly what it declared, and the panel is restored afterwards', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  // A first all-green run is not evidence on its own, so the artifact carries a
  // tampering table: eight edits, each naming beforehand which checks must catch
  // it.  One of them targets the stylesheet, because two panes stacked instead of
  // side by side are broken in a way no count would notice.
  assert.equal(artifact.mutations.length, 8);
  assert.equal(new Set(artifact.mutations.map((entry) => entry.id)).size, 8);
  assert.equal(artifact.panelFailure, null);
  assert.ok(artifact.mutations.some((entry) => entry.id.includes('stack')), 'the layout tampering must be carried');
  const control = artifact.mutations.find((entry) => entry.verdict === 'clean-control');
  assert.ok(control, 'the no-op control must be carried, or "nothing tripped" means nothing');
  assert.deepEqual(control.observed, []);
  const caught = artifact.mutations.filter((entry) => entry !== control);
  assert.equal(caught.length, 7);
  const attributed = [];
  for (const entry of caught) {
    assert.equal(entry.verdict, 'caught-as-declared', entry.id);
    // Every failure that happened was declared in advance - the strict form of
    // the claim, so "it failed for some reason" cannot pass as attribution.
    assert.deepEqual(entry.unexpected, [], entry.id);
    assert.ok(entry.observed.length > 0, entry.id);
    assert.ok(entry.expected.length > 0, entry.id);
    attributed.push(entry.observed.join('|'));
  }
  // The seven are diagnosed differently: a bench that failed the same way for
  // every tampering would be unable to say what broke.
  assert.equal(new Set(attributed).size, attributed.length, 'each tampering must be attributed distinctly');
  // The published run is act one again, on the restored panel: the restoration is
  // byte-compared by the runner, and the green pass is re-derived here.
  assert.equal(artifact.status, 'passed');
  assert.equal(Object.values(artifact.checks).every((passed) => passed === true), true);
  assert.equal(artifact.checks.theBenchIsBackToGreenAfterTheMutations, true);
});

test('the pictures are real, labelled with measured states, and the notes are honest', async () => {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  const labels = new Set(artifact.states.map((entry) => entry.label));
  for (const label of ['cleared-selected-final', 'cleared-focused-final', 'blocked-full'])
    assert.ok(labels.has(label), `${label} must be a measured state`);
  for (const path of [artifact.screenshot, artifact.sourcedScreenshot, artifact.blockedScreenshot]) {
    const bytes = await readFile(path);
    assert.ok(bytes.length > 20000, path);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} must be a PNG`);
    assert.equal((await stat(path)).size, bytes.length);
  }
  assert.equal(new Set([artifact.screenshot, artifact.sourcedScreenshot, artifact.blockedScreenshot]).size, 3);
  assert.match(artifact.bridge, /IPC/);
  assert.ok(artifact.limitations.length >= 6);
  const limitations = artifact.limitations.join('\n');
  for (const message of ['T06.3', 'T06.4', 'T06.1', 'shell-model', 'preview-acceptance.json', 'IPC'])
    assert.ok(limitations.includes(message), `the limitations must name ${message}`);
  // No pane text, no document text and no absolute path may be in the evidence.
  const serialized = JSON.stringify(artifact);
  for (const document of [...previewClearedDocuments, ...previewBlockedDocuments])
    if (document.text.length >= 32) assert.equal(serialized.includes(document.text), false, 'evidence leaked document text');
});
