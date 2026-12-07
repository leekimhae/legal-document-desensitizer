import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, open, readFile, rm, lstat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importLimits, importReceiptSchema, importViewSchema } from '../../desktop/shared/import-contract.ts';
import { collectSources } from '../../desktop/electron/import/collect-sources.ts';
import { importedInputsInTransaction } from '../../desktop/electron/import/import-store.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

test('import budgets allow 1 GiB per file and 8 GiB per batch and case', () => {
  assert.equal(importLimits.batchBytes, 8 * 1024 ** 3);
  assert.equal(importLimits.workspaceBytes, 8 * 1024 ** 3);
  assert.equal(importLimits.fileBytes, 1024 ** 3);
  assert.equal(importLimits.batchFiles, 64);
  assert.equal(importLimits.workspaceFiles, 256);
});

function pdfRecord(bytes) {
  const name = '卷宗.pdf', sha256 = 'a'.repeat(64);
  return { materialId: randomUUID(), name, extension: '.pdf', sha256, bytes, importedAt: new Date().toISOString(),
    sourcePath: name, selectionRoot: name, relativeSource: name, sourceSha256: sha256, mime: 'application/pdf',
    sourceIdentity: { device: '1', inode: '2', mtimeNs: '3', ctimeNs: '4' } };
}

function batchReceipt(workspaceId, sequence, files) {
  return { schemaVersion: 1, workspaceId, batchId: randomUUID(), sequence, appVersion: '1.0.0',
    importedAt: new Date().toISOString(), files, rejected: [] };
}

test('receipt and workspace view accept a 40 MiB PDF through 1 GiB inclusive', () => {
  for (const [bytes, allowed] of [[40 * 1024 ** 2, true], [1024 ** 3, true], [1024 ** 3 + 1, false]]) {
    const file = pdfRecord(bytes), {materialId, name, extension, sha256, importedAt} = file;
    assert.equal(importReceiptSchema.safeParse(batchReceipt(randomUUID(), 1, [file])).success, allowed);
    assert.equal(importViewSchema.safeParse({ documents: [{ materialId, name, extension, sha256, importedAt, bytes }],
      lastBatch: null }).success, allowed);
  }
});

test('stored receipts may total exactly 8 GiB and one additional byte fails integrity on reload', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'import-receipt-capacity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, '00_任务配置', 'imports'), workspaceId = randomUUID();
  await mkdir(directory, { recursive: true });
  const save = async receipt => writeFile(join(directory, receipt.batchId + '.json'), JSON.stringify(receipt));
  await save(batchReceipt(workspaceId, 1, Array.from({ length: 8 }, () => pdfRecord(1024 ** 3))));

  // A lookup for another material still validates every receipt and its cumulative size.
  const selected = new Set([randomUUID()]);
  const broker = { inspect: async path => ({ directory: (await lstat(path)).isDirectory() }), read: path => readFile(path) };
  const reload = () => importedInputsInTransaction(root, workspaceId, selected, undefined, broker);
  assert.deepEqual(await reload(), []);
  await save(batchReceipt(workspaceId, 2, [pdfRecord(1)]));
  await assert.rejects(reload(), { code: 'IMPORT_INTEGRITY' });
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

test('a 40 MiB PDF and 63 other candidates survive collection alongside an unsupported file', async (t) => {
  const { root, sparse } = await sourceFixture(t);
  await sparse('000-program.exe', 1);
  await sparse('卷宗.pdf', 40 * 1024 ** 2);
  for (let index = 0; index < 63; index++) await sparse(`${index}.txt`, 1);
  const result = await collectSources([root], [], () => true);
  assert.equal(result.files.length, 64);
  assert.deepEqual(result.rejected, [{ name: '000-program.exe', code: 'IMPORT_TYPE' }]);
});

test('collection rejects a PDF above 1 GiB while leaving successful-import quotas to the copy stage', async (t) => {
  const { root, sparse } = await sourceFixture(t);
  await sparse('000-too-large.pdf', importLimits.fileBytes + 1);
  for (let index = 0; index < 65; index++) await sparse(`${index}.txt`, 1);
  const result = await collectSources([root], [], () => true);
  assert.equal(result.files.length, 65);
  assert.deepEqual(result.rejected, [{ name: '000-too-large.pdf', code: 'FILE_TOO_LARGE' }]);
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
    assert.match(html, /单份最多 1(?:\.0)? GiB/);
    assert.match(html, /每批最多 64 份、8(?:\.0)? GiB/);
    assert.match(html, /每案最多 256 份、8(?:\.0)? GiB/);
    assert.match(html, /解析 DOCX \/ TXT \/ HTML 时，单份须在 32 MiB 以内/);
    assert.match(html, /识别与归并.*64.*拆分案件/);
    assert.doesNotMatch(html, /256 MB/);
  } finally { await server.close(); }
});
