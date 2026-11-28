import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { readEntry } from '../../tools/portable/zip-read.mjs';

const ROOT = resolve(import.meta.dirname, '../..');

test('frozen Candidate 10 carries the same reviewed PDFium in both runtimes', t => {
  const archive = resolve(ROOT, 'releases/candidate-10/PaddleOCR-offline-candidate-10.zip');
  if (!existsSync(archive)) return t.skip('Frozen archive absent in this checkout');
  const lock = name => JSON.parse(readEntry(archive, 'CaseRedactor-Paddle/references/' + name + '/runtime-lock.json').data);
  const mkLock = lock('markitdown'), padLock = lock('paddle');
  assert.equal(mkLock.artifacts.some(a => a.name === 'cobble' || a.name === 'mammoth'), false);
  assert.equal(mkLock.files.some(f => /^(cobble|mammoth)[/-]/i.test(f.path)), false);

  const mkPdfium = mkLock.files.find((f) => f.path === 'pypdfium2_raw/pdfium.dll');
  const padPdfium = padLock.files.find((f) => f.path.endsWith('pypdfium2_raw/pdfium.dll'));
  assert.ok(mkPdfium, 'MarkItDown lock must contain pypdfium2_raw/pdfium.dll');
  assert.ok(padPdfium, 'Paddle lock must contain pypdfium2_raw/pdfium.dll');
  assert.equal(mkPdfium.sha256, padPdfium.sha256, 'Both runtimes must share the exact same deduplicated PDFium DLL');
  assert.equal(mkPdfium.bytes, padPdfium.bytes);
});

test('D1: DOCX conversion runs via first-party docx_ooxml without importing mammoth or cobble', () => {
  const py = resolve(ROOT, '.runtime/python/python.exe');
  if (!existsSync(py)) return;
  const res = spawnSync(py, ['-I', '-B', '-c', `
import pathlib, sys
sys.path.insert(0, 'python-core')
from desensitizer_core.paddle_documents import structured_text
data = pathlib.Path('tests/fixtures/T03.3/docx-structure.docx').read_bytes()
markdown, _, _ = structured_text(data, 'docx')
assert '# 合成案件' in markdown
assert 'markitdown' not in sys.modules
assert 'mammoth' not in sys.modules
assert 'cobble' not in sys.modules
print('OK_NO_MAMMOTH_COBBLE')
`], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /OK_NO_MAMMOTH_COBBLE/);
});
