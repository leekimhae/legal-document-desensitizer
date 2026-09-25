// T09.1 acceptance: the full regression, run under the six names the task book
// uses, with the things that make the claim checkable.
//
// The claim under test is "the unit, contract, integration, end-to-end, privacy
// and malicious-input tests pass".  Two ways that sentence can be true while
// being worthless, and this file is built around closing both:
//
//   * it can be true of a *sample*.  A test that was never run is never
//     reported as failing, so a partition that quietly omits half the
//     verification surface will pass.  Countered by walking the three test
//     roots on disk and requiring every file found to be claimed by at least
//     one category, with the unclaimed ones named in the failure.
//   * it can be true of a *different* six names.  Countered by reading the
//     names out of the task book's own T09.1 row and comparing them in order.
//
// Two things this file deliberately does not do.  It does not decide that a red
// is acceptable: the only way a red survives is the declared register in
// `categories.mjs`, and the run fails unless the observed red set equals the
// declared one *exactly* — an extra red is a new defect, a missing red is a
// stale register.  And it does not restate the six names or the membership as
// numbers: a hand-written count is a claim that expires the next time somebody
// adds a test file.
//
// ---------------------------------------------------------------------------
// The unit of measurement is one test file, and the unit of merging is the same
// ---------------------------------------------------------------------------
//
// That is finer than a category and finer than a test root, and deliberately
// so, because of what this machine measurably does.  The Electron window suites
// only report honestly outside the confined channel.
// `python-core/tests/test_markitdown_runtime.py` runs an offline rebuild of the
// MarkItDown bundle twice and has been observed at 27.6s and at over 600s on
// the same checkout, while 600s is the ceiling on one foreground command.  A
// unit as coarse as a category loses a whole category to one slow member; a
// file is the coarsest unit that loses only itself.
//
// Four things hold together here, and each is useless without the others:
//
//   * Every finished file is written to the artefact *immediately*.  Progress
//     is not something that happens at the end of a run.
//   * A file that does not finish inside its budget takes *no reading*: it is
//     neither a pass nor a failure.  An unfinished measurement is not evidence
//     of a defect, and a runner that reported one would be inventing reds.
//   * A re-run resumes at the first file without a reading, so nothing already
//     measured is measured twice by accident.
//   * The runner stops *itself* before the outer window closes.  Being killed
//     must never be how this process ends, because a kill is the one ending
//     that cannot write down where it got to.
//
// A full pass still cannot omit a file.  `every-category-has-a-reading` refuses
// to call a category measured while any of its files has no reading, so a
// deadline can postpone work but cannot drop it.
//
// `--only=<类别>[:<根或文件>]` selects the work, `--fresh` throws away previous
// readings, `--window-ms` is the deadline this run keeps for itself and
// `--target-timeout-ms` the budget it gives one file.  `--channel` names the
// execution channel the readings were taken in, recorded per file, because the
// two channels are not interchangeable and an artefact that mixed them
// silently would be unreadable.  `--plan` validates the partition and prints,
// executing nothing: the mutation runner has to be able to show that a dropped
// witness is caught without paying for the suite.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nodeTestArguments, testEnvironment } from './test-process.mjs';
import {
  CATEGORY_NAMES, CLOSING_CHECK, KNOWN_RED_REGISTER, MALICIOUS_KINDS, MEMBERSHIP, TEST_ROOTS,
} from './categories.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const node = process.execPath;
const taskBookPath = 'docs/产品设计与分阶段任务书.md';
const contractTestPath = 'tests/product/full-regression-acceptance-contract.test.mjs';
const artifactPath = join(root, 'artifacts/T09.1/full-regression-acceptance.json');
const caseCorpusPath = 'python-core/tests/fixtures/sensitive-case-corpus-v1.json';

/** The three repository roots a category's members can live in. */
const ROOT_ORDER = ['product', 'python', 'demo'];
const ROOT_CWD = { product: root, python: root, demo: join(root, 'demo') };
const ROOT_DIR = { product: 'tests/product', python: 'python-core/tests', demo: 'demo/tests' };

const argument = (name, fallback) => {
  const found = process.argv.find((value) => value.startsWith(`--${name}=`));
  return found === undefined ? fallback : found.slice(name.length + 3);
};
const planOnly = process.argv.includes('--plan');
const fresh = process.argv.includes('--fresh');
/** Re-measure the selected files even though they already have a reading.  Used
 *  to test whether a red is reproducible or was a one-off: without it the only
 *  way to re-run one file would be to edit the artefact, which is editing the
 *  evidence. */
const redo = process.argv.includes('--redo');

/** The budget one file is given.  It must stay strictly below the window below,
 *  or the inner timeout can never fire and one over-long file takes the whole
 *  invocation down with it — which is exactly the failure this file exists to
 *  make impossible.
 *
 *  0 is a deliberate spelling for "no per-file limit": `spawnSync` treats
 *  `timeout: 0` as no timeout at all, which is how the one suite that needs
 *  eleven minutes (an offline MarkItDown rebuild) was measured.  It is not a
 *  third meaning of "unset", and the artefact's contract test requires such a
 *  reading to justify itself — its duration must exceed the ceiling recorded
 *  here, because otherwise the limit would have been enough.  The window still
 *  bounds the whole invocation; this only lifts the bound on one file. */
const targetTimeoutMs = Number(argument('target-timeout-ms', '480000'));
// Native case chains have measured durations above the ordinary 8-minute
// bound. Keep that short bound for ordinary files and record each exception in
// its target, so a full run cannot turn a known long chain into a timeout.
const LONG_FILE_BUDGETS = new Map([
  ['tests/product/case-controller-chain.test.mjs', 15 * 60 * 1000],
  ['tests/product/case-engine-integration.test.mjs', 30 * 60 * 1000],
  ['tests/product/decision-regroup.test.mjs', 15 * 60 * 1000],
  ['tests/product/manual-case-chain.test.mjs', 15 * 60 * 1000],
  ['tests/product/region-case-chain.test.mjs', 40 * 60 * 1000],
]);
/** The deadline this run keeps for itself.  0 means "no deadline"; a caller
 *  that knows its own window (600s is the ceiling on one foreground command)
 *  passes it, so the run ends by writing down where it got to. */
