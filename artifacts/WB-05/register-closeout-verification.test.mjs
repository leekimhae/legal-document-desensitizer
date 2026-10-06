import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const producer = fileURLToPath(new URL('./register-closeout-verification.mjs', import.meta.url));
for (const [label, exit, footer] of [
  ['missing measurement', null, null],
  ['nonzero exit', '1', 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\n'],
  ['empty exit', '', 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\n'],
  ['failed test despite exit zero', '0', 'ℹ tests 1\nℹ pass 0\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\n'],
]) test(`registration refuses ${label} before publishing either receipt`, async () => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-registration-'));
  try {
    const dir = join(root, 'artifacts/WB-05');
    await mkdir(dir, { recursive: true });
    if (exit !== null) {
      await writeFile(join(dir, 'closeout-mapping-salt-final.exit'), exit);
      await writeFile(join(dir, 'closeout-mapping-salt-final.log'), footer);
    }
    const result = spawnSync(process.execPath, [producer], { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.notEqual(result.status, 0);
    for (const name of ['closeout-verification.json', 'repair-verification.json', 'repair-progress.json'])
      await assert.rejects(access(join(dir, name)), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});
