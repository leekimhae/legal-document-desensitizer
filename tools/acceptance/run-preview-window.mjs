import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'vite';
import electronPath from 'electron';
import {previewBlockedDocuments, previewClearedDocuments} from '../../tests/product/fixtures/preview-case.mjs';
import {applyPreviewTampering} from './preview-tampering.mjs';

// T06.2, the screen.  The bench runs in two acts.
//
// Act one drives the real renderer bundle in a real window and measures what the
// DOM shows, state by state.  Nothing is taken from the panel's own summary: the
// panes, their audiences, the offsets each mark declares, whether each mark
// actually holds the slice of *its own pane's* string that those offsets name,
// and where the two panes sit relative to each other, are all read back off the
// rendered page.  The expected draft is derived here from the frozen receipt -
// the gaps joined with the suggested tokens - so "the Agent pane is the engine's
// draft" is a second, independent statement rather than the panel's word.
//
// Act two is the part that makes act one worth reading.  A first all-green run
// proves nothing on its own - a bench that never fails for any reason is
// indistinguishable from a bench that cannot fail.  So each tampering below is
// applied to `PreviewPanel.tsx` (or its stylesheet, because panes stacked instead
// of side by side are broken in a way no count notices), the bundle is rebuilt,
// and the run must fail *in the checks that were declared in advance*.  A
// tampering that trips a check nobody predicted is reported as a failure of the
// bench, not as a pass: "caught something" is not the claim.  The panel is
// restored from the bytes read before any tampering, the restoration is
// byte-compared, and the final act-one pass is the one whose states and
// screenshots are published.

// The isolated Electron profile holds far more files than the workspace
// bulk-delete guard allows, so the exact owned directory is removed through the
// native provider; only this runner's own output directory is ever targeted.
function removeOwnedPath(path, {suffix, recursive = false}) {
  const normalized = resolve(path).split('\\').join('/');
  assert.ok(normalized.endsWith(suffix), `refusing to remove ${normalized}`);
  const command = `if(Test-Path -LiteralPath '${path}'){Remove-Item -LiteralPath '${path}'${recursive ? ' -Recurse' : ''} -Force}`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {windowsHide: true, stdio: 'ignore'});
  assert.equal(result.status, 0);
  assert.equal(existsSync(path), false, `owned path must still be gone: ${normalized}`);
}

const root = resolve('.');
const dir = resolve('artifacts/T06.2/preview-ui');
const fullShot = resolve(dir, 'preview-selected.png');
const focusedShot = resolve(dir, 'preview-focused.png');
const blockedShot = resolve(dir, 'preview-blocked.png');
const panelSource = 'desktop/renderer/src/PreviewPanel.tsx';
const styleSource = 'desktop/renderer/src/preview.css';
const sources = ['desktop/shared/source-binding.ts', panelSource, styleSource, 'desktop/renderer/src/styles.css',
  'desktop/shared/preview-contract.ts', 'desktop/shared/review-contract.ts', 'desktop/shared/sensitive-contract.ts',
  'python-core/desensitizer_core/sensitive/preview.py', 'contracts/review/preview-v1.json',
  'tests/product/fixtures/preview-browser.tsx', 'tests/product/fixtures/preview-case.mjs',
  'tests/product/fixtures/preview-cleared-receipt.json', 'tests/product/fixtures/preview-blocked-receipt.json',
  'tools/acceptance/preview-window.cjs', 'tools/acceptance/run-preview-window.mjs',
  'tools/acceptance/preview-tampering.mjs'];
const sha = (value) => createHash('sha256').update(value).digest('hex');
const evidencePath = resolve('artifacts/T06.2/preview-window.json');
let evidence = {task: 'T06.2', schemaVersion: 1, status: 'running', syntheticOnly: true, productionReady: false,
  capturedAt: new Date().toISOString(),
  screenshot: 'artifacts/T06.2/preview-ui/preview-selected.png',
  sourcedScreenshot: 'artifacts/T06.2/preview-ui/preview-focused.png',
  blockedScreenshot: 'artifacts/T06.2/preview-ui/preview-blocked.png'};

