// Acceptance for the release allowlist (T07.3).
//
//   node tools/review/run-release-allowlist-acceptance.mjs
//
// The task's sentence is "rebuild the release directory from an allowlist, and
// refuse unknown extensions, links and private file names", and every part of it
// is measured against something other than the code that says it.
//
// **A builder is not a copier, and the difference is not in the file list.**  A
// copier asks "is this file bad?" and a file nobody wrote a rule about answers
// "no".  A builder asks "is this file allowed?" and the same file answers "no"
// too - but the entry lands in a different place, and the release comes out
// different.  So the corpus is built again and enumerated a second time by
// `os.listdir` and by digest, the fixture declares which entries may appear, and
// the second implementation in `release_allowlist_harness.py` re-derives every
// verdict from the pinned vocabulary alone.
//
// **The two levels are the whole design.**  An exclusion leaves one entry behind
// and carries on; a stop ends the run having written nothing.  Which one a fault
// earns is decided by a single question - can this be fixed by dropping the
// entry? - and the acceptance measures that answer where it shows: a stop's
// target is empty (or not there at all), while an exclusion's target holds every
// other copy.  The order of the questions is itself a judgement and is measured
// as one: where a path lands and how many names its bytes have are asked before
// every entry rule, so a link that also carries a private-looking name stops
// rather than being skipped quietly.
//
// **The names are two rules, not one.**  An ASCII marker is a whole word and a
// Chinese marker is a substring, and a corpus that only held the second would
// refuse `withdrawal-notice.md` and `template-附表.png` - names a real release
// carries.  Both halves are in the fixture, and the vocabulary that both
// implementations read is pinned in two languages and re-derived here.
//
// **Two guards are load-bearing** is measured as a mutation.  Neither can be
// reached by any input - they exist for this layer contradicting itself - so two
// mutations break a design decision deliberately and the guards are required to
// be *observed* firing by name, which is only possible because the harness names
// a guard instead of dying on it.  Every mutation declares, before it is applied,
// the checks it must break: the failing set has to be *exactly* the one named, so
// a check that happened to fail for another reason is reported as the wrong
// attribution it is.  One control mutation rewrites a sentence of a docstring and
// must leave the sweep green.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RELEASE_ALLOWLIST_VERSION, RELEASE_GUARD_CODES,
  foldReleaseName, releaseAllowlistContract, releaseExtensionOf,
  releaseMatchingMarkers, releaseNameVerdict, releasePlanSchema, releaseRecordSchema,
} from '../../desktop/shared/release-allowlist-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T07.3');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const ENGINE = 'python-core/desensitizer_core/publish/release_allowlist.py';
const HARNESS = 'tools/review/release_allowlist_harness.py';
// A Windows drive path is a *single* letter at a token boundary.  Written this
// way rather than as `[A-Za-z]:[\\/]`, which also matches the `p://` inside
// `http://` - and a "leaks no path" check that went red because a limitation
// mentioned a URL would be a check a reader learns to ignore.
const DRIVE_LIKE = /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/;
const REPO_NAME = REPO.split(/[\\/]/).filter(Boolean).pop();
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
// A phase line per step, on the clock, written *before* the step rather than
// after it.  The table is printed once at the very end, so without these a run
// that is merely slow and a run that is wedged are the same thing from outside:
// a log that stopped growing.  stderr, because stdout belongs to the table.
//
// Local wall-clock on purpose.  A reader uses these lines *while the run is
// live*, by comparing them with their own clock; a bare UTC stamp reads as
// eight hours stale in +08:00, which is the one reading that would make a
// healthy long run look like a log left over from last night.
const stage = (what) => process.stderr.write('[' + new Date().toTimeString().slice(0, 8) + '] ' + what + '\n');
// A child that overruns its budget is killed by spawnSync itself, which returns
// control to the mutation loop and therefore to the write-back that puts the
// engine back.  That is the whole point of the number: it is a restore guarantee,
// not a verdict about the product - an overrun is recorded as a missing
// measurement, never as a pass.  Sized from this machine rather than guessed:
// one sweep measured well under a minute here, so these leave two orders of
// magnitude of room for a loaded machine and still bound the run.
const HARNESS_BUDGET_MS = 15 * 60 * 1000;
const UNIT_BUDGET_MS = 5 * 60 * 1000;
const harness = (command, input, args = []) => spawnSync(PYTHON,
  ['-B', HARNESS, command, ...args],
  { cwd: REPO, encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024, timeout: HARNESS_BUDGET_MS });
