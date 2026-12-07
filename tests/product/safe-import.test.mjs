import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadStream } from 'node:fs';
import fs, { mkdtemp, mkdir, readFile, readdir, writeFile, rm, link, symlink, chmod, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import crypto, { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importLimits } from '../../desktop/shared/import-contract.ts';
import { hashHandle } from '../../desktop/electron/import/source-copy.ts';
import { identifyFile } from '../../desktop/electron/import/file-kind.ts';

const apiUrl = new URL('../../desktop/electron/import/import-store.ts', import.meta.url);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 't022-合成-'));
  t.after(async () => { const child = relative(resolve(tmpdir()), resolve(root)); assert.ok(!isAbsolute(child) && child.startsWith('t022-合成-') && !child.includes('..')); await rm(root, { recursive: true, force: true }); });
  const internal = join(root, '内部'); const parent = join(root, '发布'); const source = join(root, '来源');
  await mkdir(internal); await mkdir(parent); await mkdir(source);
  const store = new WorkspaceStore(internal, '0.1.0'); const workspace = await store.create(parent, '合成案');
  return { root, internal, parent, source, store, id: workspace.workspaceId, caseRoot: join(internal, workspace.workspaceId) };
}

test('imports a Chinese file unchanged, hashes both copies, protects copy and restores the source record', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const file = join(f.source, '合成证据.txt'); const bytes = Buffer.from('本测试不含真实案件信息。\n甲方与乙方。'); await writeFile(file, bytes);
  const result = await api.importSelected(f.store, f.id, [file]);
  assert.equal(result.documents.length, 1); assert.equal(result.lastBatch.rejected.length, 0);
  const doc = result.documents[0]; assert.equal(doc.sha256, hash(bytes)); assert.equal(doc.bytes, bytes.length);
  assert.doesNotMatch(JSON.stringify(result), /sourcePath|selectionRoot|内部|来源/);
  const manifestFile = join(f.caseRoot, '00_任务配置/imports', `${result.lastBatch.batchId}.json`);
  const manifest = JSON.parse(await readFile(manifestFile)); const record = manifest.files[0];
  assert.equal(manifest.schemaVersion, 1); assert.equal(manifest.workspaceId, f.id); assert.equal(record.sourcePath, file);
  assert.equal(record.sourceSha256, hash(bytes)); assert.equal(record.sha256, hash(bytes)); assert.equal(record.relativeSource, '合成证据.txt');
  const copy = join(f.caseRoot, '01_原始材料', manifest.batchId, `${doc.materialId}.txt`);
  assert.deepEqual(await readFile(copy), bytes); assert.deepEqual(await readFile(file), bytes);
  await assert.rejects(writeFile(copy, 'must be read only'));
  assert.deepEqual(await api.listImports(f.store, f.id), result);
  assert.deepEqual((await readdir(join(f.parent, '02_Agent脱敏材料'))).sort(), ['current.json', 'versions']);
});

test('folder imports report bad files individually and same names from separate selections never overwrite', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const a = join(f.source, 'A'); const b = join(f.source, 'B'); await mkdir(a); await mkdir(b);
  await writeFile(join(a, '同名.txt'), 'one'); await writeFile(join(b, '同名.txt'), 'two');
  await writeFile(join(a, '程序.exe'), 'MZ'); await writeFile(join(a, '伪造.pdf'), 'not a pdf');
  const first = await api.importSelected(f.store, f.id, [a]);
  assert.equal(first.documents.length, 1); assert.equal(first.lastBatch.rejected.length, 2);
  const second = await api.importSelected(f.store, f.id, [join(b, '同名.txt')]);
  assert.equal(second.documents.length, 2); assert.equal(new Set(second.documents.map((doc) => doc.materialId)).size, 2);
  assert.deepEqual(second.documents.map((doc) => doc.sha256).sort(), [hash('one'), hash('two')].sort());
});

test('traversal, ADS, device and linked selections cannot be read or imported', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const file = join(f.source, 'good.txt'); await writeFile(file, 'safe');
  const alias = join(f.root, 'alias'); await symlink(f.source, alias, 'junction');
  await link(file, join(f.source, 'hardlink.txt'));
  for (const selected of [f.source + '/sub/../good.txt', join(alias, 'good.txt'), file, file + ':stream', 'C:relative.txt', '\\\\?\\C:\\private.txt', 'https://example.com/a.txt']) {
    const result = await api.importSelected(f.store, f.id, [selected]);
    assert.equal(result.documents.length, 0, selected); assert.ok(result.lastBatch.rejected.length > 0, selected);
  }
  assert.equal(hash(await readFile(file)), hash('safe'));
});

