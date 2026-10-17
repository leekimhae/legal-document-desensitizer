import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { transformWithEsbuild } from 'vite';

async function actualFunction(path, startMarker, endMarker, name) {
  const source = await readFile(path, 'utf8');
  const start = source.indexOf(startMarker), end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'The tested body must still be the real renderer function');
  const helper = pathToFileURL(resolve('desktop/shared/unicode-text.ts')).href;
  const prepared = `import React from 'react';\nimport { unicodeCodePoints } from ${JSON.stringify(helper)};\n`
    + source.slice(start, end) + `\nexport { ${name} };\n`;
  const { code } = await transformWithEsbuild(prepared, path, { loader: 'tsx', jsx: 'transform', format: 'esm' });
  const parent = resolve('artifacts/WB-08/unicode-render-probes');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(`${parent}${sep}probe-`);
  const modulePath = resolve(directory, 'actual-renderer.mjs');
  await writeFile(modulePath, code);
  try { return (await import(pathToFileURL(modulePath).href))[name]; }
  finally {
    assert.ok((await realpath(directory)).startsWith(`${await realpath(parent)}${sep}probe-`));
    await rm(directory, { recursive: true });
  }
}
const plain = markup => markup.replace(/<[^>]+>/g, '');

test('the actual preview renderer marks both exact repeated findings after supplementary characters', async () => {
  const runs = await actualFunction('desktop/renderer/src/PreviewPanel.tsx', 'function runs(',
    '\nexport function PreviewPanel(', 'runs');
  const text = '𠮷电话13800138000，𠮷电话13800138000';
  const spans = [{ rowId: 'one', start: 3, end: 14 }, { rowId: 'two', start: 18, end: 29 }];
  const markup = renderToStaticMarkup(createElement('div', null, runs(text, spans, 'two', 'internal')));
  assert.equal(plain(markup), text);
  const marked = [...markup.matchAll(/<mark\b[^>]*>([^<]*)<\/mark>/g)].map(match => match[1]);
  assert.deepEqual(marked, ['13800138000', '13800138000']);
});

test('the actual manual renderer preserves supplementary characters outside overlapping code-point marks', async () => {
  const drawRuns = await actualFunction('desktop/renderer/src/ManualRulePanel.tsx', 'function drawRuns(',
    '\nfunction ParagraphPane(', 'drawRuns');
  const text = '𠮷甲乙𠮷甲乙';
  const marks = [
    { key: 'outer', kind: 'selection', start: 1, end: 6, span: '1-6', ruleId: null },
    { key: 'inner', kind: 'hit', start: 4, end: 6, span: '4-6', ruleId: 'rule-000001' },
  ];
  const markup = renderToStaticMarkup(createElement('div', null, drawRuns(text, 0, 6, marks, 0, 'source')));
  assert.equal(plain(markup), text);
  assert.match(markup, /data-mark-rule="rule-000001"[^>]*>甲乙<\/mark>/);
});