const lastLine = (result) => (result.stderr || result.stdout).split('\n')
  .filter(Boolean).slice(-1).join(' ').replace(/[A-Za-z]:[\\/][^\s"')]*/g, '<path>');
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
// One spelling for a value, so two objects are compared as *data* rather than as
// text.  `json.dumps(sort_keys=True)` on the Python side puts the keys of every
// object in alphabetical order, and a comparison of two `JSON.stringify` outputs
// would then disagree about two equal values whose keys were written in a
// different order - a check that went red because of how a document was printed
// rather than because of what it says.
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};

// --- the engine's own unit suite and sweep ---------------------------------
// The unit suite is run from `python-core` with its own discover path, because
// two of the tests it holds can only be written against a real filesystem.
stage('the engine unit suite (test_release_allowlist.py)');
const unit = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
  '-p', 'test_release_allowlist.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8', timeout: UNIT_BUDGET_MS });
record('the-engine-unit-suite-passes', unit.status === 0, lastLine(unit));

// `--json` because this board reads the table rather than printing it, and a
// human-formatted sweep parsed as JSON fails with a syntax error that says
// nothing about what went wrong.
stage('the sweep, on the unrestored engine');
const sweepRun = harness('sweep', undefined, ['--json']);
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {} };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 35, `${sweep.checks?.length ?? 0} checks`);

// The fixture and the checked-in contracts are bound: the corpus the sweep grades
// has to be what its generator produces, and the pin the callers read has to be
// what its generator produces, so a file edited by hand cannot pass as evidence.
stage('the fixture and the contract pins, asked of their own generators');
const fixtureRun = spawnSync(process.execPath, ['tools/review/make-release-allowlist-fixtures.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8', timeout: UNIT_BUDGET_MS });
record('the-fixture-is-what-its-generator-produces', fixtureRun.status === 0, lastLine(fixtureRun));
const pinRun = spawnSync(process.execPath, ['tools/review/export-release-allowlist-contracts.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8', timeout: UNIT_BUDGET_MS });
record('the-checked-in-contracts-are-what-their-generator-produces', pinRun.status === 0, lastLine(pinRun));

const fixture = JSON.parse(await readFile(join(REPO, 'tests/product/fixtures/release-allowlist-materials.json'), 'utf8'));

// (A) The pin and the engine print the same vocabulary.  Compared as data, key by
// key, so a list written in another order is a disagreement rather than a
// printing difference - and the pin is read from the *checked-in* file, because
// that is the document the caller will actually be handed.
const pinnedContract = JSON.parse(await readFile(join(REPO, 'contracts/publish/release-allowlist-v1.json'), 'utf8'));
const engineContractRun = harness('contract');
const engineContract = engineContractRun.status === 0 ? JSON.parse(engineContractRun.stdout) : null;
const differing = engineContract
  ? [...new Set([...Object.keys(pinnedContract), ...Object.keys(releaseAllowlistContract),
    ...Object.keys(engineContract)])]
    .filter((key) => canonical(pinnedContract[key]) !== canonical(releaseAllowlistContract[key])
      || canonical(pinnedContract[key]) !== canonical(engineContract[key]))
  : ['（引擎契约无法读取）'];
record('the-pin-the-engine-and-the-renderer-print-one-vocabulary',
  Boolean(engineContract) && differing.length === 0,
  differing.length === 0 && engineContract
    ? `${Object.keys(pinnedContract).length} 个契约键逐一比对：Python 引擎、TypeScript 契约与签入的 pin 三方一致`
      + `（${pinnedContract.stopCodes.length} 个停止码、${pinnedContract.exclusionCodes.length} 个排除码、`
      + `${pinnedContract.guardCodes.length} 个守卫，而阶段只有 ${pinnedContract.stages.join(' 与 ')}）`
    : `不一致：${differing.slice(0, 3).join('、') || '（引擎契约无法读取）'}`);

