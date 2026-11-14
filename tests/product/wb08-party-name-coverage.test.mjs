import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('WB08 party references cover six final texts, regenerated pages and undecided refusal', () => {
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };
  delete env.WB08_MINFIX_OUTPUT;
  const result = spawnSync(join(root, '.runtime/python/python.exe'),
    ['-B', 'python-core/tests/test_wb08_party_name_coverage.py'],
    { cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  assert.equal(result.status, 0, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 4 tests/u);
  assert.match(result.stderr, /\bOK\b/u);
});
