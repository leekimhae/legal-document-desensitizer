// T09.1 mutation attribution.  The regression台 claims twenty things; this file
// is the attempt to find out whether anything is listening to them.
//
// The judgement rule is the project's: a mutation's set of failures must equal,
// exactly, the set declared *before* it was applied.  A failure that was not
// declared means an unknown check caught it (so the declaration was incomplete);
// a declared failure that did not happen means that check is not actually
// reached by the thing it claims to guard (so it guards nothing).  Both are
// findings, and neither is repaired by editing the declaration to match — that
// is how a passing mutation report becomes a description of what was observed
// rather than a test of what was claimed.
//
// No suite is executed for the partition mutations: they go through the runner's
// read-only `--plan`, which re-derives every plan check from the tree and prints
// them.  The artefact mutations go through the artefact's own contract test,
// because that is what a reader would receive.
//
// Two guards, because this runner writes to tracked files:
//
//   * It refuses to start unless the acceptance artefact still binds the sources
//     on disk.  Mutating a revision other than the one the evidence describes
//     would produce findings about a state nobody ever delivered.
//   * Every mutation is applied inside try/finally and the original bytes are
//     written back and re-read afterwards, so an exception cannot leave a
//     mutated source behind.  Backups are also kept under the run-time scratch
//     directory for the case where this process dies in the middle.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeTestArguments, testEnvironment } from './test-process.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const node = process.execPath;
const runnerPath = 'tools/regression/run-full-regression.mjs';
const partitionPath = 'tools/regression/categories.mjs';
const contractTestPath = 'tests/product/full-regression-acceptance-contract.test.mjs';
const artifactPath = 'artifacts/T09.1/full-regression-acceptance.json';
const reportPath = 'artifacts/T09.1/full-regression-mutations.json';
const backupDir = join(root, '.runtime/t09.1-mutation-backup');
const allowDirty = process.argv.includes('--allow-dirty');

const read = (path) => readFileSync(join(root, path), 'utf8');
const write = (path, text) => writeFileSync(join(root, path), text, 'utf8');
const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Guard: the evidence must bind the revision we are about to mutate.
// ---------------------------------------------------------------------------
const artifactText = read(artifactPath);
const artifact = JSON.parse(artifactText);
const bound = artifact.sourceSha256 ?? {};
const stale = [partitionPath, runnerPath, contractTestPath, 'tools/regression/test-process.mjs']
  .filter((path) => bound[path] !== sha256(read(path)));

if (stale.length > 0 && !allowDirty) {
  console.error('T09.1 mutations: refused.');
  console.error(`  ${stale.join('、')} 与产物 sourceSha256 不符：`);
  console.error('  先重跑 node tools/regression/run-full-regression.mjs，再施加变异；');
  console.error('  否则本轮结论描述的是一个从未交付过的版本。');
  process.exit(2);
}

mkdirSync(backupDir, { recursive: true });
// Written with an already-absolute path: `write` is repository-relative by
// design, and the backup directory lives under the run-time scratch directory.
writeFileSync(join(backupDir, 'categories.mjs'), read(partitionPath), 'utf8');
writeFileSync(join(backupDir, 'full-regression-acceptance.json'), artifactText, 'utf8');
console.log(`T09.1 mutations: backups under the run-time scratch directory (${stale.length === 0 ? 'tree bound' : 'dirty, --allow-dirty'})`);

// ---------------------------------------------------------------------------
// Applying and reverting
// ---------------------------------------------------------------------------
/** Replace `anchor` in a source file, refusing unless it occurs exactly once:
 *  a mutation whose anchor is ambiguous mutates something nobody chose. */
const applyToSource = (path, anchor, replacement) => {
  const original = read(path);
  const occurrences = original.split(anchor).length - 1;
  if (occurrences !== 1) throw new Error(`锚点不唯一：${path} 里出现 ${occurrences} 次`);
  write(path, original.replace(anchor, replacement));
  return original;
};

const applyToArtifact = (mutate) => {
  const original = readFileSync(join(root, artifactPath), 'utf8');
  const copy = JSON.parse(original);
  mutate(copy);
  write(artifactPath, `${JSON.stringify(copy, null, 2)}\n`);
  return original;
};

