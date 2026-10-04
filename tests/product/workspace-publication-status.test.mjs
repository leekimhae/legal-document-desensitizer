import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(new URL('../../package.json', import.meta.url));
const { build, stop } = createRequire(require.resolve('vite/package.json'))('esbuild');
const sourcePath = fileURLToPath(new URL('../../desktop/renderer/src/WorkspacePanel.tsx', import.meta.url));
const bundle = await build({ entryPoints: [sourcePath], bundle: true, write: false,
  format: 'cjs', platform: 'node', packages: 'external', jsx: 'automatic', logLevel: 'silent',
  tsconfigRaw: {}, plugins: [{ name: 'workspace-ssr-memory', setup(api) {
    api.onResolve({ filter: /.*/ }, (args) => args.kind === 'entry-point'
      ? { path: sourcePath, namespace: 'workspace-ssr' }
      : args.path.startsWith('.')
        ? { path: resolve(dirname(args.importer), args.path), namespace: 'workspace-ssr' }
        : { path: args.path, external: true });
    api.onLoad({ filter: /.*/, namespace: 'workspace-ssr' }, async (args) => ({
      contents: await readFile(args.path, 'utf8'), loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts',
    }));
  } }],
});
const module = { exports: {} };
runInNewContext(bundle.outputFiles[0].text, { module, exports: module.exports, require });
stop();
const { WorkspacePanel } = module.exports;
const render = (workspace) => renderToStaticMarkup(createElement(WorkspacePanel, {
  workspace, disabled: false, onWorkspaceChange() {}, onBusyChange() {},
}));

test('opened creation summary does not claim an existing release is unpublished', () => {
  // Workspace creation metadata stays unpublished after release; ReleasePanel owns the current pointer.
  const workspaceId = 'c3334558-1cb0-4b2b-87c1-a46d34dc5839';
  const html = render({ workspaceId, caseLabel: '已发布案件的工作区', revision: 1, publication: 'unpublished' });
  assert.doesNotMatch(html, /尚未发布/, 'creation metadata must not be shown as current publication state');
  assert.match(html, /工作区已创建/);
  assert.match(html, /发布状态：请在“发布给 Agent”查看/);
  assert.match(html, /已发布案件的工作区/);
  assert.ok(html.includes(workspaceId), 'the actual workspace summary remains visible');
});

test('an unopened workspace still displays its empty state', () => {
  const html = render(null);
  assert.match(html, /尚未打开/);
  assert.doesNotMatch(html, /工作区已创建|workspace-summary|发布状态：请在“发布给 Agent”查看/);
});
