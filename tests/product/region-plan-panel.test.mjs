import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';

test('mounted lawyer panel offers final plan, safe page and read-only readiness', async () => {
  const root = resolve('.');
  const out = join(root, 'artifacts', 'WB-03', 'region-panel');
  await mkdir(out, { recursive: true });
  const url = (path) => pathToFileURL(join(root, path)).href;
  const { transformWithEsbuild } = await import('vite');
  const imageSource = 'desktop/renderer/src/ImageRegionPanel.tsx';
  const imagePrepared = (await readFile(join(root, imageSource), 'utf8'))
    .replace(/^import '\.\/region\.css';$/m, '')
    .replaceAll("'../../shared/region-contract.ts'", `'${url('desktop/shared/region-contract.ts')}'`)
    .replaceAll("'../../shared/sensitive-contract.ts'", `'${url('desktop/shared/sensitive-contract.ts')}'`);
  const image = await transformWithEsbuild(imagePrepared, imageSource,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const imageOutput = join(out, 'ImageRegionPanel.mjs');
  await writeFile(imageOutput, image.code);
  const source = 'desktop/renderer/src/RegionPlanPanel.tsx';
  let prepared = await readFile(join(root, source), 'utf8');
  for (const name of ['case-contract', 'final-region-contract', 'preview-contract',
    'region-render-contract', 'region-contract', 'review-readiness-contract'])
    prepared = prepared.replaceAll(`'../../shared/${name}.ts'`, `'${url(`desktop/shared/${name}.ts`)}'`);
  prepared = prepared.replace("'./ImageRegionPanel'", `'${pathToFileURL(imageOutput).href}'`);
  prepared = prepared.replace("'./case-read-retry.ts'",
    `'${url('desktop/renderer/src/case-read-retry.ts')}'`);
  prepared = prepared.replace("'./shell-model.ts'",
    `'${url('desktop/renderer/src/shell-model.ts')}'`);
  prepared = prepared.replace("'./publication-view.ts'",
    `'${url('desktop/renderer/src/publication-view.ts')}'`);
  prepared = prepared.replace("'./confirm-displayed-review.ts'",
    `'${url('desktop/renderer/src/confirm-displayed-review.ts')}'`);
  prepared = prepared.replace("'./review-comparison-model.ts'",
    `'${url('desktop/renderer/src/review-comparison-model.ts')}'`);
  const panel = await transformWithEsbuild(prepared, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const compiled = join(out, 'RegionPlanPanel.mjs');
  await writeFile(compiled, panel.code);
  const { RegionPlanPanel } = await import(pathToFileURL(compiled).href);
  const markup = renderToStaticMarkup(createElement(RegionPlanPanel,
    { workspace: null, disabled: false, onBusyChange: () => {} }));
  assert.match(markup, /data-region-plan/);
  assert.match(markup, /生成 OCR 坐标建议/);
  assert.match(markup, /重算最终遮挡计划/);
  assert.match(markup, /生成安全图片/);
  assert.match(markup, /核对当前文本预览/);
  assert.match(markup, /确认当前文本预览/);
  assert.match(markup, /复核就绪检查/);
  assert.match(markup, /再明确确认当前预览。发布前还会重新检查/);
  assert.doesNotMatch(markup, /图片材料目前不能生成/);
  assert.equal((markup.match(/disabled=""/g) ?? []).length, 6);
  const integrated = renderToStaticMarkup(createElement(RegionPlanPanel,
    { displayedReview: null, workspace: null, disabled: false, onBusyChange: () => {} }));
  assert.match(integrated, /data-review-confirmation[^]*?disabled=""[^]*?确认脱敏结果/);
  assert.match(integrated, /<details[^>]*>[^]*?重算最终遮挡计划[^]*?<\/details>/);
});