const restore = (path, original) => {
  write(path, original);
  if (read(path) !== original) throw new Error(`回写失败：${path}`);
};

const withSource = (mutation) => {
  const original = applyToSource(partitionPath, mutation.anchor, mutation.replacement);
  try { return mutation.observe(); } finally { restore(partitionPath, original); }
};

const withArtifact = (mutation) => {
  const original = applyToArtifact(mutation.mutate);
  try { return mutation.observe(); } finally { restore(artifactPath, original); }
};

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------
/** A child that died before printing its verdicts is not a clean run.  Its
 *  silence must not be read as "nothing failed": the runner crashes on exactly
 *  the input a mutation just created, and a report that treats a crash as a
 *  measurement says the checks agree with the declaration when nothing was
 *  measured at all.  (This was not hypothetical — M3 renamed a category, the
 *  runner died on `MEMBERSHIP[name].length`, and the mutation was recorded as
 *  "0 red, declared 2" until the exit code was looked at.)  So: no output line,
 *  no verdict — throw. */
const ranToTheEnd = (label, result, marker) => {
  const out = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  if (out.includes(marker)) return out;
  const tail = out.trim().split('\n').slice(-3).join(' | ').slice(0, 300);
  throw new Error(`${label} 没有走到输出结论就结束了（退出码 ${result.status}，信号 ${result.signal ?? '无'}）——`
    + `这不是「没有红」，是没有测量。末尾输出：${tail}`);
};

/** What each failing check said, not just which check fired.  An observation
 *  that reports only ids cannot be told apart from one where the check fired for
 *  an unrelated reason — which is precisely how a declaration gets "corrected"
 *  into a description of whatever happened.  Kept next to the ids so the report
 *  carries the sentence a reader would have to go and find. */
let observedDetail = {};
const collect = (ids, details) => {
  observedDetail = details;
  return ids.sort();
};

/** `--dump` writes each observation's raw output under the run-time scratch
 *  directory, one file per mutation.  Without it, "this check fired for a reason
 *  nobody declared" is a claim with no way to look at what it said. */
const dumpOutput = process.argv.includes('--dump');
const dumpDir = join(root, '.runtime/t09.1-mutation-output');
let currentId = 'control';
const keepRaw = (label, out) => {
  if (!dumpOutput) return;
  mkdirSync(dumpDir, { recursive: true });
  writeFileSync(join(dumpDir, `${currentId}.${label}.txt`), out, 'utf8');
};

const planFailures = (extraArgs = []) => {
  const result = spawnSync(node, [join(root, runnerPath), '--plan', ...extraArgs],
    { cwd: root, encoding: 'utf8', timeout: 300_000, windowsHide: true });
  const out = ranToTheEnd('--plan', result, 'T09.1 regression plan:');
  keepRaw('plan', out);
  const ids = [];
  const details = {};
  for (const match of out.matchAll(/^ {2}FAILED (\S+): (.*)$/gm)) {
    ids.push(match[1]);
    details[match[1]] = match[2].trim();
  }
  return collect(ids, details);
};

const contractFailures = () => {
  const result = spawnSync(node, nodeTestArguments([contractTestPath]),
    { cwd: root, encoding: 'utf8', timeout: 300_000, windowsHide: true, env: testEnvironment() });
  const out = ranToTheEnd('产物契约测试', result, '# tests ');
  keepRaw('contract', out);
  // TAP puts the assertion message in the YAML block *after* the case name, and
  // the name alone does not say what the artefact got wrong.
  const blocks = out.split(/^not ok \d+ - /m).slice(1);
  const names = [...out.matchAll(/^not ok \d+ - (.*)$/gm)]
    .map((match) => match[1].trim())
    // node also prints a top-level entry per failing *file*; only the cases are
    // comparable with what a mutation declares.
    .filter((name) => !name.endsWith('.test.mjs'));
  const ids = [];
  const details = {};
  for (const [index, name] of names.entries()) {
    ids.push(name);
    const message = (blocks[index] ?? '').match(/error: '(.*)'/s)?.[1] ?? '';
    details[name] = message.split('\n').map((line) => line.trim()).join(' ').slice(0, 200);
  }
  return collect(ids, details);
};

