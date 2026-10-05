// Re-take the acceptance evidence that is still bound to sources that moved.
//
// A board records the digest of every file its reading depended on.  When one of
// those files changes, the reading no longer describes the tree and the board has
// to be run again - the artifact is re-taken, never edited.  Several boards have
// to be taken in a fixed order because they share resources (one Electron app at
// a time, one native helper at a time), which is why this is one script rather
// than a list of commands.
//
// Five rules, each of which was paid for:
//
//  * One entry point per artifact.  `verify-recovery`, `verify-t042` and
//    `verify-t043` run the window boards and two of the policy boards *inside
//    themselves*, as fixed steps.  Running those boards directly and then running
//    the verifier would take the same reading twice over.  So the default plan
//    lists the verifiers and declares the boards they contain as covered: a
//    covered board is not run, and the skip names the verifier *and the step
//    inside it*.  `--boards` chooses the other entry point (each board directly,
//    no verifier) for the pass where the verifiers cannot be used yet, and
//    `--only <name>` runs any single item either plan knows about.
//
//  * Reuse only what still describes the tree.  An item is skipped when the last
//    recorded run of it passed and every artifact it takes is still bound to the
//    current sources (`recorded-passed`), or when the artifacts on disk are
//    themselves current and passed (`already-current`).  A digest that moved
//    re-runs the item.  A recorded run that did *not* finish -
//    `checks-passed/incomplete`, `guard-blocked`, `failed`, `no-evidence` -
//    blocks both rules: an artifact whose own `status` is `passed` does not say
//    that the item finished, only that a board got as far as writing it.
//    `--force` re-runs regardless.
//
//  * A verdict per item, not a shrug.  The vocabulary is closed:
//      passed                     exit 0 and every artifact it takes exists with
//                                 `status: passed`
//      checks-passed/incomplete   the run wrote artifacts whose own status is
//                                 `passed`, but it exited non-zero (a cleanup it
//                                 could not finish).  The functional checks
//                                 passed; *the item did not finish*, so it is not
//                                 counted as a pass and it does not make the run
//                                 green.
//      guard-blocked              non-zero with the host's bulk-delete guard in
//                                 its output, and no artifact of its own rewritten
//      failed                     any other non-zero exit
//      timed-out / launch-failed  the bound was reached / spawn returned an error
//      no-evidence                exit 0 but a declared artifact is missing or is
//                                 not `status: passed`
//      reused / covered           not run: an existing reading was still valid, or
//                                 another item took those artifacts
//    Only `passed` counts as the item having passed.
//
//  * The outer process reports the truth.  Every item records its exit code, its
//    signal, its elapsed time, the spawn error code when there was one, the
//    artifacts it was expected to take and whether this run rewrote them.  A hard
//    failure (crash, timeout, launch failure, missing reading) stops the sequence,
//    because the resources those boards share may still be held; in the
//    exploratory plans a guard rejection or an unfinished cleanup does not,
//    because it leaves nothing behind but its own scratch tree - it is reported
//    as not passed and the rest go on.  A *chained* plan (`CHAIN_PLANS`) stops on
//    those too: see that constant for why.
//
// Environment.  Each child gets the caller's environment minus
// `ELECTRON_RUN_AS_NODE` (electron would otherwise run as node and the board would
// die on a missing `BrowserWindow` export) and minus `ELECTRON_RENDERER_URL`.
// Nothing outside the child is touched.
//
// Timeouts.  A child that outlives its bound is killed as a *tree* -
// `taskkill /PID <pid> /T /F` on Windows, the process group elsewhere - because an
// Electron board leaves a renderer and a GPU process behind and killing only the
// parent leaves them holding the workspace.  Whether the tree actually went away
// is recorded, not assumed.
//
// Test seam.  `--plan <file>` replaces the item list, so the runner's own paths
// (non-zero exit, launch failure, timeout with its tree cleanup, resume) are
// exercised by `tests/product/refresh-runner.test.mjs` without re-running a
// product board.
//
// Usage:
//   node tools/acceptance/run-refresh-remaining.mjs --list
//   node tools/acceptance/run-refresh-remaining.mjs --only run-path-grants
//   node tools/acceptance/run-refresh-remaining.mjs --boards
//   node tools/acceptance/run-refresh-remaining.mjs --from verify-t042
//   node tools/acceptance/run-refresh-remaining.mjs --force --only run-path-grants
//   node tools/acceptance/run-refresh-remaining.mjs --resume-final
//
// `--resume-final` is the one entry point that finishes the task: boards,
// `--fresh`, the mutation attribution, then the verifiers, stopping at the first
// item that does not fully pass.

