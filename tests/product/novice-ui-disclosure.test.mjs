import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stages } from '../../desktop/renderer/src/shell-model.ts';
const source = name => readFile(`desktop/renderer/src/${name}`, 'utf8');
test('novice navigation names all five actions and distinguishes export from local restoration', () => {
  assert.deepEqual(stages.map(stage => [stage.label, stage.note]), [
    ['添加材料', '导入案件文件'], ['自动解析', '本机离线解析'], ['复核结果', '逐项确认替换'],
    ['导出材料', '受控发布成果'], ['产物复敏', '还原真实信息'],
  ]);
  assert.match(stages[1].description, /本地离线 PaddleOCR/);
});
test('review keeps the final preview path visible while manual additions are optional and mounted', async () => {
  const app = await source('App.tsx');
  assert.match(app, /<details[^>]*data-manual-tools[\s\S]*?<ManualWorkbenchPanel[\s\S]*?<\/details>/);
  assert.match(app, /manualBusy\) setManualToolsOpen\(true\)/);
  assert.doesNotMatch(app, /manualToolsOpen\s*\?\s*<ManualWorkbenchPanel/);
  const region = await source('RegionPlanPanel.tsx');
  assert.match(region, /确认脱敏结果/);
  assert.match(region, /<details[^>]*data-coordinate-tools[\s\S]*?onClick=\{inspect\}[\s\S]*?<\/details>/);
  for (const action of ['planFinal', 'inspectPreview', 'confirmPreview', 'checkReadiness']) assert.match(region, new RegExp(`onClick=\\{${action}\\}`));
});
test('review optional forms reveal conflicts and preserve batch plans and feedback', async () => {
  const review = await source('CaseReviewActionsPanel.tsx');
  assert.match(review, /<details[^>]*data-grouping-tools[^>]*open=\{!resolution.resolved\}/);
  assert.match(review, /<details[^>]*data-batch-tools[^>]*open=\{batchOpen\}/);
  assert.match(review, /if \(pendingBatch\) setBatchOpen\(true\)/);
  assert.match(review, /categoryLabel\(item.categoryId\)/);
  assert.match(review, /riskLabel\(item.risk\)/);
  assert.match(review, /data-review-quick-kind="confirm"/);
  assert.match(review, /data-review-quick-kind="keep"/);
});
test('diagnostics are optional but running and failed checks expose feedback', async () => {
  const status = await source('StatusPanel.tsx');
  assert.match(status, /<details[^>]*data-status-tools/);
  assert.match(status, /snapshot.phase === 'running' \|\| showError/);
  const release = await source('ReleasePanel.tsx');
  assert.match(release, /<details[^>]*data-release-version-tools/);
  assert.match(release, /<details[^>]*data-signature-details/);
  assert.match(release, /onClick=\{signRelease\}/);
  assert.match(release, /onClick=\{revoke/);
});
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test('readonly review keeps counts and failures visible with optional Chinese history rows', async () => {
  const { transformWithEsbuild } = await import('vite');
  const prepared = (await source('ReviewPanel.tsx')).replace(/from '(\.\.\/\.\.\/shared\/[^']+)'/g,
    (_match, relative) => `from '${pathToFileURL(resolve('desktop/renderer/src', relative)).href}'`);
  const { code } = await transformWithEsbuild(prepared, 'ReviewPanel.tsx', { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const directory = resolve('.task-work/WB08-BATCH-UX-01/ssr');
  await mkdir(directory, { recursive: true });
  const modulePath = resolve(directory, 'ReviewPanel.mjs');
  await writeFile(modulePath, code);
  const { ReviewView } = await import(pathToFileURL(modulePath).href);
  const markup = renderToStaticMarkup(createElement(ReviewView, { blocked: '', read: { kind: 'read', listing: {}, view: {
    stats: { rowCount: 1, recordCount: 0, undecidedCount: 1 },
    entries: [{ rowId: 'technical-row-id', categoryId: 'organization', state: 'undecided', token: null }],
  } } }));
  assert.match(markup, /已复核 0 处 · 待复核 1 处/);
  assert.match(markup, /<details[^>]*data-review-history/);
  assert.doesNotMatch(markup, /<details[^>]*open/);
  assert.match(markup, /企业名称/);
  assert.doesNotMatch(markup, /<td>technical-row-id<\/td>|<td>organization<\/td>/);
  const failure = renderToStaticMarkup(createElement(ReviewView, { blocked: '', read: { kind: 'refused', message: '读取失败' } }));
  assert.match(failure, /role="alert"/);
  assert.doesNotMatch(failure, /<details/);
});
import * as shellModel from '../../desktop/renderer/src/shell-model.ts';

test('mixed text and OCR documents keep the same label across subsets and preview arrival', async () => {
  assert.equal(typeof shellModel.materialLabel, 'function', 'panels need one ID-based label function');
  const label = shellModel.materialLabel;
  const fullResolution = ['text-A', 'scan-B'];
  const ocrSuggestionBeforePreview = ['scan-B'];
  const finalPlanBeforePreview = ['scan-B'];
  const fullPreview = ['text-A', 'scan-B'];
  const expected = new Map(fullResolution.map(id => [id, label(id)]));
  for (const phase of [ocrSuggestionBeforePreview, finalPlanBeforePreview, fullPreview]) {
    for (const id of phase) assert.equal(label(id), expected.get(id));
  }
  assert.notEqual(label('text-A'), label('scan-B'));
  assert.match(label('scan-B'), /scan-B/);
  const longId = '00000000-0000-4000-8000-00000000000b';
  assert.match(label(longId), /00000000.*0000000b/);
  for (const name of ['CaseReviewActionsPanel.tsx', 'RegionPlanPanel.tsx']) {
    const panel = await source(name);
    assert.match(panel, /import \{ materialLabel \} from '\.\/shell-model.ts'/);
    assert.doesNotMatch(panel, /materialIds\.indexOf|const documentLabel/);
    assert.match(panel, /materialLabel\(.*documentId\)/);
  }
});