const windowMs = Number(argument('window-ms', '0'));
const reserveMs = Number(argument('reserve-ms', '20000'));
const minimumStartMs = 10_000;
const channel = argument('channel', 'open');

const tokens = argument('only', CATEGORY_NAMES.join(',')).split(',')
  .map((value) => value.trim()).filter(Boolean);
// A token is `类别`, `类别:根` or `类别:文件`.  A selector is not a weaker
// answer than the category: a category is measured only when every file in it
// has a reading, so a narrowed run postpones work instead of dropping it.
const only = tokens.map((token) => {
  const parts = token.split(':');
  return { token, name: parts[0], selector: parts.slice(1).join(':') || null };
});

const rootOf = (file) => (file.startsWith('tests/product/') ? 'product'
  : file.startsWith('demo/tests/') ? 'demo' : 'python');

/** The files a category's reading is made of.  The closing check is excluded:
 *  it reads the artefact this run writes, so it is executed last, by itself. */
const membersOf = (name) => (MEMBERSHIP[name] ?? []).filter((file) => file !== CLOSING_CHECK);

const selectFiles = (spec) => {
  const files = membersOf(spec.name);
  if (spec.selector === null) return files;
  if (ROOT_ORDER.includes(spec.selector)) return files.filter((file) => rootOf(file) === spec.selector);
  return files.filter((file) => file === spec.selector || file.split('/').pop() === spec.selector);
};

const unknownOnly = only.filter((spec) => !CATEGORY_NAMES.includes(spec.name)
  || (spec.selector !== null && !ROOT_ORDER.includes(spec.selector) && selectFiles(spec).length === 0));

/** Every source the measured behaviour passes through.  `categories.mjs` is the
 *  partition itself, so a change to membership must move this artefact; the task
 *  book is bound because the six names are quoted from it. */
const sources = [
  'tools/regression/categories.mjs',
  'tools/regression/run-full-regression.mjs',
  'tools/regression/test-process.mjs',
  contractTestPath,
  taskBookPath,
];

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const toPosix = (value) => value.split(sep).join('/');
const now = () => new Date().toISOString();
const startedAt = Date.now();

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail: String(detail) });

// ---------------------------------------------------------------------------
// Execution helpers
// ---------------------------------------------------------------------------
const tapCounts = (text) => {
  const last = (label) => {
    const matches = [...text.matchAll(new RegExp(`^# ${label} (\\d+)$`, 'gm'))];
    return matches.length === 0 ? null : Number(matches[matches.length - 1][1]);
  };
  return { tests: last('tests'), pass: last('pass'), fail: last('fail'),
    cancelled: last('cancelled'), skipped: last('skipped') };
};

/** Each failing test names its own file in a `location:` block.  Only needed for
 *  the closing check, which runs as a single command; for a target the file is
 *  known by construction rather than inferred. */
const tapFailures = (text) => {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let index = 0; index < lines.length; index += 1) {
    const head = /^not ok \d+ - (.*)$/.exec(lines[index]);
    if (head === null) continue;
    for (let scan = index + 1; scan < Math.min(index + 40, lines.length); scan += 1) {
      if (/^(?:ok|not ok|#|\.\.\.)/.test(lines[scan])) break;
      const found = /^\s+location: '(.*)'\s*$/.exec(lines[scan]);
      if (found !== null) { out.push(head[1]); break; }
    }
  }
  return out;
};

const runCommand = (file, args, cwd, timeoutMs) => {
  const started = Date.now();
  const result = spawnSync(file, args, {
    cwd, encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
    env: testEnvironment(),
  });
  const timedOut = result.error?.code === 'ETIMEDOUT';
  return { status: timedOut ? null : result.status, stdout: result.stdout ?? '',
    stderr: result.stderr ?? '', error: result.error?.code ?? null, timedOut,
    durationMs: Date.now() - started };
};

/** Run one test file and turn the result into a reading — or into the absence of
 *  one, when the file ran out of its budget. */
const measureFile = (file, timeoutMs) => {
  const rootKey = rootOf(file);
  const target = { file, root: rootKey, channel, kind: rootKey === 'python' ? 'python-unittest' : 'node-test',
    target: ROOT_DIR[rootKey], measuredAt: null, timedOut: false, status: null, crash: false,
    // The budget is part of the reading: a file that finished in 3s under a 480s
    // budget and the same file finishing under no budget are not the same
    // measurement, and only one of them says anything about how long it takes.
    budgetMs: timeoutMs,
    tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, durationMs: 0, red: [] };

  const run = rootKey === 'python'
    ? runCommand(python, ['-B', file], root, timeoutMs)
    : runCommand(node, nodeTestArguments(rootKey === 'demo' ? [file.replace('demo/', '')] : [file]),
      ROOT_CWD[rootKey], timeoutMs);

  target.durationMs = run.durationMs;
  target.status = run.status;
  if (run.timedOut) { target.timedOut = true; return target; }

  if (rootKey === 'python') {
    const ran = Number((run.stderr.match(/^Ran (\d+) tests?/m) ?? [])[1] ?? 0);
    const ok = run.status === 0 && /\bOK\b/.test(run.stderr);
    target.tests = ran;
    target.pass = ok ? ran : 0;
    target.fail = ok ? 0 : Math.max(ran, 1);
    if (!ok) {
      target.red.push(file);
      target.crash = ran === 0;
      const tail = run.stderr.trim().split('\n').slice(-6).join(' | ');
      if (tail.length > 0) console.log(`    stderr tail: ${tail.slice(0, 600)}`);
    }
  } else {
    const counts = tapCounts(run.stdout);
    target.tests = counts.tests ?? 0;
    target.pass = counts.pass ?? 0;
    target.fail = counts.fail ?? 0;
    target.cancelled = counts.cancelled ?? 0;
    target.skipped = counts.skipped ?? 0;
    if ((counts.fail ?? 0) > 0) target.red.push(file);
    else if (run.status !== 0) { target.red.push(file); target.crash = true; }
    // A red has to arrive with enough context to be acted on.  This goes to the
    // console and not into the artefact: the artefact carries counts and
    // fingerprints, never raw subprocess output.
    if (target.red.length > 0) {
      const firstCase = tapFailures(run.stdout)[0] ?? 'no case name reported';
      console.log(`    first failing case: ${firstCase}`);
      const tail = run.stderr.trim().split('\n').slice(-6).join(' | ');
      if (tail.length > 0) console.log(`    stderr tail: ${tail.slice(0, 600)}`);
    }
  }
  target.measuredAt = now();
  return target;
};

// ---------------------------------------------------------------------------
// Plan: what exists on disk, what the categories claim, what the task book says.
// ---------------------------------------------------------------------------
async function walkTests() {
  const found = [];
  const walk = async (dir) => {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) { await walk(full); continue; }
      if (!entry.isFile()) continue;
      if (!(entry.name.endsWith('.test.mjs') || /^test_.+\.py$/.test(entry.name))) continue;
      found.push(toPosix(relative(root, full)));
    }
  };
  for (const area of TEST_ROOTS) await walk(join(root, area));
  return found.sort();
}