// (B) One name at a time, answered in both languages over the same names.  The
// battery is the vocabulary's own 35 markers each on a name of its own, plus six
// honest names; a fold that only ever ran against one corpus has been compared
// with itself, not with the other language.
const namesRun = harness('names');
const engineNames = namesRun.status === 0 ? JSON.parse(namesRun.stdout) : [];
const nameMismatch = engineNames.map((answer) => {
  const mine = releaseNameVerdict(answer.name, answer.directory);
  const theirs = { folded: answer.folded, markers: answer.markers, marker: answer.marker,
    extension: answer.extension };
  const same = canonical(foldReleaseName(answer.name)) === canonical(theirs.folded)
    && canonical(releaseMatchingMarkers(answer.name)) === canonical(theirs.markers)
    && canonical(releaseExtensionOf(answer.name)) === canonical(theirs.extension)
    && canonical(mine.code) === canonical(answer.code);
  return same ? null : `「${answer.name}」TypeScript 折叠 ${foldReleaseName(answer.name)}／命中 `
    + `${releaseMatchingMarkers(answer.name)}／判 ${mine.code}，Python 折叠 ${theirs.folded}／命中 `
    + `${theirs.markers}／判 ${answer.code}`;
}).filter(Boolean);
record('the-two-languages-fold-and-match-one-name-the-same-way',
  engineNames.length >= 41 && nameMismatch.length === 0,
  `${engineNames.length} 个名字（词表 ${fixture.battery.length} 个标记各一个 + ${fixture.accepted.length} 个诚实对照）`
  + '两语言给出同一份折叠、同一批命中标记、同一个扩展名与同一个判决码'
  + (nameMismatch.length ? `；不一致：${nameMismatch.slice(0, 2).join('；')}` : ''));

// (C) The shapes have call sites.  A zod schema nobody parses is a comment: the
// plan the engine wrote and the record it returned are put through the two
// TypeScript schemas, so "the plan is what a caller will read" is a statement
// about documents rather than about an intention.
const plans = Object.entries(MEASUREMENTS.engine?.plans ?? {});
const records = Object.entries(MEASUREMENTS.engine?.records ?? {});
const undrawn = [];
for (const [caseId, plan] of plans) {
  const parsed = releasePlanSchema.safeParse(plan);
  if (!parsed.success) undrawn.push(`plan:${caseId}:${parsed.error.issues[0]?.message}`);
}
for (const [caseId, document] of records) {
  const parsed = releaseRecordSchema.safeParse(document);
  if (!parsed.success) undrawn.push(`record:${caseId}:${parsed.error.issues[0]?.message}`);
}
record('every-plan-and-record-the-engine-wrote-is-one-the-renderer-would-draw',
  plans.length >= 3 && records.length >= 3 && undrawn.length === 0,
  `${plans.length} 份计划与 ${records.length} 份记录通过 TypeScript 侧的两份 schema`
  + '（含 superRefine：路径唯一、字节序、排除项不重复、计数等于枚举、每项都能穿过布局、'
  + '记录的目标条目数等于复制品数）'
  + (undrawn.length ? `；被拒：${undrawn.slice(0, 2).join('｜')}` : ''));

// The three exclusions the task names are the ones the fixture declares, and each
// carries its own code.  A layer that refused "unknown extension, link, private
// name" with one code would satisfy the sentence and answer nothing.
const carried = new Map();
for (const check of sweep.checks ?? []) {
  const matched = /^实测激出 \d+ 个排除码：(.*)$/.exec(check.detail);
  if (matched) for (const part of matched[1].split('、')) {
    const [code, count] = part.split('=');
    carried.set(code, Number(count));
  }
}
const named = ['NAME_IS_PRIVATE', 'EXTENSION_NOT_ALLOWED', 'MISPLACED_MATERIAL',
  'DIRECTORY_NOT_ALLOWED', 'ENTRY_NOT_A_FILE'];
record('the-sentence-three-exclusions-each-carry-a-code-of-their-own',
  named.every((code) => (carried.get(code) ?? 0) > 0) && carried.size === 5,
  `拒绝码按家族各命中一次：${[...carried.entries()]
    .map(([code, count]) => `${code}=${count}`).join('、')}`
    + `（其中 ${fixture.battery.length} 条是名字本身，${(carried.get('NAME_IS_PRIVATE') ?? 0) - fixture.battery.length} 条在别处）`);