// ---------------------------------------------------------------------------
// The mutations.  `declared` is written before the run, and the point of the
// exercise is to find out whether it was right.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  {
    id: 'M1-dropped-malicious-witness',
    kind: 'partition',
    what: '把「损坏 PDF」这一类恶意输入的见证文件从成员表里删掉',
    declared: ['each-malicious-kind-has-a-witness-inside-the-category'],
    anchor: "  损坏PDF: 'python-core/tests/test_pdf_quality.py',\n",
    replacement: '',
    observe: null,
  },
  {
    id: 'M2-file-claimed-by-nobody',
    kind: 'partition',
    what: '把一份只属于「单元」的测试文件从所有类别里摘掉',
    declared: ['every-test-file-on-disk-is-claimed-by-a-category'],
    anchor: "    'tests/product/atomic-file.test.mjs',\n",
    replacement: '',
    observe: null,
  },
  {
    id: 'M3-category-renamed',
    kind: 'partition',
    what: '把「单元」这个类别的名字改掉（六个名字不再与任务书同词）',
    // Only one check, and it is not the one that looks like it: every file is
    // still claimed (the claims are read by walking the object, so the key that
    // holds them does not change what is claimed), and `CATEGORY_NAMES` — which
    // the task-book check compares — is untouched.  What breaks is the pair
    // 「六个名字」与「成员表的键」: `单元` becomes an empty bin and `单元测试` a
    // category nobody named.
    declared: ['no-category-is-an-empty-bin'],
    anchor: '  单元: [\n',
    replacement: '  单元测试: [\n',
    observe: null,
  },
  {
    id: 'M4-category-emptied',
    kind: 'partition',
    what: '把「恶意文件」的成员表整段摘走（语法仍合法，那个类别空了）',
    declared: [
      'each-malicious-kind-has-a-witness-inside-the-category',
      'every-test-file-on-disk-is-claimed-by-a-category',
      'no-category-is-an-empty-bin',
    ],
    // The whole block, not just its opening line: leaving the file names in
    // place under another key would keep every file claimed, and the mutation
    // would no longer test "a category was emptied" but "a category was
    // renamed" — which M3 already covers.
    anchor: ['  恶意文件: [',
      "    'python-core/tests/test_pdf_quality.py',",
      "    'python-core/tests/test_safe_markdown.py',",
      "    'tests/product/import-file-kind.test.mjs',",
      "    'tests/product/native-path-broker.test.mjs',",
      "    'tests/product/region-worker-products.test.mjs',",
      "    'tests/product/path-grants.test.mjs',",
      "    'tests/product/safe-import.test.mjs',",
      "    'tests/product/window-security-policy.test.mjs',",
      '  ],', ''].join('\n'),
    replacement: '  恶意文件: [],\n',
    observe: null,
  },
  {
    id: 'M5-register-grows-by-one',
    kind: 'register',
    what: '往空登记表里加入三条虚假失败（上限是 2，且它必须绑定产物里的红集）',
    declared: [
      'the red set is exactly the declared register, and the register stays small',
      'the artefact is bound to the partition, the runner and the task book that produced it',
    ],
    anchor: 'export const KNOWN_RED_REGISTER = [];',
    replacement: 'export const KNOWN_RED_REGISTER = [\n'
      + ['atomic-file', 'case-idempotency', 'ledger-lock'].map((name) =>
        `  { file: 'tests/product/${name}.test.mjs', category: '单元',`
        + " reason: '变异：凭空加入登记', clearing: '删除这条登记' },").join('\n')
      + '\n];',
    observe: contractFailures,
  },
  {
    id: 'M6-six-names-reordered',
    kind: 'partition',
    what: '把六个类别名的顺序颠倒一半（名字还在，序不再是任务书的序）',
    declared: ['the-six-category-names-are-the-task-books-own-words'],
    anchor: "export const CATEGORY_NAMES = ['单元', '契约', '集成', '端到端', '隐私', '恶意文件'];",
    replacement: "export const CATEGORY_NAMES = ['契约', '单元', '集成', '端到端', '隐私', '恶意文件'];",
    observe: null,
  },
  {
    id: 'M7-overlap-over-the-limit',
    kind: 'partition',
    what: '再让 6 份文件同属两类，把重叠数推过上限 6',
    declared: ['the-overlap-between-categories-is-declared-and-small'],
    anchor: "  恶意文件: [\n    'python-core/tests/test_pdf_quality.py',",
    replacement: '  恶意文件: [\n'
      + "    'python-core/tests/test_self_check.py',\n"
      + "    'python-core/tests/test_office_text.py',\n"
      + "    'python-core/tests/test_atomic_release.py',\n"
      + "    'tests/product/atomic-file.test.mjs',\n"
      + "    'tests/product/document-routing.test.mjs',\n"
      + "    'tests/product/workspace-store.test.mjs',\n"
      + "    'python-core/tests/test_pdf_quality.py',",
    observe: null,
  },
  {
    id: 'M8-selector-points-nowhere',
    kind: 'invocation',
    what: '--only 指向一个不存在的测试文件',
    declared: ['the-requested-subset-names-real-categories'],
    args: ['--only=集成:not-a-real-test.mjs'],
  },
  {
    id: 'M9-status-forged-green',
    kind: 'artifact',
    what: '把一条检查改成失败，却把 status 留在 passed（status 不再是 checks 的函数）',
    declared: [
      'the regression artefact is a completed run and its status is derived from its own checks',
      'every regression check explains itself in one line and a failed one says so',
    ],
    mutate: (copy) => { copy.checks[0].ok = false; },
    observe: contractFailures,
  },
  {
    id: 'M10-check-without-a-sentence',
    kind: 'artifact',
    what: '把一条检查的 detail 清空（一条不自述的检查）',
    declared: ['every regression check explains itself in one line and a failed one says so'],
    mutate: (copy) => { copy.checks[0].detail = ''; },
    observe: contractFailures,
  },
  {
    id: 'M11-local-path-in-the-artifact',
    kind: 'artifact',
    what: '往产物里塞一个绝对路径',
    declared: ['the artefact carries counts, fingerprints and check ids, never case content or a local path'],
    mutate: (copy) => { copy.environment.platform = 'C:\\Users\\somebody'; },
    observe: contractFailures,
  },
  {
    id: 'M12-a-reading-removed',
    kind: 'artifact',
    what: '把一份文件的读数从产物里删掉（计数仍然自洽，因为都从 targets 推导）',
    declared: [
      'every member file of a category has exactly one reading, and no reading is a stranger',
      'every category was executed, read something, and is green or a declared red',
    ],
    mutate: (copy) => { copy.measurements.byCategory[0].targets.pop(); },
    observe: contractFailures,
  },
  {
    id: 'M13-a-timeout-that-kept-its-reading',
    kind: 'artifact',
    what: '给一份已经取到读数的文件同时打上超时标记（超时与读数并存）',
    declared: [
      'the runs that produced the readings were allowed to finish, and a timeout took no reading',
      'every category was executed, read something, and is green or a declared red',
    ],
    mutate: (copy) => { copy.measurements.byCategory[0].targets[0].timedOut = true; },
    observe: contractFailures,
  },
  {
    id: 'M14-source-fingerprint-tampered',
    kind: 'artifact',
    what: '改掉产物里绑定的源摘要（改一个字符）',
    declared: ['the artefact is bound to the partition, the runner and the task book that produced it'],
    mutate: (copy) => { copy.sourceSha256[partitionPath] = 'f'.repeat(64); },
    observe: contractFailures,
  },
  {
    id: 'M15-a-timeout-left-in-a-full-artefact',
    kind: 'artifact',
    what: '把一份文件改成「跑了但没取到读数」的样子，产物却仍自称 full',
    declared: [
      'every member file of a category has exactly one reading, and no reading is a stranger',
      'every category was executed, read something, and is green or a declared red',
    ],
    mutate: (copy) => {
      const target = copy.measurements.byCategory[0].targets[0];
      target.timedOut = true;
      target.measuredAt = null;
    },
    observe: contractFailures,
  },
];