async function readTaskBookRow() {
  const text = await readFile(join(root, taskBookPath), 'utf8');
  const row = text.split(/\r?\n/).find((line) => line.startsWith('| T09.1 |'));
  // The kinds the task book names as "malicious input".  Read from the book for
  // the same reason the six category names are: a check that walks *this*
  // repository's own list of kinds only asks whether the spells it wrote have
  // witnesses, so deleting a kind deletes the obligation along with it.  The
  // book is the only copy of the list that the partition's author did not write.
  const kindLine = text.split(/\r?\n/).find((line) => line.includes('恶意输入测试：'));
  const kinds = kindLine === undefined ? []
    : kindLine.split('恶意输入测试：')[1].replace(/。/g, '').split('、')
      .map((kind) => kind.trim()).filter(Boolean);
  if (row === undefined) return { row: null, names: [], kinds };
  const cell = row.split('|')[3] ?? '';
  // Read in the order the words appear in that cell, so "six names, in this
  // order" is a measurement and not a second copy of the list.
  const names = CATEGORY_NAMES
    .map((name) => ({ name, at: cell.indexOf(name) }))
    .filter((entry) => entry.at >= 0)
    .sort((left, right) => left.at - right.at)
    .map((entry) => entry.name);
  return { row, names, kinds };
}

const discovered = await walkTests();
const book = await readTaskBookRow();

const claimed = new Map();
for (const [category, files] of Object.entries(MEMBERSHIP))
  for (const file of files) claimed.set(file, [...(claimed.get(file) ?? []), category]);

const unclaimed = discovered.filter((file) => !claimed.has(file));
const missing = [...claimed.keys()].filter((file) => !discovered.includes(file)).sort();
const emptyCategories = CATEGORY_NAMES.filter((name) => (MEMBERSHIP[name] ?? []).length === 0);
const unknownCategories = Object.keys(MEMBERSHIP).filter((name) => !CATEGORY_NAMES.includes(name));
const overlapped = [...claimed.entries()].filter(([, list]) => list.length > 1).map(([file]) => file).sort();

/** Comparing names, not spellings: the task book writes 「损坏 PDF」 and a key
 *  cannot hold that space without becoming a different string in every
 *  comparison below. */
const squeeze = (value) => value.replace(/\s+/g, '');
const bookKinds = book.kinds.map(squeeze).sort();
const declaredKinds = Object.keys(MALICIOUS_KINDS).map(squeeze).sort();
const kindsWithNoWitness = bookKinds.filter((kind) => !declaredKinds.includes(kind));
const kindsTheBookNeverNames = declaredKinds.filter((kind) => !bookKinds.includes(kind));
const witnessesOutsideTheCategory = Object.entries(MALICIOUS_KINDS)
  .filter(([, file]) => !(MEMBERSHIP['恶意文件'] ?? []).includes(file))
  .map(([kind]) => squeeze(kind));

const corpusTexts = (() => {
  try {
    const parsed = JSON.parse(readFileSync(join(root, caseCorpusPath), 'utf8'));
    return (parsed.cases ?? []).flatMap((item) => (item.documents ?? [])
      .map((document) => ({ caseId: item.caseId, text: document.text })));
  } catch { return []; }
})();

// ---------------------------------------------------------------------------
// Readings carried over from an earlier invocation.  A reading taken by an older
// runner is dropped rather than merged: the shape below grew a per-file
// breakdown, and a reading without it would be carried in as a measurement while
// quietly missing the field that decides whether anything is still pending.
// Dropping it costs a re-measurement; keeping it costs the point of the field.
// `--fresh` discards them on purpose, to take one clean reading.
// ---------------------------------------------------------------------------
const READING_VERSION = 3;
const carried = {};
const discardedReadings = [];
if (!fresh) {
  try {
    const previous = JSON.parse(readFileSync(artifactPath, 'utf8'));
    for (const entry of previous.measurements?.byCategory ?? []) {
      if (!CATEGORY_NAMES.includes(entry.name)) continue;
      if (entry.readingVersion !== READING_VERSION) {
        if (entry.measuredAt !== null) discardedReadings.push(entry.name);
        continue;
      }
      // A carried file was measured under some channel; this run is measuring
      // under one.  Mixing them silently is how an artefact stops being
      // readable, so a file from another channel is re-measured here.
      const targets = (entry.targets ?? []).filter((target) => target.channel === channel);
      if (targets.length > 0) carried[entry.name] = { targets };
      else if (entry.measuredAt !== null) discardedReadings.push(entry.name);
    }
  } catch { /* no previous artefact: nothing to carry */ }
}

/** category -> { file -> reading }.  Everything else is derived from this, so a
 *  reading has exactly one place to live. */
const targetReadings = {};
for (const name of CATEGORY_NAMES) {
  targetReadings[name] = {};
  for (const target of carried[name]?.targets ?? []) targetReadings[name][target.file] = target;
}

