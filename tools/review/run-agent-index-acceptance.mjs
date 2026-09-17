// Acceptance for the release index and the note that goes with it (T07.2).
//
//   node tools/review/run-agent-index-acceptance.mjs
//
// The task's sentence is "generate the material index automatically, and the
// boundary inside which an Agent may read", and each half of it is measured
// against something other than the code that produced it.
//
// **The index is made by walking, not by copying the plan.**  This is not
// measured by reading the index.  An index copied from the plan agrees with the
// plan, and an index that lists everything it was told about agrees with the
// list - both look exactly like an index of a release.  So the sweep (which this
// file runs and copies in) enumerates the release a second time, by `os.listdir`
// and by file identity, and the acceptance adds the half no single language can
// measure: the *other* implementation.
//
// **A link is not a crime; landing outside is.**  Windows junctions are not
// reported by the usual link test and `os.walk` walks into them, so the corpus
// carries a real junction onto a real sibling directory whose name is the
// release's name plus a suffix - the case a string prefix test gets wrong.  What
// the corpus has to make falsifiable is the *order* rule too: the index prints
// its order as "the bytes of the path" because Python sorts by code point and
// JavaScript by UTF-16 code unit, and those two only disagree across the BMP
// boundary, so the release holds one name of each kind and this file checks that
// the two orders really do disagree about them.
//
// **The disk may hold the words nobody cleaned.**  The main case's documents are
// the bytes the previous board's engine produced, recovered from that board's
// own report, so the reconciliation is about bytes rather than intentions; the
// case whose document is the *source* text has to be refused by the code that
// says so, and the code that says so is not the code for "some other digest".
//
// **A note cannot be checked by reading it.**  Every claim a reader meets is in
// a fact line, the prose carries no digit at all, and the note is verified
// against the index it came from - in both languages, compared as *lists of
// named complaints* rather than as a boolean, because a boolean would let the
// two disagree about which claim was wrong and still look like agreement.
//
// **The two guards are load-bearing** is measured as a mutation.  Neither can be
// reached by any input - they exist for this layer contradicting itself - so two
// mutations break a design decision deliberately and the guards are required to
// be *observed* firing by name.  Every mutation declares, before it is applied,
// the checks it must break: the failing set has to be *exactly* the one named, so
// a check that happened to fail for another reason is reported as the wrong
// attribution it is.  One control mutation rewrites a sentence of a docstring
// and must leave the sweep green.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_INDEX_GUARD_CODES, AGENT_INDEX_VERSION,
  agentIndexAnswerSchema, agentIndexContract, agentIndexContractSchema,
  agentIndexInstructionsSchema, agentIndexSchema, requestShape,
  verifyAgentInstructions,
} from '../../desktop/shared/agent-index-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T07.2');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const ENGINE = 'python-core/desensitizer_core/publish/agent_index.py';
const HARNESS = 'tools/review/agent_index_harness.py';
// A Windows drive path is a *single* letter at a token boundary.  Written this
// way rather than as `[A-Za-z]:[\\/]`, which also matches the `p://` inside
// `http://` - and a "leaks no path" check that went red because a limitation
// mentioned a URL would be a check a reader learns to ignore.
const DRIVE_LIKE = /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/;
const REPO_NAME = REPO.split(/[\\/]/).filter(Boolean).pop();
// The one non-material document a version carries, named by the board that
// writes it rather than spelled again here.
const INDEX_NAME = agentIndexContract.boundaryFiles[0].path;
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const harness = (command, input, args = []) => spawnSync(PYTHON,
  ['-B', HARNESS, command, ...args],
  { cwd: REPO, encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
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
const unit = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
  '-p', 'test_agent_index.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
record('the-engine-unit-suite-passes', unit.status === 0, lastLine(unit));

const sweepRun = harness('sweep');
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {} };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 30, `${sweep.checks?.length ?? 0} checks`);

