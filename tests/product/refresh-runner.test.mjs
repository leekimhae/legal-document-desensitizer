// The refresh runner's own error paths, exercised with synthetic items.
//
// Why this file exists.  `tools/acceptance/run-refresh-remaining.mjs` decides
// whether a board's reading counts, and the interesting cases are the ones that
// do not happen on a good day: a board that exits non-zero, one that cannot be
// started at all, one that never returns, and a resumed run that must reuse the
// reading it already has instead of taking it again.  Reading that logic is not
// enough - "the child failed" and "the child never ran" look identical in a log.
//
// The items here are three-line scripts, never a product board: the point is the
// runner, and re-running an acceptance board to test the *runner* would make the
// runner untestable on any machine that cannot run that board.  The one real
// product surface it touches is the plan the tool ships with, and only through
// `--list`, which reads the declarations rather than running them.
//
// What it does not cover: the guard-blocked and checks-passed/incomplete
// verdicts, which need a board that fails *after* writing a passed artifact.
// Those are read off the real runs in `docs/操作日志.md` instead, because
// reproducing them means reproducing the host's deletion policy.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RUNNER = join(ROOT, 'tools/acceptance/run-refresh-remaining.mjs');
const NODE = process.execPath;

function scratch(label) {
  const root = mkdtempSync(join(tmpdir(), `wb02-refresh-${label}-`));
  return { root, plan: join(root, 'plan.json'), logs: join(root, 'logs'), state: join(root, 'state.json') };
}

function keepClean(root) {
  try { rmSync(root, { recursive: true, force: true }); } catch { /* a leftover scratch dir does not fail a reading */ }
}