/** A file counts as pending unless it has a *reading*.  Storing the attempt that
 *  ran out of budget is useful — it says the file was tried and how long it took
 *  — but an attempt is not a reading, and a file whose only record is a timeout
 *  must stay pending.  Getting this wrong is silent and total: the failed
 *  attempt would sit in `targets`, `pending` would come out empty, and a category
 *  could be stamped as measured with files that were never measured at all. */
const pendingOf = (name) => membersOf(name)
  .filter((file) => targetReadings[name][file]?.measuredAt == null);
const categoryComplete = (name) => pendingOf(name).length === 0;

// ---------------------------------------------------------------------------
// Checks, derived from the readings on hand.  Rebuilt from scratch on every
// persist, so the artefact on disk always describes the readings it holds.
// ---------------------------------------------------------------------------
const sumOf = (name, key) => Object.values(targetReadings[name])
  .reduce((total, target) => total + (target[key] ?? 0), 0);

const categorySummary = (name) => {
  const pending = pendingOf(name);
  const targets = Object.values(targetReadings[name]).sort((left, right) => (left.file < right.file ? -1 : 1));
  return {
    readingVersion: READING_VERSION, name, members: (MEMBERSHIP[name] ?? []).length,
    tests: sumOf(name, 'tests'), pass: sumOf(name, 'pass'), fail: sumOf(name, 'fail'),
    cancelled: sumOf(name, 'cancelled'), skipped: sumOf(name, 'skipped'),
    durationMs: sumOf(name, 'durationMs'),
    measuredAt: pending.length === 0 && targets.length > 0
      ? targets.map((target) => target.measuredAt).sort().at(-1) : null,
    verdict: 'not-run',
    targets,
    pending: pending.map((file) => ({ file, root: rootOf(file) })),
    red: [...new Set(targets.flatMap((target) => target.red))].sort(),
  };
};

let byCategory = [];
let measuredNames = [];
let observedRed = [];
let declaredRed = [];
let extraRed = [];
let missingRed = [];
let pendingRed = [];
let crashCount = 0;

function analyse() {
  byCategory = CATEGORY_NAMES.map(categorySummary);
  measuredNames = byCategory.filter((entry) => entry.measuredAt !== null).map((entry) => entry.name);
  observedRed = [...new Set(byCategory.flatMap((entry) => entry.red))].sort();
  declaredRed = KNOWN_RED_REGISTER.map((row) => row.file).sort();
  extraRed = observedRed.filter((file) => !declaredRed.includes(file));
  // A registered red can be absent from the observed set for two very different
  // reasons, and conflating them is how a partial run gets read as a stale
  // register.  A row whose category is not measured yet is *pending*: the
  // register is not claiming it is still red, only that nobody has looked.  Only
  // a row belonging to a measured category that came back green is stale.
  pendingRed = KNOWN_RED_REGISTER
    .filter((row) => !measuredNames.includes(row.category)).map((row) => row.file).sort();
  missingRed = declaredRed.filter((file) => !observedRed.includes(file) && !pendingRed.includes(file));
  crashCount = byCategory
    .reduce((total, entry) => total + entry.targets.filter((target) => target.crash).length, 0);
  for (const entry of byCategory) {
    if (entry.measuredAt === null) continue;
    entry.verdict = entry.red.length === 0 ? 'passed'
      : entry.red.every((file) => declaredRed.includes(file)) ? 'known-red' : 'failed';
  }
}

