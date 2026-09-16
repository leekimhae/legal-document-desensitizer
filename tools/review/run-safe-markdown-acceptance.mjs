// Acceptance for the safe-Markdown pass (T07.1).
//
//   node tools/review/run-safe-markdown-acceptance.mjs
//
// The task's sentence is "finish safe-Markdown generation, delivered and accepted:
// clearing external links, hidden data, dangerous URIs and out-of-directory
// resource references", and every clause of it is measured here against something
// other than the implementation that produced it.
//
// **The four families are cleared** is not measured by counting deletions.  A
// layer that deleted every link, or the whole document, would satisfy "no external
// link survives" - and so would a layer that blanked every punctuation mark.  So
// the sweep (which this file runs and copies in) re-derives the safe text from the
// report's own removals and compares it with what the report says it wrote, checks
// that the things *allowed* survived, and asserts each corpus marker present in the
// input and absent from the output.  This file adds the half the sweep cannot
// measure: the *other language*.
//
// **Two languages, one vocabulary** is measured as arithmetic rather than as a
// promise.  The Python contract and the TypeScript contract are compared key by
// key through `canonical()` - as data, not as text, because `json.dumps` and
// `JSON.stringify` disagree about key order and a check that went red for its
// printing rather than its content would teach a reader to ignore it.  Every
// report the engine produced is then handed to the TypeScript schema, and every
// safe text is recomputed with the TypeScript `applyRemovals` and compared with
// the digest Python computed.  A report the renderer refuses to draw, or a safe
// text the two languages compute differently, is a disagreement this file reports
// rather than hides.
//
// **The refusals are not decoration** is measured by feeding each refinement a
// lie.  A `superRefine` that is never asked anything is a comment, so every one of
// the rules below is handed a falsified report and has to refuse it *for its own
// reason* - the expected message has to be among the issues, not merely "it was
// refused".  A lie refused for the wrong reason is a rule nobody tested.
//
// **The two guards are load-bearing** is measured as a mutation.  Neither can be
// reached by any input - they exist for this layer contradicting itself - so two
// mutations break the deletion model deliberately and the guards are required to
// be *observed* firing by name.  The remaining mutations break one design decision
// each and are declared in advance with the checks they must break: the failing
// set has to be *exactly* the one named, so a check that happened to fail for
// another reason is reported as the wrong attribution it is.  One control
// mutation rewrites a sentence of a docstring and must leave the sweep green.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SAFE_MARKDOWN_GUARD_CODES, SAFE_MARKDOWN_VERSION,
  applyRemovals, safeMarkdownContract, safeMarkdownContractSchema,
  safeMarkdownReportSchema,
} from '../../desktop/shared/safe-markdown-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T07.1');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const ENGINE = 'python-core/desensitizer_core/publish/safe_markdown.py';
// A Windows drive path is a *single* letter at a token boundary.  Written this way
// rather than as `[A-Za-z]:[\\/]`, which also matches the `p://` inside `http://` -
// and a "leaks no path" check that went red because a limitation mentioned a URL
// would be a check a reader learns to ignore.
const DRIVE_LIKE = /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/;
const REPO_NAME = REPO.split(/[\\/]/).filter(Boolean).pop();
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const harness = (command, input) => spawnSync(PYTHON, ['-B', 'tools/review/safe_markdown_harness.py', command],
  { cwd: REPO, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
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
  '-p', 'test_safe_markdown.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
record('the-engine-unit-suite-passes', unit.status === 0, lastLine(unit));

const sweepRun = harness('sweep');
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {} };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 28, `${sweep.checks?.length ?? 0} checks`);