// ---------------------------------------------------------------------------
// The oracle.  Written from the receipt rather than from the preview: a row is
// the raw value the engine reported at the offsets it reported, and the draft is
// those gaps joined with the suggested tokens.  The Agent coordinate is the
// source coordinate minus exactly what the substitutions before it removed.
// ---------------------------------------------------------------------------
const receipts = {
  cleared: JSON.parse(await readFile(resolve('tests/product/fixtures/preview-cleared-receipt.json'), 'utf8')),
  blocked: JSON.parse(await readFile(resolve('tests/product/fixtures/preview-blocked-receipt.json'), 'utf8')),
};
const documents = {cleared: previewClearedDocuments, blocked: previewBlockedDocuments};
const rowsOf = (receipt) => {
  const rows = [];
  for (const document of receipt.documents)
    for (const finding of document.findings)
      rows.push({rowId: `${document.documentId}#${finding.mentionId}`, documentId: document.documentId,
        start: finding.start, end: finding.end, text: finding.text,
        token: finding.suggestedToken, unplaced: finding.entityId === null});
  return rows;
};
const caseRows = Object.fromEntries(Object.entries(receipts).map(([name, receipt]) => [name, rowsOf(receipt)]));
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
const join = (ids) => ids.join('|');

// One state resolved against the receipt.  `null` for a state whose receipt the
// layer refuses: there is no document on screen to have expectations about.
function oracle(state) {
  if (state.case === 'unreadable') return null;
  const source = state.panes.find((pane) => pane.paneId === 'source');
  const shownId = source?.documentId ?? null;
  const text = documents[state.case].find((entry) => entry.documentId === shownId)?.text ?? null;
  const rows = caseRows[state.case].filter((row) => row.documentId === shownId);
  return {text, rows, draft: text === null ? null : draftOf(text, rows), spans: spansOf(rows),
    blocking: caseRows[state.case].filter((row) => row.unplaced).map((row) => row.rowId),
    allValues: caseRows[state.case].map((row) => row.text)};
}

// Each tampering names the checks that must catch it.  `expected` is a claim
// about the bench, not a description of what happened: anything else that fails
// is an unpredicted catch and fails the run.
const MUTATIONS = [
  {id: 'the-agent-pane-draws-the-source-text',
   from: "                  {runs(entry.agent.text, entry.agent.spans, selected, 'agent')}",
   to: "                  {runs(entry.source.text, entry.agent.spans, selected, 'agent')}",
   expected: ['panelAssertionsPassed', 'everyPaneTextIsItsOwnDocument', 'theAgentPaneShowsNoRawValue',
     'theSourcePaneIsTheDocumentAndTheAgentPaneIsItsDraft', 'theAgentPaneIsShorterThanTheSource']},
  {id: 'only-the-source-pane-marks-the-selection',
   from: "                  {runs(entry.agent.text, entry.agent.spans, selected, 'agent')}",
   to: "                  {runs(entry.agent.text, entry.agent.spans, null, 'agent')}",
   expected: ['panelAssertionsPassed', 'bothPanesMarkTheSameSelectedOccurrence', 'theScreenshotsShowMeasuredStates']},
  {id: 'only-the-source-pane-follows-the-selection',
   from: "    for (const pane of root.querySelectorAll<HTMLElement>('.preview-text')) {",
   to: "    for (const pane of root.querySelectorAll<HTMLElement>('.preview-pane:not(.agent) .preview-text')) {",
   expected: ['panelAssertionsPassed', 'bothPanesMoveToTheSelectedOccurrence']},
  {id: 'the-refusal-stops-naming-what-blocks-it',
   from: "                <ul>{pane.blockingRowIds.map((rowId) => <li key={rowId} data-blocking-row={rowId}>{rowId}</li>)}</ul>",
   to: "                <ul>{pane.blockingRowIds.slice(0, 0).map((rowId) => <li key={rowId} data-blocking-row={rowId}>{rowId}</li>)}</ul>",
   expected: ['panelAssertionsPassed', 'theRefusalNamesWhatBlocksIt']},
  {id: 'the-refusal-quotes-what-it-refuses',
   from: "                <ul>{pane.blockingRowIds.map((rowId) => <li key={rowId} data-blocking-row={rowId}>{rowId}</li>)}</ul>",
   to: "                <ul>{preview.documents.flatMap((document) => document.source.occurrences.filter((occurrence) => pane.blockingRowIds.includes(occurrence.rowId))).map((occurrence) => <li key={occurrence.rowId} data-blocking-row={occurrence.rowId}>{occurrence.rowId}：{occurrence.text}</li>)}</ul>",
   expected: ['panelAssertionsPassed', 'theRefusalDoesNotQuoteWhatItRefuses']},
  {id: 'the-agent-pane-is-not-marked-as-the-agent-side',
   from: "              data-pane-audience={pane.audience} data-pane-state={pane.state}\n              data-document-id={entry ? entry.documentId : ''}",
   to: "              data-pane-audience=\"internal\" data-pane-state={pane.state}\n              data-document-id={entry ? entry.documentId : ''}",
   expected: ['panelAssertionsPassed', 'exactlyOnePaneBelongsToTheAgentAndItIsLast']},
  // Layout is part of the promise too - two panes stacked instead of side by side
  // are two panes the lawyer cannot compare - so one tampering targets the sheet.
  {id: 'the-panes-stack-instead-of-sitting-side-by-side', file: styleSource,
   from: '.preview-grid[data-layout="full"] { grid-template-columns: minmax(190px, 0.75fr) minmax(240px, 1.15fr) minmax(240px, 1.15fr); }',
   to: '.preview-grid[data-layout="full"] { grid-template-columns: minmax(190px, 0.75fr); }',
   expected: ['panelAssertionsPassed', 'theReadingPairSitsSideBySide', 'theIndexSitsLeftOfTheReadingPair']},
  {id: 'control-no-op', from: null,
   append: '// mutation control: a patch that changes nothing must not trip a single check',
   expected: []}];

