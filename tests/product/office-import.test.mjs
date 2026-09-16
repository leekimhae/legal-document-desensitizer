import assert from 'node:assert/strict';
import { open, readFile, mkdtemp, mkdir, writeFile, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve, relative } from 'node:path';
import test from 'node:test';
import { identifyFile } from '../../desktop/electron/import/file-kind.ts';
import { copySource } from '../../desktop/electron/import/source-copy.ts';

const root = new URL('../fixtures/T03.3/', import.meta.url);

test('T03.3 structured DOCX, BOM UTF-16 TXT and declared GB18030 HTML reach conversion through import', async () => {
  const corpus = JSON.parse(await readFile(new URL('cases.json', root), 'utf8'));
  for (const sample of corpus.cases.filter((sample) => sample.smoke)) {
    const handle = await open(new URL(sample.file, root), 'r');
    try {
      assert.ok(await identifyFile(handle, `.${sample.format}`, (await handle.stat()).size));
      if (sample.format === 'html') assert.equal(await identifyFile(handle, '.htm', (await handle.stat()).size), 'text/html');
    }
    finally { await handle.close(); }
  }
});

test('T03.3 unmarked legacy TXT and malformed UTF-8 HTML remain rejected at import', async () => {
  for (const [file, extension] of [['txt-gb18030-unmarked.txt', '.txt'], ['html-invalid-byte.html', '.html']]) {
    const handle = await open(new URL(file, root), 'r');
    try { await assert.rejects(identifyFile(handle, extension, (await handle.stat()).size), { code: 'IMPORT_TYPE' }); }
    finally { await handle.close(); }
  }
});

test('T03.3 complete import copies GB18030 unchanged and rejects a truncated character beyond the sniff prefix', async () => {
  const repo = resolve('.'), temporary = await mkdtemp(join(repo, '.t03.3-import-'));
  try {
    const destination = join(temporary, 'output'); await mkdir(destination);
    const bytes = await readFile(new URL('html-gb18030-structure.html', root));
    for (const extension of ['html', 'htm']) {
      const source = join(temporary, `source.${extension}`); await writeFile(source, bytes);
      const record = await copySource({ path: source, selectionRoot: temporary, relativeSource: `source.${extension}` },
        destination, new Date().toISOString(), () => true);
      assert.equal(record.sourceSha256, createHash('sha256').update(bytes).digest('hex'));
      assert.deepEqual(await readFile(join(destination, `${record.materialId}.${extension}`)), bytes);
    }
    const before = (await readdir(destination)).sort();
    const source = join(temporary, 'truncated.html');
    await writeFile(source, Buffer.concat([bytes, Buffer.alloc(70_000, 32), Buffer.from([0x81])]));
    await assert.rejects(copySource({ path: source, selectionRoot: temporary, relativeSource: 'truncated.html' },
      destination, new Date().toISOString(), () => true), { code: 'IMPORT_TYPE' });
    assert.deepEqual((await readdir(destination)).sort(), before);
  } finally {
    assert.match(relative(repo, resolve(temporary)), /^\.t03\.3-import-[a-zA-Z0-9]+$/);
    await rm(temporary, { recursive: true, force: true });
  }
});
