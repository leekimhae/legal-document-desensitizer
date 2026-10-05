import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
const repo = resolve('.');
const git = (args, options = {}) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c',
  'core.longpaths=true', ...args], { cwd: repo, encoding: 'utf8', windowsHide: true, ...options });
assert.equal(git(['diff', '--cached', '--name-only']).trim(), '', 'Preserve any existing staged work');
const controller = 'desktop/electron/release/release-controller.ts';
const categories = 'tools/regression/categories.mjs';
const originalGuard = "if (isolationFailed) return releaseFailure(input.requestId, 'ISOLATION_REQUIRED');";
const pendingGuard = "if (isolationFailed || recovery.hasIsolationFailure()) return releaseFailure(input.requestId, 'ISOLATION_REQUIRED');";
const controllerRaw = await readFile(controller, 'utf8');
assert.equal(controllerRaw.split(pendingGuard).length, 2);
assert.ok(git(['show', `HEAD:${controller}`]).includes(originalGuard));
// Leave the earlier Task 4 isolation guard unstaged; this commit records only
// the newly diagnosed status-reader lock fix in this existing product file.
const stagedController = controllerRaw.replace(pendingGuard, originalGuard);
const categoriesHead = git(['show', `HEAD:${categories}`]);
const anchor = "    'tests/product/release-status-controller.test.mjs',";
assert.equal(categoriesHead.split(anchor).length, 2);
const stagedCategories = categoriesHead.replace(anchor,
  anchor + "\n    'tests/product/release-status-lock-regression.test.mjs',");
const selected = new Set(['tests/product/release-status-lock-regression.test.mjs',
  'docs/verification/WB-04b-验收.md', 'docs/操作日志.md',
  'artifacts/WB-04/cancel-matrix.json',
  'artifacts/WB-04b/run-cancel-busy-recovery-retest.mjs',
  'artifacts/WB-04b/commit-cancel-busy-fix.mjs',
  'artifacts/WB-04b/cancel-busy-recovery-retest-current.log',
  'artifacts/WB-04b/cancel-busy-recovery-retest-current.exit.txt',
  'artifacts/WB-04b/cancel-busy-recovery-retest-progress.json',
  'artifacts/WB-04b/cancel-busy-recovery-retest-a2cd99c2-1ee3-42d3-b4c4-b04f59bafca3.json',
  'artifacts/WB-04b/cancel-busy-recovery-retest-a2cd99c2-1ee3-42d3-b4c4-b04f59bafca3.log',
  'artifacts/WB-04b/cancel-busy-lock-red.log', 'artifacts/WB-04b/cancel-busy-lock-green.log',
  'artifacts/WB-04b/cancel-busy-types-node.log', 'artifacts/WB-04b/cancel-busy-lint.log',
  'artifacts/WB-04b/cancel-busy-membership-red.log', 'artifacts/WB-04b/cancel-busy-membership-green.log',
  'artifacts/WB-04b/final-serial-tail-progress.json', 'artifacts/WB-04b/final-serial-tail-run-2.log',
  'artifacts/WB-04b/final-serial-tail-2.exit.txt',
  'artifacts/WB-04b/cancel-matrix-current-run.log', 'artifacts/WB-04b/cancel-matrix-current-run.exit.txt']);
const report = JSON.parse(await readFile('artifacts/WB-04/cancel-matrix-3c1a871d-9630-4fde-85f2-9b51a2f88c40.json'));
assert.equal(report.status, 'failed');
const ids = [report.runId, ...report.phases.filter(p => p.proofPath)
  .map(p => { const match = p.proofPath.match(/release-prepare-(.*)\.json$/);
    assert.ok(match, 'Unexpected preparation proof path'); return match[1]; })];
for (const name of await readdir('artifacts/WB-04'))
  if (ids.some(id => name.includes(id)) && (await lstat(join('artifacts/WB-04', name))).isFile())
    selected.add(`artifacts/WB-04/${name}`);
for (const name of await readdir('artifacts/WB-04b/historical/cancel-busy-3c1a871d'))
  selected.add(`artifacts/WB-04b/historical/cancel-busy-3c1a871d/${name}`);
for (const file of selected) {
  const path = resolve(file); assert.ok(!relative(repo, path).startsWith('..'));
  assert.equal((await lstat(path)).isFile(), true, file);
}
for (const [file, content] of [[controller, stagedController], [categories, stagedCategories]]) {
  const blob = git(['hash-object', '-w', `--path=${file}`, '--stdin'], { input: content }).trim();
  assert.match(blob, /^[a-f0-9]{40}$/);
  git(['update-index', '--add', '--cacheinfo', `100644,${blob},${file}`]);
}
git(['add', '--', ...selected]);
git(['-c', 'core.whitespace=cr-at-eol', 'diff', '--cached', '--check', '--', controller,
  categories, 'tests/product/release-status-lock-regression.test.mjs',
  'docs/verification/WB-04b-验收.md', 'docs/操作日志.md']);
const allowed = new Set([controller, categories, ...selected]);
for (const file of git(['-c', 'core.quotepath=false', 'diff', '--cached', '--name-only']).trim().split(/\r?\n/))
  assert.ok(allowed.has(file), `Unexpected staged path: ${file}`);
const result = git(['commit', '-m', 'WB-04b: avoid nested case lock in publication discard status']);
process.stdout.write(result); console.log(git(['rev-parse', 'HEAD']).trim());