// The fixture and the checked-in contracts are bound: the corpus the sweep grades
// has to be what its generator produces, and the pin the renderer reads has to be
// what its generator produces, so a file edited by hand cannot pass as evidence.
const fixtureRun = spawnSync(process.execPath, ['tools/review/make-safe-markdown-fixtures.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-fixture-is-what-its-generator-produces', fixtureRun.status === 0, lastLine(fixtureRun));
const pinRun = spawnSync(process.execPath, ['tools/review/export-safe-markdown-contracts.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-checked-in-contracts-are-what-their-generator-produces', pinRun.status === 0, lastLine(pinRun));

// --- the reports, as documents without their text --------------------------
const fixture = JSON.parse(await readFile(join(REPO, 'tests/product/fixtures/safe-markdown-materials.json'), 'utf8'));
const releaseId = fixture.releaseId;
const caseIds = fixture.cases.map((entry) => entry.caseId);
const engineDocuments = (caseId) => fixture.cases.find((entry) => entry.caseId === caseId)
  .documents.map(({ documentId, path, markdown }) => ({ documentId, path, markdown }));
const sourceOf = (caseId) => engineDocuments(caseId)[0].markdown;

const answered = harness('plans', JSON.stringify({ cases: caseIds }));
const answeredOk = answered.status === 0;
if (!answeredOk) record('the-plans-command-answers', false, lastLine(answered));
const results = answeredOk ? JSON.parse(answered.stdout).results : [];
const reportOf = (caseId) => results.find((entry) => entry.caseId === caseId)?.report ?? null;
const reported = results.filter((entry) => entry.report).map((entry) => entry.caseId);

// (A) The pin and the engine print the same vocabulary.  Compared as data, key by
// key, so a list written in another order is a disagreement rather than a printing
// difference - and the pin is read from the *checked-in* file, because that is the
// document the renderer will actually be handed.
const pinnedContract = JSON.parse(await readFile(join(REPO, 'contracts/publish/safe-markdown-v1.json'), 'utf8'));
const engineContractRun = harness('contract');
const engineContract = engineContractRun.status === 0 ? JSON.parse(engineContractRun.stdout) : null;
const pinCheck = safeMarkdownContractSchema.safeParse(pinnedContract);
const differing = engineContract
  ? Object.keys(pinnedContract).filter((key) => canonical(pinnedContract[key]) !== canonical(engineContract[key]))
  : ['（引擎契约无法读取）'];
const contractAgrees = Boolean(engineContract) && differing.length === 0 && pinCheck.success;
record('the-pin-the-engine-and-the-renderer-print-one-vocabulary', contractAgrees,
  contractAgrees
    ? `${Object.keys(pinnedContract).length} 个契约键逐一比对：Python 引擎、TypeScript 契约与签入的 pin 三方一致`
      + `（其中 ${pinnedContract.codes.length} 个拒绝码、${pinnedContract.kinds.length} 个类别、`
      + `${pinnedContract.invisibleCodepointCount} 个不可见码位由 ${pinnedContract.invisibleRanges.length} 个区间数出）`
    : `不一致：${differing.slice(0, 3).join('、') || '（引擎契约无法读取）'}`
      + (pinCheck.success ? '' : `；pin 自身不合法：${pinCheck.error?.issues?.[0]?.message}`));

// (B) Every report the engine produced is a report the renderer would draw.
const unaccepted = [];
for (const caseId of reported) {
  const parsed = safeMarkdownReportSchema.safeParse(reportOf(caseId));
  if (!parsed.success) unaccepted.push(`${caseId}: ${parsed.error.issues[0]?.message}`);
}
record('every-report-the-engine-produced-is-one-the-renderer-would-draw',
  reported.length >= 4 && unaccepted.length === 0,
  `${reported.length} 份报告逐份通过 TypeScript 侧的 schema（含 superRefine：族类分区、删除区间有序不相交、`
  + '坐标属自身轮次、码位来自本层表、安全文本＝原文减删除区间）'
  + (unaccepted.length ? `；被拒：${unaccepted.slice(0, 2).join('｜')}` : ''));

// The sweep and the plans command are two separate invocations of the same engine,
// and "which cases produced a report and which were refused" has to be the same
// answer in both.  A disagreement would mean one of them is reading a different
// corpus, and every check above would then be about a corpus the other never saw.
const sweepReported = [...(sweep.measurements?.reportedCases ?? [])].sort();
const sweepRefused = sweep.measurements?.refusedCases ?? {};
record('the-sweep-and-the-plans-command-read-the-same-corpus',
  canonical(sweepReported) === canonical([...reported].sort())
  && canonical(sweepRefused) === canonical(Object.fromEntries(results
    .filter((entry) => entry.error).map((entry) => [entry.caseId, entry.error]))),
  `两次独立调用对同一语料给出同一答案：${reported.length} 案产出报告（${[...reported].sort().join('、')}）、`
  + `${Object.keys(sweepRefused).length} 案具名拒绝（${Object.entries(sweepRefused)
    .map(([id, code]) => `${id}=${code}`).join('、')}）`);

// (C) The safe text is the same text in both languages.  Python computed the
// digest; TypeScript recomputes the text from the removals and hashes it.  Neither
// is asked to confirm itself.
//
// The first thing measured is what "an offset" means, because the two languages
// disagree about it: `len(text)` is a code-point count in Python and a UTF-16 unit
// count in JavaScript, and they differ by exactly the astral characters - which is
// to say, by exactly the characters this layer removes.  A corpus of only BMP text
// would make the disagreement invisible and the check vacuous, so the corpus's own
// astral characters are counted here, and `applyRemovals` indexes through
// `Array.from` for that reason.
const astral = reported.map((caseId) => ({
  caseId, points: Array.from(sourceOf(caseId)).length, units: sourceOf(caseId).length,
})).filter((entry) => entry.points !== entry.units);
const unitMismatch = reported.filter((caseId) => {
  const document = reportOf(caseId).documents[0];
  return Array.from(sourceOf(caseId)).length !== document.sourceLength;
});
record('the-offsets-are-code-points-and-the-corpus-keeps-that-measurable',
  astral.length >= 1 && unitMismatch.length === 0,
  `${reported.length} 份文书里 ${astral.length} 份含补充平面字符（`
  + astral.map((entry) => `${entry.caseId}：码位 ${entry.points}／UTF-16 单元 ${entry.units}`).join('；')
  + '），而每份报告的 sourceLength 都是码位数——所以"按码位计偏移"这句话在这份语料上测得出真假');

const arithmetic = [];
let safeCharacterCount = 0;
for (const caseId of reported) {
  const report = reportOf(caseId);
  const document = report.documents[0];
  let current = sourceOf(caseId);
  for (const detail of document.roundDetails) {
    const removals = document.findings
      .filter((finding) => finding.round === detail.round)
      .flatMap((finding) => finding.removals);
    current = applyRemovals(current, removals);
    if (sha256(current) !== detail.outputDigest) arithmetic.push(`${caseId}/第${detail.round}轮`);
  }
  if (sha256(current) !== document.safeDigest || current.length !== document.safeLength)
    arithmetic.push(`${caseId}/安全文本`);
  safeCharacterCount += current.length;
}
record('the-safe-text-is-the-same-text-in-both-languages',
  reported.length >= 4 && arithmetic.length === 0,
  `TypeScript 用契约自带的 applyRemovals 逐轮重算 ${reported.length} 份报告，`
  + `逐轮摘要与安全文本摘要均与 Python 算出的相同（安全文本合计 ${safeCharacterCount} 字）`
  + (arithmetic.length ? `；不一致：${arithmetic.slice(0, 3).join('、')}` : ''));

// --- every refinement is handed a lie --------------------------------------
// A `superRefine` nobody ever asks anything is a comment.  Each entry below names
// the message the refusal has to carry: "it was refused" would leave a rule that
// fires for an unrelated reason looking tested, and the reader of this artifact
// could not tell the difference.
const vectors = reportOf('vectors');
const findingOf = (report, kind, index = 0) => report.findings.filter((one) => one.kind === kind)[index];
const roundOne = (report) => report.documents[0].roundDetails[0];
const OTHER = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const FALSIFIED = [
  { id: 'a-finding-in-a-family-of-its-own-choosing', why: 'belongs to its kind',
    break: (report) => { findingOf(report, 'bare-url').family = 'resource'; } },
  { id: 'a-finding-longer-than-the-span-it-names', why: 'as long as the span it names',
    break: (report) => { findingOf(report, 'bare-url').length += 1; } },
  { id: 'removals-that-are-out-of-order', why: 'ordered, disjoint and inside',
    break: (report) => { findingOf(report, 'external-link').removals.reverse(); } },
  { id: 'removals-that-overlap-each-other', why: 'ordered, disjoint and inside',
    break: (report) => {
      const spans = findingOf(report, 'external-link').removals;
      spans[1] = { start: spans[0].end - 1, end: spans[1].end };
    } },
  { id: 'a-removal-that-reaches-past-its-finding', why: 'ordered, disjoint and inside',
    break: (report) => { findingOf(report, 'external-link').removals.at(-1).end += 3; } },
  { id: 'a-removal-that-deletes-more-than-the-finding-spans', why: 'cannot delete more than it spans',
    break: (report) => { findingOf(report, 'external-link').length = 1; } },
  { id: 'a-finding-that-carries-a-field-of-its-own', why: 'Unrecognized key',
    break: (report) => { findingOf(report, 'bare-url').text = '被删掉的那几个字'; } },
  { id: 'a-codepoint-outside-this-layers-own-table', why: 'own table',
    break: (report) => { findingOf(report, 'invisible-character').codepoint = 0x41; } },
  { id: 'a-codepoint-on-a-construct-that-has-none', why: 'Only a hidden character carries a codepoint',
    break: (report) => { findingOf(report, 'bare-url').codepoint = 0x200b; } },
  { id: 'an-invisible-character-without-its-codepoint', why: 'names its codepoint',
    break: (report) => { findingOf(report, 'invisible-character').codepoint = null; } },
  { id: 'a-scheme-on-a-construct-refused-for-something-else', why: 'A scheme belongs to a destination',
    break: (report) => { findingOf(report, 'hidden-element').scheme = 'http'; } },
  { id: 'a-disguise-on-a-hidden-character', why: 'A disguise belongs to a reference',
    break: (report) => { findingOf(report, 'invisible-character').disguises = ['percent']; } },
  { id: 'an-element-on-a-bare-url', why: 'not an invisible character, a bare URL or a comment',
    break: (report) => { findingOf(report, 'bare-url').element = 'a'; } },
  { id: 'an-unterminated-construct-with-no-body', why: 'Only a construct that has a body',
    break: (report) => { findingOf(report, 'bare-url').unterminated = true; } },
  { id: 'a-document-that-does-not-list-every-pass', why: 'states every pass it made',
    break: (report) => { report.documents[0].rounds += 1; } },
  { id: 'passes-numbered-with-a-gap', why: 'numbered from one without gaps',
    break: (report) => { report.documents[0].roundDetails[1].round = 5; } },
  { id: 'a-pass-that-reads-a-different-length-than-it-was-handed', why: 'reads what the pass before it produced',
    break: (report) => { report.documents[0].roundDetails[1].inputLength += 1; } },
  { id: 'a-pass-that-reads-a-text-it-was-not-handed', why: 'reads the text the pass before it wrote',
    break: (report) => { report.documents[0].roundDetails[1].inputDigest = '0'.repeat(64); } },
  { id: 'a-pass-that-found-more-than-it-lists', why: 'found as many things as it lists',
    break: (report) => { roundOne(report).findingCount += 1; } },
  { id: 'a-pass-that-deleted-more-than-it-says', why: 'sum of what it says it deleted',
    break: (report) => { roundOne(report).removedCharacterCount += 1; } },
  { id: 'a-pass-that-added-characters', why: 'deletes characters and adds none',
    break: (report) => { roundOne(report).outputLength += 1; } },
  { id: 'a-finding-under-the-wrong-document', why: 'belongs to the document it is listed under',
    break: (report) => { report.documents[0].findings[0].documentId = 'another-document'; } },
  { id: 'a-finding-past-the-end-of-its-own-pass', why: 'indexes the text of its own pass',
    break: (report) => {
      const finding = report.documents[0].findings[0];
      finding.end = roundOne(report).inputLength + 5;
      finding.length = finding.end - finding.start;
    } },
  { id: 'a-fixed-point-that-found-something', why: 'fixed point exactly when',
    break: (report) => { report.documents[0].converged = false; } },
  { id: 'a-document-that-deleted-more-than-its-findings-say', why: 'deleted as much as its findings say it did',
    break: (report) => { report.documents[0].stats.removedCharacterCount += 1; } },
  { id: 'statistics-that-do-not-restate-their-own-lengths', why: 'restate the lengths they are named after',
    break: (report) => { report.documents[0].stats.sourceCharacterCount += 1; } },
  { id: 'a-document-that-found-more-than-it-lists', why: 'found as many things as it lists',
    break: (report) => { report.documents[0].stats.findingCount += 1; } },
  { id: 'a-document-reported-twice', why: 'may not be reported twice',
    break: (report) => { report.documents.push(structuredClone(report.documents[0])); } },
  { id: 'a-document-addressed-outside-this-release', why: 'addressed inside this release',
    break: (report) => { report.documents[0].path = report.documents[0].path.replace(releaseId, OTHER); } },
  { id: 'findings-that-are-not-the-documents-findings', why: 'exactly the findings of the documents',
    break: (report) => { report.findings.pop(); } },
  { id: 'a-kind-tally-in-an-order-of-its-own', why: 'own order',
    break: (report) => { report.byKind.reverse(); } },
  { id: 'a-kind-tally-that-is-not-the-length-of-its-list', why: 'length of its own list',
    break: (report) => { report.byKind[0].count += 1; } },
  { id: 'a-family-row-with-a-label-of-its-own', why: 'own label',
    break: (report) => { report.byFamily[0].label = '别的说法'; } },
  { id: 'a-report-that-counts-other-documents', why: 'counts the documents it carries',
    break: (report) => { report.stats.documentCount += 1; } },
  { id: 'a-total-that-is-not-the-sum-of-its-documents', why: 'totals are the sums of its documents',
    break: (report) => { report.stats.removedCharacterCount += 1; } },
  { id: 'a-report-whose-longest-chain-is-not-the-longest', why: 'longest chain of passes',
    break: (report) => { report.stats.rounds = 5; } },
];
const PIN_FALSIFIED = [
  { id: 'a-pin-whose-key-tuple-is-not-the-shape-it-describes', why: 'key tuple in the pin',
    break: (contract) => { contract.findingKeys = contract.findingKeys.slice(0, -1); } },
  { id: 'a-pin-whose-invisible-count-is-not-its-own-ranges', why: 'count is its own ranges',
    break: (contract) => { contract.invisibleCodepointCount += 1; } },
  { id: 'a-pin-whose-vocabulary-is-not-this-layers', why: 'vocabulary is this layer',
    break: (contract) => { contract.kinds = [...contract.kinds].reverse(); } },
  { id: 'a-pin-whose-family-labels-are-someone-elses', why: 'family labels are this layer',
    break: (contract) => { contract.familyLabels = contract.familyLabels.map(() => '外链'); } },
  { id: 'a-pin-whose-guard-is-not-a-refusal-code', why: 'A guard is a refusal code',
    break: (contract) => { contract.guardCodes = ['SENSITIVE_PUBLISH_IMAGINARY']; } },
  { id: 'a-pin-that-does-not-say-which-codes-are-guards', why: 'states which codes are guards',
    break: (contract) => { contract.guardCodes = []; } },
];
const falsified = [];
for (const lie of FALSIFIED) {
  const copy = structuredClone(vectors);
  lie.break(copy);
  const parsed = safeMarkdownReportSchema.safeParse(copy);
  const messages = parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
  falsified.push({ id: lie.id, target: 'report', expectedReason: lie.why, refused: !parsed.success,
    observedReason: messages[0] ?? null,
    verdicted: !parsed.success && messages.some((message) => message.includes(lie.why)) ? 'refused-for-its-own-reason'
      : parsed.success ? 'not-refused' : 'refused-for-another-reason' });
}
for (const lie of PIN_FALSIFIED) {
  const copy = structuredClone(pinnedContract);
  lie.break(copy);
  const parsed = safeMarkdownContractSchema.safeParse(copy);
  const messages = parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
  falsified.push({ id: lie.id, target: 'pin', expectedReason: lie.why, refused: !parsed.success,
    observedReason: messages[0] ?? null,
    verdicted: !parsed.success && messages.some((message) => message.includes(lie.why)) ? 'refused-for-its-own-reason'
      : parsed.success ? 'not-refused' : 'refused-for-another-reason' });
}
Object.assign(MEASUREMENTS, { falsified });
const notRefused = falsified.filter((entry) => !entry.refused).map((entry) => entry.id);
const wrongReason = falsified.filter((entry) => entry.refused && entry.verdicted !== 'refused-for-its-own-reason')
  .map((entry) => `${entry.id}（${entry.observedReason}）`);
record('every-refinement-is-handled-a-lie-and-refuses-it-for-its-own-reason',
  falsified.length >= 40 && notRefused.length === 0 && wrongReason.length === 0,
  `${falsified.length} 处被咬坏的产物（${FALSIFIED.length} 份报告 + ${PIN_FALSIFIED.length} 份契约）逐处被拒，`
  + `且拒绝理由正是该处所说的那一条（判据：预期理由出现在 issues 里，不只是"被拒了"）`
  + (notRefused.length || wrongReason.length
    ? `；未被拒：${notRefused.slice(0, 3).join('、')}；理由不对：${wrongReason.slice(0, 2).join('、')}` : ''),
  );

// (D) The refusal vocabulary is the layer's own, and the guards are told apart by
// name rather than by being outside the list.  A guard that was merely "some code
// we never use" could be deleted by a later change without anything noticing.
record('the-refusal-vocabulary-is-the-modules-own-and-the-guards-are-declared',
  pinnedContract.guardCodes.length === 2
  && pinnedContract.guardCodes.every((code) => pinnedContract.codes.includes(code))
  && canonical(pinnedContract.guardCodes) === canonical(SAFE_MARKDOWN_GUARD_CODES),
  `${pinnedContract.codes.length} 个拒绝码，其中 ${pinnedContract.guardCodes.length} 个具名为守卫（`
  + `${pinnedContract.guardCodes.join('、')}），守卫都在这份名单之内`);

// --- the declared mutations, one at a time, and one clean control -----------
// Each entry names the checks that must fail and *only* those: a declaration is a
// prediction, and an unspent one is as wrong as a missing one.  The two guard
// mutations have to be *observed* by name rather than inferred from "the sweep went
// red", so `guard` names the code the run has to report.
const MUTATIONS = [
  { id: 'a-refused-link-keeps-its-whole-construct',
    find: "                        removals = ([(index, end)] if image\n"
      + '                                    else [(index, start), (label_end, end)])',
    replace: '                        removals = [(index, end)]',
    expect: ['a-refused-link-keeps-its-label-and-loses-its-destination',
      'the-safe-text-contains-no-vector-the-corpus-carried',
      'a-document-that-never-stops-changing-is-refused-rather-than-half-cleaned',
      'the-report-carries-no-removed-text', 'the-measurements-are-not-empty'] },
  { id: 'a-refused-image-keeps-its-label',
    find: "                        removals = ([(index, end)] if image\n"
      + '                                    else [(index, start), (label_end, end)])',
    replace: '                        removals = [(index, start), (label_end, end)]',
    expect: ['a-refused-image-goes-whole'] },
  { id: 'a-disguised-destination-is-classified-as-its-decoded-self',
    find: '    return text, tuple(disguises)',
    replace: '    return text, ()',
    expect: ['a-disguised-destination-is-read-through-and-the-disguise-is-named'] },
  { id: 'a-parent-walk-is-refused-everywhere',
    find: '            stack.pop()\n            continue',
    replace: '            return None',
    expect: ['a-reference-inside-the-release-is-kept-and-one-outside-it-is-refused'] },
  { id: 'a-dangerous-scheme-is-treated-as-safe',
    find: '        if scheme in DANGEROUS_SCHEMES:\n            return KIND_DANGEROUS_URI, scheme, disguises',
    replace: '        if scheme in DANGEROUS_SCHEMES:\n            return None, None, disguises',
    expect: ['every-kind-and-every-family-is-carried-by-the-corpus',
      'the-safe-text-contains-no-vector-the-corpus-carried',
      'a-document-that-never-stops-changing-is-refused-rather-than-half-cleaned',
      'the-report-carries-no-removed-text', 'the-measurements-are-not-empty'] },
  { id: 'an-unterminated-comment-stops-at-the-line-break',
    find: '                end = length if unterminated else close + 3',
    replace: "                end = (source.index('\\n', index) if '\\n' in source[index:] else length)"
      + ' if unterminated else close + 3',
    expect: ['a-hidden-element-takes-the-words-it-was-hiding'] },
  { id: 'an-invisible-character-is-kept',
    find: '            cut(index, index + 1, KIND_INVISIBLE, [(index, index + 1)], codepoint=ord(character))',
    replace: '            pass',
    expect: ['every-kind-and-every-family-is-carried-by-the-corpus',
      'an-invisible-character-is-removed-one-codepoint-at-a-time',
      'the-safe-text-contains-no-vector-the-corpus-carried'] },
  { id: 'a-second-pass-is-not-taken',
    find: '    for number in range(1, MAX_ROUNDS + 1):',
    replace: '    for number in range(1, 2):',
    expect: ['every-kind-and-every-family-is-carried-by-the-corpus',
      'a-refused-link-keeps-its-label-and-loses-its-destination',
      'a-refused-image-goes-whole',
      'a-bare-url-goes-whole-and-the-punctuation-after-it-stays',
      'an-invisible-character-is-removed-one-codepoint-at-a-time',
      'a-hidden-element-takes-its-body-and-an-unterminated-one-takes-the-rest',
      'a-comment-goes-with-its-delimiters',
      'a-disguised-destination-is-read-through-and-the-disguise-is-named',
      'a-reference-inside-the-release-is-kept-and-one-outside-it-is-refused',
      'the-safe-text-contains-no-vector-the-corpus-carried', 'the-measurements-are-not-empty'] },
  { id: 'a-finding-may-carry-the-removed-text',
    find: '                cut(index, end, KIND_HTML_COMMENT, [(index, end)], unterminated=unterminated)',
    replace: '                cut(index, end, KIND_HTML_COMMENT, [(index, end)],'
      + ' scheme=source[index:end], unterminated=unterminated)',
    expect: ['the-report-carries-no-removed-text', 'no-field-of-a-finding-could-hold-the-removed-text'] },
  { id: 'a-removal-is-declared-twice-with-an-overlap',
    find: '                cut(index, end, KIND_HTML_COMMENT, [(index, end)], unterminated=unterminated)',
    replace: '                cut(index, end, KIND_HTML_COMMENT, [(index, end), (end - 1, end)],'
      + ' unterminated=unterminated)',
    expect: ['no-well-formed-case-raises-a-guard'],
    guard: 'SENSITIVE_PUBLISH_REMOVALS_OVERLAP' },
  { id: 'the-kept-text-is-copied-one-character-short',
    find: '        pieces.append(source[cursor:start])',
    replace: '        pieces.append(source[cursor:start - 1])',
    expect: ['no-well-formed-case-raises-a-guard'],
    guard: 'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED' },
  { id: 'a-sentence-of-a-docstring-is-rewritten-and-nothing-else',
    find: 'Fail closed rather than hand back a text nobody can vouch for',
    replace: 'Fail closed rather than hand back some text nobody can vouch for',
    expect: [] },
];
const MUTATION_INTENTS = {
  'a-refused-link-keeps-its-whole-construct': '被拒的链接保留它的标签，只删目标：'
  + '把整段构造一起删掉，读者的案卷标题就跟着没了——这是"清理"变成"改写"的那一步',
  'a-refused-image-keeps-its-label': '被拒的图片整体删除，因为它没有值得留下的字：'
  + '保留标签就会留下一段残缺语法（`![现场照片]`），没人能读也没人能补',
  'a-disguised-destination-is-classified-as-its-decoded-self': '解码后分类，而且"伪装"本身就是拒绝理由：'
  + '不记录伪装，可见形式与解析形式不同的引用就会被当成普通引用处理',
  'a-parent-walk-is-refused-everywhere': '`..` 不是罪，离开 release 才是罪：'
  + '一律拒绝 `..` 会连文书自己的同级目录一起拒掉，还会教作者去写更糟的写法',
  'a-dangerous-scheme-is-treated-as-safe': '没听说过的 scheme 不是安全的证据：'
  + '把它当成安全的留下，等于让以后每一个新 scheme 都默认安全',
  'an-unterminated-comment-stops-at-the-line-break': '未闭合构造删到全文末尾是"宁可多删"：'
  + '在换行处收手，注释藏着的正文就留在产物里，而屏幕上什么也看不出来',
  'an-invisible-character-is-kept': '不可见字符逐个码位删除：'
  + '留下一个，安全文本与原文看起来就完全一样，而它们并不是同一串字',
  'a-second-pass-is-not-taken': '删掉一段可能拼出新的构造，所以读到不动点为止：'
  + '只读一遍，跨构造拼出来的外链就会留在产物里，而报告仍然自称干净',
  'a-finding-may-carry-the-removed-text': '待清除项没有任何字段装得下被删原文：'
  + '把构造写进 scheme，产物就成了一份带正文的"证据"，而形状还完全正常',
  'a-removal-is-declared-twice-with-an-overlap': '两段删除区间互相重叠时输出无从定义：'
  + '把同一段声明两遍并错开一位，守卫码 REMOVALS_OVERLAP 为它准备——'
  + '被具名失败的是"没有良构案件触发守卫"，而实测到的守卫码就是它',
  'the-kept-text-is-copied-one-character-short': '两条独立的删除推导必须给出同一串字：'
  + '让前向拼接少抄一个字，两遍算法立刻不一致，守卫码 SAFE_TEXT_CHANGED 为它准备——'
  + '同样地，被具名失败的是"没有良构案件触发守卫"，而实测到的守卫码就是它',
  'a-sentence-of-a-docstring-is-rewritten-and-nothing-else': '对照组：只改一句文档字符串，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
for (const mutation of MUTATIONS) {
  const path = join(REPO, ENGINE);
  const before = await readFile(path);
  const text = before.toString('utf8');
  if (text.split(mutation.find).length - 1 !== 1) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], control: mutation.expect.length === 0,
      anchorsUnique: false, expectedChecks: [...mutation.expect], expectedGuard: mutation.guard ?? null,
      observedGuards: [], caughtBy: [], unspent: [], verdict: 'anchor-not-unique', ok: false, restored: false });
    continue;
  }
  await writeFile(path, text.replace(mutation.find, mutation.replace));
  const mutated = harness('sweep');
  await writeFile(path, before);
  const document = mutated.status === 0 ? JSON.parse(mutated.stdout) : null;
  const failed = document ? document.checks.filter((check) => !check.ok).map((check) => check.id)
    : ['harness-crash'];
  const guards = document ? document.measurements.guardsRaised ?? [] : [];
  for (const guard of guards) observedGuards.add(guard);
  const restoredBytes = await readFile(path);
  const expected = new Set(mutation.expect);
  const unexpected = failed.filter((id) => !expected.has(id));
  const unspent = [...expected].filter((id) => !failed.includes(id));
  const verdict = mutation.expect.length === 0
    ? (failed.length === 0 ? 'clean-control' : 'the-control-was-not-inert')
    : (failed.length === 0 ? 'not-caught'
      : unexpected.length ? 'caught-by-another-check'
        : unspent.length ? 'caught-without-one-of-the-declared-checks' : 'caught-as-declared');
  mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], control: mutation.expect.length === 0,
    anchorsUnique: true, expectedChecks: [...mutation.expect], expectedGuard: mutation.guard ?? null,
    observedGuards: guards, caughtBy: failed, unspent, verdict,
    ok: verdict === 'caught-as-declared' || verdict === 'clean-control', restored: restoredBytes.equals(before) });
}
Object.assign(MEASUREMENTS, { mutations });
record('eleven-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 11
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
record('every-mutation-restored-its-file-byte-for-byte',
  mutations.every((mutation) => mutation.restored === true), '引擎逐字节回到原样');
record('every-mutation-declares-why-it-exists',
  mutations.every((mutation) => typeof mutation.intent === 'string' && mutation.intent.trim().length > 0),
  `${mutations.length} 条意图记录在案`);
// The two guards are the task's own "hidden data" clause turned into code, so they
// have to be *observed* firing rather than asserted to exist: "the sweep went red"
// is not the same statement as "the guard that exists for this mistake is what fired".
for (const [code, when] of [['SENSITIVE_PUBLISH_REMOVALS_OVERLAP', '一个构造的删除区间被声明了两遍并错开一位'],
  ['SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED', '前向拼接比删除区间少抄了一个字']]) {
  record(`the-${code.replace('SENSITIVE_PUBLISH_', '').toLowerCase().replaceAll('_', '-')}`
    + '-guard-is-load-bearing-and-was-observed',
  observedGuards.has(code) && mutations.some((mutation) => mutation.expectedGuard === code
    && mutation.observedGuards.includes(code)),
  `${when}时 ${code} 真的响过`);
}
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => SAFE_MARKDOWN_GUARD_CODES.includes(guard)),
  `变异下观察到守卫码：${[...observedGuards].join('、') || '（无）'}`);
