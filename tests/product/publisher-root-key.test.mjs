import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { publisherPaths } from '../../desktop/electron/paths/publisher-paths.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('publisher names match the engine on a real Chinese Windows path', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'wb04-发布-'));
  const root = join(parent, '02_Agent脱敏材料'); await mkdir(root);
  t.after(() => rm(parent, { recursive: true, force: true }));
  const jobId = randomUUID(), releaseId = randomUUID();
  const names = await publisherPaths(root, jobId, releaseId);
  const python = join(repo, '.runtime/python/python.exe');
  const script = 'import os,sys;sys.stdout.reconfigure(encoding="utf-8");sys.path.insert(0,sys.argv[1]);from desensitizer_core.publish import atomic_release as a;print(a._root_key(sys.argv[2]));print(a._journal_path(sys.argv[2]));print(a._ledger_path(sys.argv[2]));print(os.path.join(os.path.dirname(sys.argv[2]),a._staging_prefix(sys.argv[2])+sys.argv[3]))';
  const result = spawnSync(python, ['-I', '-S', '-B', '-c', script, join(repo, 'python-core'), root, jobId], {
    encoding: 'utf8', windowsHide: true, env: { SystemRoot: process.env.SystemRoot, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(result.status, 0, result.stderr);
  const [key, journal, ledger, staging] = result.stdout.trim().split(/\r?\n/);
  assert.equal(names.rootKey, key);
  assert.equal(names.journal, journal);
  assert.equal(names.ledger, ledger);
  assert.equal(names.staging, staging);
  assert.equal(names.version, join(root, 'versions', releaseId));
  await assert.rejects(publisherPaths(root, jobId.toUpperCase(), releaseId),
    { code: 'PATH_INVALID' });
  await assert.rejects(publisherPaths(root, jobId, releaseId.toUpperCase()),
    { code: 'PATH_INVALID' });
});