function buildChecks() {
  record('the-six-category-names-are-the-task-books-own-words',
    book.row !== null && book.names.join() === CATEGORY_NAMES.join(),
    book.row === null ? `任务书里找不到以「| T09.1 |」开头的行（${taskBookPath}），六类措辞无从引用`
      : book.names.join() === CATEGORY_NAMES.join()
        ? `任务书 T09.1 验收格按出现顺序给出 ${book.names.length} 个词：${book.names.join('、')}，与本板块判据逐词同序`
        : `任务书 T09.1 验收格的词序与本板块判据不一致：任务书是 ${book.names.join('、')}`
          + `（${book.names.length} 个），本板块是 ${CATEGORY_NAMES.join('、')}`);

  record('every-test-file-on-disk-is-claimed-by-a-category',
    unclaimed.length === 0,
    unclaimed.length === 0
      ? `盘上 ${discovered.length} 份测试文件全部被至少一个类别认领（未认领 0 份）`
      : `${unclaimed.length} 份测试文件没有任何类别认领，因此不会被跑到：${unclaimed.slice(0, 5).join('、')}`);

  record('every-claimed-test-file-exists-on-disk',
    missing.length === 0,
    missing.length === 0 ? `类别声明的 ${claimed.size} 份文件全部存在于盘上`
      : `${missing.length} 份被声明的文件在盘上不存在，跑起来会静默少测：${missing.slice(0, 5).join('、')}`);

  record('no-category-is-an-empty-bin',
    emptyCategories.length === 0 && unknownCategories.length === 0,
    emptyCategories.length === 0 && unknownCategories.length === 0
      ? `${CATEGORY_NAMES.length} 个类别各自至少认领 1 份文件（最少 ${Math.min(...CATEGORY_NAMES.map((name) => (MEMBERSHIP[name] ?? []).length))} 份）`
      : `空类别：${emptyCategories.join('、') || '无'}；不在六个名字里的类别：${unknownCategories.join('、') || '无'}`);

  record('each-malicious-kind-has-a-witness-inside-the-category',
    bookKinds.length > 0 && kindsWithNoWitness.length === 0 && kindsTheBookNeverNames.length === 0
      && witnessesOutsideTheCategory.length === 0,
    bookKinds.length === 0
      ? `任务书里找不到列出恶意输入类别的行（${taskBookPath}），六类见证无从引用`
      : kindsWithNoWitness.length === 0 && kindsTheBookNeverNames.length === 0
          && witnessesOutsideTheCategory.length === 0
        ? `任务书 §10 点名的 ${bookKinds.length} 类恶意输入各有一份见证文件，且都在「恶意文件」的成员表里：`
          + Object.entries(MALICIOUS_KINDS)
            .map(([kind, file]) => `${squeeze(kind)}=${file.split('/').pop()}`).join('、')
        : `与任务书 §10 的恶意输入类别对不上：任务书点名而本板块没有见证的 ${kindsWithNoWitness.length} 类`
          + `（${kindsWithNoWitness.join('、') || '无'}）；本板块多出而任务书没有的 ${kindsTheBookNeverNames.length} 类`
          + `（${kindsTheBookNeverNames.join('、') || '无'}）；见证文件不在「恶意文件」成员表里的 `
          + `${witnessesOutsideTheCategory.length} 类（${witnessesOutsideTheCategory.join('、') || '无'}）`);

  record('the-overlap-between-categories-is-declared-and-small',
    overlapped.length <= 6,
    overlapped.length === 0 ? '六个类别的成员表互不重叠'
      : `${overlapped.length} 份文件同属两个及以上类别（交叉关注点，逐份声明）：${overlapped.join('、')}`
        + (overlapped.length > 6 ? `——已超过上限 6 份，多出 ${overlapped.length - 6} 份` : ''));

  record('the-requested-subset-names-real-categories',
    unknownOnly.length === 0 && only.length > 0,
    unknownOnly.length === 0 ? `本轮测量 ${only.length} 段：${tokens.join('、')}`
      : `--only 里出现不指向任何测试文件的写法：${unknownOnly.map((spec) => spec.token).join('、')}`);

  if (planOnly) return;

  record('every-category-has-a-reading',
    measuredNames.length === CATEGORY_NAMES.length,
    measuredNames.length === CATEGORY_NAMES.length
      ? `${CATEGORY_NAMES.length} 个类别各有一份完整读数（每份文件都测过，共 `
        + `${byCategory.reduce((total, entry) => total + entry.targets.length, 0)} 份文件）`
      : `还有 ${CATEGORY_NAMES.length - measuredNames.length} 个类别没有读完：`
        + CATEGORY_NAMES.filter((name) => !measuredNames.includes(name))
          .map((name) => `${name}(缺 ${pendingOf(name).length} 份${stoppedEarly ? '，本轮被自身期限叫停' : ''})`)
          .join('、'));

  record('the-red-set-is-exactly-the-declared-set',
    extraRed.length === 0 && missingRed.length === 0,
    extraRed.length === 0 && missingRed.length === 0
      ? `实测红 ${observedRed.length} 份、登记红 ${declaredRed.length} 份，两者逐份相同`
        + (pendingRed.length === 0 ? '' : `（另有 ${pendingRed.length} 份登记红所属类别尚未测完，本轮不作判断）`)
      : `未声明的红 ${extraRed.length} 份${extraRed.length ? `：${extraRed.slice(0, 3).join('、')}` : ''}；`
        + `已声明却转绿 ${missingRed.length} 份${missingRed.length ? `：${missingRed.join('、')}` : ''}`);

  record('every-declared-red-names-the-command-that-clears-it',
    KNOWN_RED_REGISTER.every((row) => /\S/.test(row.clearing ?? '') && /\S/.test(row.reason ?? '')
      && CATEGORY_NAMES.includes(row.category)),
    KNOWN_RED_REGISTER.length === 0 ? '登记表为空，没有长期豁免'
      : `${KNOWN_RED_REGISTER.length} 条登记各自写明原因、所属类别与清除命令：`
        + KNOWN_RED_REGISTER.map((row) => `${row.file.split('/').pop()}(${row.category})`).join('、'));

  record('no-category-reported-a-failure-it-did-not-name',
    byCategory.every((entry) => (entry.fail > 0) === (entry.red.length > 0)),
    byCategory.every((entry) => (entry.fail > 0) === (entry.red.length > 0))
      ? `${byCategory.length} 个类别的失败计数与失败清单互相印证`
      : `有的类别报了失败却没有失败清单，或反之：`
        + byCategory.filter((entry) => (entry.fail > 0) !== (entry.red.length > 0))
          .map((entry) => `${entry.name}(计数 ${entry.fail} 对清单 ${entry.red.length})`).join('、'));

  record('every-category-reported-a-non-zero-reading',
    byCategory.every((entry) => entry.tests > 0)
    && byCategory.every((entry) => entry.targets
      .filter((target) => target.measuredAt !== null).every((target) => target.tests > 0)),
    (() => {
      const summary = `${byCategory.length} 个类别共实测 `
        + `${byCategory.reduce((total, entry) => total + entry.tests, 0)} 项用例读数，`
        + `逐类：${byCategory.map((entry) => `${entry.name} ${entry.pass}/${entry.tests}`).join('、')}`;
      const silentCategories = byCategory.filter((entry) => !(entry.tests > 0)).map((entry) => entry.name);
      const silentFiles = byCategory.flatMap((entry) => entry.targets
        .filter((target) => target.measuredAt !== null && !(target.tests > 0))
        .map((target) => target.file));
      if (silentCategories.length === 0 && silentFiles.length === 0) return summary;
      // The failing sentence has to read as a failure, or it will be handed to a
      // reader as a success sentence at exactly the moment it matters.
      return `${summary}；其中 ${silentCategories.length} 个类别一项用例都没有读到`
        + `${silentCategories.length ? `（${silentCategories.join('、')}）` : ''}，`
        + `${silentFiles.length} 份文件一条用例都没读到`
        + `${silentFiles.length ? `：${silentFiles.slice(0, 3).join('、')}` : ''}`;
    })());

  record('every-executed-command-read-at-least-one-case',
    byCategory.every((entry) => entry.targets
      .filter((target) => target.measuredAt !== null).every((target) => !target.crash)),
    (() => {
      const measuredTargets = byCategory.flatMap((entry) => entry.targets
        .filter((target) => target.measuredAt !== null));
      const crashed = measuredTargets.filter((target) => target.crash)
        .map((target) => `${target.file}(退出码 ${target.status})`);
      return crashed.length === 0
        ? `${measuredTargets.length} 份文件各是一次独立命令，每一份都真的读到了用例`
        : `${crashed.length} 份文件没读出任何用例就非零退出，却可能被算成绿：${crashed.slice(0, 3).join('、')}`;
    })());

  record('no-suite-was-cancelled-or-skipped-into-a-green',
    byCategory.every((entry) => entry.cancelled === 0 && entry.skipped === 0),
    byCategory.some((entry) => entry.cancelled > 0 || entry.skipped > 0)
      ? `有类别把用例算成取消或跳过：`
        + byCategory.filter((entry) => entry.cancelled > 0 || entry.skipped > 0)
          .map((entry) => `${entry.name}(取消 ${entry.cancelled}、跳过 ${entry.skipped})`).join('、')
      : '六个类别的取消数与跳过数均为 0，没有靠不计分变绿的用例');

  record('the-register-is-not-a-place-where-red-goes-to-die',
    KNOWN_RED_REGISTER.length <= 2 && missingRed.length === 0,
    KNOWN_RED_REGISTER.length === 0 ? '登记表为空：本轮六类全部实测通过'
      : `登记表 ${KNOWN_RED_REGISTER.length} 条，且每一条本轮仍然实测为红，没有把已修复的失效留在表里`);

  record('every-target-names-the-channel-it-was-run-in',
    byCategory.every((entry) => entry.targets.every((target) => /\S/.test(target.channel ?? ''))),
    (() => {
      const channels = [...new Set(byCategory.flatMap((entry) => entry.targets
        .map((target) => target.channel)))].filter(Boolean).sort();
      return channels.length === 0 ? '本轮没有已完成的测量'
        : `已完成测量分布在 ${channels.length} 个执行通道上，逐份文件记录：${channels.join('、')}`;
    })());

  record('a-file-that-ran-out-of-budget-took-no-reading-and-is-recorded-as-pending',
    byCategory.every((entry) => entry.targets.every((target) => target.timedOut === false
      && typeof target.measuredAt === 'string')),
    (() => {
      const timedOut = byCategory.flatMap((entry) => entry.targets
        .filter((target) => target.timedOut).map((target) => target.file));
      const measured = byCategory.reduce((total, entry) => total + entry.targets.length, 0);
      return timedOut.length === 0
        ? `${measured} 份已完成文件都给出了读数，没有以超时收场的测量`
        : `${timedOut.length} 份文件以超时收场，按约定不产生读数、只在 pending 里等下一次补齐：`
          + timedOut.slice(0, 3).join('、');
    })());
}

