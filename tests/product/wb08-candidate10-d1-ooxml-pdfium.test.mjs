import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');

test('D1: MarkItDown runtime-lock and requirements remove cobble/mammoth and deduplicate PDFium to 5.15.2 / 8149', () => {
  const mkLock = JSON.parse(readFileSync(resolve(ROOT, 'references/markitdown/runtime-lock.json'), 'utf8'));
  const padLock = JSON.parse(readFileSync(resolve(ROOT, 'references/paddle/runtime-lock.json'), 'utf8'));
  const reqs = readFileSync(resolve(ROOT, 'python-core/requirements-markitdown.lock'), 'utf8');

  assert.equal(mkLock.artifacts.some((a) => a.name === 'cobble' || a.name === 'mammoth'), false);
  assert.equal(mkLock.files.some((f) => /^(cobble|mammoth)[/-]/i.test(f.path)), false);
  assert.equal(/\bcobble==|\bmammoth==/i.test(reqs), false);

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
from desensitizer_core.markitdown_adapter import convert_document
data = pathlib.Path('tests/fixtures/T03.3/docx-structure.docx').read_bytes()
r = convert_document(data, 'docx')
assert '# 合成案件' in r.markdown
assert 'mammoth' not in sys.modules
assert 'cobble' not in sys.modules
print('OK_NO_MAMMOTH_COBBLE')
`], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /OK_NO_MAMMOTH_COBBLE/);
});