import { spawn, spawnSync } from 'node:child_process';
import { testEnvironment } from '../regression/test-process.mjs';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const NODE = process.execPath;
const DEFAULT_LOGS = join(ROOT, '.runtime', 'refresh-remaining');
const DEFAULT_STATE = join(DEFAULT_LOGS, 'state.json');
const DEFAULT_TIMEOUT_MS = 45 * 60 * 1000;
const TREE_GRACE_MS = 20_000;
const PROGRESS_EVERY_MS = 20_000;

/** The six window boards, which every verifier re-runs as fixed steps. */
const WINDOW_ARTIFACTS = {
  'artifacts/T01.2/security-acceptance.json': 'security-window',
  'artifacts/T01.3/ipc-acceptance.json': 'ipc-window',
  'artifacts/T01.4/shell-acceptance.json': 'shell-window',
  'artifacts/T02.1/workspace-acceptance.json': 'workspace-window',
  'artifacts/T02.2/import-acceptance.json': 'import-window',
  'artifacts/T02.5/recovery-window.json': 'recovery-window',
};

const board = (name, takes) => ({ name, cmd: NODE, args: [`tools/acceptance/${name}.mjs`], takes });
const environmentItem = { name: 'run-environment', cmd: NODE,
  args: ['tools/environment/run-environment-acceptance.mjs'],
  takes: { 'artifacts/T09.2/offline-permission-acceptance.json': null } };

/**
 * The findings and preview boards are *pairs*, and no verifier runs either of
 * them: the window board writes `*-window.json`, and
 * `tools/review/run-*-acceptance.mjs` writes the `*-acceptance.json` record.
 * Declaring the board as the owner of the acceptance record made the verdict
 * say `passed` while the record that had gone stale was never rewritten.
 *
 * They are declared once and spread into both plans on purpose: an artifact that
 * only one plan takes is either never refreshed by the other, or gets
 * deduplicated away - which is the exact failure the plan test guards against.
 */
const REVIEW_ITEMS = [
  board('run-findings-window', { 'artifacts/T06.1/findings-window.json': null }),
  { name: 'run-findings-acceptance', cmd: NODE, args: ['tools/review/run-findings-acceptance.mjs'],
    takes: { 'artifacts/T06.1/findings-list-acceptance.json': null } },
  board('run-preview-window', { 'artifacts/T06.2/preview-window.json': null }),
  { name: 'run-preview-acceptance', cmd: NODE, args: ['tools/review/run-preview-acceptance.mjs'],
    takes: { 'artifacts/T06.2/preview-acceptance.json': null } },
];

/**
 * The default plan: five entry points, each artifact taken exactly once.  The
 * `takes` keys are the artifacts, the values the step name *inside the verifier*
 * that produces them - printed when a covered board is skipped.
 */
