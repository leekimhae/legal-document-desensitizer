import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('T03.3 real DOCX/TXT/HTML structure, Unicode and explicit failure corpus', { timeout: 30_000 }, () => {
  const result = spawnSync(join(root, '.runtime/paddleocr-cpu/python/python.exe'),
    ['-I', '-B', join(root, 'python-core/tests/test_office_text.py')],
    { cwd: root, encoding: 'utf8', timeout: 25_000, windowsHide: true });
  assert.equal(result.status, 0, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 31 tests/);
  assert.match(result.stderr, /\bOK\b/);
  assert.equal(result.stdout, '');
  assert.doesNotMatch(result.stderr, /REPLACEMENT CHARACTER|Traceback|WARNING/i);
});
