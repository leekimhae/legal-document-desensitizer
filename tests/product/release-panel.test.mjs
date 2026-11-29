import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';

test('publish stage exposes plan, version action, Agent reading and explicit recovery', async (t) => {
  const repo = resolve('.');
  const parent = join(repo, 'artifacts', 'WB-04');
  await mkdir(parent, { recursive: true });
  const temp = await mkdtemp(join(parent, 'release-panel-test-'));
  t.after(async () => { await rm(temp, { recursive: true, force: true }); });
  const source = 'desktop/renderer/src/ReleasePanel.tsx';
  let text = await readFile(join(repo, source), 'utf8');
  const url = (path) => pathToFileURL(join(repo, path)).href;
  for (const name of ['case-contract', 'review-readiness-contract', 'workspace-contract'])
    text = text.replaceAll(`'../../shared/${name}.ts'`,
      `'${url(`desktop/shared/${name}.ts`)}'`);
  text = text.replace("'./case-read-retry.ts'",
    `'${url('desktop/renderer/src/case-read-retry.ts')}'`);
  text = text.replace("'./publication-view.ts'",
    `'${url('desktop/renderer/src/publication-view.ts')}'`);
  const mappingSource = 'desktop/renderer/src/MappingVaultPanel.tsx';
  let mappingText = await readFile(join(repo, mappingSource), 'utf8');
  for (const name of ['case-contract', 'sensitive-contract']) mappingText = mappingText.replaceAll(
    `'../../shared/${name}.ts'`, `'${url(`desktop/shared/${name}.ts`)}'`);
  const { transformWithEsbuild } = await import('vite');
  const mapping = await transformWithEsbuild(mappingText, mappingSource,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const mappingFile = join(temp, 'MappingVaultPanel.mjs');
  await writeFile(mappingFile, mapping.code);
  text = text.replace("'./MappingVaultPanel.tsx'", `'${pathToFileURL(mappingFile).href}'`);
  text = text.replace(/^import '\.\/release\.css';$/m, '');
  const transformed = await transformWithEsbuild(text, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const compiled = join(temp, 'ReleasePanel.mjs');
  await writeFile(compiled, transformed.code);
  const { ReleasePanel, ask } = await import(pathToFileURL(compiled).href);
  const markup = renderToStaticMarkup(createElement(ReleasePanel,
    { workspace: null, disabled: false, onBusyChange: () => {} }));
  assert.match(markup, /data-release-panel/);
  assert.doesNotMatch(markup, /data-action="copy-publish-root"/);
  assert.match(markup, /导出已确认材料<\/button>/);
  assert.match(markup, /value="lawyer-001"/);
  assert.match(markup, /<details[^>]*data-release-advanced[^>]*><summary>高级发布与审计工具/);
  for (const label of ['发布', '签署', '授权读取', '恢复', '检查发布计划',
    '发布当前计划']) assert.match(markup, new RegExp(label));
  assert.match(markup, /disabled=""/);
  assert.equal((text.match(/beginPointerWrite\(\);/g) ?? []).length, 3);
  assert.match(text, /publishedMaterialPath\(grant.releaseId, materialId\)/);
  assert.doesNotMatch(text, /documents\/\$\{item.materialId\}/);
  const oldWindow = globalThis.window;
  const calls = [];
  globalThis.window = { caseRelease: { request: async (input) => {
    calls.push(input);
    return calls.length === 1
      ? { protocolVersion: 1, requestId: input.requestId, ok: false,
          error: { code: 'BUSY', message: '稍后重试' } }
      : { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: { publishable: false } };
  } } };
  try {
    const result = await ask({ action: 'release.plan', requestId: randomUUID() },
      { parse: (value) => value });
    assert.deepEqual(result, { publishable: false });
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0].requestId, calls[1].requestId);
    calls.length = 0;
    for (const action of ['release.copy-publish-root', 'release.publish', 'release.sign', 'recovery.confirm', 'recovery.run', 'audit.verify']) {
      calls.length = 0;
      await assert.rejects(ask({ action, requestId: randomUUID() },
        { parse: (value) => value }), /BUSY/);
      assert.equal(calls.length, 1, 'a write cannot be retried by the renderer');
    }
    globalThis.window.caseRelease.request = async (input) => ({ protocolVersion: 1,
      requestId: input.requestId, ok: false,
      error: { code: 'SENSITIVE_RELEASE_PLAN_STALE', message: '发布计划已变化',
        blockers: ['PREVIEW_STALE', 'IMAGE_STALE'] } });
    await assert.rejects(ask({ action: 'release.recover', requestId: randomUUID() },
      { parse: (value) => value }), /PREVIEW_STALE.*IMAGE_STALE/);
  } finally { globalThis.window = oldWindow; }
});