// ---------------------------------------------------------------------------
// Control: with nothing mutated, nothing may fail.  Without this row a mutation
// report cannot tell "the check caught the mutation" from "the check is red
// anyway", and every declared set would look satisfied.
// ---------------------------------------------------------------------------
const controlPlan = planFailures();
const controlContract = contractFailures();

mkdirSync(dirname(join(root, reportPath)), { recursive: true });
let restoredOk = null;
/** Written after *every* mutation, not once at the end.  The same rule as the
 *  regression runner's per-file persist, for the same reason: a fault in the
 *  fifteenth mutation must not cost the fourteen readings above it.  An interim
 *  report says `running`, so a half-written file cannot be read as a verdict. */
const writeReport = (status) => {
  const report = {
    schemaVersion: 1,
    task: 'T09.1',
    generatedAt: now(),
    // Not evidence by itself: the mutations are applied here, not in the
    // acceptance run.  This file records what was declared and what was observed
    // so that the two can be compared by someone who was not here.
    role: 'mutation-attribution-report',
    control: {
      partition: controlPlan, partitionClean: controlPlan.length === 0,
      artifact: controlContract, artifactClean: controlContract.length === 0,
    },
    mutations: results,
    disagreements: results.filter((row) => !row.agrees).map((row) => row.id),
    restored: status === 'running' ? null : restoredOk,
    sourceSha256: Object.fromEntries([partitionPath, runnerPath, contractTestPath, 'tools/regression/test-process.mjs']
      .map((path) => [path, sha256(read(path))])),
    status,
  };
  write(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return report;
};

const results = [];
for (const mutation of MUTATIONS) {
  currentId = mutation.id;
  let observed = [];
  let error = null;
  try {
    observed = (() => {
      if (mutation.kind === 'partition')
        return withSource({ anchor: mutation.anchor, replacement: mutation.replacement,
          observe: () => planFailures() });
      if (mutation.kind === 'invocation') return planFailures(mutation.args);
      // A register row lives in the partition file, but only the artefact's own
      // contract test can see what it does to the red set — so the mutation is
      // applied there and observed there.
      if (mutation.kind === 'register')
        return withSource({ anchor: mutation.anchor, replacement: mutation.replacement,
          observe: contractFailures });
      if (mutation.kind === 'artifact')
        return withArtifact({ mutate: mutation.mutate, observe: contractFailures });
      throw new Error(`未知的变异种类：${mutation.kind}`);
    })();
  } catch (thrown) {
    // The observation itself failed — most often because the mutated tree made
    // the runner die before it printed anything.  That is a finding about this
    // round's measurement, not a red, and it is never recorded as agreement.
    error = String(thrown?.message ?? thrown);
  }
  const declared = [...new Set(mutation.declared)].sort();
  const unexpected = error === null ? observed.filter((id) => !declared.includes(id)) : [];
  const unreached = error === null ? declared.filter((id) => !observed.includes(id)) : [];
  const agrees = error === null && unexpected.length === 0 && unreached.length === 0;
  results.push({ id: mutation.id, kind: mutation.kind, what: mutation.what,
    declared, observed, agrees, unexpected, unreached, error,
    observedDetail: { ...observedDetail } });
  console.log(`${agrees ? 'ok  ' : 'FAIL'} ${mutation.id}: 声明 ${declared.length} 条、实测 ${observed.length} 条`
    + `${agrees ? '，逐条相同' : ''}`);
  for (const id of unexpected) console.log(`       未被预料到的失败：${id}\n         └ ${observedDetail[id] ?? ''}`);
  for (const id of unreached) console.log(`       声明了却没有红（该检查没被测到）：${id}`);
  if (error !== null) console.log(`       观测本身出错：${error}`);
  writeReport('running');
}

// Belt and braces: the partition and the artefact must be byte-identical to what
// they were when this run started, whatever happened above.  Read with absolute
// paths: the backup lives under the run-time scratch directory, and `read` is
// repository-relative by design.
const untouched = readFileSync(join(root, partitionPath), 'utf8') === readFileSync(join(backupDir, 'categories.mjs'), 'utf8')
  && readFileSync(join(root, artifactPath), 'utf8') === readFileSync(join(backupDir, 'full-regression-acceptance.json'), 'utf8');
restoredOk = untouched;

const report = writeReport(results.every((row) => row.agrees) && untouched
  && controlPlan.length === 0 && controlContract.length === 0 ? 'passed' : 'failed');

console.log(`T09.1 mutations: ${report.status} — 对照 ${controlPlan.length + controlContract.length} 条红，`
  + `${results.length} 处变异，${report.disagreements.length} 处与声明不符，回写${untouched ? '完好' : '有问题'}`);
process.exit(report.status === 'passed' ? 0 : 1);