const FINAL_PLAN = [
  {
    name: 'verify-recovery', cmd: NODE, args: ['tools/acceptance/verify-recovery.mjs'],
    takes: {
      'artifacts/T02.5/verification.json': 'verification.json',
      ...WINDOW_ARTIFACTS,
      'artifacts/T02.3/path-grants-acceptance.json': 'path-grants',
      'artifacts/T02.4/policy-acceptance.json': 'agent-policy',
    },
  },
  {
    name: 'verify-t042', cmd: NODE, args: ['tools/acceptance/verify-t042.mjs'], timeoutMs: 60 * 60 * 1000,
    takes: {
      'artifacts/T04.2/verification.json': 'verification.json',
      'artifacts/T03.2/native-tree-acceptance.json': 'ordinary-native-tree',
      'artifacts/T03.2/sidecar-service-acceptance.json': 'ordinary-document-service',
      'artifacts/T03.3/office-service-acceptance.json': 'ordinary-document-service',
      'artifacts/T03.4/pdf-routing-acceptance.json': 'ordinary-document-service',
      ...WINDOW_ARTIFACTS,
    },
  },
  {
    name: 'verify-t043', cmd: NODE, args: ['tools/acceptance/verify-t043.mjs'], timeoutMs: 60 * 60 * 1000,
    takes: {
      'artifacts/T04.3/verification.json': 'verification.json',
      'artifacts/T03.2/native-tree-acceptance.json': 'ordinary-native',
      'artifacts/T03.2/sidecar-service-acceptance.json': 'ordinary-service',
      'artifacts/T03.3/office-service-acceptance.json': 'ordinary-service',
      'artifacts/T03.4/pdf-routing-acceptance.json': 'ordinary-service',
      'artifacts/T04.2/native-tree.json': 'mineru-native',
      ...WINDOW_ARTIFACTS,
    },
  },
  // Before the routing board, which is the one that can time out and stop the
  // sequence: these four take seconds, and losing them to a later hang would be
  // losing them for no reason.
  ...REVIEW_ITEMS,
  board('run-document-routing', { 'artifacts/T04.4/routing-acceptance.json': null }),
  environmentItem,
];

/** The other entry point: the boards themselves, no verifier in between. */
const BOARD_PLAN = [
  board('run-path-grants', { 'artifacts/T02.3/path-grants-acceptance.json': null }),
  board('run-agent-policy', { 'artifacts/T02.4/policy-acceptance.json': null }),
  board('run-security-window', { 'artifacts/T01.2/security-acceptance.json': null }),
  board('run-ipc-window', { 'artifacts/T01.3/ipc-acceptance.json': null }),
  board('run-shell-window', { 'artifacts/T01.4/shell-acceptance.json': null }),
  board('run-workspace-window', { 'artifacts/T02.1/workspace-acceptance.json': null }),
  board('run-import-window', { 'artifacts/T02.2/import-acceptance.json': null }),
  board('run-recovery-window', { 'artifacts/T02.5/recovery-window.json': null }),
  board('run-sidecar-service', {
    'artifacts/T03.2/sidecar-service-acceptance.json': null,
    'artifacts/T03.3/office-service-acceptance.json': null,
    'artifacts/T03.4/pdf-routing-acceptance.json': null,
  }),
  board('run-mineru-native-tree', { 'artifacts/T04.2/native-tree.json': null }),
  ...REVIEW_ITEMS,
  board('run-document-routing', { 'artifacts/T04.4/routing-acceptance.json': null }),
  environmentItem,
  // Last, and deliberately: this board copies two runtime trees (35 files and
  // 4211 files) with a recursive `cpSync`, and in a channel that refuses that
  // call the process is killed before it writes anything - a `failed` item that
  // stops the sequence.  Putting it here means the call it cannot make does not
  // hide the five items behind it.  It is not exempt: it reports `failed` and
  // the run exits non-zero.
  board('run-sidecar-native-tree', { 'artifacts/T03.2/native-tree-acceptance.json': null }),
];

/**
 * The finishing plan: everything that is still outstanding, in the order the
 * dependencies actually run, as one entry point.
 *
 *   boards -> regression -> mutation attribution -> verifiers
 *
 * The boards come first because they write the artifacts the regression reads.
 * The regression comes before the mutation run because that run refuses unless
 * the acceptance record it is about to mutate already binds `categories.mjs`
 * (`run-full-regression-mutations.mjs`: it exits 2 when the record is stale).
 * The verifiers come last because their closing check wants a passed T09.1.
 * `--fresh` produces `full-regression-acceptance.json` only - the mutation
 * artifact is the separate run below, never a side effect of the regression.
 *
 * `run-document-routing` appears both here and inside FINAL_PLAN, on purpose:
 * the first copy is what makes T04.4 current *before* the regression reads it,
 * and the second is skipped as already covered.  Items already recorded as
 * `passed` are reused, so running this more than once is safe.
 */