// --- mutations ------------------------------------------------------------
const MUTATIONS = [
  { id: 'a-path-is-compared-by-string-prefix-again',
    find: "    return '/'.join(_fold(part) for part in _parts(path))",
    replace: "    return '/'.join(_fold(part) for part in path.split('/'))",
    expect: ['the-source-and-the-target-are-checked-before-anything-else',
      'the-engine-unit-suite-passes'] },
  { id: 'the-extension-allowlist-is-not-asked-at-all',
    find: '    if extension not in ALLOWED_EXTENSIONS:',
    replace: '    if False:',
    expect: ['release-refuses-what-the-fixture-declares',
      'the-five-exclusions-are-each-carried-by-their-own-entry',
      'a-second-implementation-reaches-the-same-verdict-on-every-path',
      'both-implementations-speak-the-same-five-words',
      'a-plan-carries-exclusions-and-never-a-stop',
      'the-engine-unit-suite-passes'] },
  { id: 'a-private-name-is-a-substring-for-ascii-too',
    find: '    for token in _tokens(folded):\n'
      + '        if token in PRIVATE_TOKENS and token not in found:',
    replace: '    for token in PRIVATE_TOKENS:\n'
      + '        if token in folded and token not in found:',
    expect: ['release-copies-what-the-fixture-declares',
      'release-refuses-what-the-fixture-declares',
      'private-copies-what-the-fixture-declares',
      'private-refuses-what-the-fixture-declares',
      'the-five-exclusions-are-each-carried-by-their-own-entry',
      'a-second-implementation-reaches-the-same-verdict-on-every-path',
      'both-implementations-speak-the-same-five-words',
      'the-engine-and-this-file-answer-one-name-the-same-way',
      'the-word-rule-and-the-substring-rule-are-two-rules',
      'a-plan-carries-exclusions-and-never-a-stop',
      'the-engine-unit-suite-passes'] },
  { id: 'a-junction-is-a-place-you-cannot-see',
    find: '    if _lands_elsewhere(full):\n'
      + '        raise ReleaseAllowlistError(CODE_SOURCE_IS_A_LINK,',
    replace: '    if False:\n'
      + '        raise ReleaseAllowlistError(CODE_SOURCE_IS_A_LINK,',
    expect: ['junction-stops-for-the-reason-it-declares',
      'a-second-implementation-reaches-the-same-verdict-on-every-path',
      'a-link-that-lands-elsewhere-stops-the-build',
      'the-engine-unit-suite-passes'] },
  { id: 'a-target-that-is-not-empty-is-merged-into',
    find: "    if _target_state(target) == 'occupied':",
    replace: '    if False:',
    expect: ['a-target-that-already-holds-something-is-refused-and-left-alone',
      'the-engine-unit-suite-passes'] },
  { id: 'the-plan-is-trusted-rather-than-recomputed',
    find: "    if fresh['planDigest'] != plan_digest:",
    replace: '    if False:',
    expect: ['the-plan-is-recomputed-rather-than-trusted',
      'the-engine-unit-suite-passes'] },
  { id: 'the-bytes-written-are-not-the-bytes-read-back',
    find: '        if _digest_bytes(written) != entry[\'digest\'] or len(written) != entry[\'byteSize\']:',
    replace: '        if _digest_bytes(written) != entry[\'digest\'] + \' \':',
    expect: ['no-well-formed-source-raises-a-guard',
      'every-case-that-declares-no-stop-reaches-a-record',
      'what-this-layer-builds-is-what-the-index-layer-accepts',
      'the-engine-unit-suite-passes'],
    guard: 'SENSITIVE_RELEASE_COPY_CHANGED' },
  { id: 'the-record-and-the-directory-are-never-made-to-agree',
    find: "    if digest_of_walk(landed) != digest_of_walk(fresh['copies']):",
    replace: "    if digest_of_walk(landed) == digest_of_walk(fresh['copies']):",
    expect: ['no-well-formed-source-raises-a-guard',
      'every-case-that-declares-no-stop-reaches-a-record',
      'what-this-layer-builds-is-what-the-index-layer-accepts',
      'the-engine-unit-suite-passes'],
    guard: 'SENSITIVE_RELEASE_RECORD_DRIFT' },
  { id: 'a-sentence-of-a-docstring-is-rewritten-and-nothing-else',
    find: 'A copier asks "is this file bad?"',
    replace: 'A copier asks "is this file broken?"',
    expect: [] },
];
const MUTATION_INTENTS = {
  'a-path-is-compared-by-string-prefix-again': '目标落在源里面必须被认出：Windows 的 `realpath` 给回的是反斜杠，'
  + '按 `/` 切分的路径只剩一个分量，"在源里面"就答成了否——'
  + '而计划照样返回一份完整的复制清单，看起来完全正常。这条变异同时踩到单元测试，'
  + '说明那条回归测试是载重的，不是装饰',
  'the-extension-allowlist-is-not-asked-at-all': '允许列表不问就等于没有允许列表：'
  + '扩展名那一问撤掉之后，`documents/notes.txt` 与 `documents/材料` 仍然会被拒，'
  + '但理由是"位置不对"而不是"扩展名不在表里"——'
  + '**被拒的条目数没变，变的只有那个码**，而码正是调用方与读者据以分辨的两个字；'
  + '这条同时说明五个排除码是一条一条被检查背着的，少一个就有人红',
  'a-private-name-is-a-substring-for-ascii-too': 'ASCII 标记是整词，不是子串：'
  + '改成子串判据，`withdrawal-notice.md`、`template-附表.png`、`示意图-drawing.png` 三个诚实名字立刻被冤拒——'
  + '语料里这三个名字就是为这条规则准备的',
  'a-junction-is-a-place-you-cannot-see': '不问落点就等于不问"这些字节在哪"：'
  + '目录联接不被 `os.path.islink` 报告，判据一旦撤掉，'
  + '本来要停下的树会照常建出来，而目标里那份材料的来路没有任何人核对过',
  'a-target-that-is-not-empty-is-merged-into': '目标非空既不许合并也不许清空：'
  + '合并会把本次运行里没有任何规则看过的条目留在发布区，'
  + '被具名失败的是"目标非空要被拒且原样不动"',
  'the-plan-is-trusted-rather-than-recomputed': '构建对着的是重算出来的计划，不是调用方手里那份：'
  + '换成信任调用方，一个位数之差就会被放行，而调用方确认过的清单没有任何人执行',
  'the-bytes-written-are-not-the-bytes-read-back': '写出去的字节必须回读核对：'
  + '让判据永远为真，守卫码 COPY_CHANGED 立刻响起，'
  + '被具名失败的是"没有良构案件触发守卫"，而实测到的守卫码就是它；'
  + '同时"声明应当建得成的案例都拿到了记录"与交给索引器那一条也红——'
  + '这正是守卫穿透到调用方的样子，而不是一次崩溃',
  'the-record-and-the-directory-are-never-made-to-agree': '记录与目录是两个方向的同一件事：'
  + '让判据反过来，守卫码 RECORD_DRIFT 为它准备（被具名失败的是"良构案件触发了守卫"）',
  'a-sentence-of-a-docstring-is-rewritten-and-nothing-else': '对照组：只改一句文档字符串，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
// A mutation writes a broken engine and puts the bytes back afterwards.  If this
// process is killed in between - a timeout, a closed window, Ctrl-C - the broken
// engine stays on disk, and the next reader gets a tree whose builds fail for a
// reason that is in no document.  Measured, not feared: an earlier run of this
// file was killed during the eighth mutation and left `!=` as `==`, so every build
// raised `RECORD_DRIFT` while reporting equal counts.  The restore runs on exit
// and on the three signals, synchronously, because an asynchronous write would not
// happen.
const PRISTINE = new Map();
const restoreAll = () => {
  for (const [path, before] of PRISTINE) {
    try { writeFileSync(path, before); } catch { /* nothing better to do while exiting */ }
  }
  PRISTINE.clear();
};
process.on('exit', restoreAll);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => { restoreAll(); process.exit(130); });
for (const [mutationIndex, mutation] of MUTATIONS.entries()) {
  stage('mutation ' + (mutationIndex + 1) + '/' + MUTATIONS.length + ' ' + mutation.id + ': applying');
  const path = join(REPO, ENGINE);
  const before = await readFile(path);
  // The engine is checked in with LF endings, and a multi-line anchor written
  // with `\n` would find nothing - a mutation that silently did not apply would
  // then be reported as "not caught", which is the wrong attribution.  The search
  // is done on the text with its line endings folded to LF and the file is
  // written back in the convention it arrived in.
  const ending = before.toString('utf8').includes('\r\n') ? '\r\n' : '\n';
  const text = before.toString('utf8').replaceAll('\r\n', '\n');
  const edits = [{ find: mutation.find, replace: mutation.replace }, ...(mutation.and ?? [])];
  const counts = edits.map((edit) => text.split(edit.find).length - 1);
  if (counts.some((count) => count !== 1)) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], control: mutation.expect.length === 0,
      anchorsUnique: false, anchorHits: counts, expectedChecks: [...mutation.expect], expectedGuard: mutation.guard ?? null,
      observedGuards: [], caughtBy: [], unspent: [], verdict: 'anchor-not-unique', ok: false,
      restored: null, applied: false });
    continue;
  }
  let mutated = text;
  for (const edit of edits) mutated = mutated.replace(edit.find, edit.replace);
  PRISTINE.set(path, before);
  await writeFile(path, ending === '\n' ? mutated : mutated.replaceAll('\n', '\r\n'));
  stage('mutation ' + (mutationIndex + 1) + ': engine written, sweeping under it');
  const run = harness('sweep', undefined, ['--json']);
  // The engine's own unit suite runs under the mutation too, and its result is
  // reported under the same check id it carries everywhere else.  Run here rather
  // than once at the top because a mutation that breaks a decision is also a claim
  // about the unit tests that decision is written down in - and a claim about a
  // test suite nobody re-ran is prose.
  stage('mutation ' + (mutationIndex + 1) + ': unit suite under the mutation');
  const unitUnder = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
    '-p', 'test_release_allowlist.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8', timeout: UNIT_BUDGET_MS });
  await writeFile(path, before);
  PRISTINE.delete(path);
  stage('mutation ' + (mutationIndex + 1) + ': restored');
  const document = run.status === 0 ? JSON.parse(run.stdout) : null;
  const failed = document ? document.checks.filter((check) => !check.ok).map((check) => check.id)
    : ['harness-crash'];
  if (unitUnder.status !== 0 && !failed.includes('the-engine-unit-suite-passes'))
    failed.push('the-engine-unit-suite-passes');
  const guards = document ? document.measurements?.guardsRaised ?? [] : [];
  for (const guard of guards) observedGuards.add(guard);
  const restoredBytes = await readFile(path);
  const expected = new Set(mutation.expect);
  const unexpected = failed.filter((id) => !expected.has(id));
  const unspent = [...expected].filter((id) => !failed.includes(id));
  const verdictName = mutation.expect.length === 0
    ? (failed.length === 0 ? 'clean-control' : 'the-control-was-not-inert')
    : (failed.length === 0 ? 'not-caught'
      : unexpected.length ? 'caught-by-another-check'
        : unspent.length ? 'caught-without-one-of-the-declared-checks' : 'caught-as-declared');
  mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], control: mutation.expect.length === 0,
    anchorsUnique: true, anchorHits: counts, expectedChecks: [...mutation.expect],
    expectedGuard: mutation.guard ?? null, observedGuards: guards, caughtBy: failed, unspent, verdict: verdictName,
    ok: verdictName === 'caught-as-declared' || verdictName === 'clean-control',
    restored: restoredBytes.equals(before), applied: true });
}
Object.assign(MEASUREMENTS, { mutations });
record('eight-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 8
  && MUTATIONS.filter((mutation) => mutation.expect.length === 0).length === 1
  && mutations.every((mutation) => mutation.verdict !== 'anchor-not-unique'),
  `${MUTATIONS.length} 个变异，其中 ${MUTATIONS.filter((m) => m.expect.length > 0).length} 个声明了失败集，`
  + '锚点逐条唯一');
