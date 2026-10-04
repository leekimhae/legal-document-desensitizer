import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { assertReleaseRecoveryEmpty, finishReleaseWindow } from '../../tools/acceptance/release-window-cleanup.mjs';

test('a failed window keeps the case even when native recovery is already clean', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-cleanup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'saved.json'), 'failed case evidence');
  const result = await finishReleaseWindow(root, false);
  assert.equal(result.preserved, true);
  assert.equal(result.absent, false);
  assert.equal(await readFile(join(root, 'saved.json'), 'utf8'), 'failed case evidence');
  assert.equal((await finishReleaseWindow(root, true)).absent, true);
});

test('a lingering case permission journal prevents successful-window tree deletion', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-cleanup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const audit = join(root, 'internal/00000000-0000-4000-8000-000000000001/04_审计与恢复');
  await mkdir(audit, { recursive: true });
  const journal = join(audit, '.path-lease.json'); await writeFile(journal, 'unfinished ACL recovery');
  await assert.rejects(finishReleaseWindow(root, true), /case permission recovery/u);
  assert.equal(await readFile(journal, 'utf8'), 'unfinished ACL recovery');
});

test('acceptance cleanup preserves a native recovery journal instead of erasing unfinished work', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-cleanup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'recovery'));
  const journal = join(root, 'recovery', 'owned-job.sidecar.json');
  await writeFile(journal, 'diagnostic evidence');
  await assert.rejects(assertReleaseRecoveryEmpty(root), /Native recovery is incomplete/u);
  assert.equal(await readFile(journal, 'utf8'), 'diagnostic evidence');
  await rm(journal);
  assert.deepEqual(await assertReleaseRecoveryEmpty(root), { nativeJournalCount: 0 });
});