/** Runs the runner against a plan file and returns the child's own readings. */
function runRunner(where, items, extra = []) {
  writeFileSync(where.plan, `${JSON.stringify({ items }, null, 1)}\n`);
  const result = spawnSync(NODE, [RUNNER, '--plan', where.plan, '--logs', where.logs, '--state', where.state, ...extra],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const state = existsSync(where.state) ? JSON.parse(readFileSync(where.state, 'utf8')) : { items: {} };
  return { status: result.status, output, state };
}

const exitsWith = (code) => ({ name: `exit${code}`, cmd: NODE, args: ['-e', `process.exit(${code})`], takes: [] });

test('a run of items that all succeed exits zero and logs each one', async () => {
  const where = scratch('ok');
  try {
    const { status, output, state } = runRunner(where, [exitsWith(0)]);
    assert.equal(status, 0, `the runner should exit zero when every item passed:\n${output}`);
    assert.match(output, /exit0 .*\n\s+passed \(\d+s\) - exit=0 \(no artifacts declared\)/,
      `the item was not reported as passed:\n${output}`);
    assert.equal(state.items.exit0.verdict, 'passed');
    assert.equal(state.items.exit0.exitCode, 0);
    const log = join(where.logs, 'exit0.log');
    assert.ok(existsSync(log), 'no per-item log was written');
    assert.match(readFileSync(log, 'utf8'), /^# exit0: /, 'the log does not open with what was run');
    assert.match(readFileSync(log, 'utf8'), /\n# timeout \d+ms/, 'the log does not carry the bound it ran under');
  } finally { keepClean(where.root); }
});

test('an item that exits non-zero makes the outer process exit non-zero and records why', async () => {
  const where = scratch('bad');
  try {
    const { status, output, state } = runRunner(where, [exitsWith(3)]);
    assert.equal(status, 1, `a failed item must make the runner non-zero:\n${output}`);
    assert.match(output, /failed \(\d+s\) - exit=3/, 'the exit code and the verdict were not both reported');
    assert.match(output, /stopped at exit3/, 'the run did not say where it stopped');
    assert.equal(state.items.exit3.verdict, 'failed');
    assert.equal(state.items.exit3.exitCode, 3);
    assert.match(state.items.exit3.detail, /exit=3/, 'the record does not carry the child exit code');
  } finally { keepClean(where.root); }
});

test('an item whose executable does not exist is a launch failure, not a failed board', async () => {
  const where = scratch('ghost');
  try {
    const items = [{ name: 'ghost', cmd: join(where.root, 'no-such-binary-here.exe'), args: [], takes: [] }];
    const { status, output, state } = runRunner(where, items);
    assert.equal(status, 1, `a launch failure must make the runner non-zero:\n${output}`);
    assert.match(output, /launch-failed/, `the verdict was not a launch failure:\n${output}`);
    assert.match(output, /ENOENT/, 'the spawn error code was not reported');
    assert.equal(state.items.ghost.verdict, 'launch-failed');
    assert.match(state.items.ghost.detail, /ENOENT/, 'the record does not carry the spawn error');
  } finally { keepClean(where.root); }
});

test('an item that outlives its bound is killed as a tree, and the tree really stops', async () => {
  const where = scratch('slow');
  try {
    const heartbeat = join(where.root, 'heartbeat.txt');
    const grandchild = join(where.root, 'grandchild.mjs');
    const spawner = join(where.root, 'spawner.mjs');
    // The grandchild is the process a parent-only kill would leave behind: it
    // writes to the file this test reads, so "still running" is observable
    // rather than assumed.
    writeFileSync(grandchild, 'import { appendFileSync } from "node:fs";\n'
      + `setInterval(() => appendFileSync(${JSON.stringify(heartbeat)}, "tick\\n"), 150);\n`
      + 'setTimeout(() => {}, 600000);\n');
    writeFileSync(spawner, 'import { spawn } from "node:child_process";\n'
      + `spawn(process.execPath, [${JSON.stringify(grandchild)}], { stdio: "ignore" });\n`
      + 'setTimeout(() => {}, 600000);\n');

    const items = [{ name: 'slow', cmd: NODE, args: [spawner], takes: [], timeoutMs: 4000 }];
    const { status, output, state } = runRunner(where, items);
    assert.equal(status, 1, `a timed-out item must make the runner non-zero:\n${output}`);
    assert.match(output, /timed-out/, `the verdict was not a timeout:\n${output}`);
    assert.match(output, /killed the tree \((taskkill|process group SIGKILL)/, 'no tree kill was reported');
    assert.match(state.items.slow.detail, /tree /, 'the record does not name the kill method');
    assert.match(readFileSync(join(where.logs, 'slow.log'), 'utf8'), /# timeout 4000ms/);

    const ticks = () => (existsSync(heartbeat) ? readFileSync(heartbeat, 'utf8').split('\n').filter(Boolean).length : 0);
    const afterKill = ticks();
    assert.ok(afterKill > 0, 'the grandchild never wrote anything, so this reading would prove nothing');
    await new Promise((done) => setTimeout(done, 2500));
    assert.equal(ticks(), afterKill, 'a process of the killed tree was still running after the kill');
  } finally { keepClean(where.root); }
});

test('a resumed run reuses a reading it already has, and re-takes one whose command moved', async () => {
  const where = scratch('resume');
  try {
    const first = runRunner(where, [exitsWith(0), exitsWith(3)]);
    assert.equal(first.status, 1, 'the first run should stop at the failing item');
    assert.equal(first.state.items.exit0.verdict, 'passed');
    const logBefore = statSync(join(where.logs, 'exit0.log')).mtimeMs;

    const second = runRunner(where, [exitsWith(0), exitsWith(3)]);
    assert.equal(second.status, 1, 'the second run still has a failing item');
    assert.match(second.output, /skip\s+exit0 - recorded-passed/,
      `the passing item was not reused:\n${second.output}`);
    assert.equal(statSync(join(where.logs, 'exit0.log')).mtimeMs, logBefore,
      'the reused item was run again - its log was rewritten');

    // A different command under the same name is a different item: the recorded
    // reading no longer describes it, so it must be taken again.
    const moved = { name: 'exit0', cmd: NODE, args: ['-e', 'process.exit(0) // moved'], takes: [] };
    const third = runRunner(where, [moved]);
    assert.doesNotMatch(third.output, /skip\s+exit0/, 'a changed command was still reused');
    assert.equal(third.status, 0, `the re-taken item should pass:\n${third.output}`);
    assert.ok(statSync(join(where.logs, 'exit0.log')).mtimeMs > logBefore, 'the re-taken item did not run');
  } finally { keepClean(where.root); }
});

test('one entry point per artifact: an item another already took is skipped, not repeated', async () => {
  const where = scratch('cover');
  try {
    // A synthetic artifact, beside the scratch rather than in `artifacts/`, so the
    // declaration is what this test is about.
    const artifact = '.runtime/refresh-runner-test/one.json';
    mkdirSync(join(ROOT, '.runtime/refresh-runner-test'), { recursive: true });
    writeFileSync(join(ROOT, artifact), '{"status":"passed"}\n');
    const item = (name) => ({ name, cmd: NODE, args: ['-e', 'process.exit(0)'], takes: { [artifact]: 'step-one' } });
    const { status, output } = runRunner(where, [item('first'), item('second')]);
    assert.equal(status, 0, `both items should be green:\n${output}`);
    assert.match(output, /skip\s+second - already taken by first \(step step-one\)/,
      `the second item was not reported as covered:\n${output}`);
    assert.ok(!existsSync(join(where.logs, 'second.log')), 'the covered item was run anyway');
    keepClean(join(ROOT, '.runtime/refresh-runner-test'));
  } finally { keepClean(where.root); }
});

test('the deduplicated plan still takes every artifact the board plan takes', async () => {
  // The failure mode this guards is an over-eager dedup: a board dropped as
  // "covered" by a verifier that does not actually take its artifact.  `--list`
  // prints the declarations, so this is a reading of the plan, not of a run.
  const listing = (extra) => {
    const result = spawnSync(NODE, [RUNNER, ...extra, '--list'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, `--list failed:\n${result.stdout}${result.stderr}`);
    const paths = new Set();
    for (const line of (result.stdout ?? '').split('\n')) {
      const arrow = line.indexOf('->');
      if (arrow < 0) continue;
      for (const path of line.slice(arrow + 2).split(',').map((part) => part.trim())) if (path) paths.add(path);
    }
    return paths;
  };
  const boards = listing(['--boards']);
  const final = listing([]);
  assert.ok(boards.size > 0 && final.size > 0, 'one of the plans declared no artifacts at all');
  const dropped = [...boards].filter((path) => !final.has(path));
  assert.deepEqual(dropped, [], `the default plan drops artifacts the board plan takes: ${dropped.join(', ')}`);
});

test('a command line the runner does not understand fails before anything is run', async () => {
  const where = scratch('cli');
  try {
    const result = spawnSync(NODE, [RUNNER, '--nonsense'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    assert.notEqual(result.status, 0, 'an unknown argument was accepted');
    assert.match(`${result.stdout ?? ''}${result.stderr ?? ''}`, /unknown argument: --nonsense/);
  } finally { keepClean(where.root); }
});