record('every-mutation-was-caught-by-the-check-that-named-it',
  mutations.filter((mutation) => !mutation.control).every((mutation) => mutation.ok),
  JSON.stringify(mutations.map((mutation) => `${mutation.id}:${mutation.verdict}`)));
record('the-control-mutation-left-the-sweep-green',
  mutations.filter((mutation) => mutation.control).length === 1
  && mutations.some((mutation) => mutation.verdict === 'clean-control'),
  '只改一句文档字符串的变异没有让任何检查变红');
// A mutation that never applied restores nothing, so the two are asked
// separately: "the file came back byte for byte" is only a statement about the
// runs that actually wrote to it.
record('every-mutation-restored-its-file-byte-for-byte',
  mutations.every((mutation) => (mutation.applied ? mutation.restored === true : mutation.restored === null)),
  `${mutations.filter((mutation) => mutation.applied).length} 个变异改动了引擎并逐字节还原，`
  + `${mutations.filter((mutation) => !mutation.applied).length} 个从未落笔`);
record('every-mutation-declares-why-it-exists',
  mutations.every((mutation) => typeof mutation.intent === 'string' && mutation.intent.trim().length > 0),
  `${mutations.length} 条意图记录在案`);
// The two guards are the layer's own "this module contradicted itself" clauses, so
// they have to be *observed* firing rather than asserted to exist: "the sweep went
// red" is not the same statement as "the guard that exists for this mistake is
// what fired".  A harness that died on the guard would answer `harness-crash`,
// which measures the harness rather than the guard.
for (const [code, when] of [['SENSITIVE_RELEASE_COPY_CHANGED', '写出去的字节与回读到的字节不同'],
  ['SENSITIVE_RELEASE_RECORD_DRIFT', '记录与它自己回读出来的目录不一致']]) {
  record(`the-${code.replace('SENSITIVE_RELEASE_', '').toLowerCase().replaceAll('_', '-')}`
    + '-guard-is-load-bearing-and-was-observed',
  observedGuards.has(code) && mutations.some((mutation) => mutation.expectedGuard === code
    && mutation.observedGuards.includes(code)),
  `${when}时 ${code} 真的响过（按名字认出，而不是崩成 harness-crash）`);
}
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => RELEASE_GUARD_CODES.includes(guard)),
  `变异下观察到守卫码：${[...observedGuards].join('、') || '（无）'}`);