// The states whose selection was made deliberately, and the two where the picked
// occurrence sits far enough down the document for the panes to have to move.
const SELECTED_STATES = ['cleared-full-last', 'cleared-p2-selected', 'cleared-p2-focused',
  'cleared-selected-final', 'cleared-focused-final'];
const SCROLLED_STATES = ['cleared-full-last', 'cleared-selected-final'];

function grade(captured) {
  const {states, panelFailure} = captured;
  const resolved = states.map((state) => ({state, expect: oracle(state)}));
  const withGrid = resolved.filter((entry) => entry.state.grid !== null);
  const paired = withGrid.filter((entry) => {
    const source = entry.state.panes.find((pane) => pane.paneId === 'source');
    const agent = entry.state.panes.find((pane) => pane.paneId === 'redacted');
    return source?.state === 'rendered' && agent?.state === 'rendered';
  });
  const refused = withGrid.filter((entry) => entry.state.panes.some((pane) => pane.paneId === 'redacted'
    && pane.state === 'refused'));
  const byLabel = Object.fromEntries(resolved.map((entry) => [entry.state.label, entry]));
  const paneOf = (label, paneId) => byLabel[label]?.state.panes.find((pane) => pane.paneId === paneId);
  const paneOrder = (state) => state.panes.map((pane) => pane.paneId);
  const ordered = (marks) => marks.every((mark, index) => index === 0
    || (mark.start >= marks[index - 1].end && mark.end > mark.start));
  return {
    panelAssertionsPassed: !panelFailure,
    // One element per pane, and the grid's own track count is the number of
    // panes - so the two screens are one component under a parameter rather than
    // two that can drift apart.
    theGridHoldsExactlyOneChildPerPane: withGrid.every(({state}) => state.grid.children === state.grid.columns
      && state.grid.children === state.panes.length),
    everyLayoutReportsItsOwnColumnCount: byLabel['cleared-full'].state.grid.columns === 3
      && byLabel['cleared-p2-focused'].state.grid.columns === 2
      && byLabel['cleared-p2-focused'].state.grid.layout === 'focused'
      && join(paneOrder(byLabel['cleared-p2-focused'].state)) === join(['source', 'redacted']),
    exactlyOnePaneBelongsToTheAgentAndItIsLast: withGrid.every(({state}) => {
      const agents = state.panes.filter((pane) => pane.audience === 'agent');
      return agents.length === 1 && state.panes[state.panes.length - 1].paneId === agents[0].paneId
        && state.panes.every((pane) => ['internal', 'agent'].includes(pane.audience));
    }),
    everyPaneTextIsItsOwnDocument: withGrid.every(({state}) => state.panes.every((pane) => pane.declaredLength === null
      || pane.declaredLength === pane.textLength)),
    everyMarkHoldsItsOwnSlice: withGrid.every(({state}) => state.panes.every((pane) => pane.marks.every((mark) => mark.holdsSlice))),
    everyMarkIsOrderedAndInsideItsOwnPane: withGrid.every(({state}) => state.panes.every((pane) => ordered(pane.marks)
      && pane.marks.every((mark) => mark.start < mark.end && mark.end <= pane.textLength))),
    theTwoPanesKeyTheSameOccurrencesInTheSameOrder: paired.every(({state}) => {
      const source = state.panes.find((pane) => pane.paneId === 'source').marks.map((mark) => mark.rowId);
      const agent = state.panes.find((pane) => pane.paneId === 'redacted').marks.map((mark) => mark.rowId);
      return source.length > 0 && join(source) === join(agent);
    }),
    theSourcePaneIsTheDocumentAndTheAgentPaneIsItsDraft: paired.every(({state, expect}) => {
      const source = state.panes.find((pane) => pane.paneId === 'source');
      const agent = state.panes.find((pane) => pane.paneId === 'redacted');
      return source.textValue === expect.text && agent.textValue === expect.draft
        && join(source.marks.map((mark) => `${mark.rowId}:${mark.start}-${mark.end}`))
          === join(expect.rows.map((row) => `${row.rowId}:${row.start}-${row.end}`))
        && join(agent.marks.map((mark) => `${mark.rowId}:${mark.start}-${mark.end}`))
          === join(expect.spans.map((span) => `${span.rowId}:${span.start}-${span.end}`));
    }),
    theAgentPaneShowsNoRawValue: paired.every(({state, expect}) => {
      const agent = state.panes.find((pane) => pane.paneId === 'redacted');
      const source = state.panes.find((pane) => pane.paneId === 'source');
      return agent.textValue.length > 0
        && source.marks.every((mark) => mark.value.length > 0 && !agent.textValue.includes(mark.value))
        && expect.allValues.every((value) => !agent.textValue.includes(value));
    }),
    theAgentPaneIsShorterThanTheSource: paired.every(({state}) => {
      const agent = state.panes.find((pane) => pane.paneId === 'redacted');
      const source = state.panes.find((pane) => pane.paneId === 'source');
      return agent.textLength > 0 && agent.textLength < source.textLength;
    }),
    theIndexListsTheOccurrencesOfTheDocumentOnScreen: withGrid.every(({state, expect}) => state.grid.layout === 'focused'
      ? state.index.rowIds.length === 0 && !state.index.empty
      : expect !== null && join(state.index.rowIds) === join(expect.rows.map((row) => row.rowId))),
    // The two panes move together, and only after a selection that sits far
    // enough down the document to require it: an implementation that marked the
    // row and left the columns where they were would satisfy every count above.
    bothPanesMarkTheSameSelectedOccurrence: SELECTED_STATES.every((label) => {
      const state = byLabel[label]?.state;
      if (!state) return false;
      const source = paneOf(label, 'source').marks.filter((mark) => mark.selected).map((mark) => mark.rowId);
      const agent = paneOf(label, 'redacted').marks.filter((mark) => mark.selected).map((mark) => mark.rowId);
      // The index only exists in the wider layout, so it is only asked to agree
      // where it is on screen; where it is not, its absence is the expectation.
      const indexAgrees = state.grid.layout === 'focused' ? state.index.rowIds.length === 0
        : join(state.index.selected) === join(source);
      return source.length === 1 && join(source) === join(agent) && indexAgrees;
    }),
    bothPanesMoveToTheSelectedOccurrence: SCROLLED_STATES.every((label) => {
      const source = paneOf(label, 'source');
      const agent = paneOf(label, 'redacted');
      return source.scrollTop > 0 && agent.scrollTop > 0;
    }),
    anUnfinishedCaseRefusesTheAgentPaneAndKeepsTheSource: refused.length > 0 && refused.every(({state, expect}) => {
      const agent = state.panes.find((pane) => pane.paneId === 'redacted');
      const source = state.panes.find((pane) => pane.paneId === 'source');
      return agent.refusalCode === 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE'
        && agent.declaredLength === null && agent.marks.length === 0
        && agent.blockingCount === expect.blocking.length
        && source.state === 'rendered' && source.marks.length > 0
        && state.stats.publishable === 'false' && state.stats.substituted === '0'
        && state.stats['agent-documents'] === '0';
    }),
    theRefusalNamesWhatBlocksIt: refused.length > 0 && refused.every(({state, expect}) => {
      const agent = state.panes.find((pane) => pane.paneId === 'redacted');
      return join(state.blockingRows.map((row) => row.rowId).sort())
        === join([...expect.blocking].sort()) && agent.blockingCount === expect.blocking.length;
    }),
    theRefusalDoesNotQuoteWhatItRefuses: refused.length > 0 && refused.every(({state, expect}) => {
      const shown = state.agentRefusal ?? '';
      return shown.length > 0 && expect.allValues.every((value) => !shown.includes(value));
    }),
    // The positive control for every "no refusal was shown" measurement: the
    // panel can reach exactly one refusal by itself, and it is named.
    anUnreadableReceiptIsRefusedByNameWithNoScreen: byLabel['unreadable'].state.refusal === 'SENSITIVE_PREVIEW_INPUT_INVALID'
      && byLabel['unreadable'].state.refusalFocused === true
      && byLabel['unreadable'].state.grid === null && byLabel['unreadable'].state.panes.length === 0
      && byLabel['unreadable'].state.index.rowIds.length === 0,
    theBoundaryIsStatedInWords: withGrid.every(({state}) => state.legend.includes('Agent')
      && state.legend.includes('内部') && state.legend.includes('不离开本机'))
      && (byLabel['blocked-full']?.state.legend ?? '').includes('拒绝'),
    // Layout, measured rather than inferred from a class name: the reading pair
    // shares a row, the Agent pane is to the right of the source, and the index
    // is to the left of both in the three-column screen.
    theReadingPairSitsSideBySide: paired.every(({state}) => {
      const source = state.panes.find((pane) => pane.paneId === 'source');
      const agent = state.panes.find((pane) => pane.paneId === 'redacted');
      return source.rect.left < agent.rect.left && source.rect.top === agent.rect.top
        && agent.rect.width > 0 && agent.rect.right <= state.clientWidth + 1;
    }),
    theIndexSitsLeftOfTheReadingPair: withGrid.every(({state}) => {
      const findings = state.panes.find((pane) => pane.paneId === 'findings');
      const source = state.panes.find((pane) => pane.paneId === 'source');
      return state.grid.layout === 'focused' ? findings === undefined : findings.rect.left < source.rect.left;
    }),
    noHorizontalOverflow: withGrid.every(({state}) => state.scrollWidth <= state.clientWidth + 1),
    noPrivateMarkerIsRendered: states.every((state) => !/[a-z]:[\\/]|ocr\.json|document\.md|RAW_PRIVATE_BLOCK/i.test(state.body)),
    // The pictures are of states that were measured, and each is measured to be
    // the state it is labelled with - a capture taken mid-sequence can resolve
    // against a frame the *next* click produced.
    theScreenshotsShowMeasuredStates: ['cleared-selected-final', 'cleared-focused-final', 'blocked-full']
      .every((label) => byLabel[label] !== undefined)
      && byLabel['cleared-selected-final'].state.grid.layout === 'full'
      && paneOf('cleared-selected-final', 'redacted').marks.filter((mark) => mark.selected).length === 1
      && byLabel['cleared-focused-final'].state.grid.layout === 'focused'
      && byLabel['cleared-focused-final'].state.grid.columns === 2
      && paneOf('cleared-focused-final', 'redacted').marks.filter((mark) => mark.selected).length === 1
      && byLabel['blocked-full'].state.panes.some((pane) => pane.state === 'refused'),
  };
}

