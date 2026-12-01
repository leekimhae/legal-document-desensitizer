import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transformWithEsbuild } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suggestedRows } from '../../desktop/renderer/src/review-suggestions.ts';

test('03 guide renders five independent ordered choices, without making per-item work a batch prerequisite', async () => {
  const source = await readFile('desktop/renderer/src/StepGuide.tsx', 'utf8');
  const { code } = await transformWithEsbuild(source, 'StepGuide.tsx', { loader: 'tsx', jsx: 'automatic' });
  // Resolve the JSX runtime from the repository rather than a data URL.
  const runtime = await import('react/jsx-runtime');
  const moduleCode = code.replace(/import .* from ["']react\/jsx-runtime["'];?/, 'const { jsx, jsxs, Fragment } = runtime;')
    .replace('export function StepGuide', 'function StepGuide');
  const StepGuide = new Function('runtime', moduleCode + '\nreturn StepGuide;')(runtime);
  for (const compact of [false, true]) {
    const html = renderToStaticMarkup(createElement(StepGuide, { stage: 'review', compact }));
    const list = html.match(/<ol>(.*?)<\/ol>/s)[1];
    const steps = [...list.matchAll(/<li>(.*?)<\/li>/gs)].map(x => x[1]);
    assert.equal(steps.length, 5);
    assert.match(steps[0], /生成替换建议/);
    assert.match(steps[1], /对照原文与脱敏稿.*高亮/);
    assert.match(steps[2], /可逐项.*替换或保留原文.*例外/);
    assert.match(steps[3], /其余待处理且有替换建议.*若均合适.*「全部采用建议替换」.*无需先逐条处理/);
    assert.match(steps[4], /「确认脱敏结果」/);
  }
});

test('guide batch scope matches selector: undecided with suggestion only; earlier decisions and no-suggestion rows excluded', () => {
  const rows = ['pending', 'keep', 'edit', 'confirmed', 'no-suggestion'].map(rowId => ({ rowId,
    suggestedToken: rowId === 'no-suggestion' ? null : '【人名1】', categoryId: 'name' }));
  const entries = ['undecided', 'kept', 'edited', 'confirmed', 'undecided'].map((state, i) => ({ rowId: rows[i].rowId, state }));
  assert.deepEqual(suggestedRows({ rows }, { entries }).map(r => r.rowId), ['pending']);
});
