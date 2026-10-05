import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

/** Failed native cleanup leaves its owner tree available for official recovery. */
export async function assertReleaseRecoveryEmpty(root) {
  const path = join(root, 'recovery');
  if (!existsSync(path)) return { nativeJournalCount: 0 };
  const info = await lstat(path);
  assert.ok(info.isDirectory() && !info.isSymbolicLink(), 'Recovery root is not a plain directory');
  const entries = await readdir(path);
  assert.equal(entries.length, 0, 'Native recovery is incomplete; preserve the acceptance tree');
  return { nativeJournalCount: 0 };
}

/** A clean Native exit does not make a failed product case disposable. */
export async function finishReleaseWindow(root, passed) {
  const { nativeJournalCount } = await assertReleaseRecoveryEmpty(root);
  const internal = join(root, 'internal');
  let caseLeaseCount = 0;
  if (existsSync(internal)) {
    const info = await lstat(internal);
    assert.ok(info.isDirectory() && !info.isSymbolicLink(), 'Internal root is not a plain directory');
    const cases = (await readdir(internal)).filter((name) => /^[a-f0-9-]{36}$/u.test(name));
    assert.ok(cases.length <= 8, 'Unexpected acceptance case count');
    for (const name of cases) {
      const path = join(internal, name);
      const info = await lstat(path);
      assert.ok(info.isDirectory() && !info.isSymbolicLink(), 'Case root is not a plain directory');
      if (existsSync(join(path, '04_审计与恢复/.path-lease.json'))) caseLeaseCount += 1;
    }
  }
  if (passed) assert.equal(caseLeaseCount, 0, 'Incomplete case permission recovery; preserve the acceptance tree');
  if (passed) await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  return { path: root, absent: !existsSync(root), preserved: !passed && existsSync(root), nativeJournalCount, caseLeaseCount };
}