test('a linked child in a directory is rejected without traversing its target', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const outside = join(f.root, 'outside'); await mkdir(outside); await writeFile(join(outside, 'secret.txt'), 'outside synthetic');
  await symlink(outside, join(f.source, 'escape'), 'junction'); await writeFile(join(f.source, 'safe.txt'), 'safe');
  const result = await api.importSelected(f.store, f.id, [f.source]);
  assert.equal(result.documents.length, 1); assert.equal(result.documents[0].name, 'safe.txt');
  assert.ok(result.lastBatch.rejected.some((r) => r.code === 'IMPORT_LINK'));
});

test('internal roots, overlapping folder selections and destination directory collisions are refused', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  assert.equal((await api.importSelected(f.store, f.id, [f.internal])).documents.length, 0);
  await writeFile(join(f.source, 'safe.txt'), 'safe');
  const duplicated = await api.importSelected(f.store, f.id, [f.source, join(f.source, 'safe.txt')]);
  assert.equal(duplicated.documents.length, 1); assert.ok(duplicated.lastBatch.rejected.length > 0);
  const g = await fixture(t); await writeFile(join(g.source, 'safe.txt'), 'safe');
  await writeFile(join(g.caseRoot, '00_任务配置/imports'), 'existing file');
  await assert.rejects(api.importSelected(g.store, g.id, [join(g.source, 'safe.txt')]));
  assert.equal(await readFile(join(g.caseRoot, '00_任务配置/imports'), 'utf8'), 'existing file');
});

// Add PDF whitespace before the xref table. Object offsets stay valid and only
// startxref changes. Seek directly to the table to avoid allocating the padding.
async function writeLargePdf(path) {
  const pdf = await readFile(new URL('../fixtures/T03.4/text-chinese.pdf', import.meta.url));
  const xref = pdf.indexOf('\nxref\n') + 1;
  assert.ok(xref > 0);
  const tableAt = 40 * 1024 ** 2;
  const table = Buffer.from(pdf.subarray(xref).toString('ascii').replace(`startxref\n${xref}\n`, `startxref\n${tableAt}\n`));
  const file = await open(path, 'wx');
  try {
    await file.writeFile(pdf.subarray(0, xref));
    await file.write(table, 0, table.length, tableAt);
  } finally { await file.close(); }
  return tableAt + table.length;
}

test('a large PDF is identified and hashed in bounded chunks before copying', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'import-stream-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'large.pdf');
  const size = await writeLargePdf(path);
  const file = await open(path, 'r');
  try {
    assert.equal(await identifyFile(file, '.pdf', size), 'application/pdf');
    let copied = 0;
    const sha = await hashHandle(file, size, () => true, async chunk => {
      assert.ok(chunk.length <= 64 * 1024);
      copied += chunk.length;
    });
    assert.equal(copied, size);
    const expected = createHash('sha256');
    for await (const chunk of createReadStream(path)) expected.update(chunk);
    assert.equal(sha, expected.digest('hex'));
  } finally { await file.close(); }
});

test('imports and reopens a 40 MiB PDF, reporting separate errors for oversized files and binary text', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const size = await writeLargePdf(join(f.source, 'valid.pdf'));
  const handle = await open(join(f.source, 'too-large.pdf'), 'wx');
  try { await handle.truncate(importLimits.fileBytes + 1); } finally { await handle.close(); }
  await writeFile(join(f.source, 'binary.txt'), Buffer.from([0, 1, 2, 3]));
  const result = await api.importSelected(f.store, f.id, [f.source]);
  assert.deepEqual(result.documents.map(doc => [doc.name, doc.bytes]), [['valid.pdf', size]]);
  assert.deepEqual(Object.fromEntries(result.lastBatch.rejected.map(row => [row.name, row.code])),
    { 'too-large.pdf': 'FILE_TOO_LARGE', 'binary.txt': 'IMPORT_TYPE' });
  const reopened = new WorkspaceStore(f.internal, '0.1.0');
  await reopened.open(f.id);
  assert.deepEqual(await api.listImports(reopened, f.id), result);
});

test('changing the source during copy is detected and never recorded as a successful import', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl); const file = join(f.source, 'changing.txt'); await writeFile(file, 'original');
  const realOpen = fs.open; let changed = false;
  try {
    t.mock.method(fs, 'open', async (...args) => {
      const handle = await realOpen(...args);
      if (args[0] === file && args[1] === 'r') {
        const read = handle.read.bind(handle);
        handle.read = async (...readArgs) => { const value = await read(...readArgs); if (!changed) { changed = true; await writeFile(file, 'modified'); } return value; };
      }
      return handle;
    }); syncBuiltinESMExports();
    const result = await api.importSelected(f.store, f.id, [file]);
    assert.equal(result.documents.length, 0); assert.equal(result.lastBatch.rejected[0].code, 'IMPORT_CHANGED');
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test('mutated stored copies fail revalidation and never restore success after reopening', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl); const file = join(f.source, 'a.txt'); await writeFile(file, 'a');
  const result = await api.importSelected(f.store, f.id, [file]); const doc = result.documents[0];
  const copy = join(f.caseRoot, '01_原始材料', result.lastBatch.batchId, `${doc.materialId}.txt`);
  await chmod(copy, 0o600); await writeFile(copy, 'tampered');
  await assert.rejects(api.listImports(f.store, f.id));
});

