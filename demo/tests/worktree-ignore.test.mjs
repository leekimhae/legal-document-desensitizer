import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('project-local worktrees cannot be added to the repository', () => {
  const result = spawnSync('git', ['check-ignore', '--', '.worktrees/t01-1-probe'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, '.worktrees/ must be ignored before an isolated worktree is created');
});