const RESUME_PLAN = [
  board('run-security-window', { 'artifacts/T01.2/security-acceptance.json': null }),
  board('run-ipc-window', { 'artifacts/T01.3/ipc-acceptance.json': null }),
  board('run-shell-window', { 'artifacts/T01.4/shell-acceptance.json': null }),
  board('run-sidecar-native-tree', { 'artifacts/T03.2/native-tree-acceptance.json': null }),
  board('run-document-routing', { 'artifacts/T04.4/routing-acceptance.json': null }),
  { name: 'run-full-regression', cmd: NODE, args: ['tools/regression/run-full-regression.mjs', '--fresh'],
    takes: { 'artifacts/T09.1/full-regression-acceptance.json': null }, timeoutMs: 120 * 60 * 1000 },
  { name: 'run-full-regression-mutations', cmd: NODE, args: ['tools/regression/run-full-regression-mutations.mjs'],
    takes: { 'artifacts/T09.1/full-regression-mutations.json': null }, timeoutMs: 120 * 60 * 1000 },
  ...FINAL_PLAN,
];

const PLANS = { final: FINAL_PLAN, boards: BOARD_PLAN, resume: RESUME_PLAN };

/**
 * The plans whose items are a *chain*: each item reads what the one before it
 * wrote, so a predecessor that did not fully pass has to stop the sequence.
 *
 * `guard-blocked` and `checks-passed/incomplete` are not passes.  In an
 * exploratory sweep they are still safe to walk past, because all they leave
 * behind is their own scratch tree - but in a chain the next item is `--fresh`,
 * the mutation attribution or a verifier, all of which read the evidence the
 * unfinished item was supposed to write.  Running them anyway measures a tree
 * that is missing exactly that evidence, and returns a number that looks like a
 * reading of the finished work.
 */
const CHAIN_PLANS = new Set(['resume']);

// ---------------------------------------------------------------------------
// arguments
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { plan: argv.includes('--boards') ? 'boards' : 'final', only: null, from: null,
    force: false, list: false, dryRun: false, timeoutMs: null, logs: DEFAULT_LOGS, state: null, planFile: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => { if (i + 1 >= argv.length) throw Error(`${arg} needs a value`); return argv[++i]; };
    if (arg === '--only') options.only = value();
    else if (arg === '--from') options.from = value();
    else if (arg === '--logs') options.logs = resolve(value());
    else if (arg === '--state') options.state = resolve(value());
    else if (arg === '--plan') options.planFile = resolve(value());
    else if (arg === '--timeout') options.timeoutMs = Number(value());
    else if (arg === '--force') options.force = true;
    else if (arg === '--list') options.list = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--boards') options.plan = 'boards';
    else if (arg === '--resume-final') options.plan = 'resume';
    else throw Error(`unknown argument: ${arg}`);
  }
  if (options.timeoutMs !== null && !(Number.isFinite(options.timeoutMs) && options.timeoutMs > 0)) {
    throw Error(`--timeout needs a positive number of milliseconds, got ${options.timeoutMs}`);
  }
  if (!options.state) options.state = join(options.logs, 'state.json');
  return options;
}

/** Normalises a plan, so a plan file can supply its own items. */
function normalizeItems(items) {
  return items.map((item, index) => {
    if (!item || typeof item !== 'object') throw Error(`item ${index} is not an object`);
    const { name, cmd, args = [], takes = {}, timeoutMs } = item;
    if (typeof name !== 'string' || name === '') throw Error(`item ${index} has no name`);
    if (typeof cmd !== 'string' || cmd === '') throw Error(`item ${name} has no cmd`);
    if (!Array.isArray(args)) throw Error(`item ${name} has non-array args`);
    if (timeoutMs !== undefined && !(Number.isFinite(timeoutMs) && timeoutMs > 0)) {
      throw Error(`item ${name} has a non-positive timeoutMs`);
    }
    const declared = Array.isArray(takes) ? Object.fromEntries(takes.map((path) => [path, null])) : takes;
    return { name, cmd, args, takes: declared, timeoutMs };
  });
}

// ---------------------------------------------------------------------------
// what is current
// ---------------------------------------------------------------------------