test('copy flush failures do not commit documents, and receipt failures cannot report success', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl); const file = join(f.source, 'a.txt'); await writeFile(file, 'safe');
  const realOpen = fs.open;
  for (const part of ['01_原始材料', 'imports']) {
    try {
      t.mock.method(fs, 'open', async (...args) => {
        const handle = await realOpen(...args);
        if (String(args[0]).includes(part) && args[1] === 'wx') handle.sync = async () => { throw Object.assign(Error('synthetic failure'), { code: 'EIO' }); };
        return handle;
      }); syncBuiltinESMExports();
      if (part === '01_原始材料') {
        const result = await api.importSelected(f.store, f.id, [file]);
        assert.equal(result.documents.length, 0); assert.equal(result.lastBatch.rejected[0].code, 'IMPORT_IO');
      } else await assert.rejects(api.importSelected(f.store, f.id, [file]));
    } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
    assert.equal((await api.listImports(f.store, f.id)).documents.length, 0);
    assert.ok(!(await readdir(join(f.caseRoot, '00_任务配置'))).includes('.import-lock'));
  }
});

test('existing batch directories and files are never replaced by colliding IDs', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl); const file = join(f.source, 'a.txt'); await writeFile(file, 'safe');
  const collision = crypto.randomUUID(); const target = join(f.caseRoot, '01_原始材料', collision); await mkdir(target); await writeFile(join(target, 'sentinel'), 'preserve');
  try {
    t.mock.method(crypto, 'randomUUID', () => collision); syncBuiltinESMExports();
    await assert.rejects(api.importSelected(f.store, f.id, [file]), { code: 'IMPORT_COLLISION' });
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal(await readFile(join(target, 'sentinel'), 'utf8'), 'preserve');
  assert.equal((await api.listImports(f.store, f.id)).documents.length, 0);
});

test('current source size must fit the remaining capacity at the actual copy boundary', async (t) => {
  const f = await fixture(t); const file = join(f.source, 'a.txt'); await writeFile(file, 'longer');
  const { copySource } = await import('../../desktop/electron/import/source-copy.ts');
  const destination = join(f.caseRoot, '01_原始材料');
  await assert.rejects(copySource({ path: file, selectionRoot: file, relativeSource: 'a.txt' }, destination, new Date().toISOString(), () => true, 3), { code: 'IMPORT_LIMIT' });
  assert.deepEqual(await readdir(destination), []);
});

test('reopening uses sequence even when the system clock moves backwards', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl); const file = join(f.source, 'a.txt'); await writeFile(file, 'a');
  await api.importSelected(f.store, f.id, [file]);
  const iso = Date.prototype.toISOString;
  let result;
  try { t.mock.method(Date.prototype, 'toISOString', () => '2020-01-01T00:00:00.000Z'); result = await api.importSelected(f.store, f.id, [file]); }
  finally { Date.prototype.toISOString = iso; t.mock.restoreAll(); }
  assert.deepEqual(await api.listImports(f.store, f.id), result);
});

test('text validation scans beyond the header and accepts UTF-16 without altering its bytes', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const bad = join(f.source, 'late-binary.txt'); await writeFile(bad, Buffer.concat([Buffer.alloc(70000, 65), Buffer.from([0])]));
  const good = join(f.source, '中文.txt'); const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('合成材料', 'utf16le')]); await writeFile(good, bytes);
  const result = await api.importSelected(f.store, f.id, [bad, good]);
  assert.equal(result.documents.length, 1); assert.equal(result.documents[0].sha256, hash(bytes));
  assert.equal(result.lastBatch.rejected[0].code, 'IMPORT_TYPE');
});

test('overflowing rejection reports fails explicitly instead of silently dropping failed files', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  for (let i = 0; i < 64; i++) await writeFile(join(f.source, `empty-${i}.txt`), '');
  await writeFile(join(f.source, 'unsupported.exe'), 'MZ');
  await assert.rejects(api.importSelected(f.store, f.id, [f.source]), { code: 'IMPORT_LIMIT' });
  assert.equal((await api.listImports(f.store, f.id)).lastBatch, null);
});

