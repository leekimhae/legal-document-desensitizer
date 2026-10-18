import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, open, rm, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importLimits } from '../../desktop/shared/import-contract.ts';
import { collectSources } from '../../desktop/electron/import/collect-sources.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

test('case-folder budgets allow 2 GiB per batch and 8 GiB per case while retaining file/count safeguards', () => {
  assert.equal(importLimits.batchBytes, 2 * 1024 ** 3);
  assert.equal(importLimits.workspaceBytes, 8 * 1024 ** 3);
  assert.equal(importLimits.fileBytes, 32 * 1024 ** 2);
  assert.equal(importLimits.batchFiles, 64);
  assert.equal(importLimits.workspaceFiles, 256);
});

async function sourceFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'import-capacity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  // Collection metadata is real; only the native identity IPC is substituted.
  // No files are parsed or claimed imported by these bounded collection tests.
  t.mock.method(NativePathBroker.prototype, 'inspect', async (path) => {
    const info = await lstat(path, { bigint: true });
    return { identity: `00000000:${info.ino.toString(16).padStart(16, '0')}` };
  });
  async function sparse(name, size) {
    const path = join(root, name); const handle = await open(path, 'wx');
    try { await handle.truncate(size); } finally { await handle.close(); }
    return path;
  }
  return { root, sparse };
}

test('a folder above 1 GiB collects all 64 supported files and preserves cancellation', async (t) => {
  const { root, sparse } = await sourceFixture(t);
  for (let index = 0; index < 64; index++) await sparse(`${index}.txt`, 17 * 1024 ** 2);
  const result = await collectSources([root], [], () => true);
  assert.equal(result.files.length, 64); assert.deepEqual(result.rejected, []);
  await assert.rejects(collectSources([root], [], () => false), { code: 'IMPORT_CANCELLED' });
});

test('unsupported files do not spend supported-file byte or count budgets at the 2 GiB boundary', async (t) => {
  const { root, sparse } = await sourceFixture(t);
  await sparse('000-program.exe', importLimits.fileBytes);
  for (let index = 0; index < 64; index++) await sparse(`${index}.txt`, importLimits.fileBytes);
  const result = await collectSources([root], [], () => true);
  assert.equal(result.files.length, 64);
  assert.deepEqual(result.rejected, [{ name: '000-program.exe', code: 'IMPORT_TYPE' }]);
});

test('collection bounds individual files while leaving successful-import quotas to the copy stage', async (t) => {
  const { root, sparse } = await sourceFixture(t);
  await sparse('000-too-large.txt', importLimits.fileBytes + 1);
  for (let index = 0; index < 65; index++) await sparse(`${index}.txt`, 1);
  const result = await collectSources([root], [], () => true);
  assert.equal(result.files.length, 65);
  assert.equal(result.rejected.length, 1);
  assert.ok(result.rejected.every(({ code }) => code === 'IMPORT_LIMIT'));
});

test('import panel states actual aggregate limits and the 64-material analysis boundary', async () => {
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    esbuild: { jsx: 'automatic' }, appType: 'custom' });
  try {
    const { ImportPanel } = await server.ssrLoadModule('/desktop/renderer/src/ImportPanel.tsx');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { createElement } = await import('react');
    const html = renderToStaticMarkup(createElement(ImportPanel, { workspace: null,
      onWorkspaceChange() {}, onBusyChange() {}, disabled: false, hidden: false }));
    assert.match(html, /32(?:\.0)? MiB/);
    assert.match(html, /2(?:\.0)? GiB/);
    assert.match(html, /8(?:\.0)? GiB/);
    assert.match(html, /256/);
    assert.match(html, /识别与归并.*64.*拆分案件/);
    assert.doesNotMatch(html, /256 MB/);
  } finally { await server.close(); }
});