/** Repo-relative artifacts the binding audit reports as no longer matching. */
function staleArtifacts() {
  const run = spawnSync(NODE, ['tools/acceptance/audit-source-bindings.mjs', '--json'],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  const text = run.stdout ?? '';
  const start = text.indexOf('{');
  if (start < 0) throw Error(`the binding audit produced no report: ${(run.stderr ?? '').slice(0, 400)}`);
  let parsed;
  try { parsed = JSON.parse(text.slice(start)); }
  catch (error) { throw Error(`the binding audit report is not JSON: ${String(error.message)}`); }
  return new Set((parsed.needingRefresh ?? []).map((row) => row.artifact));
}

function artifactReading(path) {
  const absolute = join(ROOT, path);
  if (!existsSync(absolute)) return { exists: false, status: null, capturedAt: null, mtimeMs: 0 };
  const stat = statSync(absolute);
  let status = null;
  let capturedAt = null;
  try {
    const parsed = JSON.parse(readFileSync(absolute, 'utf8'));
    status = parsed.status ?? null;
    capturedAt = parsed.capturedAt ?? parsed.verifiedAt ?? parsed.completedAt ?? parsed.generatedAt ?? null;
  } catch { /* an artifact without a status field is read as "no status" */ }
  return { exists: true, status, capturedAt, mtimeMs: stat.mtimeMs };
}

const readingIsPassed = (reading) => reading.exists && reading.status !== 'failed' && reading.status !== 'running';

function takesAreCurrent(item, stale) {
  const paths = Object.keys(item.takes);
  if (paths.length === 0) return false;
  return paths.every((path) => readingIsPassed(artifactReading(path)) && !stale.has(path));
}

// ---------------------------------------------------------------------------
// running one item
// ---------------------------------------------------------------------------

const fingerprint = (item) => createHash('sha256')
  .update(JSON.stringify({ cmd: item.cmd, args: item.args, timeoutMs: item.timeoutMs ?? null }))
  .digest('hex').slice(0, 16);

function killTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return { method: 'already-exited', output: [] };
  if (process.platform === 'win32') {
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    const result = spawnSync(taskkill, ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n')
      .map((line) => line.trim()).filter(Boolean);
    return { method: 'taskkill /PID <pid> /T /F', status: result.status, output };
  }
  try { process.kill(-child.pid, 'SIGKILL'); return { method: 'process group SIGKILL', output: [] }; }
  catch (error) {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
    return { method: 'SIGKILL', output: [], error: String(error.code ?? error) };
  }
}

async function runItem(item, options, logPath) {
  const started = Date.now();
  const timeoutMs = item.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const env = testEnvironment();
  // Each child, not this process: electron must not be started as node, and a
  // stale renderer URL must not point a board at another run's dev server.
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;

  const stream = createWriteStream(logPath, { flags: 'w' });
  stream.write(`# ${item.name}: ${item.cmd} ${item.args.join(' ')}\n# timeout ${timeoutMs}ms\n`);
  const child = spawn(item.cmd, item.args,
    { cwd: ROOT, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });

  let output = '';
  let lines = 0;
  let lastLine = '';
  let timedOut = false;
  let launchError = null;
  let treeCleanup = null;

  const absorb = (chunk) => {
    const text = String(chunk);
    stream.write(text);
    // Capped: the verdict is read out of this buffer, not out of the log, and a
    // board that prints a megabyte must not become a megabyte of memory.
    if (output.length < 4 * 1024 * 1024) output += text.slice(0, 4 * 1024 * 1024 - output.length);
    lines += (text.match(/\n/g) ?? []).length;
    const trimmed = text.trimEnd().split('\n').filter(Boolean).pop();
    if (trimmed) lastLine = trimmed.trim().slice(0, 90);
  };
  child.stdout.on('data', absorb);
  child.stderr.on('data', absorb);
  child.once('error', (error) => { launchError = { code: error.code ?? null, message: error.message }; });

  const progress = setInterval(() => {
    console.log(`    … ${Math.round((Date.now() - started) / 1000)}s · ${lines} log lines${lastLine ? ` · ${lastLine}` : ''}`);
  }, PROGRESS_EVERY_MS);

  // The tree kill is armed once; the "it never closed" fallback is armed only if
  // the kill happens, so a board that finishes normally is never raced.
  let afterKill = () => {};
  const timer = setTimeout(() => {
    timedOut = true;
    treeCleanup = killTree(child);
    console.log(`    ! ${item.name} exceeded ${timeoutMs}ms; killed the tree (${treeCleanup.method})`);
    const killedAt = Date.now();
    const tick = setInterval(() => {
      if (child.exitCode !== null || Date.now() - killedAt > TREE_GRACE_MS) {
        clearInterval(tick);
        afterKill({ code: child.exitCode ?? null, signal: child.signalCode ?? null, abandoned: true });
      }
    }, 250);
  }, timeoutMs);

  const outcome = await Promise.race([
    // A plain `once`-style listener rather than `events.once`: that helper
    // rejects its promise when the child emits `error`, which for a missing
    // executable turns "it could not be started" into an unhandled rejection that
    // takes the whole runner down before it can record anything.  A launch
    // failure is a verdict, not a crash.
    new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal, abandoned: false }))),
    new Promise((resolve) => { afterKill = resolve; }),
  ]);
  clearTimeout(timer);
  clearInterval(progress);
  stream.end();

  const written = {};
  for (const path of Object.keys(item.takes)) {
    const reading = artifactReading(path);
    written[path] = { ...reading, rewritten: reading.exists && reading.mtimeMs >= started - 2000 };
  }
  return { item, code: outcome.code, signal: outcome.signal, timedOut, launchError,
    seconds: Math.round((Date.now() - started) / 1000), lines, logPath, treeCleanup,
    closedAfterKill: !outcome.abandoned, written, output };
}