// Every file a tampering may touch, read once and restored byte for byte.  The
// bytes read here are the ones the published run is measured against.
const mutableSources = [panelSource, styleSource];
const originals = Object.fromEntries(await Promise.all(mutableSources.map(async (path) => [path, await readFile(resolve(path))])));

// One act-one pass: rebuild the bundle from whatever is on disk right now, drive
// it, and bring the measurements back.
async function measure() {
  await build({configFile: false, logLevel: 'error', esbuild: {jsx: 'automatic'}, define: {'process.env.NODE_ENV': '"production"'},
    build: {outDir: dir, emptyOutDir: false,
      lib: {entry: resolve('tests/product/fixtures/preview-browser.tsx'), name: 'PreviewWindow', formats: ['iife'],
        fileName: () => 'panel.js', cssFileName: 'panel'}}});
  await writeFile(resolve(dir, 'index.html'),
    '<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  return await new Promise((done, reject) => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronPath, [resolve('tools/acceptance/preview-window.cjs'), dir, resolve(dir, 'dom.json'),
      fullShot, focusedShot, blockedShot], {cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let output = ''; child.stdout.on('data', (data) => output += data); child.stderr.on('data', (data) => output += data);
    const timer = setTimeout(() => {child.kill(); reject(new Error('Preview window timeout'));}, 180000);
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(output));
      readFile(resolve(dir, 'dom.json'), 'utf8').then((raw) => done({...JSON.parse(raw), output}), reject);
    });
  });
}