test('readers see busy rather than corrupted data while another writer commits its receipt', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl); const file = join(f.source, 'a.txt'); await writeFile(file, 'safe');
  let reached; let release; const entered = new Promise((done) => { reached = done; }); const gate = new Promise((done) => { release = done; });
  const realOpen = fs.open; let pending;
  try {
    t.mock.method(fs, 'open', async (...args) => {
      const handle = await realOpen(...args);
      if (String(args[0]).includes('imports') && args[1] === 'wx') {
        const sync = handle.sync.bind(handle); handle.sync = async () => { reached(); await gate; return sync(); };
      }
      return handle;
    }); syncBuiltinESMExports();
    pending = api.importSelected(f.store, f.id, [file]); await entered;
    await assert.rejects(api.listImports(f.store, f.id), { code: 'BUSY' });
  } finally { release(); if (pending) await pending; t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal((await api.listImports(f.store, f.id)).documents.length, 1);
});

test('a 1056 MiB supported folder imports atomically and reopens above the old case budget', { timeout: 180000 }, async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const bytes = Buffer.alloc(32 * 1024 * 1024, 65);
  const expectedHash = hash(bytes);
  for (let index = 0; index < 33; index++) await writeFile(join(f.source, `synthetic-${index}.txt`), bytes);
  const result = await api.importSelected(f.store, f.id, [f.source]);
  assert.equal(result.documents.length, 33);
  assert.equal(result.lastBatch.accepted, 33);
  assert.deepEqual(result.lastBatch.rejected, []);
  assert.equal(result.documents.reduce((total, doc) => total + doc.bytes, 0), 1056 * 1024 * 1024);
  assert.ok(result.documents.every((doc) => doc.sha256 === expectedHash));
  assert.deepEqual(await api.listImports(f.store, f.id), result);
  const reopened = new WorkspaceStore(f.internal, '0.1.0');
  assert.equal((await reopened.open(f.id)).workspaceId, f.id);
  assert.deepEqual(await api.listImports(reopened, f.id), result);
  assert.deepEqual((await readdir(join(f.parent, '02_Agent脱敏材料'))).sort(), ['current.json', 'versions']);
});

test('invalid supported material cannot spend a slot needed by the 64th valid material', async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  await writeFile(join(f.source, '000-binary.txt'), Buffer.from([0]));
  for (let index = 0; index < 64; index++) await writeFile(join(f.source, `valid-${index.toString().padStart(2, '0')}.txt`), 'synthetic');
  const result = await api.importSelected(f.store, f.id, [f.source]);
  assert.equal(result.documents.length, 64);
  assert.equal(result.lastBatch.accepted, 64);
  assert.deepEqual(result.lastBatch.rejected, [{ name: '000-binary.txt', code: 'IMPORT_TYPE' }]);
  assert.deepEqual(await api.listImports(f.store, f.id), result);
});

test('successful copies still enforce 64 per batch and 256 per case after invalid candidates', { timeout: 60000 }, async (t) => {
  const f = await fixture(t); const api = await import(apiUrl);
  const first = join(f.source, 'batch'); await mkdir(first);
  for (let index = 0; index < 65; index++) await writeFile(join(first, `valid-${index.toString().padStart(2, '0')}.txt`), 'synthetic');
  let result = await api.importSelected(f.store, f.id, [first]);
  assert.equal(result.documents.length, 64);
  assert.equal(result.lastBatch.accepted, 64);
  assert.equal(result.lastBatch.rejected.length, 1);
  assert.equal(result.lastBatch.rejected[0].code, 'IMPORT_LIMIT');
  // Re-imported material remains separate by existing policy. Fill to255 without
  // changing the case cap or relying on unvalidated-candidate counting.
  for (let batch = 0; batch < 2; batch++) result = await api.importSelected(f.store, f.id, [first]);
  const remaining = join(f.source, 'remaining'); await mkdir(remaining);
  for (let index = 0; index < 63; index++) await writeFile(join(remaining, `${index}.txt`), 'synthetic');
  result = await api.importSelected(f.store, f.id, [remaining]);
  assert.equal(result.documents.length, 255);
  const final = join(f.source, 'final'); await mkdir(final);
  await writeFile(join(final, '000-binary.txt'), Buffer.from([0]));
  await writeFile(join(final, 'valid-a.txt'), 'synthetic');
  await writeFile(join(final, 'valid-b.txt'), 'synthetic');
  result = await api.importSelected(f.store, f.id, [final]);
  assert.equal(result.documents.length, 256);
  assert.equal(result.lastBatch.accepted, 1);
  assert.deepEqual(result.lastBatch.rejected.map(({ code }) => code).sort(), ['IMPORT_LIMIT', 'IMPORT_TYPE']);
  assert.deepEqual(await api.listImports(f.store, f.id), result);
});