function leakCheck(artifact) {
  const serialized = JSON.stringify(artifact);
  // Two measurements, because one of them would otherwise be defeated by the
  // artefact's own prose: the scratch directory has to be *named* somewhere for
  // a reader to find the raw logs, and naming it inside a known limitation is
  // exactly how a leak guard gets tripped by the sentence that documents it.
  const readings = JSON.stringify({ ...artifact, knownLimitations: undefined });
  const leaked = [...new Set(corpusTexts
    .filter(({ text }) => typeof text === 'string' && text.length >= 12 && serialized.includes(text))
    .map(({ caseId }) => caseId))];
  const prosePaths = artifact.knownLimitations.filter((note) => /[A-Za-z]:[\\/]/.test(note));
  return {
    ok: leaked.length === 0 && !/[A-Za-z]:[\\/]/.test(readings)
      && !/\.runtime|node_modules/.test(readings) && prosePaths.length === 0,
    detail: leaked.length > 0 ? `产物泄露了合成语料正文：${leaked.join('、')}`
      : prosePaths.length > 0 ? `已知限制里出现了绝对路径 ${prosePaths.length} 处`
        : `产物读数不含语料正文、绝对路径与缓存目录字样，且 ${artifact.knownLimitations.length} 条已知限制各自不含绝对路径`,
  };
}

// ---------------------------------------------------------------------------
// Artefact
// ---------------------------------------------------------------------------
const workspaceReach = (() => {
  try { readdirSync(dirname(root)); return 'granted'; } catch { return 'denied'; }
})();

let stoppedEarly = false;
let planned = 0;
let executed = 0;

