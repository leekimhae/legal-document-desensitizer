import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';

test('the mounted coordinate panel states that image output is blocked', async () => {
  const root = resolve('.');
  const source = 'desktop/renderer/src/RegionPlanPanel.tsx';
  const url = (path) => pathToFileURL(join(root, path)).href;
  const prepared = (await readFile(join(root, source), 'utf8'))
    .replaceAll("'../../shared/case-contract.ts'", `'${url('desktop/shared/case-contract.ts')}'`)
    .replaceAll("'../../shared/region-contract.ts'", `'${url('desktop/shared/region-contract.ts')}'`);
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const out = join(root, 'artifacts', 'WB-03', 'region-panel');
  await mkdir(out, { recursive: true });
  const compiled = join(out, 'RegionPlanPanel.mjs');
  await writeFile(compiled, code);
  const { RegionPlanPanel } = await import(pathToFileURL(compiled).href);
  const markup = renderToStaticMarkup(createElement(RegionPlanPanel,
    { workspace: null, disabled: false, onBusyChange: () => {} }));
  assert.match(markup, /data-region-plan/);
  assert.match(markup, /图片材料目前不能生成或发布/);
  assert.match(markup, /生成区域坐标计划/);
  assert.match(markup, /disabled=""/);
  assert.doesNotMatch(markup, /可以发布|安全导出已完成/);
});