const afterSweep = harness('sweep', undefined, ['--json']);
record('the-sweep-is-green-once-the-engine-is-restored',
  afterSweep.status === 0 && JSON.parse(afterSweep.stdout).checks.every((check) => check.ok)
  && (JSON.parse(afterSweep.stdout).measurements?.guardsRaised ?? []).length === 0,
  '没有给下一个读者留下红的产物，也没有留下会误响的守卫');

// --- bindings and limits --------------------------------------------------
// The sources the evidence is *about*.  The JavaScript graders (this file and the
// two product tests that read the same documents) are deliberately absent: an
// evidence file that went stale whenever the way it is read was edited would be
// bound to the wrong thing, and the Python unit suite - which is part of what the
// engine is - stays bound.
const BOUND = [
  'python-core/desensitizer_core/publish/release_allowlist.py',
  'python-core/desensitizer_core/publish/__init__.py',
  'python-core/tests/test_release_allowlist.py',
  'desktop/shared/release-allowlist-contract.ts',
  'tools/review/release_allowlist_harness.py',
  'tools/review/export-release-allowlist-contracts.mjs',
  'tools/review/make-release-allowlist-fixtures.mjs',
  'desktop/shared/agent-index-contract.ts',
  'contracts/publish/release-allowlist-v1.json',
  'contracts/publish/release-plan-v1.json',
  'contracts/publish/release-record-v1.json',
  'tests/product/fixtures/release-allowlist-materials.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T07.3 的交付证据：发布允许列表版本 ' + RELEASE_ALLOWLIST_VERSION
  + '。重建目录、两级拒收、名字与扩展名规则、两条上限、三条调用前校验（' 
  + '源、目标、计划摘要）全部由 Python 引擎算出；TypeScript 侧只做词汇、名字判决与形状校验，它不读盘。',
  '本层尚未接入 IPC，也没有把发布目录交给任何人：`plan` 只读、`build` 是它唯一的写入，'
  + '未知扩展名／链接／私密文件名三类拒收则落在这两者之间。'
  + '原子版本发布与真实 Agent 读取验证属 P07 后续任务，本层不做版本目录、不做回滚、不做并发。',
  '**本层不做符号链接**：本机沙箱不允许创建文件符号链接（`WinError 14007`），'
  + '且 `os.symlink` 失败前会留下一个 0 字节普通文件。语料里的两个链接是硬链接与目录联接，'
  + '**文件符号链接的行为没有被这份语料测到**——判据（落点与引用计数）覆盖它，但没有实测它。',
  '目录联接不被 `os.path.islink` 报告（实测 False）而遍历照样进去，所以判据问的是**落点**；'
  + '硬链接连落点也答"就是自己"，只能靠**引用计数**测出。两者都不是"链接类型"的问题，'
  + '因此**别的平台上的挂载点与符号链接没有被测**。',
  '折叠规则被印进 pin（`nameRule` 为 `nfkc-then-ascii-lowercase`）：NFKC 之后**只折 ASCII A-Z**，'
  + '不用 `casefold`／`toLowerCase`——两者在 `ß`、`İ`、`Σ` 上分歧，'
  + '而一条依赖 Unicode 表版本的规则不是一条规则而是两条。语料里放了全角与大写两种形状让它测得出真假，'
  + '但**补充平面字符没有被这条规则测到**（按设计它们不被折叠）。',
  '名字规则是两条：ASCII 标记按**整词**、中文标记按**子串**（中文没有词边界可测，词表相应收窄）。'
  + '语料里三个诚实名字（`withdrawal-notice.md`、`示意图-drawing.png`、`template-附表.png`）'
  + '与十四个中文标记各自为这两条规则存在，但**词表本身是人工维护的**：'
  + '它拒的是"像私密件"的名字，不是"是私密件"的文件。',
  '两条上限（条目数 512、单份 1 MiB）是**策略常量**而不是测量结果：'
  + '它们来自"一次发布不该是一个人等了很久才知道结果"这个判断，'
  + '换一个案子或换一批材料就可能要改，改的时候要同时改 pin 与夹具生成器里的断言。',
  '本层只认两个目录与两种扩展名（`documents/*.md`、`assets/*.png`）。'
  + '**这不是通用的文件发布器**：布局之外的目录整棵被拒、材料目录里的子目录被拒，'
  + '而不被允许的条目**留在原地**——它们不会被删除，也不会被搬走。',
  '两个守卫码（`COPY_CHANGED`、`RECORD_DRIFT`）不由输入触发，'
  + '只能由本层自己的两半互相矛盾触发：它们由验收台的变异各证一次，而不是靠编造输入去够。'
  + '扫描台按名字认出守卫并继续，所以守卫响起时被具名失败的是"没有良构来源触发守卫"，不是一次崩溃。',
  '夹具是合成的七案（一次干净重建、词表电池、两条上限、硬链接、目录联接、跨板合成），'
  + '不是真实卷宗：本层验证的是重建与拒收，不是识别质量。语料由 `make-release-allowlist-fixtures.mjs` '
  + '生成并被 `--check` 绑定。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} 条已知限制记录在案`);

const artifact = {
  schemaVersion: 1,
  task: 'T07.3',
  generatedAt: new Date().toISOString(),
  allowlistVersion: RELEASE_ALLOWLIST_VERSION,
  productionReady: false,
  syntheticOnly: true,
  ipcConnected: false,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: sha256(canonical(releaseAllowlistContract)),
  sourceSha256,
  knownLimitations,
};
// The two hygiene checks come last but one: they measure the artifact *as it will
// be written*, and `artifact.checks` is the very array the checks are recorded
// into, so the snapshot below carries every check that came before.  Their own two
// details are therefore the only text they cannot see, and both are written to
// name no path and no document: a "leaks nothing" check whose own explanation
// contained the thing it forbids would be the exact failure it is written to
// catch, and it would pass while doing so.
const serialised = JSON.stringify(artifact);
// The corpus really does carry text, and every piece of it long enough to be a
// value has to be absent from the evidence: a detail that quotes the words a
// document held would be a leak dressed as an explanation.  Measured against the
// fixture rather than against a list of remembered strings, so a corpus that grows
// is covered too.
const corpusTexts = fixture.cases.flatMap((entry) => [
  ...(entry.entries ?? []).map((item) => item.text),
  ...(entry.assets ?? []).map((item) => item.text),
  ...Object.values(entry.documents ?? {}),
]).filter((text) => typeof text === 'string' && text.length >= 6);
const leaked = corpusTexts.filter((text) => serialised.includes(text));
record('the-artefact-carries-no-document-text',
  corpusTexts.length >= 30 && leaked.length === 0,
  leaked.length ? `产物里出现了夹具正文：${leaked.map((text) => text.slice(0, 6)).join('、')}…`
    : `夹具里 ${corpusTexts.length} 段正文没有一段出现在产物里：只带计数、指纹、拒绝码与路径名`);
record('the-artefact-leaks-neither-a-path-nor-a-value',
  !DRIVE_LIKE.test(serialised) && !/\.runtime|node_modules/.test(serialised)
  && !serialised.includes(REPO_NAME) && !serialised.includes(HARNESS.replace('/', '\\')),
  '相对路径、计数与指纹：盘符路径、本仓库目录名、构建目录与运行目录都搜不到');

// A check that does not explain itself is a comment, and the readers of this table
// are other programs: one line, non-empty, and short enough to stay a line.  It is
// recorded last so that the count it reports is the whole table - everything except
// itself, which is the one check it cannot read.
const shapeless = CHECKS.filter((check) => !check.detail.trim() || check.detail.includes('\n')
  || check.detail.length > 400);
record('every-check-explains-itself-in-one-line',
  CHECKS.length + 1 >= 55 && shapeless.length === 0,
  shapeless.length ? `自述不成形的检查：${shapeless.map((check) => check.id).join('、')}`
    : `连同本条共 ${CHECKS.length + 1} 条检查逐条自述：一行、非空、不超过 400 字`);

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
stage('the table');
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'release-allowlist-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