function buildArtifact() {
  const sourceSha = {};
  for (const path of sources) sourceSha[path] = sha256(readFileSync(join(root, path), 'utf8'));
  const total = (key) => byCategory.reduce((running, entry) => running + entry[key], 0);
  const measuredFiles = () => byCategory.reduce((running, entry) =>
    running + entry.targets.filter((target) => target.measuredAt !== null).length, 0);
  const pendingFiles = () => byCategory.reduce((running, entry) => running + entry.pending.length, 0);
  const artifact = {
    schemaVersion: 1,
    task: 'T09.1',
    generatedAt: now(),
    mode: planOnly ? 'plan' : measuredNames.length === CATEGORY_NAMES.length ? 'full'
      : measuredNames.length > 0 ? 'partial' : 'empty',
    measuredThisRun: tokens,
    carriedFromPrevious: CATEGORY_NAMES.filter((name) => carried[name] !== undefined),
    discardedReadings,
    productionReady: false,
    syntheticOnly: true,
    environment: {
      platform: process.platform, arch: process.arch, node: process.versions.node,
      cpus: cpus().length, workspaceReach,
      targetTimeoutMs, windowMs, reserveMs, stoppedEarly, redo,
      elapsedMs: Date.now() - startedAt, plannedFiles: planned, attemptedFiles: executed,
      channels: [...new Set(Object.values(targetReadings)
        .flatMap((readings) => Object.values(readings).map((target) => target.channel)))].filter(Boolean).sort(),
    },
    plan: {
      discoveredTestFiles: discovered.length,
      claimedTestFiles: claimed.size,
      roots: TEST_ROOTS,
      unclaimed, missing, emptyCategories, unknownCategories, overlapped,
      categoryNamesFromTaskBook: book.names,
      categoryNamesRequired: CATEGORY_NAMES,
      maliciousKindsFromTaskBook: book.kinds,
      maliciousKindsRequired: Object.keys(MALICIOUS_KINDS),
    },
    measurements: {
      uniqueTestFiles: discovered.length,
      casesRead: total('tests'),
      casesPassed: total('pass'),
      casesFailed: total('fail'),
      filesMeasured: measuredFiles(),
      filesPending: pendingFiles(),
      crashes: crashCount,
      byCategory: byCategory.map((entry) => ({
        readingVersion: entry.readingVersion, name: entry.name, members: entry.members,
        tests: entry.tests, pass: entry.pass, fail: entry.fail, cancelled: entry.cancelled,
        skipped: entry.skipped, durationMs: entry.durationMs, measuredAt: entry.measuredAt,
        verdict: entry.verdict, targets: entry.targets, pending: entry.pending, red: entry.red,
      })),
      observedRed, declaredRed, extraRed, missingRed, pendingRed,
    },
    knownRedRegister: KNOWN_RED_REGISTER,
    sourceSha256: sourceSha,
    checks,
    knownLimitations: [
      `本产物是 T09.1 的交付证据：六个类别名逐词引用 ${taskBookPath} 的 T09.1 行，成员表在 tools/regression/categories.mjs。`
      + `它证明「盘上 ${discovered.length} 份测试文件全部被跑到，六类 ${total('tests')} 项用例读数的结果为通过或已登记的红」，`
      + '不证明这些用例断言的东西本身是对的——那是各板块验收台的职责。',
      '本板块只跑测试，不重跑各板块的验收台（tools/**/run-*-acceptance.mjs）。那些运行器会重写 artifacts/ 下各自产物的 generatedAt，'
      + '整批重跑属 T09.4「打包应用真实旅程」。因此本产物的绿不等于 artifacts/ 全面新鲜，两者是分开的两件事。',
      '度量单位是一份测试文件，合并单位也是：每份文件各是一次独立命令，测完立刻写入本产物，'
      + '因此中断最多损失一份文件，而不是一个类别。这个粒度是实测逼出来的——'
      + 'python-core/tests/test_markitdown_runtime.py 会做两次 MarkItDown 离线重建，同一份检出上观测到 27.6 秒到 600 秒以上，'
      + '而单条前台命令的时间窗上限是 600 秒；任何比「一份文件」更粗的单位都会把整个类别赔进去。',
      '执行环境是读数而不是判据，逐份文件记录在 `targets[].channel` 上。受限通道里 Electron 窗口的 GPU 子进程起不来（ERR_FAILED(-2)），'
      + 'MarkItDown 离线重建会被拖长，于是实测红集会多于登记表，由「红集恰好等于声明集」直接报出。'
      + '两个通道的判据相同，没有第二个开关可以把它调绿；把不同通道的读数混在一起时，本字段是唯一的线索。',
      '产物是多次调用的合成：`environment` 记的是*最后一次*调用的配置，而每条读数的 `budgetMs` 是产生它的那次调用'
      + '给这份文件的预算（0 表示那次调用解除了单份文件的时限，理由只能是所配置的上限不够用）。'
      + '因此逐份文件的预算不能被拿来和 `environment.targetTimeoutMs` 比较——那会把「若干次调用」读成「一次调用」。'
      + '这一条是被实测逼出来的：一次后台调用为了跑完 611 秒的重建解除了时限，'
      + '产物里于是留下 `budgetMs: 0`，而那个字段当时没有任何检查读过它的内容。',
      '超时不等于失败：一份文件在自己的预算内没跑完，就不产生读数，也不会被判成红，只留在 `pending` 里等下一次运行补齐。'
      + '这是刻意的——未完成的测量不是缺陷的证据。但它也不能被用来无限期拖延：'
      + '`every-category-has-a-reading` 要求类别里每一份文件都有读数，所以期限只能推迟工作量，不能丢掉它。',
      '运行器自带期限（`--window-ms`），且单份文件的预算（`--target-timeout-ms`）被限制在该期限之内。'
      + '这不是可选的谨慎：把内层预算设在期限之上，内层就永远来不及触发，外层窗口一到就把整批进度一起带走——'
      + '本板块第一次六类实测正是这样丢掉了一整个类别的读数。',
      '登记表刻意只允许 2 条以内并逐轮核对：登记的失效一旦转绿，「红集恰好等于声明集」会因为「已声明却转绿」而失败。'
      + '只有属于*已测*类别却转绿的登记项才算陈旧；属于尚未测完的类别的登记项记为 `pendingRed` 并排除在判断之外，'
      + '否则分批测量的中间态会被读成登记表失效。这是要求清理登记表的指令，不是长期豁免。',
      '产物不带案件语料正文、不带绝对路径，也不带子进程原始输出（原始日志留在运行期临时目录，不进仓库）；'
      + '失败文件只以仓库相对路径与用例名出现。',
      '成员表把「契约」限定为按名字以 `-contract` 结尾的套件加上仓库自身的治理基线，'
      + '「单元」限定为逐模块的引擎与逻辑套件；这不是唯一可能的切法，但它是一条可复算的规则，'
      + '并由「盘上文件全部被认领」这条检查保证切法漏不掉任何东西。',
    ],
  };
  return artifact;
}

/** Rebuild every check from the readings on hand and assemble the artefact.
 *  Written after *every* file, which is what makes an interruption cost one file
 *  instead of a run — but not written at all by `--plan`, which must stay
 *  read-only: a validation pass that rewrote the evidence it was validating
 *  would be a validation pass nobody could run. */
const refresh = (closing = null) => {
  analyse();
  checks.length = 0;
  buildChecks();
  if (closing !== null) record('the-artifact-satisfies-its-own-contract-test', closing.ok, closing.detail);
  let artifact = buildArtifact();
  const leak = leakCheck(artifact);
  record('the-artifact-records-no-corpus-content-and-no-absolute-path', leak.ok, leak.detail);
  // Recorded last so that its sweep covers every check above, including the two
  // that could only be written after the artefact existed.  Its own failure
  // branch names the offenders: a check that polices self-explanation and then
  // fails with a sentence that reads like a success is the defect it exists to
  // catch, and it was caught doing exactly that by M4 and M7 (which emptied a
  // category and pushed the overlap over the limit: in both, some other check
  // failed with a sentence that never says anything is wrong).
  const illExplained = checks.filter((check) => !(check.detail.length > 0
    && !check.detail.includes('\n') && check.detail.length <= 400
    && (check.ok || /未|没有|不|无|却|多出|失败|红|空/.test(check.detail))));
  record('every-check-explains-itself-in-one-line',
    illExplained.length === 0,
    illExplained.length === 0
      ? `本轮 ${checks.length} 条检查逐条自述为单行（不超过 400 字）且含实测值`
      : `${illExplained.length} 条检查没有自述清楚，失败时在产物上会读成成功句：`
        + illExplained.map((check) => `${check.id}（${check.ok ? '通过' : '失败'}、`
          + `${check.detail.length} 字${check.detail.includes('\n') ? '、含换行' : ''}）`).join('、'));
  artifact = buildArtifact();
  artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
  return artifact;
};

