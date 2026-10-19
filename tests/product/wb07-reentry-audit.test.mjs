import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = fileURLToPath(new URL('../../.runtime/python/python.exe', import.meta.url));

test('WB-07 offline evidence audit rejects substitution, path escape and unknown promotion', () => {
  assert.ok(existsSync(python), 'Existing bundled Python is required; no installation is attempted');
  const run = spawnSync(python, ['-I', '-B', 'python-core/tests/test_wb07_reentry_audit.py', '-v'], {
    cwd: root, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  assert.ifError(run.error);
  assert.equal(run.signal, null);
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stderr, /Ran 11 tests/);
  assert.match(run.stderr, /\bOK\b/);
});

test('WB-07 synthetic probe writes refuse real Windows junctions into product paths', () => {
  const run = spawnSync(python, ['-I', '-B', 'python-core/tests/test_wb07_probe_preparation.py', '-v'], {
    cwd: root, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  assert.ifError(run.error);
  assert.equal(run.signal, null);
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stderr, /Ran 4 tests/);
  assert.match(run.stderr, /\bOK\b/);
});