// The fixture and the checked-in contracts are bound: the release the sweep
// grades has to be what its generator produces, and the pin the callers read has
// to be what its generator produces, so a file edited by hand cannot pass as
// evidence.
const fixtureRun = spawnSync(process.execPath, ['tools/review/make-agent-index-fixtures.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-fixture-is-what-its-generator-produces', fixtureRun.status === 0, lastLine(fixtureRun));
const pinRun = spawnSync(process.execPath, ['tools/review/export-agent-index-contracts.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-checked-in-contracts-are-what-their-generator-produces', pinRun.status === 0, lastLine(pinRun));

const fixture = JSON.parse(await readFile(join(REPO, 'tests/product/fixtures/agent-index-materials.json'), 'utf8'));

// (A) The pin and the engine print the same vocabulary.  Compared as data, key
// by key, so a list written in another order is a disagreement rather than a
// printing difference - and the pin is read from the *checked-in* file, because
// that is the document the caller will actually be handed.
const pinnedContract = JSON.parse(await readFile(join(REPO, 'contracts/publish/agent-index-v1.json'), 'utf8'));
const engineContractRun = harness('contract');
const engineContract = engineContractRun.status === 0 ? JSON.parse(engineContractRun.stdout) : null;
const pinCheck = agentIndexContractSchema.safeParse(pinnedContract);
const differing = engineContract
  ? [...new Set([...Object.keys(pinnedContract), ...Object.keys(agentIndexContract), ...Object.keys(engineContract)])]
    .filter((key) => canonical(pinnedContract[key]) !== canonical(agentIndexContract[key])
      || canonical(pinnedContract[key]) !== canonical(engineContract[key]))
  : ['（引擎契约无法读取）'];
record('the-pin-the-engine-and-the-renderer-print-one-vocabulary',
  Boolean(engineContract) && differing.length === 0 && pinCheck.success,
  differing.length === 0 && engineContract
    ? `${Object.keys(pinnedContract).length} 个契约键逐一比对：Python 引擎、TypeScript 契约与签入的 pin 三方一致`
      + `（其中 ${pinnedContract.codes.length} 个拒绝码、${pinnedContract.guardCodes.length} 个守卫、`
      + `${pinnedContract.excludedCodes.length} 个排除理由、路径顺序 ${pinnedContract.pathOrder}、`
      + `大小写 ${pinnedContract.pathCase}）`
    : `不一致：${differing.slice(0, 3).join('、') || '（引擎契约无法读取）'}`
      + (pinCheck.success ? '' : `；pin 自身不合法：${pinCheck.error?.issues?.[0]?.message}`));

// (B) The index, the note and the answers, as one invocation writes them.
const indexRun = harness('index', undefined, ['release']);
const indexOk = indexRun.status === 0;
if (!indexOk) record('the-index-command-answers', false, lastLine(indexRun));
const built = indexOk ? JSON.parse(indexRun.stdout) : null;
const index = built?.index ?? null;
const note = built?.instructions ?? null;

const drawn = index ? agentIndexSchema.safeParse(index) : null;
record('every-index-the-engine-produced-is-one-the-renderer-would-draw',
  Boolean(drawn?.success),
  index
    ? `${index.counts.entryCount} 份材料、${index.counts.excludedCount} 条排除、`
      + `${index.counts.aliasGroupCount} 组同摘要通过的 TypeScript schema（含 superRefine：`
      + '字节序、路径唯一、排除与材料不相交、边界文件固定两个、八项计数等于枚举、同摘要组逐组同构）'
    : '（索引命令没有产出清单）');

// The answer schema gets a call site: an answer that resolves to a path, or a
// refusal that resolves to nothing, is a document a caller will read, and a
// schema nobody parses is a comment.
const answers = (sweep.measurements?.requests ?? []).map((answer) => (answer.path === undefined
  ? { request: answer.request, outcome: answer.outcome }
  : { request: answer.request, outcome: answer.outcome, path: answer.path }));
const refusedAnswers = answers.filter((answer) => answer.outcome !== 'ok');
const undrawn = answers.map((answer) => {
  const parsed = agentIndexAnswerSchema.safeParse(answer);
  return parsed.success ? null : `${answer.request || '（空请求）'}: ${parsed.error.issues[0]?.message}`;
}).filter(Boolean);
record('every-answer-the-engine-gave-is-one-the-renderer-accepts',
  answers.length >= 20 && undrawn.length === 0,
  `${answers.length} 条答案（${answers.length - refusedAnswers.length} 条解析成功、${refusedAnswers.length} 条具名拒绝）`
  + '逐条通过 TypeScript 侧的答案 schema：成功的带路径、拒绝的不带路径、且码来自请求级那一组'
  + (undrawn.length ? `；被拒：${undrawn.slice(0, 2).join('｜')}` : ''));

// The shape of a request - what a string can be read as before any disk is
// touched - exists twice, and the two implementations have to answer the same
// battery the same way.  A disagreement here would mean the two languages
// disagree about *which* requests are worth asking the filesystem about.
const shapeMismatch = (sweep.measurements?.requests ?? []).map((answer) => {
  const theirs = canonical(answer.shape);
  const mine = canonical(requestShape(answer.request));
  return mine === theirs ? null : `「${answer.request}」TypeScript 说 ${mine}，Python 说 ${theirs}`;
}).filter(Boolean);
const shaped = sweep.measurements?.requests ?? [];
record('the-two-languages-read-one-request-the-same-way',
  shaped.length >= 20 && shapeMismatch.length === 0,
  `${shaped.length} 条请求（大小写、\`..\`、空段、点段、尾随空格、盘符、UNC、绝对路径与一份同形名）`
  + `两种语言给出同一份分段或同一个形状拒绝码，其中 ${shaped.filter((a) => a.shape?.ok === false).length} 条在形状阶段就被拒`
  + (shapeMismatch.length ? `；不一致：${shapeMismatch.slice(0, 2).join('；')}` : ''));

// The sweep, the index command and the note verifier are three separate
// invocations of the same engine over the same tree.  "Which release did you
// read" has to be the same answer in all three, or every check above is about a
// tree the others never saw.
const verifyRun = harness('verify', JSON.stringify({ caseId: 'release', text: note ?? '' }));
const verifyOk = verifyRun.status === 0;
const verdict = verifyOk ? JSON.parse(verifyRun.stdout) : null;
record('the-sweep-and-the-two-commands-read-the-same-release',
  Boolean(index && verdict)
  && verdict.indexDigest === index.indexDigest
  && index.indexDigest === sweep.measurements?.indexDigest
  && built.written?.index?.[INDEX_NAME]?.digest === sweep.measurements?.instructionsDigest,
  index && verdict && sweep.measurements?.instructionsDigest
    ? `三次独立调用得到同一份清单摘要 ${index.indexDigest.slice(0, 16)}，说明摘要 ${sweep.measurements.instructionsDigest.slice(0, 16)}`
    : '（其中有一次调用没有给出结果）');

record('the-note-the-engine-wrote-passes-the-renderers-own-rule',
  Boolean(index) && agentIndexInstructionsSchema.safeParse(index?.instructions ?? {}).success
  && note !== null && note !== undefined && verifyOk && verdict.complaints.length === 0,
  index
    ? `说明的 ${index.counts.excludedCount} 条排除与 ${index.counts.entryCount} 份材料的计数逐条与清单相符，`
      + '说明自身的记录（路径与摘要）通过 TypeScript schema；两语言都不抱怨（见下一条）'
    : '（索引命令没有产出说明）');

// (C) The same note, complained about in two languages.  Each lie below is a way
// a note can disagree with the index it came from; the two implementations have
// to produce the *same list of named complaints*, because a boolean would let
// them disagree about which claim was wrong and still look like agreement.
const bumpLine = (text, key) => text.replace(new RegExp(`^(${key}: )(\\d+)$`, 'm'),
  (_match, head, value) => `${head}${Number(value) + 1}`);
const NOTE_LIES = [
  { id: 'the-note-as-the-engine-wrote-it', why: '一字不改的说明不该有任何抱怨', silent: true,
    break: (text) => text },
  { id: 'a-count-that-is-not-the-indexs', why: '值键被改错时报 facts:wrong:<键>',
    break: (text) => bumpLine(text, 'entryCount') },
  { id: 'a-fact-line-that-is-gone', why: '整行缺失时把那一行原文报出来',
    break: (text) => text.replace(/^sourceReportDigest: .*\n/m, '') },
  { id: 'a-fact-line-stated-twice', why: '同一行说两遍时报 facts:repeated',
    break: (text) => text.replace(/^(entryCount: \d+)$/m, '$1\n$1') },
  { id: 'a-fact-line-under-a-key-the-layer-does-not-know', why: '不认识的键与随之缺失的那一行各报一次',
    break: (text) => text.replace(/^boundary: /m, 'boundaryy: ') },
  { id: 'a-number-in-the-prose', why: '正文里的数字无人可核，故报 prose:digit',
    break: (text) => text.replace('只读副本', '只读副本（2026）') },
  { id: 'a-note-without-its-markers', why: '事实行没有起止标记时报 marker:missing',
    break: (text) => text.replace('--- facts ---\n', '') },
  { id: 'a-note-that-is-not-text-at-all', why: '不是字符串时报 text:not-a-string',
    break: () => 2026 },
];
const comparisons = [];
for (const lie of NOTE_LIES) {
  const falsified = lie.break(note ?? '');
  // Both languages are asked about every lie, including the one that hands over
  // something which is not text at all: `typeof` is a rule of this layer too.
  const mine = index ? verifyAgentInstructions(index, falsified) : null;
  const theirs = harness('verify', JSON.stringify({ caseId: 'release', text: falsified }));
  const complaints = theirs.status === 0 ? JSON.parse(theirs.stdout).complaints : ['<探针没有回答>'];
  comparisons.push({ id: lie.id, why: lie.why, silent: lie.silent === true, mine, theirs: complaints,
    same: canonical(mine) === canonical(complaints),
    verdict: canonical(mine) === canonical(complaints)
      ? (lie.silent ? (complaints.length === 0 ? 'both-silent' : 'both-complain-something') : 'same-list')
      : 'the-two-languages-disagree' });
  if (lie.silent) MEASUREMENTS.theNoteAsWritten = complaints.length;
}
Object.assign(MEASUREMENTS, { noteComparisons: comparisons });
const disagreed = comparisons.filter((entry) => !entry.same).map((entry) => entry.id);
const quiet = comparisons.filter((entry) => !entry.silent && entry.theirs.length === 0).map((entry) => entry.id);
record('the-two-languages-complain-about-one-note-in-the-same-words',
  comparisons.length >= 8 && disagreed.length === 0 && quiet.length === 0
  && comparisons.filter((entry) => entry.verdict === 'both-silent').length === 1,
  `${comparisons.length} 份被咬坏的说明（含一份一字不改的对照）在两种语言里得到同一份逐条抱怨，`
  + `每一份都至少有一条抱怨；对照那份两侧都沉默`
  + (disagreed.length || quiet.length
    ? `；不一致：${disagreed.slice(0, 2).join('、')}；无人抱怨：${quiet.slice(0, 2).join('、')}` : ''));

// (D) The refusal vocabulary is the layer's own, and the guards are told apart by
// name rather than by being outside the list.  A guard that was merely "some code
// we never use" could be deleted by a later change without anything noticing.
record('the-refusal-vocabulary-is-the-modules-own-and-the-guards-are-declared',
  pinnedContract.guardCodes.length === 2
  && pinnedContract.guardCodes.every((code) => pinnedContract.codes.includes(code))
  && canonical(pinnedContract.guardCodes) === canonical(AGENT_INDEX_GUARD_CODES),
  `${pinnedContract.codes.length} 个拒绝码，其中 ${pinnedContract.guardCodes.length} 个具名为守卫（`
  + `${pinnedContract.guardCodes.join('、')}），守卫都在这份名单之内`);

// --- the declared mutations, one at a time, and one clean control -----------
// Each entry names the checks that must fail and *only* those: a declaration is a
// prediction, and an unspent one is as wrong as a missing one.  The two guard
// mutations have to be *observed* by name rather than inferred from "the sweep
// went red", so `guard` names the code the run has to report.
const MUTATIONS = [
  { id: 'a-link-is-judged-by-the-spelling-of-its-path',
    find: '    root_parts = [_case_fold(part) for part in _parts(root)]\n'
      + '    candidate_parts = [_case_fold(part) for part in _parts(candidate)]\n'
      + '    if len(candidate_parts) < len(root_parts):\n'
      + '        return False\n'
      + '    return candidate_parts[:len(root_parts)] == root_parts',
    replace: '    return _case_fold(candidate).startswith(_case_fold(root))',
    expect: ['the-contents-of-the-directory-outside-never-reach-the-index',
      'the-escape-is-refused-by-where-it-lands-and-not-by-being-a-link',
      'the-index-and-this-files-own-walk-partition-the-release',
      'the-request-codes-the-note-lists-are-the-ones-these-requests-provoke',
      'the-same-outside-material-reached-by-a-link-is-a-different-reason'] },
  { id: 'an-escape-and-a-repeat-are-recorded-as-one-reason',
    find: "                excluded.append({'path': relative, 'code': EXCLUDED_ALREADY_WALKED})",
    replace: "                excluded.append({'path': relative, 'code': EXCLUDED_LINK_ESCAPES})",
    expect: ['the-escape-is-refused-by-where-it-lands-and-not-by-being-a-link',
      'the-directory-that-has-already-been-walked-is-the-one-this-file-would-skip'] },
  { id: 'the-order-of-the-entries-is-the-order-this-language-sorts-in',
    find: "    return path.encode('utf-8')",
    replace: "    return path.encode('utf-16-be')",
    expect: ['the-order-of-the-entries-is-the-bytes-of-the-path'] },
  { id: 'the-words-nobody-cleaned-are-a-mismatch-like-any-other',
    find: "        if found == document['sourceDigest']:\n"
      + '            raise AgentIndexError(CODE_RELEASE_NOT_CLEANED,\n'
      + "                                  '`%s` 的字节是原文（与报告的原文摘要相同）' % relative)\n"
      + '        raise AgentIndexError(CODE_DIGEST_MISMATCH,',
    replace: '        raise AgentIndexError(CODE_DIGEST_MISMATCH,',
    expect: ['every-deviation-is-refused-by-the-name-of-its-own-fault',
      'the-build-codes-the-note-lists-are-the-ones-these-releases-provoke'] },
  { id: 'a-document-nobody-reported-is-simply-indexed',
    find: '    unreported = sorted(set(on_disk) - set(expected), key=_sort_key)\n'
      + '    if unreported:\n'
      + '        raise AgentIndexError(CODE_DOCUMENT_UNREPORTED,\n'
      + "                              '盘上这 %d 份文书不在报告里：%s'\n"
      + "                              % (len(unreported), '、'.join(unreported[:3])))\n",
    replace: '',
    expect: ['every-deviation-is-refused-by-the-name-of-its-own-fault',
      'the-build-codes-the-note-lists-are-the-ones-these-releases-provoke'] },
  { id: 'a-count-that-is-not-the-sum-of-its-materials',
    find: "        'byteCount': sum(entry['byteSize'] for entry in entries),",
    replace: "        'byteCount': 1 + sum(entry['byteSize'] for entry in entries),",
    expect: ['the-counts-are-the-sums-of-what-they-name'] },
  { id: 'only-three-names-are-treated-as-one-body-of-bytes',
    find: '               for digest, paths in sorted(digests.items()) if len(paths) > 1]',
    replace: '               for digest, paths in sorted(digests.items()) if len(paths) > 2]',
    expect: ['one-body-of-bytes-under-two-names-is-one-alias-group',
      'the-counts-are-the-sums-of-what-they-name'] },
  { id: 'a-wrong-note-never-reaches-a-reader',
    find: "    lines.extend('%s: %s' % (key, counts[key]) for key in COUNT_KEYS)",
    replace: "    lines.extend('%s: %s' % (key, counts[key] + 1) for key in COUNT_KEYS)",
    expect: ['no-well-formed-release-raises-a-guard'],
    guard: 'SENSITIVE_AGENT_INSTRUCTION_DRIFT' },
  { id: 'a-wrong-note-is-handed-over-anyway',
    find: "    lines.extend('%s: %s' % (key, counts[key]) for key in COUNT_KEYS)",
    replace: "    lines.extend('%s: %s' % (key, counts[key] + 1) for key in COUNT_KEYS)",
    and: [{ find: '    complaints = verify_instructions(index, text)\n    if complaints:',
      replace: '    complaints = []\n    if complaints:' }],
    expect: ['the-note-the-engine-wrote-passes-the-rule-that-checks-it'] },
  { id: 'the-walker-and-the-resolver-answer-with-one-spelling',
    find: "        allowed[_fold_key(entry['path'])] = entry['path']",
    replace: "        allowed[_fold_key(entry['path'])] = _fold_key(entry['path'])",
    expect: ['no-well-formed-release-raises-a-guard'],
    guard: 'SENSITIVE_AGENT_WALK_UNSTABLE' },
  { id: 'a-request-may-name-a-path-the-index-does-not-use',
    find: '    return canonical',
    replace: '    return inside_spelling',
    expect: ['a-material-resolves-to-the-spelling-the-index-uses'] },
  { id: 'the-note-need-not-carry-the-reasons-this-layer-can-give',
    find: "        lines.extend('code: %s %s %s' % (stage, code, AgentIndexError.MESSAGES[code])\n"
      + "                     for code in getattr(AgentIndexError, '%s_CODES' % stage.upper()))",
    replace: '        pass',
    and: [{ find: '    complaints = verify_instructions(index, text)\n    if complaints:',
      replace: '    complaints = []\n    if complaints:' }],
    expect: ['the-note-states-one-reason-for-every-code-the-layer-can-give',
      'the-note-the-engine-wrote-passes-the-rule-that-checks-it'] },
  { id: 'a-sentence-of-a-docstring-is-rewritten-and-nothing-else',
    find: '    Python sorts strings by code point and JavaScript sorts them by UTF-16 code',
    replace: '    Python sorts strings by code point and JavaScript sorts them by UTF-16 units',
    expect: [] },
];
const MUTATION_INTENTS = {
  'a-link-is-judged-by-the-spelling-of-its-path': '落点判据必须逐段比较：'
  + '改成字符串前缀，`<版本号>-extra` 这个兄弟目录就成了"本目录之内"，'
  + '外界那份材料的名字与摘要随之进了清单——而前缀判据在盘上看起来完全正常',
  'an-escape-and-a-repeat-are-recorded-as-one-reason': '两条排除理由必须是两个码：'
  + '"落点在目录外"与"这个目录已经走过了"合用一个码，读者就分不出该去改哪一边',
  'the-order-of-the-entries-is-the-order-this-language-sorts-in': '顺序由字节定，不由语言定：'
  + '按 UTF-16 单元排，补充平面字符与高位 BMP 字符的先后就与 Python 相反——'
  + '而两种排法各自都是"有序的"，读起来毫无异常',
  'the-words-nobody-cleaned-are-a-mismatch-like-any-other': '盘上可能是原文：'
  + '把"这份是原文"降级成"摘要对不上"，最坏的那种失败就与一个错字不可分辨了',
  'a-document-nobody-reported-is-simply-indexed': '盘上有而报告里没有的文书必须被拒：'
  + '把它当成普通材料收录，等于接受一份没人复核过的文件进了发布区',
  'a-count-that-is-not-the-sum-of-its-materials': '计数是旁边那些列表的重述：'
  + '把字节数多加一，计数仍然"与说明一致"，只有独立重算才发现',
  'only-three-names-are-treated-as-one-body-of-bytes': '同一份字节的第二个名字要合组：'
  + '把门槛提到三，硬链接造成的同摘要组就静默消失，而清单仍然自洽',
  'a-wrong-note-never-reaches-a-reader': '说明与清单不符时不许交出去：'
  + '让事实行写错一个计数，守卫码 INSTRUCTION_DRIFT 为它准备——'
  + '被具名失败的是"没有良构案件触发守卫"，而实测到的守卫码就是它',
  'a-wrong-note-is-handed-over-anyway': '与上一条同一处错，但把守卫拆掉：'
  + '于是错的说明真的交到了读者手上，被具名失败的是"说明必须通过它自己的核对规则"',
  'the-walker-and-the-resolver-answer-with-one-spelling': '两半必须对同一批路径给出同一答案：'
  + '折叠只是用来匹配的键，不是答案——让解析器把折叠后的写法当答案答回去，'
  + '清单里那个带大写字母的名字立刻就与自己的解析结果不一致，'
  + '守卫码 WALK_UNSTABLE 为它准备（被具名失败的是"良构案件触发了守卫"，而实测到的守卫码就是它）。'
  + '同一个道理在调用方那一侧另有一条检查（请求换个大小写，答案仍取清单的写法）',
  'a-request-may-name-a-path-the-index-does-not-use': '答案取清单的写法，不取请求的写法：'
  + '把请求的写法原样答回去，一个文件在调用方那里就成了两个名字',
  'the-note-need-not-carry-the-reasons-this-layer-can-give': '说明要把每个码与理由写出来，'
  + '否则被拒的人只能去读源码；把码表删掉并把守卫拆掉，'
  + '被具名失败的是"说明逐条写出每个码"与"说明通过它自己的核对规则"',
  'a-sentence-of-a-docstring-is-rewritten-and-nothing-else': '对照组：只改一句文档字符串，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
for (const mutation of MUTATIONS) {
  const path = join(REPO, ENGINE);
  const before = await readFile(path);
  // The engine is checked in with CRLF endings, and a multi-line anchor written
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
  await writeFile(path, ending === '\n' ? mutated : mutated.replaceAll('\n', '\r\n'));
  const run = harness('sweep');
  await writeFile(path, before);
  const document = run.status === 0 ? JSON.parse(run.stdout) : null;
  const failed = document ? document.checks.filter((check) => !check.ok).map((check) => check.id)
    : ['harness-crash'];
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
record('twelve-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 12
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
// The two guards are the task's own "only inside this directory" clause turned
// into code, so they have to be *observed* firing rather than asserted to exist:
// "the sweep went red" is not the same statement as "the guard that exists for
// this mistake is what fired".
for (const [code, when] of [['SENSITIVE_AGENT_WALK_UNSTABLE', '走盘写下的路径与解析器读到的写法不一致'],
  ['SENSITIVE_AGENT_INSTRUCTION_DRIFT', '说明的事实行与清单自身算出的不符']]) {
  record(`the-${code.replace('SENSITIVE_AGENT_', '').toLowerCase().replaceAll('_', '-')}`
    + '-guard-is-load-bearing-and-was-observed',
  observedGuards.has(code) && mutations.some((mutation) => mutation.expectedGuard === code
    && mutation.observedGuards.includes(code)),
  `${when}时 ${code} 真的响过`);
}
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => AGENT_INDEX_GUARD_CODES.includes(guard)),
  `变异下观察到守卫码：${[...observedGuards].join('、') || '（无）'}`);
const afterSweep = harness('sweep');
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
  'python-core/desensitizer_core/publish/agent_index.py',
  'python-core/desensitizer_core/publish/__init__.py',
  'python-core/tests/test_agent_index.py',
  'desktop/shared/agent-index-contract.ts',
  'tools/review/agent_index_harness.py',
  'tools/review/export-agent-index-contracts.mjs',
  'tools/review/make-agent-index-fixtures.mjs',
  'contracts/publish/agent-index-v1.json',
  'contracts/publish/agent-index-document-v1.json',
  'contracts/publish/agent-index-answer-v1.json',
  'tests/product/fixtures/agent-index-materials.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T07.2 的交付证据：材料索引版本 ' + AGENT_INDEX_VERSION
  + '。走盘、对账、计数、排序与说明全部由 Python 引擎算出；TypeScript 侧只做词汇、形状、顺序与抱怨列表的校验，它不读盘。',
  '本层尚未接入 IPC，也还没有把发布目录交给任何人：它是 main 进程调用的库，'
  + '`build_index` 读盘、`resolve_request` 回答"哪一份材料"，'
  + '`write_version_documents` 是它唯一的写入（先写报告、再写索引，顺序就是这一步的意义）。'
  + '发布允许列表、原子版本发布与真实 Agent 读取属 P07 后续任务。',
  '说明里的每一个数字都在事实行里，正文不含任何数字——这条规则由 `verify_instructions` 在写盘前自查，'
  + '两语言各实现一遍并逐条比对抱怨列表；但**两语言都无法断言"读者一定照做"**，'
  + '本层只保证读者拿到的每一句话都可在清单里核对。',
  '路径顺序与大小写两条规则被印进 pin（`pathOrder` 为 `utf8-bytes`、`pathCase` 在本机为 `insensitive`），'
  + '而不是留给库的默认行为：Python 按码位、JavaScript 按 UTF-16 单元，两者只在 BMP 边界之外分歧。'
  + '语料里放了一对名字（一个高位 BMP、一个补充平面）让这条规则在这份语料上测得出真假，'
  + '但**本机之外的文件系统大小写行为没有被测**——`pathCase` 是按平台打印的一个值，不是被测量的事实。',
  '同名而写法不同的两份材料（NFC 与 NFD）**都不收录**，只各记一条排除：'
  + '屏幕上一样、文件系统里两个文件，本层说不出哪一份是正本。这不是"只收一份"的近似决定，而是拒绝决定。',
  'Windows 目录联接（junction）不被 `os.path.islink` 报告，而 `os.walk` 会走进去，'
  + '所以判定问的是**落点**（`realpath` 之后逐段比较）而不是链接类型；'
  + '这也意味着**别的平台上的挂载点与符号链接没有被这份语料测到**：语料里那三个是真 junction。',
  '两个守卫码（`WALK_UNSTABLE`、`INSTRUCTION_DRIFT`）不由输入触发，'
  + '只能由本层自己的两半互相矛盾触发：它们由验收台的变异各证一次，而不是靠编造输入去够。',
  '夹具是合成的七案（一份按 T07.1 清理过的 release、六种"盘上与报告对不上"的情形），'
  + '不是真实卷宗：本层验证的是走盘与对账，不是识别质量。语料由 `make-agent-index-fixtures.mjs` '
  + '生成并被 `--check` 绑定。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} 条已知限制记录在案`);

const artifact = {
  schemaVersion: 1,
  task: 'T07.2',
  generatedAt: new Date().toISOString(),
  agentIndexVersion: AGENT_INDEX_VERSION,
  productionReady: false,
  syntheticOnly: true,
  ipcConnected: false,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: sha256(canonical(agentIndexContract)),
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
// The request battery is recorded verbatim, because it is the evidence: it is
// deliberately hostile input, and two of its entries spell a drive path and a UNC
// share in order to be refused.  So the scan below runs over the artifact with
// those strings folded to their length - and says so, rather than being weakened
// silently - because "names no path of this machine" is a statement about
// everything *this file* wrote, not about the input it fed in.
const scanned = JSON.stringify({ ...artifact, measurements: { ...MEASUREMENTS,
  engine: { ...MEASUREMENTS.engine,
    requests: (MEASUREMENTS.engine?.requests ?? []).map((answer) => ({
      outcome: answer.outcome,
      refusedAtShape: answer.shape?.ok === false,
      requestLength: answer.request.length,
    })) } } });
// The corpus really does carry text, and every piece of it long enough to be a
// value has to be absent from the evidence: a detail that quotes the words a
// document held would be a leak dressed as an explanation.  Measured against the
// fixture rather than against a list of remembered strings, so a corpus that grows
// is covered too.
const corpusTexts = fixture.cases.flatMap((entry) => [
  ...(entry.documents ?? []).map((document) => document.markdown),
  ...(entry.extraDocuments ?? []).map((document) => document.markdown),
]).filter((markdown) => markdown.length >= 8);
const leaked = corpusTexts.filter((text) => serialised.includes(text));
record('the-artefact-carries-no-document-text',
  corpusTexts.length >= 6 && leaked.length === 0,
  leaked.length ? `产物里出现了夹具正文：${leaked.map((text) => text.slice(0, 8)).join('、')}…`
    : `夹具里 ${corpusTexts.length} 份文书正文没有一份出现在产物里：只带计数、指纹、拒绝码与行号`);
// The sibling directory's material is outside the release, and outside means
// outside in the artifacts too: its bytes must not appear in this evidence, not
// even as a digest.  Its *name* does appear, once, inside the two requests that
// were deliberately aimed at it - that is the battery above, and it is folded away
// before the path scan rather than excused after it.
const outsideEntry = fixture.cases.flatMap((entry) => entry.outside ?? [])[0];
const outsideDigest = createHash('sha256').update(Buffer.from(outsideEntry.bytesHex, 'hex')).digest('hex');
record('the-artefact-does-not-carry-the-outside-directorys-material',
  !serialised.includes(outsideDigest) && !scanned.includes(outsideEntry.path),
  '兄弟目录里那份材料既不以字节摘要出现，名字也只在两条特意指向它的请求里出现一次');
record('the-artefact-leaks-neither-a-path-nor-a-value',
  !DRIVE_LIKE.test(scanned) && !/\.runtime|node_modules/.test(scanned)
  && !scanned.includes(REPO_NAME),
  '相对路径、计数与指纹：盘符路径、本仓库目录名、构建目录与运行目录都搜不到'
  + '（只把请求电池里那些故意指向本机之外的字符串折去长度再搜）');

// A check that does not explain itself is a comment, and the readers of this table
// are other programs: one line, non-empty, and short enough to stay a line.  It is
// recorded last so that the count it reports is the whole table - everything except
// itself, which is the one check it cannot read.
const shapeless = CHECKS.filter((check) => !check.detail.trim() || check.detail.includes('\n')
  || check.detail.length > 400);
record('every-check-explains-itself-in-one-line',
  CHECKS.length + 1 >= 54 && shapeless.length === 0,
  shapeless.length ? `自述不成形的检查：${shapeless.map((check) => check.id).join('、')}`
    : `连同本条共 ${CHECKS.length + 1} 条检查逐条自述：一行、非空、不超过 400 字`);

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'agent-index-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