const GUARD_SIGNATURE = /SAFE_DELETE_BULK_CONFIRM_REQUIRED|SAFE_DELETE_BULK_GUARD_ERROR|SAFE_DELETE_BULK_REJECTED/;

function classify(result) {
  const { item, code, signal, timedOut, launchError, written } = result;
  const paths = Object.keys(item.takes);
  const missing = paths.filter((path) => !written[path].exists);
  const notPassed = paths.filter((path) => written[path].exists && !readingIsPassed(written[path]));
  const rewritten = paths.filter((path) => written[path].rewritten);

  if (launchError) {
    return { verdict: 'launch-failed', detail: `spawn error ${launchError.code ?? '(none)'}: ${launchError.message}` };
  }
  if (timedOut) {
    const cleanup = result.treeCleanup
      ? `tree ${result.treeCleanup.method}`
        + (result.treeCleanup.status === undefined ? '' : ` exit=${result.treeCleanup.status}`)
        + (result.closedAfterKill ? '' : ' (never closed; abandoned after the grace window)')
      : 'no tree kill was attempted';
    return { verdict: 'timed-out', detail: `killed after ${item.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms; ${cleanup}` };
  }
  const exit = `exit=${code ?? 'null'}${signal ? ` signal=${signal}` : ''}`;
  if (code !== 0) {
    if (paths.length > 0 && missing.length === 0 && notPassed.length === 0 && rewritten.length > 0) {
      return { verdict: 'checks-passed/incomplete', detail: `${exit}; every artifact it took says passed, so the`
        + ' functional checks passed - but the item did not finish and is not a pass' };
    }
    if (GUARD_SIGNATURE.test(result.output)) {
      return { verdict: 'guard-blocked', detail: `${exit}; the host refused a deletion and`
        + ` ${paths.length === 0 ? 'no artifact was declared' : `${rewritten.length}/${paths.length} artifact(s) were rewritten`}` };
    }
    return { verdict: 'failed', detail: exit
      + (missing.length ? `; missing ${missing.join(', ')}` : '')
      + (notPassed.length ? `; not passed ${notPassed.join(', ')}` : '') };
  }
  if (missing.length || notPassed.length) {
    return { verdict: 'no-evidence', detail: `exit=0 but `
      + [...missing.map((path) => `missing ${path}`), ...notPassed.map((path) => `not passed ${path}`)].join('; ') };
  }
  return { verdict: 'passed', detail: paths.length === 0 ? 'exit=0 (no artifacts declared)'
    : `exit=0; ${rewritten.length}/${paths.length} artifact(s) rewritten by this run` };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

const options = parseArgs(process.argv.slice(2));
const items = normalizeItems(options.planFile
  ? JSON.parse(readFileSync(options.planFile, 'utf8')).items
  : PLANS[options.plan]);
// The plan the items came from decides how strict the sequence is, and it does
// not come from the file: `--plan <file>` supplies the items, `--resume-final`
// still says which plan's rule applies.
const chained = CHAIN_PLANS.has(options.plan);

mkdirSync(options.logs, { recursive: true });
const previous = existsSync(options.state) ? JSON.parse(readFileSync(options.state, 'utf8')) : { items: {} };
const state = { schemaVersion: 1, plan: options.plan, updatedAt: new Date().toISOString(), items: previous.items ?? {} };

if (options.list) {
  for (const item of items) console.log(`${item.name.padEnd(26)} -> ${Object.keys(item.takes).join(', ') || '(none)'}`);
  process.exit(0);
}

let selected = items;
if (options.only) {
  selected = items.filter((item) => item.name === options.only);
  if (selected.length === 0) {
    // A single board is a legitimate thing to ask for even when the default plan
    // covers it inside a verifier - that is the whole point of `--only`, and of
    // the one-board trial.  So the name is looked up in the other plan too, and
    // which plan answered is said out loud.
    const fallback = options.plan === 'final' ? 'boards' : 'final';
    selected = PLANS[fallback].filter((item) => item.name === options.only);
    if (selected.length === 0) {
      console.error(`no such item in either plan: ${options.only}`);
      process.exit(1);
    }
    options.resolvedFrom = fallback;
  }
}
if (options.from) {
  const own = selected.findIndex((item) => item.name === options.from);
  const at = own >= 0 ? own : items.findIndex((item) => item.name === options.from);
  if (at < 0) { console.error(`no such item in the ${options.plan} plan: ${options.from}`); process.exit(1); }
  selected = selected.slice(at);
}

const needsAudit = selected.some((item) => Object.keys(item.takes).length > 0);
const stale = needsAudit ? staleArtifacts() : new Set();

console.log(`repository: ${ROOT}`);
console.log(`plan: ${options.planFile ? `file ${options.planFile}` : options.resolvedFrom ?? options.plan}`
  + `${options.only ? ` (only ${options.only})` : ''}${options.from ? ` (from ${options.from})` : ''}`
  + `${options.force ? ' (force)' : ''}`
  + `${options.resolvedFrom ? ` — ${options.only} is covered by the ${options.plan} plan, so it is taken directly` : ''}`);
if (needsAudit) console.log(`stale artifacts on disk: ${stale.size}`);
console.log('');

const results = [];
const covered = new Map();     // artifact -> the item that took it
const coveringStep = new Map(); // artifact -> the step name inside that item
let stopped = null;

for (const item of selected) {
  const paths = Object.keys(item.takes);
  if (paths.length > 0 && paths.every((path) => covered.has(path))) {
    const owners = [...new Set(paths.map((path) => covered.get(path)))];
    const steps = [...new Set(paths.map((path) => coveringStep.get(path)).filter(Boolean))];
    console.log(`skip   ${item.name} - already taken by ${owners.join(', ')}`
      + `${steps.length ? ` (step ${steps.join(', ')})` : ''}`);
    results.push({ name: item.name, verdict: 'covered', detail: `taken by ${owners.join(', ')}` });
    continue;
  }

  const recorded = state.items[item.name];
  // A recorded run that did not finish wins over an artifact that merely looks
  // current.  `checks-passed/incomplete` means the board wrote its artifact as
  // `passed` and then could not clean up, and `guard-blocked` means nothing was
  // taken at all while an older artifact is still sitting there with
  // `status: passed` - in both cases the artifact on disk cannot stand in for
  // "the item finished", so neither may be read as a successful run.  The record
  // blocks reuse outright; `--force` is the operator saying "take it again
  // anyway".  Only an item whose last run was `passed` may be reused on the
  // strength of its artifacts.
  const unfinished = recorded && recorded.verdict !== 'passed';
  if (!options.force) {
    if (recorded && recorded.verdict === 'passed' && recorded.fingerprint === fingerprint(item)
      && (paths.length === 0 || takesAreCurrent(item, stale))) {
      console.log(`skip   ${item.name} - recorded-passed, and its ${paths.length} artifact(s) still match the sources`);
      results.push({ name: item.name, verdict: 'reused', detail: 'recorded-passed' });
      for (const path of paths) { covered.set(path, item.name); coveringStep.set(path, item.takes[path]); }
      continue;
    }
    if (unfinished) {
      console.log(`run    ${item.name} - the last run was recorded as ${recorded.verdict},`
        + ' so its artifacts do not show it finished; taking it again');
    } else if (paths.length > 0 && takesAreCurrent(item, stale)) {
      console.log(`skip   ${item.name} - already-current: ${paths.length} artifact(s) passed and are bound to the current sources`);
      results.push({ name: item.name, verdict: 'reused', detail: 'already-current' });
      for (const path of paths) { covered.set(path, item.name); coveringStep.set(path, item.takes[path]); }
      continue;
    }
  }

  const logPath = join(options.logs, `${item.name}.log`);
  if (options.dryRun) {
    console.log(`run    ${item.name} - would take ${paths.join(', ') || '(no artifact)'}`);
    results.push({ name: item.name, verdict: 'would-run', detail: `${paths.length} artifact(s)` });
    continue;
  }
  console.log(`${item.name} …`);
  const result = await runItem(item, options, logPath);
  const { verdict, detail } = classify(result);
  console.log(`  ${verdict} (${result.seconds}s) - ${detail}`);
  console.log(`  log ${logPath}`);
  results.push({ name: item.name, verdict, detail, exitCode: result.code, signal: result.signal,
    seconds: result.seconds, log: logPath, treeCleanup: result.treeCleanup,
    closedAfterKill: result.closedAfterKill, written: result.written });

  state.items[item.name] = { verdict, detail, fingerprint: fingerprint(item), seconds: result.seconds,
    exitCode: result.code, signal: result.signal, at: new Date().toISOString(), log: logPath,
    artifacts: Object.fromEntries(Object.entries(result.written).map(([path, reading]) =>
      [path, { status: reading.status, capturedAt: reading.capturedAt, rewritten: reading.rewritten }])) };
  writeFileSync(options.state, `${JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 1)}\n`);

  if (verdict === 'passed') {
    for (const path of paths) { covered.set(path, item.name); coveringStep.set(path, item.takes[path]); }
    continue;
  }
  // A guard rejection or an unfinished cleanup leaves nothing behind but its own
  // scratch tree, so in an exploratory sweep the remaining items are still safe
  // to run.  A crash, a timeout, a spawn failure or a board that left no reading
  // can leave a renderer or a native helper holding the workspace, so the
  // sequence stops there.
  //
  // A chained plan is stricter on purpose: neither verdict is a pass, and the
  // next item in a chain reads what this one was supposed to write.
  if (!chained && (verdict === 'guard-blocked' || verdict === 'checks-passed/incomplete')) continue;
  stopped = item.name;
  break;
}

console.log('\nsummary');
for (const result of results) {
  console.log(`  ${result.name.padEnd(26)} ${result.verdict.padEnd(24)} ${result.detail ?? ''}`);
  for (const [path, reading] of Object.entries(result.written ?? {})) {
    console.log(`      ${reading.rewritten ? 'rewrote ' : reading.exists ? 'kept    ' : 'MISSING '}${path}`
      + `${reading.status ? ` (status=${reading.status})` : ''}${reading.capturedAt ? ` ${reading.capturedAt}` : ''}`);
  }
}

const notPassed = results.filter((result) => !['passed', 'reused', 'covered', 'would-run'].includes(result.verdict));
console.log('');
if (stopped) console.log(`stopped at ${stopped}; everything before it was taken. Resume with --from ${stopped}`);
const unfinished = notPassed.filter((result) => ['guard-blocked', 'checks-passed/incomplete'].includes(result.verdict));
if (unfinished.length) {
  console.log(`${unfinished.length} item(s) are recorded as ` + '`checks-passed/incomplete` or `guard-blocked`: '
    + `${unfinished.map((result) => result.name).join(', ')}. They are not counted as passed.`);
}
console.log('Next: node tools/acceptance/audit-source-bindings.mjs  (stale count should drop)');

// Non-zero whenever anything is not a pass: "it ran" and "it passed" are
// different claims, and the exit code is the one that travels.
process.exit(notPassed.length === 0 && !stopped ? 0 : 1);
