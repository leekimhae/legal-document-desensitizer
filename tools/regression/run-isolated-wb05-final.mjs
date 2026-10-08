import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOwnedTestRoot } from './owned-test-temp.mjs';
import { testEnvironment } from './test-process.mjs';

export async function runWithIsolatedTemp({ command, args, cwd, parent, env = process.env, receiptPath }) {
  const owned = await createOwnedTestRoot('wb05-final-temp-', parent);
  const receipt = { startedAt: new Date().toISOString(), endedAt: null, tempRoot: owned.path,
    managedCacheRoot: null, managedCacheRemoved: false,
    childExitCode: null, signal: null, removed: false, exitCode: 1, failure: null };
  if (receiptPath) await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  try {
    // Python imports and package-manager Node processes initialize caches. Establish their
    // exact ownership before the formal temp baseline, rather than ignoring a
    // discovered cache name or sweeping the child's temporary directory.
    const cache = await createOwnedTestRoot('library-cache-', owned.path);
    receipt.managedCacheRoot = cache.path;
    if (receiptPath) await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
    const result = await new Promise((done, fail) => {
      const child = spawn(command, args, { cwd, windowsHide: true, stdio: 'inherit',
        env: { ...env, TEMP: owned.path, TMP: owned.path, TMPDIR: owned.path,
          TORCHINDUCTOR_CACHE_DIR: cache.path, NODE_COMPILE_CACHE: join(cache.path, 'node') } });
      child.once('error', fail);
      child.once('close', (code, signal) => done({ code, signal }));
    });
    receipt.childExitCode = result.code; receipt.signal = result.signal;
    if (result.code === 0 && result.signal === null) {
      assert.deepEqual(await readdir(owned.path), [basename(cache.path)],
        'unmanaged residue remains in the isolated temp root');
      await cache.remove({ recursive: true });
      receipt.managedCacheRemoved = true;
      await owned.remove();
      receipt.removed = true; receipt.exitCode = 0;
    } else receipt.exitCode = result.code || 1;
  } catch (error) { receipt.failure = `${error.code ? error.code + ': ' : ''}${error.message}`; }
  receipt.endedAt = new Date().toISOString();
  if (receiptPath) await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const launcherSha256 = createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex');
  const base = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', windowsHide: true }).stdout.trim();
  const receipt = await runWithIsolatedTemp({ command: process.execPath,
    args: [join(repo, 'tools/wb05/final-acceptance.mjs')], cwd: repo, env: testEnvironment(),
    receiptPath: join(repo, 'artifacts/WB-05/isolated-final-launch.json') });
  await writeFile(join(repo, 'artifacts/WB-05/isolated-final-launch.json'),
    JSON.stringify({ ...receipt, base, launcherSha256 }, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
  process.exitCode = receipt.exitCode;
}
