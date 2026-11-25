import { lstat, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function openSignals(directory, { timeoutMs = 2_700_000, pollMs = 150 } = {}) {
  const root = resolve(directory);
  try {
    if ((await realpath(root)).toLowerCase() !== root.toLowerCase() || (await readdir(root)).length) {
      throw new Error('SIGNAL_DIR');
    }
  } catch { throw new Error('SIGNAL_DIR'); }

  async function announce(step, prompt) {
    const marker = join(root, step + '.prompt');
    try {
      await writeFile(marker + '.partial', prompt, { flag: 'wx' });
      await rename(marker + '.partial', marker);
    } catch { throw new Error('SIGNAL_DIR'); }
    process.stderr.write(prompt + '\n');
  }

  async function supplied(step) {
    let entry;
    try { entry = await lstat(join(root, step + '.signal')); }
    catch (error) {
      if (error.code === 'ENOENT') return false;
      throw new Error('SIGNAL_INVALID');
    }
    if (!entry.isFile() || entry.size !== 0) throw new Error('SIGNAL_INVALID');
    return true;
  }

  async function ready(step, prompt) {
    if (await supplied(step)) throw new Error('SIGNAL_EARLY');
    await announce(step, prompt);
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      if (await supplied(step)) return;
      await delay(pollMs);
    }
    throw new Error('OPERATOR_NOT_READY');
  }

  return { ready, announce };
}
