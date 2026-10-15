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
// What it does not cover: the *rate* at which those verdicts are read off real
// runs.  The verdict classification itself is synthesised here - a fixture that
// names the guard and a fixture that writes a passed reading and then fails are
// enough to produce `guard-blocked` and `checks-passed/incomplete` - but a real
// board reaching them depends on the host's deletion policy, so the readings
// that matter for the product are still the ones in `docs/操作日志.md`.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { nodeTestArguments, testEnvironment } from '../../tools/regression/test-process.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RUNNER = join(ROOT, 'tools/acceptance/run-refresh-remaining.mjs');
const NODE = process.execPath;

function captureBindingAudit() {
  const run = spawnSync(NODE, [join(ROOT, 'tools/acceptance/audit-source-bindings.mjs'), '--json'],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(run.error, undefined, `binding audit capture failed: ${run.error?.code ?? 'unknown'}`);
  assert.ok(run.status === 0 || run.status === 1, run.stderr);
  return { document: JSON.parse(run.stdout), stdoutBytes: Buffer.byteLength(run.stdout, 'utf8') };
}

test('aggregate verification permits the measured engine suite without relaxing board limits', async () => {
  const { verificationBudget } = await import('../../tools/acceptance/verification-budget.mjs');
  assert.ok(verificationBudget(['--test', 'tests/product/*.test.mjs']) > 1_800_000);
  assert.equal(verificationBudget(['tools/acceptance/run-sidecar-native-tree.mjs']), 900_000);
  assert.ok(verificationBudget(['--test']) < 45 * 60_000);
});

test('aggregate verification isolates files that share a native resource', async () => {
  const { verificationTestArguments } = await import('../../tools/acceptance/verification-budget.mjs');
  const where = scratch('native-resource');
  try {
    const lock = join(where.root, 'exclusive.lock');
    const files = ['first', 'second'].map((name) => {
      const path = join(where.root, `${name}.test.mjs`);
      writeFileSync(path, "import test from 'node:test';import {openSync,closeSync,unlinkSync} from 'node:fs';"
        + `test('${name}',()=>{const lock=${JSON.stringify(lock)};const fd=openSync(lock,'wx');`
        + "try{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,500);}finally{closeSync(fd);unlinkSync(lock);}});");
      return path;
    });
    const result = spawnSync(NODE, verificationTestArguments(files), { env: testEnvironment(), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /# pass 2\b/);
  } finally { rmSync(where.root, { recursive: true, force: true }); }
});

test('regression subprocess output has countable failures and lossless Unicode', () => {
  const where = scratch('output');
  try {
    const file = join(where.root, 'sample.test.mjs');
    writeFileSync(file, "import test from 'node:test';import assert from 'node:assert/strict';"
      + "test('passed',()=>{});test('failed',()=>assert.fail('expected failure'));\n");
    const result = spawnSync(NODE, nodeTestArguments([file]),
      { encoding: 'utf8', windowsHide: true, env: testEnvironment() });
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    for (const line of ['# tests 2', '# pass 1', '# fail 1']) assert.ok(result.stdout.includes(line), result.stdout);
    assert.match(result.stdout, /not ok 2 - failed/);
    const parent = { ...process.env, PYTHONUTF8: '0', PYTHONIOENCODING: 'gbk' };
    const unicode = spawnSync(join(ROOT, '.runtime/python/python.exe'), ['-c', "print(chr(0x20bb7))"],
      { encoding: 'utf8', windowsHide: true, env: testEnvironment(parent) });
    assert.equal(unicode.status, 0, unicode.stderr);
    assert.equal(unicode.stdout.trim(), String.fromCodePoint(0x20bb7));
    assert.equal(parent.PYTHONIOENCODING, 'gbk', 'parent environment is not modified');
  } finally { keepClean(where.root); }
});

test('binding audit distinguishes normalized source from byte-exact runtime locks', () => {
  const fixture = mkdtempSync(join(ROOT, 'artifacts', '.binding-audit-'));
  const source = join(fixture, 'source.ts');
  const runtime = join(fixture, 'runtime.json');
  const evidence = join(fixture, 'evidence.json');
  const name = (path) => relative(ROOT, path).replaceAll('\\', '/');
  const digest = (text) => createHash('sha256').update(text).digest('hex');
  const audit = () => {
    return captureBindingAudit().document.needingRefresh.find((row) => row.artifact === name(evidence));
  };
  try {
    writeFileSync(source, 'export {};\r\n');
    writeFileSync(runtime, '{}\r\n');
    writeFileSync(evidence, JSON.stringify({ status: 'passed',
      sourceSha256: { [name(source)]: digest('export {};\n') },
      runtimeSha256: { [name(runtime)]: digest('{}\r\n') } }));
    assert.equal(audit(), undefined, 'current byte-exact runtime lock must not trigger an expensive refresh');
    writeFileSync(source, 'export {};\n');
    writeFileSync(runtime, '{}\n');
    assert.deepEqual(audit().stale.map((entry) => entry.name), [name(runtime)],
      'runtime byte changes must be caught even when the normalized text is unchanged');
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

test('binding audit captures more than one MiB of real auditor JSON without truncation', (t) => {
  const fixture = mkdtempSync(join(ROOT, 'artifacts', '.binding-audit-large-'));
  const evidence = join(fixture, 'evidence.json');
  const name = (path) => relative(ROOT, path).replaceAll('\\', '/');
  const count = 8192;
  const paths = Array.from({ length: count }, (_, index) => name(join(fixture, `missing-metadata-${index}.ts`)));
  const input = JSON.stringify({ status: 'passed',
    sourceSha256: Object.fromEntries(paths.map((path) => [path, '0'.repeat(64)])) });
  try {
    const inputBytes = Buffer.byteLength(input, 'utf8');
    assert.ok(inputBytes < 4 * 1024 * 1024, 'fixture must remain within the real auditor input limit');
    writeFileSync(evidence, input);
    const { document, stdoutBytes } = captureBindingAudit();
    assert.ok(stdoutBytes > 1024 * 1024, 'the real auditor response must exceed the default spawnSync capture limit');
    const row = document.needingRefresh.find((entry) => entry.artifact === name(evidence));
    assert.ok(row, 'the auditor must include the owned fixture in its parsed response');
    assert.equal(row.bound, count);
    assert.equal(row.staleCount, count);
    assert.equal(row.stale.length, count);
    assert.deepEqual(row.stale.map((entry) => entry.name), paths, 'all bindings must survive capture, including the last one');
    assert.ok(row.stale.every((entry) => entry.current === null && entry.note === 'missing'));
    t.diagnostic(`binding audit capture: inputBytes=${inputBytes}, stdoutBytes=${stdoutBytes}, completeBindings=${row.stale.length}`);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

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

test('the finishing entry point supplies UTF-8 even from a legacy-codepage shell', () => {
  const where = scratch('utf8-entry');
  const before = { PYTHONUTF8: process.env.PYTHONUTF8, PYTHONIOENCODING: process.env.PYTHONIOENCODING };
  try {
    process.env.PYTHONUTF8 = '0';
    process.env.PYTHONIOENCODING = 'gbk';
    const item = { name: 'utf8', cmd: NODE, args: ['-e',
      "const assert=require('node:assert/strict');assert.equal(process.env.PYTHONUTF8,'1');assert.equal(process.env.PYTHONIOENCODING,'utf-8');"], takes: [] };
    const result = runRunner(where, [item]);
    assert.equal(result.status, 0, result.output);
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    keepClean(where.root);
  }
});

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

test('the resume plan takes everything the other two plans take, plus both T09.1 records', () => {
  // The finishing plan is the one entry point an operator runs to close the
  // task, so anything reachable from the other plans must be reachable from it.
  // The two T09.1 records are the part no other plan takes at all: `--fresh`
  // writes the acceptance record only, and the mutation attribution is a
  // separate run that reads what the regression wrote.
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
  const resume = listing(['--resume-final']);
  for (const plan of [['--boards'], []]) {
    const missing = [...listing(plan)].filter((path) => !resume.has(path));
    assert.deepEqual(missing, [], `the resume plan drops artifacts another plan takes: ${missing.join(', ')}`);
  }
  assert.ok(resume.has('artifacts/T09.1/full-regression-acceptance.json'),
    'the resume plan does not take the regression record');
  assert.ok(resume.has('artifacts/T09.1/full-regression-mutations.json'),
    'the resume plan does not take the mutation record');
});

test('a recorded run that did not finish is never reused, even when its artifact looks current', async () => {
  // The failure this pins is a reading that gets promoted: `guard-blocked`
  // rewrites no artifact, so the older one is still on disk with
  // `status: passed`; `checks-passed/incomplete` writes its artifact as passed
  // and only then fails.  Reading either as "current, so skip" would turn a run
  // that did not finish into a pass.
  const where = scratch('unfinished');
  const dir = join(ROOT, '.runtime/refresh-runner-test/unfinished');
  try {
    mkdirSync(dir, { recursive: true });
    const blocked = '.runtime/refresh-runner-test/unfinished/blocked.json';
    const half = '.runtime/refresh-runner-test/unfinished/half.json';
    for (const path of [blocked, half]) writeFileSync(join(ROOT, path), '{"status":"passed"}\n');
    // Backdated, so "this run rewrote it" is a real reading rather than the
    // two-second slack the runner allows for clock skew.
    const longAgo = new Date(Date.now() - 60_000);
    for (const path of [blocked, half]) utimesSync(join(ROOT, path), longAgo, longAgo);

    // Fixture scripts rather than `-e`: the two things these stand in for are
    // "refused before writing anything" and "wrote its reading, then failed",
    // and neither should depend on shell quoting.
    const blockedScript = join(where.root, 'blocked.mjs');
    const halfScript = join(where.root, 'half.mjs');
    writeFileSync(blockedScript, 'process.stderr.write("[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {}\\n");\n'
      + 'process.exit(2);\n');
    writeFileSync(halfScript, 'import { writeFileSync } from "node:fs";\n'
      + `writeFileSync(${JSON.stringify(join(ROOT, half))}, '{"status":"passed"}\\n');\n`
      + 'process.exit(3);\n');

    const items = [
      { name: 'blocked', cmd: NODE, args: [blockedScript], takes: { [blocked]: null } },
      { name: 'half', cmd: NODE, args: [halfScript], takes: { [half]: null } },
    ];
    // `--force` on the first pass on purpose: without it the pre-made artifacts
    // would be reused as `already-current` and nothing would ever run, which is
    // the second half of what this test is about.
    const first = runRunner(where, items, ['--force']);
    assert.equal(first.status, 1, `nothing here passes:\n${first.output}`);
    assert.equal(first.state.items.blocked.verdict, 'guard-blocked', first.output);
    assert.equal(first.state.items.half.verdict, 'checks-passed/incomplete', first.output);

    const second = runRunner(where, items);
    assert.doesNotMatch(second.output, /skip\s+blocked/, 'a guard-blocked item was reused as a success');
    assert.doesNotMatch(second.output, /skip\s+half/, 'an unfinished item was reused as a success');
    assert.match(second.output, /the last run was recorded as guard-blocked/,
      `the re-run did not say why it was taken again:\n${second.output}`);
    assert.equal(second.state.items.blocked.verdict, 'guard-blocked');
    assert.equal(second.state.items.half.verdict, 'checks-passed/incomplete');
  } finally {
    keepClean(dir);
    keepClean(where.root);
  }
});

test('the finishing plan stops the chain when an item did not fully pass', () => {
  // `guard-blocked` and `checks-passed/incomplete` are not passes.  An
  // exploratory sweep may walk past them; the finishing plan may not, because
  // the next item there is `--fresh`, the mutation attribution or a verifier -
  // and each of those reads the evidence the unfinished item was supposed to
  // write.  Running them anyway returns a number that looks like a reading of
  // the finished work.
  const where = scratch('chain-stop');
  const dir = join(ROOT, '.runtime/refresh-runner-test/chain-stop');
  try {
    mkdirSync(dir, { recursive: true });
    const blocked = '.runtime/refresh-runner-test/chain-stop/blocked.json';
    const half = '.runtime/refresh-runner-test/chain-stop/half.json';
    for (const path of [blocked, half]) writeFileSync(join(ROOT, path), '{"status":"passed"}\n');
    // Backdated, so "this run rewrote it" stays a real reading rather than the
    // two-second slack the runner allows for clock skew.
    const longAgo = new Date(Date.now() - 60_000);
    for (const path of [blocked, half]) utimesSync(join(ROOT, path), longAgo, longAgo);

    // Fixture scripts rather than `-e`, as in the reuse test: "refused before
    // writing anything" and "wrote its reading, then failed" should not depend
    // on shell quoting.
    const blockedScript = join(where.root, 'chain-blocked.mjs');
    const halfScript = join(where.root, 'chain-half.mjs');
    writeFileSync(blockedScript, 'process.stderr.write("[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {}\\n");\n'
      + 'process.exit(2);\n');
    writeFileSync(halfScript, 'import { writeFileSync } from "node:fs";\n'
      + `writeFileSync(${JSON.stringify(join(ROOT, half))}, '{"status":"passed"}\\n');\n`
      + 'process.exit(3);\n');
    const tail = (name) => ({ name, cmd: NODE, args: ['-e', 'process.exit(0)'], takes: [] });

    // Same shape three times; only the plan's rule differs.  `--plan <file>`
    // supplies the items either way, and `--resume-final` is what makes the
    // sequence a chain.
    const blockedItems = [{ name: 'blocked', cmd: NODE, args: [blockedScript], takes: { [blocked]: null } }];

    const chained = runRunner(where, [...blockedItems, tail('tailA')], ['--force', '--resume-final']);
    assert.match(chained.output, /blocked\s+guard-blocked/, `not classified as guard-blocked:\n${chained.output}`);
    assert.match(chained.output, /stopped at blocked/, `the chain did not stop:\n${chained.output}`);
    assert.ok(!/tailA\s+passed/.test(chained.output), `an item behind a guard-blocked one still ran:\n${chained.output}`);
    assert.equal(chained.status, 1, `a stopped chain must not exit zero:\n${chained.output}`);

    const swept = runRunner(where, [...blockedItems, tail('tailB')], ['--force']);
    assert.match(swept.output, /tailB\s+passed/, `the sweep stopped where it should not:\n${swept.output}`);
    assert.doesNotMatch(swept.output, /stopped at/, `the sweep reported a stop:\n${swept.output}`);

    const unfinished = runRunner(where, [
      { name: 'half', cmd: NODE, args: [halfScript], takes: { [half]: null } },
      tail('tailC'),
    ], ['--force', '--resume-final']);
    assert.match(unfinished.output, /half\s+checks-passed\/incomplete/, `not classified as unfinished:\n${unfinished.output}`);
    assert.match(unfinished.output, /stopped at half/, `the chain did not stop at an unfinished item:\n${unfinished.output}`);
    assert.ok(!/tailC\s+passed/.test(unfinished.output), `an item behind an unfinished one still ran:\n${unfinished.output}`);
  } finally {
    keepClean(dir);
    keepClean(where.root);
  }
});

test('a single board can be asked for by name even when the default plan covers it', async () => {
  // The one-board trial is `--only run-path-grants`, and that board is covered by
  // `verify-recovery` in the default plan.  If the lookup did not fall through to
  // the other plan the trial entry point would answer "no such item" - which is
  // exactly what it did before this was pinned.
  // `--force` and a private state file, because this is a reading about the
  // *entry point* and not about reuse: without them the board's own up-to-date
  // reading (or a recorded run) would legitimately skip it and the `run` line
  // this asserts on would never be printed.
  const where = scratch('only');
  const run = spawnSync(NODE, [RUNNER, '--only', 'run-path-grants', '--force', '--dry-run',
    '--logs', where.logs, '--state', where.state], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  assert.equal(run.status, 0, `the trial entry point refused a real board:\n${output}`);
  assert.match(output, /plan: boards \(only run-path-grants\)/, `the plan that answered was not named:\n${output}`);
  assert.match(output, /run\s+run-path-grants - would take artifacts\/T02\.3\/path-grants-acceptance\.json/,
    `the item was not the one asked for:\n${output}`);
  const missing = spawnSync(NODE, [RUNNER, '--only', 'no-such-board', '--dry-run',
    '--logs', where.logs, '--state', where.state], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.notEqual(missing.status, 0, 'an unknown name was accepted');
  assert.match(`${missing.stdout ?? ''}${missing.stderr ?? ''}`, /no such item in either plan: no-such-board/);
  keepClean(where.root);
});

test('a command line the runner does not understand fails before anything is run', async () => {
  const where = scratch('cli');
  try {
    const result = spawnSync(NODE, [RUNNER, '--nonsense'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    assert.notEqual(result.status, 0, 'an unknown argument was accepted');
    assert.match(`${result.stdout ?? ''}${result.stderr ?? ''}`, /unknown argument: --nonsense/);
  } finally { keepClean(where.root); }
});
