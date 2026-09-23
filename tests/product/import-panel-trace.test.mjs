// WB-03.  The import panel's own record of what it put on the workspace channel.
//
// Why this panel needs its own record.  `ImportPanel` mounts on `#workspace` (`App.tsx:87`, since
// `stageFromHash('#workspace')` falls through to `stages[0]`, which is `import`), and its
// `useEffect` on `[workspace]` fires `list-imports`.  That request takes the workspace controller's
// **same single-flight guard** as the switch (`workspace-controller.ts:27`).  So a switch refused
// `BUSY` on the `#workspace` route is only attributable if this panel's requests are on the record
// too - and before this, they were not: only `WorkspacePanel` was traced, which is why the 15e
// reading could name neither the holder nor rule it out.
//
// Two artefacts, two kinds of claim, deliberately not mixed: the **source** is where the record's
// *declared shape* lives (esbuild strips types, so a compiled module cannot answer "what fields does
// the interface have"), and the **compiled** module is where runtime behaviour lives.  Checking the
// shape against the compiled output would silently always fail; checking behaviour against the
// source text would not survive formatting.

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const root = resolve('.');
const SOURCE = 'desktop/renderer/src/ImportPanel.tsx';
const OUT = join(root, 'artifacts', 'WB-03', 'panel');

async function compile() {
  const url = (path) => pathToFileURL(join(root, path)).href;
  // Every import the panel makes is rewritten to an absolute file URL: this harness compiles a *copy*
  // that lives under `artifacts/`, so a relative specifier would resolve against the copy's directory.
  // (`./workspace-inflight.ts` was added on 2026-09-23 - the panel takes its in-flight count from it -
  // and without this line the copy simply would not load, failing all three checks below for a reason
  // that has nothing to do with what they ask.)
  const prepared = (await readFile(join(root, SOURCE), 'utf8'))
    .replaceAll("'../../shared/workspace-contract.ts'", `'${url('desktop/shared/workspace-contract.ts')}'`)
    .replaceAll("'../../shared/import-contract.ts'", `'${url('desktop/shared/import-contract.ts')}'`)
    .replaceAll("'./workspace-inflight.ts'", `'${url('desktop/renderer/src/workspace-inflight.ts')}'`);
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, SOURCE,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  await mkdir(OUT, { recursive: true });
  const written = join(OUT, 'ImportPanel.mjs');
  await writeFile(written, code);
  return { ...(await import(pathToFileURL(written).href)), compiled: code };
}

/** The panel reads `window`, so a minimal one is provided around each drive.  The replacement is
 *  installed for the whole async drive, so a check made after an `await` still sees it. */
async function withWindow(run) {
  const previous = globalThis.window;
  globalThis.window = {};
  try { return await run(); } finally { globalThis.window = previous; }
}

const markupOf = (Panel, props) => renderToStaticMarkup(createElement(Panel, props));
const renderProps = { onWorkspaceChange: () => undefined, onBusyChange: () => undefined,
  disabled: false, hidden: false };

test('the record\'s declared shape is identifiers and timing, and names all three actions', async () => {
  const source = await readFile(join(root, SOURCE), 'utf8');
  const declared = source.slice(source.indexOf('export interface ImportPanelTrace'),
    source.indexOf('declare global'));
  assert.ok(declared.length > 0, 'the trace record is not declared');
  for (const field of ['requestId', 'action', 'sentAt', 'settledAt', 'response', 'suppressed'])
    assert.ok(declared.includes(field), `the trace record lost its "${field}" field`);
  assert.ok(declared.includes("'list-imports' | 'import-files' | 'import-folder'"),
    'the trace must name the three actions the panel can send');
  // The negative half: nothing that could be a message body or a filesystem path may be a field.
  // Checked on the *declaration*, so adding such a field has to be a deliberate edit to this record.
  for (const leak of ['documents', 'path', 'message', 'source', 'name'])
    assert.equal(new RegExp(`\\b${leak}\\s*:`, 'u').test(declared), false,
      `the trace record declared a "${leak}" field: ${declared}`);
});

test('the compiled panel traces only through the field the board reads, and renders unchanged', async () => {
  await withWindow(async () => {
    const { ImportPanel, compiled } = await compile();
    // One writer, one field: the record reaches the page through `window.__wb02ImportTrace`, which
    // is the same expression the acceptance board evaluates.  Counted as "the writer is the only
    // reference": esbuild collapses `??= []` into one access, so the count is exactly one.
    assert.ok(compiled.includes('window.__wb02ImportTrace'),
      'the trace writer does not write the field the board reads');
    const reads = compiled.slice(compiled.indexOf('function ImportPanel'));
    assert.equal(reads.includes('__wb02ImportTrace'), false,
      'the panel body reads the trace back, so the record is not observation-only');
    const markup = markupOf(ImportPanel, { ...renderProps,
      workspace: { workspaceId: 'w-1', caseLabel: '甲', revision: 1 } });
    assert.ok(markup.includes('materials-panel'), 'the panel did not render as the import panel');
    // A server render runs no effect, so no records are fabricated: the baseline is honest.
    assert.deepEqual(globalThis.window.__wb02ImportTrace ?? [], [],
      'a render must not fabricate records');
  });
});

test('a suppressed request is recorded, so "no request" and "swallowed" stay distinct', async () => {
  const compiled = await withWindow(async () => (await compile()).compiled);
  const from = compiled.indexOf('async function request');
  const body = compiled.slice(from);
  assert.ok(body.includes('suppressed: true'),
    'the early return does not record a suppressed request: ' + body.slice(0, 400));
  // The id is minted *before* the early return, so a swallowed click still names itself: otherwise
  // the record would carry a null id and could not be aligned with anything.
  const idAt = body.indexOf('randomUUID');
  const guardAt = body.indexOf('pending.current) {');
  assert.ok(idAt !== -1 && guardAt !== -1 && idAt < guardAt,
    'the requestId must be minted before the early return: ' + body.slice(0, 400));
});

test('the answer is recorded from the response, so a refusal keeps its code', async () => {
  const compiled = await withWindow(async () => (await compile()).compiled);
  const from = compiled.indexOf('async function request');
  const body = compiled.slice(from);
  assert.ok(body.includes('entry.response = { ok: response.ok, code: response.ok ? null : response.error.code }'),
    'the record does not carry the response\'s own code: ' + body.slice(0, 600));
  // `finally` sets `settledAt` before clearing `pending`: a record that never settles would read as
  // "still in flight" forever, which is the one state the guard-holder reading depends on.
  // Searched **after** the request body's start, in that order, rather than by slicing: the early
  // return also touches `pending.current`, so only an ordered search answers the question asked.
  const finallyAt = body.indexOf('entry.settledAt = Date.now()');
  const clearAt = body.indexOf('pending.current = false', finallyAt);
  assert.ok(finallyAt !== -1, 'the record is never settled');
  assert.ok(clearAt !== -1 && clearAt > finallyAt,
    'settledAt must be written before the pending flag clears: ' + body.slice(finallyAt, finallyAt + 200));
});