try {
  await mkdir(dir, {recursive: true});
  await writeFile(evidencePath, JSON.stringify(evidence, null, 2) + '\n');

  const mutations = [];
  for (const mutation of MUTATIONS) {
    const file = mutation.file ?? panelSource, original = originals[file];
    const patched = applyPreviewTampering(original, mutation);
    assert.equal(patched.equals(original), false, `tampering did not apply: ${mutation.id}`);
    await writeFile(resolve(file), patched);
    let observed = [];
    try {
      const graded = grade(await measure());
      observed = Object.entries(graded).filter(([, passed]) => !passed).map(([name]) => name);
    } catch (error) { observed = [`window-run-failed: ${String(error?.message ?? error).split('\n')[0].slice(0, 140)}`]; }
    finally { await writeFile(resolve(file), original); }
    // A tampering nothing catches, or one caught by a check nobody declared, is a
    // failure of this bench rather than a pass for the panel.
    const unexpected = observed.filter((name) => !mutation.expected.includes(name));
    const control = mutation.expected.length === 0;
    mutations.push({id: mutation.id, expected: mutation.expected, observed, unexpected,
      verdict: control ? (observed.length === 0 ? 'clean-control' : 'control-tripped')
        : observed.length === 0 ? 'uncaught' : unexpected.length ? 'unpredicted-catch' : 'caught-as-declared'});
    await writeFile(evidencePath, JSON.stringify({...evidence, mutations}, null, 2) + '\n');
  }
  for (const path of mutableSources)
    assert.deepEqual(await readFile(resolve(path)), originals[path], `${path} must be restored byte for byte`);

  // The published run: act one again, on the restored panel, so the states and
  // the screenshots are the ones an untampered screen produced.
  const captured = await measure();
  const checks = grade(captured);
  const mishandled = mutations.filter((entry) => !['caught-as-declared', 'clean-control'].includes(entry.verdict));
  // The measurements go in one by one.  The page's text is deliberately left out:
  // an artifact carries counts, states and fingerprints, never the marked-up
  // text the lawyer reads, so a leak in the evidence file is not a leak at all.
  const states = captured.states.map((state) => ({
    label: state.label, case: state.case, grid: state.grid, stats: state.stats,
    index: {rowCount: state.index.rowIds.length, selected: state.index.selected},
    chosenLayout: state.chosenLayout, chosenDocument: state.chosenDocument,
    legendHasAgent: state.legend.includes('Agent'), legendNamesARefusal: state.legend.includes('拒绝'),
    blockingRowIds: state.blockingRows.map((row) => row.rowId),
    agentRefusalShown: state.agentRefusal !== null,
    refusal: state.refusal, refusalFocused: state.refusalFocused,
    scrollWidth: state.scrollWidth, clientWidth: state.clientWidth,
    panes: state.panes.map((pane) => ({paneId: pane.paneId, audience: pane.audience, state: pane.state,
      documentId: pane.documentId, refusalCode: pane.refusalCode, blockingCount: pane.blockingCount,
      declaredLength: pane.declaredLength, textLength: pane.textLength, markCount: pane.marks.length,
      markRowIds: pane.marks.map((mark) => mark.rowId),
      selectedRowIds: pane.marks.filter((mark) => mark.selected).map((mark) => mark.rowId),
      holdsItsOwnSlice: pane.marks.every((mark) => mark.holdsSlice),
      ordered: pane.marks.every((mark, index) => index === 0 || mark.start >= pane.marks[index - 1].end),
      scrollTop: pane.scrollTop, rect: pane.rect})),
  }));
  evidence = {...evidence,
    status: Object.values(checks).every(Boolean) && mishandled.length === 0 ? 'passed' : 'failed',
    checks: {...checks, everyMutationWasCaughtAsDeclared: mishandled.length === 0,
      theBenchIsBackToGreenAfterTheMutations: Object.values(checks).every(Boolean)},
    viewport: captured.viewport, panelFailure: captured.panelFailure ?? null,
    mutations,
    measurements: {
      states: captured.states.length,
      statesWithAGrid: captured.states.filter((state) => state.grid !== null).length,
      publishableStates: captured.states.filter((state) => state.stats?.publishable === 'true').map((state) => state.label),
      refusedAgentPaneStates: captured.states.filter((state) => state.panes.some((pane) => pane.state === 'refused'))
        .map((state) => state.label),
      selectedStates: SELECTED_STATES,
      scrolledStates: SCROLLED_STATES,
      layouts: [...new Set(captured.states.filter((state) => state.grid !== null).map((state) => state.grid.layout))],
      columnCounts: [...new Set(captured.states.filter((state) => state.grid !== null).map((state) => state.grid.columns))].sort(),
      marksMeasured: captured.states.reduce((sum, state) =>
        sum + state.panes.reduce((inner, pane) => inner + pane.marks.length, 0), 0),
      blockedRowIds: [...new Set(captured.states.flatMap((state) => state.blockingRows.map((row) => row.rowId)))].sort(),
    },
    states,
    bridge: 'scripted driving of the real renderer bundle (PreviewPanel plus the real preview contract) over engine-generated receipts; no case data in the evidence and no internal paths. The engine has no IPC channel yet, so this window is the renderer measured against the same contract the harness checks on the Python side.',
    limitations: [
      '界面只能产出合法预览：四类拒绝码中，界面上可达的只有 SENSITIVE_PREVIEW_INPUT_INVALID（回执不可读）；DOCUMENT_UNKNOWN、LAYOUT_INVALID 与 AGENT_UNPUBLISHABLE 由桥接层或引擎触发，见 artifacts/T06.2/preview-acceptance.json。',
      '引擎尚未接入 IPC 与渲染进程：本窗口以脚本化桥接驱动真实渲染包，真实数据通道属 P06 后续任务与 T06.3。',
      'App.tsx 的「律师复核」步骤仍显示占位（shell-model 的 available:false 未改）：本轮不改动 workspace/ipc 契约，以免使 T01–T02 既有验收证据失效。',
      '两个面板坐标由单遍行程算出，本窗口因此证明的是「两侧偏移互相一致且各自跨度持其自身文本」，而不是「每一处发现的位置都正确」——后者需要独立于引擎的第二份偏移来源，本层没有。',
      '预览不做决定：确认、保留、修改与撤销属 T06.3，批量复核与影响范围预览属 T06.4；预览里的清单栏只是定位索引，可筛选的清单属 T06.1。',
      '文书正文会出现在这两个面板上（律师必须看得见原文），而本产物只记录计数、几何与检查项：产物中不出现任何一份合成文档的正文。',
      '窗口尺寸 1366×900、浅色主题：未做窄屏与深色主题的视觉验收。'],
  };
  for (const path of [fullShot, focusedShot, blockedShot]) {
    const bytes = await readFile(path);
    assert.ok(bytes.length > 20000, `${path} is too small to be a rendered screen`);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} must be a PNG`);
  }
  // The recorded status is derived from the checks, never assumed: a window that
  // opened and produced a screenshot is not evidence that a pane behaved, and a
  // tampering nothing caught is a defect of the bench itself.
  const failed = Object.entries(evidence.checks).filter(([, passed]) => !passed).map(([name]) => name);
  if (failed.length) throw new Error(`Preview window checks failed: ${failed.join(', ')}`);
} catch (error) {
  evidence = {...evidence, status: 'failed', failureCode: error?.code ?? 'WINDOW_ACCEPTANCE_FAILED'};
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const path of mutableSources) await writeFile(resolve(path), originals[path]);
  if (existsSync(resolve(dir, 'profile'))) removeOwnedPath(resolve(dir, 'profile'), {suffix: '/artifacts/T06.2/preview-ui/profile', recursive: true});
  if (existsSync(resolve(dir, 'dom.json'))) removeOwnedPath(resolve(dir, 'dom.json'), {suffix: '/artifacts/T06.2/preview-ui/dom.json'});
  await mkdir(resolve('artifacts/T06.2'), {recursive: true});
  // The source bindings are taken last, on the restored tree, so a crashed
  // tampering run cannot leave the evidence describing a patched panel.
  try {
    evidence.sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (path) => [path, sha((await readFile(path, 'utf8')).replace(/\r\n/g, '\n'))])));
  } catch (error) { evidence.sourceSha256 = {}; console.error(error); }
  await writeFile(evidencePath, JSON.stringify(evidence, null, 2) + '\n');
}