const persist = async (closing = null) => {
  const artifact = refresh(closing);
  if (planOnly) return artifact;
  await mkdir(dirname(artifactPath), { recursive: true });
  await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  return artifact;
};

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------
if (!planOnly) {
  const queue = [];
  for (const spec of only)
    for (const file of selectFiles(spec))
      // "Already done" means *has a reading*, not "has a record": the record of
      // an attempt that ran out of budget is the thing that has to be retried.
      if (redo || targetReadings[spec.name][file]?.measuredAt == null) queue.push({ name: spec.name, file });
  planned = queue.length;
  const deadlineAt = windowMs > 0 ? Date.now() + windowMs : Infinity;

  // A file can only be started if the window can plausibly hold it.  "Plausibly"
  // is the median of what this run has already seen, not the mean: one 600s
  // rebuild would drag a mean up and make the runner refuse to start anything.
  // Without this the last seconds of a window get spent launching files that are
  // then cut off five seconds in — work that is thrown away *and* recorded as a
  // timeout it never was.
  const seen = [];
  const estimateMs = () => (seen.length === 0 ? minimumStartMs
    : [...seen].sort((left, right) => left - right)[Math.floor(seen.length / 2)]);
  const neededMs = () => Math.max(minimumStartMs, estimateMs());

  console.log(`T09.1 regression: ${discovered.length} test files, ${claimed.size} claimed, `
    + `measuring ${tokens.join('、')} — ${queue.length} file(s) without a reading`
    + `${windowMs > 0 ? `, window ${(windowMs / 1000).toFixed(0)}s, per-file budget ${(targetTimeoutMs / 1000).toFixed(0)}s` : ''}`);

  for (const item of queue) {
    const remaining = deadlineAt === Infinity ? Infinity : deadlineAt - Date.now();
    // Stop before the outer window closes rather than being killed by it: the
    // one ending that loses the most is the one that cannot write anything.
    if (remaining !== Infinity && remaining - reserveMs < neededMs()) { stoppedEarly = true; break; }
    const requestedBudget = Math.max(targetTimeoutMs, LONG_FILE_BUDGETS.get(item.file) ?? 0);
    if (remaining !== Infinity && remaining - reserveMs < requestedBudget) { stoppedEarly = true; break; }
    const budget = remaining === Infinity ? requestedBudget
      : Math.max(minimumStartMs, Math.min(requestedBudget, remaining - reserveMs));
    const label = `${item.name}/${item.file.split('/').pop()}`;
    console.log(`  ${label} — starting (budget ${Math.round(budget / 1000)}s)`);
    const target = measureFile(item.file, budget);
    targetReadings[item.name][item.file] = target;
    executed += 1;
    seen.push(target.durationMs);
    if (target.timedOut) console.log(`  ${label}: out of budget after ${(target.durationMs / 1000).toFixed(1)}s — no reading taken`);
    else console.log(`  ${label}: ${target.pass}/${target.tests} cases, ${target.fail} failed, ${(target.durationMs / 1000).toFixed(1)}s`);
    await persist();
  }
}

const allComplete = CATEGORY_NAMES.every(categoryComplete);

if (planOnly) {
  const artifact = await persist();
  console.log(`T09.1 regression plan: ${artifact.status}`
    + ` (${artifact.checks.filter((check) => check.ok).length}/${artifact.checks.length} checks, no suite executed)`);
  for (const check of artifact.checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
  process.exit(artifact.status === 'passed' ? 0 : 1);
}

if (allComplete) {
  // The closing check reads back the file this run just wrote, rather than one
  // left behind by an earlier run — so the artefact has to be written *before*
  // it is read.  With an empty queue (a resumed run whose remaining work is
  // nothing) there would otherwise be no write at all this invocation, and the
  // contract test would be run against the previous run's file.  It runs here
  // and not inside 契约 because it cannot pass before its own input exists; see
  // CLOSING_CHECK.
  await persist();
  const closing = runCommand(node, nodeTestArguments([CLOSING_CHECK]), root, targetTimeoutMs);
  const counts = tapCounts(closing.stdout);
  const failures = tapFailures(closing.stdout);
  const artifact = await persist({
    ok: closing.status === 0 && (counts.fail ?? 0) === 0,
    detail: closing.status === 0
      ? `${CLOSING_CHECK} 在本次运行刚写下的产物上通过（${counts.tests ?? 0} 项断言）`
      : `产物契约测试未能通过：退出码 ${closing.status}，失败 ${counts.fail ?? '未知'} 项，`
        + `首条失败为 ${failures[0] ?? '未报出用例名'}`,
  });
  console.log(`T09.1 full regression: ${artifact.status}`
    + ` (${artifact.checks.filter((check) => check.ok).length}/${artifact.checks.length} checks)`
    + ` — ${artifact.measurements.casesPassed}/${artifact.measurements.casesRead} cases`
    + ` — ${byCategory.map((entry) => `${entry.name}=${entry.verdict}`).join(' ')}`);
  for (const check of artifact.checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
  process.exit(artifact.status === 'passed' ? 0 : 1);
}

const artifact = await persist();
console.log(`T09.1 partial reading written: ${artifact.status}`
  + ` (${artifact.checks.filter((check) => check.ok).length}/${artifact.checks.length} checks,`
  + ` measured ${tokens.join('、')}, ${artifact.measurements.filesMeasured} file(s) done,`
  + ` ${artifact.measurements.filesPending} pending`
  + `${stoppedEarly ? ', stopped by its own deadline' : ''})`);
for (const check of artifact.checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