const afterSweep = harness('sweep');
record('the-sweep-is-green-once-the-engine-is-restored',
  afterSweep.status === 0 && JSON.parse(afterSweep.stdout).checks.every((check) => check.ok)
  && (JSON.parse(afterSweep.stdout).measurements.guardsRaised ?? []).length === 0,
  '没有给下一个读者留下红的产物，也没有留下会误响的守卫');

// --- bindings and limits --------------------------------------------------
// The sources the evidence is *about*.  The three JavaScript graders (this file and
// the two product tests that read the same documents) are deliberately absent: an
// evidence file that went stale whenever the way it is read was edited would be
// bound to the wrong thing, and the Python unit suite - which is part of what the
// engine is - stays bound.
const BOUND = [
  'python-core/desensitizer_core/publish/safe_markdown.py',
  'python-core/desensitizer_core/publish/__init__.py',
  'python-core/tests/test_safe_markdown.py',
  'desktop/shared/safe-markdown-contract.ts',
  'tools/review/safe_markdown_harness.py',
  'tools/review/export-safe-markdown-contracts.mjs',
  'tools/review/make-safe-markdown-fixtures.mjs',
  'contracts/publish/safe-markdown-v1.json',
  'contracts/publish/safe-markdown-report-v1.json',
  'contracts/publish/safe-markdown-document-v1.json',
  'tests/product/fixtures/safe-markdown-materials.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T07.1 的交付证据：安全 Markdown 版本 ' + SAFE_MARKDOWN_VERSION
  + '。扫描、删除与报告全部由 Python 引擎算出；TypeScript 侧只做词汇、形状与算术校验，它不清理任何文本。',
  '本层尚未接入 IPC，也还不是发布目录的一部分：它是 main 进程调用的库，`sanitize` 是给上层的唯一入口。'
  + '目录发布通道与落盘属 P07 后续任务——本板只保证"给它的文书会被清干净、清不干净就具名拒绝"。',
  '产物只带计数、指纹与坐标，**不带正文**：报告里没有"被删掉的原文"这个字段，'
  + '待清除项能装字的字段只有 `documentId`、`scheme` 与 `element`，后两个被钉成小写词表。'
  + '所以"当时删的是哪几个字"要拿原文按坐标与摘要回查才能回答，这是有意的取舍。',
  '「锚点／片段」与「查询串」不算引用资源：`#第一部分` 原样保留，但**带伪装**的同名写法一律拒绝——'
  + '可见形式与解析形式不同的路径，是没有人审过的路径。',
  '`..` 本身不是拒绝理由，离开 release 才是：`../assets/<某资产>.png` 从 `documents/<id>.md` 出发解析后仍在'
  + 'release 内，因此保留；绝对路径、盘符、UNC 共享与不在重建白名单里的扩展名一律拒绝。'
  + '这样区分是为了让"出界"与"扩展名不会被重建"两条理由各自可测，而不是混成一条"它有问题"。',
  '一遍扫描只在"读到的文本不再变化"时才算完成，所以跨构造拼出来的引用（例如标签被删后左右两半拼成 `http://`）'
  + '会在下一遍被处理。轮次上限 ' + pinnedContract.maxRounds + ' 轮，未收敛的文书被具名拒绝 '
  + '`SENSITIVE_PUBLISH_NOT_CONVERGED`，**不会**交出半清理的文本。',
  '两个守卫码（`REMOVALS_OVERLAP`、`SAFE_TEXT_CHANGED`）不由输入触发，'
  + '只能由本层自己的删除模型出错触发：它们由验收台的变异各证一次，而不是靠编造输入去够。',
  '夹具是合成的六份短文书（八类向量各一处、跨轮拼接一例、纯干净一例、两例未闭合、一例八层嵌套），'
  + '不是真实卷宗：本层验证的是清理与判据，不是识别质量。语料由 `make-safe-markdown-fixtures.mjs` '
  + '生成并被 `--check` 绑定。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} 条已知限制记录在案`);

const artifact = {
  schemaVersion: 1,
  task: 'T07.1',
  generatedAt: new Date().toISOString(),
  publishVersion: SAFE_MARKDOWN_VERSION,
  productionReady: false,
  syntheticOnly: true,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: sha256(canonical(safeMarkdownContract)),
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
// construct held would be a leak dressed as an explanation.  Measured against the
// fixture rather than against a list of remembered strings, so a corpus that grows
// is covered too.
const corpusTexts = fixture.cases.flatMap((entry) => entry.documents
  .map((document) => document.markdown).filter((markdown) => markdown.length >= 8));
const leaked = corpusTexts.filter((text) => serialised.includes(text));
record('the-artefact-carries-no-document-text',
  corpusTexts.length >= 6 && leaked.length === 0,
  leaked.length ? `产物里出现了夹具正文：${leaked.map((text) => text.slice(0, 8)).join('、')}…`
    : `夹具里 ${corpusTexts.length} 份文书正文没有一份出现在产物里：只带计数、指纹、坐标与行号`);
record('the-artefact-leaks-neither-a-path-nor-a-value',
  !DRIVE_LIKE.test(serialised) && !/\.runtime|node_modules/.test(serialised)
  && !serialised.includes(REPO_NAME),
  '相对路径、计数与指纹：盘符路径、本仓库目录名、构建目录与运行目录都搜不到，也没有正文');

// A check that does not explain itself is a comment, and the readers of this table
// are other programs: one line, non-empty, and short enough to stay a line.  It is
// recorded last so that the count it reports is the whole table - everything except
// itself, which is the one check it cannot read.
const shapeless = CHECKS.filter((check) => !check.detail.trim() || check.detail.includes('\n')
  || check.detail.length > 400);
record('every-check-explains-itself-in-one-line',
  CHECKS.length + 1 >= 50 && shapeless.length === 0,
  shapeless.length ? `自述不成形的检查：${shapeless.map((check) => check.id).join('、')}`
    : `连同本条共 ${CHECKS.length + 1} 条检查逐条自述：一行、非空、不超过 400 字`);

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'safe-markdown-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
