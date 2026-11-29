// Acceptance for the hand-written word rules (T06.6).
//
//   node tools/review/run-manual-acceptance.mjs
//
// The task's sentence is "finish the hand-written word rules, delivered and
// accepted: selecting across the whole text and across paragraph breaks, a
// paragraph map that stays faithful, a suggested token, three scopes, coordinates
// and impact across materials, rules stacking, overlaps not leaking, a state that
// survives stepping back and forth, and withdrawing one rule on its own - all
// passing their tests", and every clause of it is measured here against something
// other than the implementation that produced it.
//
// **The paragraph map is faithful** is measured twice, and neither half asks the
// panel.  The sweep splits the text with its own reader and checks the pieces tile
// it; this file re-derives every plan's paragraphs, every hit's segments and every
// selection's pages with the *TypeScript* arithmetic and compares them, value by
// value, with what Python computed - so "a selection sits in the paragraph it says
// it is in" is a statement about two independent readings agreeing rather than
// about one of them being self-consistent.
//
// **Overlaps do not leak** is measured as a refusal, not as a hope.  Half of a
// value is refused by name and the whole of it is reported as swallowed; and the
// shared contract is fed a table of falsified plans and drafts - a paragraph list
// with its blank line missing, a selection moved onto other words, a draft whose
// token pieces are not its hits - every one of which has to be refused.  A
// refinement nobody ever feeds a lie is a comment.
//
// **A withdrawal is one rule's** is measured as a mutation.  The rules-in-force
// fold is broken so a withdrawn rule keeps working, and the checks that say
// "nothing another rule has covered came back" are required to notice by name -
// so "withdrawing is a new record" is an observation rather than a promise.  The
// two guard codes (`HIT_NOT_REPLACED`, `PLAIN_TEXT_CHANGED`) are reached the same
// way, by breaking the draft's own splicing, because neither can be reached by any
// input.  The remaining mutations are declared in advance with the checks they are
// expected to break; the failing set has to be *exactly* the one named, and one
// control mutation rewrites a sentence of a docstring and must leave the sweep
// green.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_MANUAL_GUARD_CODES, SENSITIVE_MANUAL_SCOPE_LABELS, SENSITIVE_MANUAL_SCOPES,
  SENSITIVE_MANUAL_VERSION, manualHitSegments, manualPagesOf, manualParagraphsOf, manualReachOf,
  sensitiveManualContract, sensitiveManualDraftSchema, sensitiveManualJournalSchema,
  sensitiveManualPlanSchema,
} from '../../desktop/shared/manual-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T06.6');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const ENGINE = 'python-core/desensitizer_core/sensitive/manual.py';
const PANEL = 'desktop/renderer/src/ManualRulePanel.tsx';
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const harness = (command, input) => spawnSync(PYTHON, ['-B', 'tools/review/manual_harness.py', command],
  { cwd: REPO, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
const lastLine = (result) => (result.stderr || result.stdout).split('\n')
  .filter(Boolean).slice(-1).join(' ').replace(/[A-Za-z]:[\\/][^\s"')]*/g, '<path>');
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');
// One spelling for a value, so two objects are compared as *data* rather than as
// text.  `json.dumps(sort_keys=True)` on the Python side puts the keys of every
// object in alphabetical order, and a comparison of two `JSON.stringify` outputs
// would then disagree about two equal values whose keys were written in a different
// order - a check that went red because of how a document was printed rather than
// because of what it says.
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};

// --- the engine's own unit suite and sweep ---------------------------------
const unit = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
  '-p', 'test_sensitive_manual.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
record('the-engine-unit-suite-passes', unit.status === 0, lastLine(unit));

const sweepRun = harness('sweep');
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {} };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 25, `${sweep.checks?.length ?? 0} checks`);

// The fixture is bound: the corpus the sweep grades has to be what its generator
// produces, so a text edited by hand cannot pass as a fixture.
const fixtureRun = spawnSync(process.execPath, ['tools/review/make-manual-fixtures.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-fixture-is-what-its-generator-produces', fixtureRun.status === 0, lastLine(fixtureRun));

// --- the requests the two languages are handed -----------------------------
// Coordinates are found on the *requesting* side, one character at a time: the
// engine is not allowed to locate by search, and neither is the screen, so the only
// place a value's offset may come from a `find` is the caller that has to name one.
const fixture = JSON.parse(await readFile(join(REPO, 'tests/product/fixtures/manual-materials.json'), 'utf8'));
const materialText = (caseId, documentId) => fixture.cases.find((entry) => entry.caseId === caseId)
  .materials.find((material) => material.documentId === documentId).text;
const at = (text, needle, index = 0) => {
  let seen = -1;
  for (let from = text.indexOf(needle); from !== -1; from = text.indexOf(needle, from + 1)) {
    seen += 1;
    if (seen === index) return from;
  }
  throw new Error(`${needle} #${index} is not in the material`);
};
const span = (text, needle, index = 0) => {
  const start = at(text, needle, index);
  return { start, end: start + needle.length };
};
const ask = (documentId, range, categoryId, scope, token = null) => ({
  documentId, start: range.start, end: range.end, categoryId, scope, token,
});
const THIS = 'this-occurrence';
const AFTER = 'from-here-on';
const ALL = 'every-material';
const M1 = materialText('m1', 'm1');
const PHONE_FIRST = span(M1, '13800138000', 0);
const PHONE_SECOND = span(M1, '13800138000', 1);
const IDENTITY = span(M1, '110101198503050039');
const NAME = span(M1, '原告李四');
const ZHANG = span(M1, '张三', 0);
// The crossing case's selection: four characters that begin in the first paragraph and
// end in the second, so they straddle the newline between them.  Named here rather than
// hardcoded in the request, because "this selection crosses a break" is the property
// the case exists for and it has to be readable from the fixture.
const CROSSING = materialText('crossing', 'c1');
const CROSSED = { start: 4, end: 8 };
const OVERLAP = materialText('overlap', 'o1');

const REQUESTS = [
  // The three scopes, on the same words, in the same case: one occurrence here,
  // the one this material reaches from the anchor on, and every material's.
  { id: 'this-occurrence', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', PHONE_FIRST, 'phone', THIS) },
      { op: 'add', request: ask('m1', PHONE_FIRST, 'phone', THIS) }, { op: 'draft' }] },
  { id: 'from-here-on', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', PHONE_SECOND, 'phone', AFTER) },
      { op: 'add', request: ask('m1', PHONE_SECOND, 'phone', AFTER) }, { op: 'draft' }] },
  { id: 'every-material', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', PHONE_FIRST, 'phone', ALL) },
      { op: 'add', request: ask('m1', PHONE_FIRST, 'phone', ALL) }, { op: 'draft' }] },
  { id: 'every-unmarked', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', span(M1, '电话'), 'phone', 'every-unmarked') }] },
  // A selection that begins in one paragraph and ends in the next, and a selection
  // that already carries a token in this case.
  { id: 'across-paragraphs', case: 'crossing',
    steps: [{ op: 'plan', request: ask('c1', CROSSED, 'name', THIS) },
      { op: 'add', request: ask('c1', CROSSED, 'name', THIS) }, { op: 'draft' }] },
  { id: 'existing-token', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', IDENTITY, 'id_card', THIS) },
      { op: 'add', request: ask('m1', IDENTITY, 'id_card', THIS) }, { op: 'draft' }, { op: 'encode' }] },
  // Two rules, then one of them withdrawn: the second must keep redacting.
  { id: 'one-withdrawn', case: 'm1',
    steps: [{ op: 'add', request: ask('m1', ZHANG, 'name', ALL) },
      { op: 'add', request: ask('m1', NAME, 'name', THIS) },
      { op: 'revoke', ruleId: 'rule-000001' }, { op: 'draft' }, { op: 'encode' }] },
  // Two rules stacked and both standing, over three materials.
  { id: 'two-standing', case: 'm1',
    steps: [{ op: 'add', request: ask('m1', PHONE_FIRST, 'phone', ALL) },
      { op: 'add', request: ask('m1', NAME, 'name', THIS) }, { op: 'draft' }, { op: 'encode' }] },
  // The two refusals an input can reach that the corpus does not: a phrase that
  // occurs inside itself, and half of a value.
  { id: 'a-phrase-inside-itself', case: 'overlap',
    steps: [{ op: 'plan', request: ask('o1', span(OVERLAP, 'aa'), 'name', ALL) }] },
  { id: 'half-a-value', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', { start: IDENTITY.start, end: IDENTITY.start + 9 },
      'id_card', THIS) }] },
];
const answered = harness('plans', JSON.stringify({ requests: REQUESTS }));
const answeredOk = answered.status === 0;
const results = answeredOk ? JSON.parse(answered.stdout).results : [];
const stepOf = (id, op) => results.find((entry) => entry.id === id)?.results.find((step) => step.op === op);
const plans = results.flatMap((entry) => entry.results.filter((step) => step.plan)
  .map((step) => ({ id: entry.id, plan: step.plan })));
const drafts = results.flatMap((entry) => entry.results.filter((step) => step.draft)
  .map((step) => ({ id: entry.id, draft: step.draft })));
const encoded = results.flatMap((entry) => entry.results.filter((step) => step.journal)
  .map((step) => ({ id: entry.id, journal: step.journal })));
const refusedByInput = results.flatMap((entry) => entry.results.filter((step) => step.error)
  .map((step) => ({ id: entry.id, op: step.op, error: step.error })));

const brokenPlans = [];
for (const { id, plan } of plans) {
  const parsed = sensitiveManualPlanSchema.safeParse(plan);
  if (!parsed.success) brokenPlans.push(`${id}: ${parsed.error.issues[0]?.message}`);
}
const brokenDrafts = [];
for (const { id, draft } of drafts) {
  const parsed = sensitiveManualDraftSchema.safeParse(draft);
  if (!parsed.success) brokenDrafts.push(`${id}: ${parsed.error.issues[0]?.message}`);
}
record('every-plan-and-draft-the-engine-produced-satisfies-the-shared-contract',
  answeredOk && plans.length >= 6 && drafts.length >= 6
  && brokenPlans.length === 0 && brokenDrafts.length === 0,
  brokenPlans.length || brokenDrafts.length
    ? [...brokenPlans, ...brokenDrafts].join(' | ')
    : `${plans.length} 份计划与 ${drafts.length} 份草稿逐份通过共享契约；`
      + `${refusedByInput.length} 个请求具名拒绝：`
      + refusedByInput.map((entry) => `${entry.id}→${entry.error}`).join('、'));
Object.assign(MEASUREMENTS, {
  plansParsed: plans.length, draftsParsed: drafts.length, journalBytes: encoded.length,
  refusedByInput: Object.fromEntries(refusedByInput.map((entry) => [entry.id, entry.error])),
});

// --- the arithmetic, in both languages -------------------------------------
// The paragraphs, the segments and the pages are recomputed here from the material
// text and the plan's own coordinates - with the TypeScript functions the screen
// uses - and required to be what Python wrote.  This is the check that makes "the
// paragraph map is faithful" a comparison rather than a restatement: the same
// numbers arrived at by two readers, one of which cannot see the other's answer.
const mismatches = [];
let segmentsSeen = 0;
let paragraphsSeen = 0;
let multipageSelections = 0;
for (const { id, plan } of plans) {
  for (const material of plan.materials) {
    paragraphsSeen += material.paragraphs.length;
    const mine = manualParagraphsOf(material.text);
    // Compared as data, not as text: Python writes every object with its keys in
    // alphabetical order (`json.dumps(sort_keys=True)`), so two equal paragraph
    // lists printed by two languages disagree about the order of `index`,
    // `textStart` and `length`.  A red check here has to mean the numbers differ.
    if (canonical(mine) !== canonical(material.paragraphs))
      mismatches.push(`${id}/${material.documentId}: paragraphs`);
    if (mine.map((paragraph) => material.text.slice(paragraph.textStart,
      paragraph.textStart + paragraph.length)).join('\n') !== material.text)
      mismatches.push(`${id}/${material.documentId}: the paragraphs are not the text`);
    for (const hit of material.hits) {
      segmentsSeen += hit.segments.length;
      const pieces = manualHitSegments(material.paragraphs, hit.start, hit.end);
      if (canonical(pieces) !== canonical(hit.segments))
        mismatches.push(`${id}/${material.documentId}: segments of [${hit.start}, ${hit.end})`);
      if (material.text.slice(hit.start, hit.end) !== hit.text)
        mismatches.push(`${id}/${material.documentId}: the words at the hit's coordinates`);
      if (canonical(manualPagesOf(material.pages, hit.start, hit.end)) !== canonical(hit.pages))
        mismatches.push(`${id}/${material.documentId}: the pages of a hit`);
    }
    const selection = plan.selection;
    if (selection.documentId !== material.documentId) continue;
    if (selection.pages.length > 1) multipageSelections += 1;
    if (canonical(manualPagesOf(material.pages, selection.start, selection.end))
      !== canonical(selection.pages))
      mismatches.push(`${id}: the pages of the selection`);
    if (manualHitSegments(material.paragraphs, selection.start, selection.end).length
      !== selection.paragraphCount)
      mismatches.push(`${id}: the selection's paragraph count`);
  }
  // The reach, counted from the enumeration and compared with the engine's own
  // statistic - two numbers that must agree, computed by two languages.
  const reach = manualReachOf(plan);
  if (reach.total !== plan.stats.redactedCharacterCount)
    mismatches.push(`${id}: the reach counted from the enumeration`);
  if (reach.byMaterial.some((entry) => entry.characters
    !== (plan.byMaterial.find((row) => row.documentId === entry.documentId)?.redactedCharacterCount ?? -1)))
    mismatches.push(`${id}: the per-material reach`);
}
record('the-paragraphs-the-segments-and-the-pages-are-the-same-arithmetic-in-both-languages',
  answeredOk && mismatches.length === 0 && paragraphsSeen >= 8 && segmentsSeen >= 10,
  mismatches.length ? mismatches.join(' | ')
    : `${paragraphsSeen} 个段落、${segmentsSeen} 个分段、${multipageSelections} 个跨页选区`
      + '在两种语言里算出同一组数（段落的拼接还原全文、分段拼回命中、页由映射推出、'
      + '影响字数由枚举自身求和）');

// --- the selection that crosses a break ------------------------------------
// A selection across a paragraph break is the first clause of the task and it has a
// consequence a reader has to be able to see: one hit, more than one piece, the pieces
// drawn in the paragraphs they are named for, and the pieces rejoining to the
// material's own characters.  Measured here on the plan *this file* asked for, with the
// fixture read on this side - the sweep's own version of this claim is one reading, and
// the two are required to agree by the arithmetic check above.
const crossed = stepOf('across-paragraphs', 'plan').plan;
const crossedMaterial = crossed.materials[0];
const crossedHit = crossedMaterial.hits[0];
const breakIndex = CROSSING.indexOf('\n', CROSSED.start);
record('a-selection-across-a-paragraph-break-is-one-hit-in-several-pieces',
  crossed.selection.documentId === 'c1' && crossed.selection.paragraphCount === 2
  && breakIndex > CROSSED.start && breakIndex < CROSSED.end - 1
  && crossedHit.segments.length === 2
  && crossedHit.segments[0].paragraphIndex === crossedHit.firstParagraph
  && crossedHit.segments.at(-1).paragraphIndex === crossedHit.lastParagraph
  && crossedHit.segments[0].end === breakIndex && crossedHit.segments[1].start === breakIndex + 1
  && crossedHit.text === CROSSING.slice(CROSSED.start, CROSSED.end)
  && crossedHit.segments.map((segment) => CROSSING.slice(segment.start, segment.end)).join('\n')
    === crossedHit.text,
  `选区 [${CROSSED.start}, ${CROSSED.end}) 起于第 1 段、止于第 2 段（换行在第 ${breakIndex} 个字符），`
  + `于是这 ${CROSSED.end - CROSSED.start} 个字是**一个命中、两个分段**`
  + `（第 ${crossedHit.segments[0].paragraphIndex} 段与第 ${crossedHit.segments.at(-1).paragraphIndex} 段），`
  + '两个分段经那个换行拼回的材料原文与命中逐字相同（本侧读夹具核对，不是把计划抄一遍）');

// --- the three scopes are three enumerations -------------------------------
const scoped = Object.fromEntries(['this-occurrence', 'from-here-on', 'every-material']
  .map((id) => [id, plans.find((entry) => entry.id === id)]));
const scopeCounts = Object.fromEntries(Object.entries(scoped)
  .map(([id, entry]) => [id, entry ? entry.plan.hitCount : 0]));
const scopes = Object.entries(scoped);
record('the-three-scopes-are-three-different-reaches-of-the-same-words',
  scopes.every(([, entry]) => entry !== undefined)
  && scopeCounts[THIS] === 1
  && scopeCounts[AFTER] > scopeCounts[THIS] && scopeCounts[AFTER] <= 2
  && scopeCounts[ALL] > scopeCounts[AFTER]
  && scopes.every(([, entry]) => entry.plan.scopeLabel === SENSITIVE_MANUAL_SCOPE_LABELS[entry.plan.scope]),
  `同一段电话在三种范围下分别命中 ${scopeCounts[THIS]}／${scopeCounts[AFTER]}／${scopeCounts[ALL]} 处`
  + `（${scopes.map(([scope]) => SENSITIVE_MANUAL_SCOPE_LABELS[scope]).join('、')}）`);
Object.assign(MEASUREMENTS, { scopeHitCounts: scopeCounts });
const unmarked = stepOf('every-unmarked', 'plan')?.plan;
record('an-unmarked-supplement-reaches-other-materials', unmarked?.scope === 'every-unmarked'
  && unmarked.scopeLabel === SENSITIVE_MANUAL_SCOPE_LABELS['every-unmarked']
  && unmarked.hitCount === 4 && unmarked.affectedMaterialCount === 2,
  `${unmarked?.scopeLabel}：${unmarked?.affectedMaterialCount} 份材料，${unmarked?.hitCount} 处`);

// --- the impact across materials -------------------------------------------
const all = scoped[ALL].plan;
record('a-rule-that-reaches-other-materials-says-so-and-counts-each',
  all.affectedMaterialCount === 3 && all.stats.crossMaterial === true
  && all.crossMaterialHitCount === all.hitCount
  && all.byMaterial.length === 3
  && all.byMaterial.reduce((total, entry) => total + entry.hitCount, 0) === all.hitCount
  && all.byMaterial.every((entry) => entry.hitCount >= 1)
  && all.subsumed.length >= 1,
  `一条规则落到 ${all.affectedMaterialCount} 份材料、${all.hitCount} 处命中、`
  + `${all.stats.redactedCharacterCount} 字，逐材料 ${all.byMaterial.map((entry) => entry.hitCount).join('/')}，`
  + `另有 ${all.subsumed.length} 个既有实体被整段盖住`);

// --- a withdrawal is one rule's, and the draft is rebuilt ------------------
const withdrawn = stepOf('one-withdrawn', 'draft').draft;
const standing = stepOf('two-standing', 'draft').draft;
const stillThere = (draft, documentId, words) =>
  draft.documents.find((document) => document.documentId === documentId).text.includes(words);
record('withdrawing-one-rule-leaves-every-other-rule-and-word-exactly-as-it-was',
  withdrawn.rules.length === 2 && withdrawn.stats.inForceCount === 1
  && withdrawn.stats.revokedCount === 1 && withdrawn.stats.hitCount === 1
  && stillThere(withdrawn, 'm1', '张三') === true
  && stillThere(withdrawn, 'm1', '原告李四') === false
  && standing.stats.inForceCount === 2 && standing.stats.hitCount > withdrawn.stats.hitCount
  && standing.stats.revokedCount === 0,
  '撤销的是被点名的那一条：它的字回来了（张三），另一条盖住的字仍然不在（原告李四）；'
  + `两条同时在效时命中 ${standing.stats.hitCount} 处、撤销一条后 ${withdrawn.stats.hitCount} 处`);

// The draft is a function of the source and the rules in force, never of a previous
// draft: a token longer than the words it replaces makes the draft *longer* than the
// source, and that is a measurement rather than a bound.  An earlier version of the
// shared contract asserted the opposite (`draftLength <= sourceLength`), and this
// case falsified it - which is why the number is printed on the screen beside the
// source's own length.
const longer = drafts.filter((entry) => entry.draft.stats.draftLength
  > entry.draft.stats.sourceLength).map((entry) => `${entry.id}:${entry.draft.stats.sourceLength}`
    + `→${entry.draft.stats.draftLength}`);
record('a-token-may-be-longer-than-the-words-it-replaces-so-the-draft-may-grow',
  longer.length >= 1
  && drafts.every((entry) => sensitiveManualDraftSchema.safeParse(entry.draft).success)
  && drafts.some((entry) => entry.draft.stats.draftLength < entry.draft.stats.sourceLength),
  longer.length
    ? `代称比被替换的字更长时草稿会变长（${longer.join('、')}），比它更短时变短；`
      + '两个方向都出现过，契约只要求它是原文减命中加代称'
    : '没有草稿变长的例子，这条观察是空的');
Object.assign(MEASUREMENTS, {
  draftLengths: drafts.map((entry) => ({ id: entry.id,
    source: entry.draft.stats.sourceLength, draft: entry.draft.stats.draftLength })),
});

// --- the trail, encoded one way in both languages --------------------------
// The state a step change hands back is canonical bytes: sorted keys, no spaces,
// the same spelling every time, one terminating newline.  Python wrote them; here the
// parsed object is re-spelled by *this* side and required to come out byte for byte
// the same string, which is what makes "read it back and you have the same state" a
// check rather than a claim about one implementation.  The terminator is part of the
// bytes rather than a detail to be trimmed: `encode` is `_canonical(...) + '\n'`, so
// the respelling has to reproduce it and a state that dropped its last byte would be
// a different byte string.
const respelled = encoded.filter((entry) => `${canonical(JSON.parse(entry.journal))}\n`
  !== entry.journal);
const journalsParsed = encoded.filter((entry) =>
  sensitiveManualJournalSchema.safeParse(JSON.parse(entry.journal)).success);
record('the-state-is-spelled-one-way-in-both-languages',
  encoded.length >= 2 && respelled.length === 0 && journalsParsed.length === encoded.length,
  respelled.length ? `重拼不一致：${respelled.map((entry) => entry.id).join('、')}`
    : `${encoded.length} 份日记被本侧按（键排序、无空格）重拼，逐字节与引擎写出的一致，`
      + '并且逐份通过共享契约——所以换一步再回来读到的还是同一份状态');

// --- the shared contract refuses what is not true --------------------------
// One identity falsified at a time, each entry naming the thing it breaks.
const source = plans.find((entry) => entry.id === 'every-material').plan;
const crossingPlan = plans.find((entry) => entry.id === 'across-paragraphs').plan;
const existingPlan = plans.find((entry) => entry.id === 'every-material').plan;
const draft = drafts.find((entry) => entry.id === 'two-standing').draft;
const FALSIFIED = [
  ['a paragraph list whose blank paragraph is missing', source, (plan) => {
    plan.materials[0].paragraphs.splice(2, 1);
    plan.materials[0].paragraphs.forEach((paragraph, index) => { paragraph.index = index; });
  }],
  ['a paragraph that begins where the previous one did not end', source, (plan) => {
    plan.materials[0].paragraphs[3].textStart += 1;
  }],
  ['paragraphs in the wrong order', source, (plan) => {
    const list = plan.materials[0].paragraphs;
    [list[1], list[3]] = [list[3], list[1]];
  }],
  ['a selection whose length is not the distance between its ends', source, (plan) => {
    plan.selection.length += 1;
  }],
  ['a selection moved onto other words', source, (plan) => {
    plan.selection.start += 1;
    plan.selection.end += 1;
  }],
  ['a selection that reports a page its own map does not put it on', source, (plan) => {
    plan.selection.pages = [];
  }],
  ['a hit whose segments are not the pieces inside its paragraphs', source, (plan) => {
    plan.materials[0].hits[0].segments.pop();
  }],
  ['a hit that says it begins in a paragraph its segments do not name', source, (plan) => {
    plan.materials[0].hits[0].lastParagraph = 3;
  }],
  ['a hit that is not the material\'s words at its coordinates', source, (plan) => {
    plan.materials[0].hits[0].text = '13800138001';
  }],
  ['a page map that does not reach the end of the text', source, (plan) => {
    plan.materials[0].pages[1].start += 1;
  }],
  ['a cross-material count that is not the enumeration', source, (plan) => {
    plan.stats.crossMaterial = false;
  }],
  ['a per-material row that is not that material\'s hits', source, (plan) => {
    plan.byMaterial[0].hitCount += 1;
  }],
  ['a subsumed row that is not wholly inside a hit', source, (plan) => {
    plan.subsumed[0].start -= 1;
  }],
  ['a plan labelled with a scope it was not asked for', source, (plan) => {
    plan.scopeLabel = SENSITIVE_MANUAL_SCOPE_LABELS.ALL === plan.scopeLabel
      ? SENSITIVE_MANUAL_SCOPE_LABELS.THIS : SENSITIVE_MANUAL_SCOPE_LABELS.ALL;
  }],
  ['a key the layer does not have', existingPlan, (plan) => { plan.selection.rawValue = '13800138000'; }],
  // The draft's half.  Every one of these is a draft that looks like a finished
  // case while the words a rule claims are gone are still on the page.
  ['a draft whose token pieces are not its hits', draft, (draft) => {
    const document = draft.documents.find((entry) => entry.pieces.some((piece) => piece.kind === 'token'));
    const piece = document.pieces.find((entry) => entry.kind === 'token');
    piece.text = '【别的1】';
  }],
  ['a draft with a hit nothing replaced', draft, (draft) => {
    const document = draft.documents.find((entry) => entry.pieces.some((piece) => piece.kind === 'token'));
    const index = document.pieces.findIndex((piece) => piece.kind === 'token');
    document.text = document.pieces.filter((piece) => piece !== document.pieces[index])
      .map((piece) => piece.text).join('');
    document.pieces.splice(index, 1);
  }],
  ['a draft that redacts with a rule that is not in force', draft, (draft) => {
    draft.rules[0].inForce = false;
  }],
  ['a rule that both stands and was withdrawn', draft, (draft) => {
    draft.rules[0].revokedBy = 1;
  }],
  ['a draft that leaves a material out of its own account', draft, (draft) => {
    draft.byMaterial.splice(1, 1);
  }],
  ['a per-material count that is not that material\'s hits', draft, (draft) => {
    draft.byMaterial[0].hitCount += 1;
  }],
  ['a draft whose pieces do not read back as its text', draft, (draft) => {
    draft.documents[0].text += '。';
  }],
  ['a statistic that is not the sum of what it counts', draft, (draft) => {
    draft.stats.tokenCount += 1;
  }],
];
const uncaught = [];
for (const [name, subject, falsify] of FALSIFIED) {
  const copy = structuredClone(subject);
  falsify(copy);
  // Which contract the entry belongs to is the *subject* it is applied to, not a
  // word in its name: a falsification of the draft is handed to the draft's schema,
  // so a table entry cannot pass by being checked against the wrong document.
  const schema = subject === draft ? sensitiveManualDraftSchema : sensitiveManualPlanSchema;
  if (schema.safeParse(copy).success) uncaught.push(`${name}（${
    schema === sensitiveManualPlanSchema ? 'plan' : 'draft'}）`);
}
record('the-shared-contract-refuses-every-falsified-plan-and-draft',
  uncaught.length === 0 && FALSIFIED.length >= 20
  && sensitiveManualPlanSchema.safeParse(source).success
  && sensitiveManualPlanSchema.safeParse(crossingPlan).success
  && sensitiveManualDraftSchema.safeParse(draft).success,
  uncaught.length ? `没有被拒：${uncaught.join('、')}`
    : `${FALSIFIED.length} 种被咬坏的产物逐种被共享契约拒绝，同一批诚实产物被接受`);

// The refusals a caller can reach, named: the vocabulary is the layer's, and the
// two codes that are guards are declared as such rather than faked into reach.
const produced = new Set(refusedByInput.map((entry) => entry.error));
record('the-refusals-an-input-can-reach-are-named-by-this-layer\'s-own-vocabulary',
  produced.has('SENSITIVE_MANUAL_HITS_OVERLAP') && produced.has('SENSITIVE_MANUAL_ENTITY_PARTIAL')
  && [...produced].every((code) => sensitiveManualContract.codes.includes(code))
  && [...produced].every((code) => !SENSITIVE_MANUAL_GUARD_CODES.includes(code)),
  `输入能触发的拒绝逐条具名（${[...produced].join('、')}），且都不是守卫码`);

// --- the three copies of the contract --------------------------------------
const pin = JSON.parse(await readFile(join(REPO, 'contracts/review/manual-v1.json'), 'utf8'));
const engineContract = JSON.parse(execFileSync(PYTHON, ['-c',
  'import json,sys; sys.path.insert(0,"python-core");'
  + 'from desensitizer_core.sensitive import manual; print(json.dumps(manual.contract()))',
], { cwd: REPO, encoding: 'utf8' }));
const pinKeys = Object.keys(pin);
record('the-three-copies-of-the-contract-agree',
  pinKeys.length === 43 && pinKeys.every((key) =>
    JSON.stringify(pin[key]) === JSON.stringify(sensitiveManualContract[key])
    && JSON.stringify(pin[key]) === JSON.stringify(engineContract[key])),
  `引擎、TypeScript 与 contracts/review/manual-v1.json 在 ${pinKeys.length} 个键上一致`
  + `（其中 ${pinKeys.filter((key) => key.endsWith('Keys')).length} 个键元组）`);
record('the-guards-are-declared-and-are-not-input-refusals',
  JSON.stringify(pin.guardCodes) === JSON.stringify([...SENSITIVE_MANUAL_GUARD_CODES])
  && pin.guardCodes.every((code) => pin.codes.includes(code)) && pin.guardCodes.length === 2
  && pin.guardCodes.length < pin.codes.length,
  `${pin.guardCodes.length} 类守卫码声明在案、不由输入触发：${pin.guardCodes.join('、')}`
  + `（另有 ${pin.codes.length - pin.guardCodes.length} 类可由输入触发）`);
const exported = spawnSync(process.execPath, ['tools/review/export-manual-contracts.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-checked-in-schemas-are-fresh', exported.status === 0, lastLine(exported));

// --- the screen ------------------------------------------------------------
const panelSource = await readFile(join(REPO, PANEL), 'utf8');
record('the-screen-is-part-of-the-delivery-and-holds-no-state-of-its-own',
  panelSource.includes('SENSITIVE_MANUAL_SCOPE_LABELS')
  && SENSITIVE_MANUAL_SCOPES.every((scope) =>
    SENSITIVE_MANUAL_SCOPE_LABELS[scope].length > 0)
  && !/useState\s*\(/.test(panelSource) && !/useReducer\s*\(/.test(panelSource)
  && panelSource.includes('sensitiveManualPlanSchema') && panelSource.includes('sensitiveManualDraftSchema'),
  '三份范围标签来自共享的那一份声明；面板自己不留状态（因此换一步再回来没有可丢的东西），'
  + '并对两件产物先校验再作画');

// --- the declared mutations, one at a time, and one clean control -----------
// Each entry names the checks that must fail and *only* those: a declaration is a
// prediction, and an unspent one is as wrong as a missing one.  The sets below were
// measured once against this engine and are recorded here - the acceptance fails if
// a later change moves them, which is the point: a mutation whose blast radius
// changed is a mutation whose meaning changed.
const MUTATIONS = [
  { id: 'the-token-piece-carries-the-words-it-replaced',
    find: "                           'text': live[hit['ruleId']]['token']})",
    replace: "                           'text': hit['text']})",
    expect: ['no-well-formed-case-raises-a-guard'],
    guard: 'SENSITIVE_MANUAL_HIT_NOT_REPLACED' },
  { id: 'a-plain-stretch-eats-one-selected-character',
    find: "            pieces.append({'kind': 'plain', 'ruleId': None, 'text': text[cursor:hit['start']]})",
    replace: "            pieces.append({'kind': 'plain', 'ruleId': None, 'text': text[cursor:hit['start'] + 1]})",
    expect: ['no-well-formed-case-raises-a-guard'],
    guard: 'SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED' },
  { id: 'from-here-on-reaches-backwards',
    find: "                   if at >= request['start']]",
    replace: "                   if at >= 0]",
    expect: ['the-three-scopes-are-three-enumerations', 'the-measurement-is-not-vacuous'] },
  { id: 'the-empty-paragraph-stops-being-a-paragraph',
    find: "        if char == '\\n':",
    replace: "        if char == '\\n' and index > start:",
    expect: ['the-paragraphs-tile-the-text-and-the-page-map-tiles-it-too',
      'a-hits-segments-rejoin-to-the-hit',
      'the-empty-paragraph-is-a-paragraph-and-contributes-no-segment'] },
  { id: 'a-selection-may-not-cross-a-line-break',
    find: "            or text[start] == '\\n' or text[end - 1] == '\\n')",
    replace: "            or text[start] == '\\n' or text[end - 1] == '\\n'"
      + " or '\\n' in text[start:end - 1])",
    expect: ['a-cross-paragraph-selection-is-one-hit-with-two-segments',
      'the-empty-paragraph-is-a-paragraph-and-contributes-no-segment',
      'the-measurement-is-not-vacuous'] },
  { id: 'a-withdrawn-rule-keeps-working',
    find: "            del standing[rule_id]",
    replace: "            pass",
    expect: ['two-rules-may-not-cover-the-same-words-and-a-revoke-releases-them',
      'a-revoke-is-a-new-record-and-withdrawing-twice-is-refused',
      'revoking-one-rule-does-not-restore-what-another-has-since-covered',
      'every-input-refusal-is-producible'] },
  { id: 'the-value-digest-is-not-checked-against-the-words',
    find: "                        text[record['start']:record['end']]) != record['valueDigest']:",
    replace: "                        text[record['start']:record['end']]) is None:",
    expect: ['a-moved-rule-a-missing-material-and-a-gap-in-the-trail-are-refused-by-name',
      'every-input-refusal-is-producible'] },
  { id: 'the-existing-token-is-not-reused',
    find: "            if row[field] is not None and _same_value(row, category_id, text):",
    replace: "            if False:",
    expect: ['the-token-is-the-existing-name-or-minted-from-the-categorys-label'] },
  { id: 'a-sentence-of-a-docstring-is-rewritten-and-nothing-else',
    find: 'measured, not promised.',
    replace: 'measured, not merely promised.',
    expect: [] },
];
const MUTATION_INTENTS = {
  'the-token-piece-carries-the-words-it-replaced': '代称必须真的替换掉命中的字：'
  + '把代称写回原字，就是"这些字已经没了而草稿里还看得见"的反面，守卫码 HIT_NOT_REPLACED 为它准备——'
  + '守卫响在良构脚本上，失败的是"没有良构案件触发守卫"这条检查，且失败它的正是那个守卫码本身',
  'a-plain-stretch-eats-one-selected-character': '两条命中之间的文字一个字都不许动；'
  + '让朴素段多吃一个被选中的字符，就是"顺手多擦一点"的反面，守卫码 PLAIN_TEXT_CHANGED 为它准备——'
  + '同样地，被具名失败的是"没有良构案件触发守卫"，而实测到的守卫码就是它',
  'from-here-on-reaches-backwards': '「当前位置及后文」只能向前：'
  + '让它回收选区之前的同文，这个范围就成了「全部材料」的同义词',
  'the-empty-paragraph-stops-being-a-paragraph': '段落列表就是全文按换行切开的结果，空段落也算一段：'
  + '丢掉一段，后面每一段的起点都会挪位，而屏幕上的数字仍然合理',
  'a-selection-may-not-cross-a-line-break': '跨段框选是一次命中、按段切成多个分段：'
  + '拒绝任何含换行的选区，会把这条要求整个删掉',
  'a-withdrawn-rule-keeps-working': '撤销是追加一条记录、只让被点名的那一条失效：'
  + '让它继续参与拼接，被撤销的规则就会照常生效',
  'the-value-digest-is-not-checked-against-the-words': '规则记录了值的摘要，所以它不能被挪到别的字上：'
  + '不比对摘要，一条规则就能被悄悄搬到同长度的别的字上',
  'the-existing-token-is-not-reused': '同一个值在本案里只能有一个代称：'
  + '不沿用已有代称，同一个值就会被脱敏成两个名字，而两次都"看起来对"',
  'a-sentence-of-a-docstring-is-rewritten-and-nothing-else': '对照组：只改一句文档字符串，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
for (const mutation of MUTATIONS) {
  const path = join(REPO, mutation.file ?? ENGINE);
  const before = await readFile(path);
  const text = before.toString('utf8');
  if (text.split(mutation.find).length - 1 !== 1) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file ?? ENGINE,
      control: mutation.expect.length === 0, anchorsUnique: false, expectedChecks: [...mutation.expect],
      expectedGuard: mutation.guard ?? null, observedGuards: [], caughtBy: [], unspent: [],
      verdict: 'anchor-not-unique', ok: false, restored: false });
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
  mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file ?? ENGINE,
    control: mutation.expect.length === 0, anchorsUnique: true, expectedChecks: [...mutation.expect],
    expectedGuard: mutation.guard ?? null, observedGuards: guards, caughtBy: failed, unspent, verdict,
    ok: verdict === 'caught-as-declared' || verdict === 'clean-control',
    restored: restoredBytes.equals(before) });
}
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
record('every-mutation-restored-its-file-byte-for-byte',
  mutations.every((mutation) => mutation.restored === true), '引擎逐字节回到原样');
record('every-mutation-declares-why-it-exists',
  mutations.every((mutation) => typeof mutation.intent === 'string' && mutation.intent.trim().length > 0),
  `${mutations.length} 条意图记录在案`);
// The two guards are the task's headline prohibition turned into code, so they have
// to be *observed* firing rather than asserted to exist: "the sweep went red" is not
// the same statement as "the guard that exists for this mistake is what fired".
for (const [code, when] of [['SENSITIVE_MANUAL_HIT_NOT_REPLACED', '代称被写回原字'],
  ['SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED', '朴素段多吃了一个字符']]) {
  record(`the-${code.replace('SENSITIVE_MANUAL_', '').toLowerCase().replaceAll('_', '-')}`
    + '-guard-is-load-bearing-and-was-observed',
  observedGuards.has(code) && mutations.some((mutation) => mutation.expectedGuard === code
    && mutation.observedGuards.includes(code)),
  `${when}时 ${code} 真的响过`);
}
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => SENSITIVE_MANUAL_GUARD_CODES.includes(guard)),
  `变异下观察到守卫码：${[...observedGuards].join('、')}`);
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
  'python-core/desensitizer_core/sensitive/manual.py',
  'python-core/tests/test_sensitive_manual.py',
  'desktop/shared/manual-contract.ts',
  'tools/review/manual_harness.py',
  'tools/review/export-manual-contracts.mjs',
  'tools/review/make-manual-fixtures.mjs',
  'contracts/review/manual-v1.json',
  'contracts/review/manual-plan-v1.json',
  'contracts/review/manual-draft-v1.json',
  'tests/product/fixtures/manual-materials.json',
  'desktop/renderer/src/ManualRulePanel.tsx',
  'desktop/renderer/src/manual.css',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T06.6 的交付证据：手工规则版本 ' + SENSITIVE_MANUAL_VERSION
  + '。坐标、命中与草稿由 Python 引擎算出，渲染进程只做词汇、形状与算术校验；它不写任何规则。',
  '本验收台直接调用 Python 引擎。P06 后的步骤 03 通过 IPC 把人工计划、应用和撤销交给主进程写入案件。'
  + '入口、重启后回读和最终导出另由产品窗口回归验证。',
  '规则记录的是坐标与摘要，**不是字**：日记里只有 `documentId`／`start`／`end`、每案盐下的 `valueDigest` '
  + '与命中集的 `hitDigest`，所以「这条规则当时选的是哪几个字」要拿原文去比对摘要才能回答。'
  + '命中项（计划与草稿里的 `hits`）带着它盖住的那段字，好让读者把坐标和字对上——两者的取舍不同，'
  + '凡是把命中项也当作"不含正文的产物"往外带的用法，都会把原文一起带出去。',
  '「当前位置及后文」「全部材料」按原文同词计数。「全案未识别处」排除已有标记，'
  + '对律师指定的短中文姓名也匹配字间换行。每次计划列出实际命中和逐材料计数。',
  '跨材料命中按材料 ID 与原文坐标记录。`crossMaterialHitCount` 在只有一份材料的案子里等于命中数而不是零'
  + '——它说的是"这些命中都是跨材料范围枚举出来的"，不是"它们跨了几份材料"；'
  + '要读跨没跨，看 `stats.crossMaterial`（受影响材料数是否大于一）。',
  '重叠有两层：与既有实体部分重叠一律具名拒绝 `ENTITY_PARTIAL`（只遮一半，剩下的仍是那个值），'
  + '整段包住则允许并记在 `subsumed` 里；同一条规则的命中互相重叠（短语出现在它自己里面）拒绝 '
  + '`HITS_OVERLAP`，因为先拼接哪一处不可发明。两条规则覆盖同一段文字拒绝 `RULE_OVERLAP`。',
  '草稿是从原文与在效规则**重算**出来的，不是上一份草稿改出来的：所以撤销一条规则时，'
  + '别条规则已经盖住的字不会"复活"。代价是每次拼接都要重扫全部命中，好处是"撤销不恢复后来被覆盖的内容"'
  + '这条性质由构造保证，而不是靠拼接顺序正确。',
  '代称可以比被它替换的字更长（`【姓名1】` 五个字换掉 `张三` 两个字），所以草稿可能比原文**长**。'
  + '共享契约里曾经有"草稿不长于原文"这条断言，被本板的跨段用例证伪并删除——'
  + '两个长度都印在屏幕上并排给读者看，就是为了让人自己看出方向，而不是从一个上界去推。',
  '选中的字不得起止于换行，但可以**跨**换行；跨段选区是一次命中、按段切成多个分段，'
  + '分段靠之间的换行重新拼回选区。空段落也算段落（列表就是全文按换行切开的结果），'
  + '但它不贡献任何分段——所以跨一个空行的选区是两个分段而不是三个。',
  '两个守卫码（`HIT_NOT_REPLACED`、`PLAIN_TEXT_CHANGED`）不由输入触发，只能由本层自己的拼接出错触发：'
  + '它们由验收台的变异各证一次，而不是靠编造输入去够。',
  '夹具是合成的三段文书（含空段落、重复电话、身份证号与自重叠短语），不是真实卷宗：'
  + '本层验证的是坐标、枚举与拼接，不是识别质量。语料由 `make-manual-fixtures.mjs` 生成并被 `--check` 绑定。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} 条已知限制记录在案`);
const artifact = {
  schemaVersion: 1,
  task: 'T06.6',
  generatedAt: new Date().toISOString(),
  manualVersion: SENSITIVE_MANUAL_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  productionReady: false,
  syntheticOnly: true,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: createHash('sha256').update(JSON.stringify(sensitiveManualContract)).digest('hex'),
  sourceSha256, knownLimitations,
};
const serialised = JSON.stringify(artifact);
// The corpus really does carry text, and every piece of it long enough to be a value
// has to be absent from the evidence: a detail that quotes the words a rule was drawn
// over would be a leak dressed as an explanation, and it is exactly the sort of detail
// a check's own author writes without noticing.  Measured against the fixture rather
// than against a list of remembered strings, so a corpus that grows is covered too.
const corpusTexts = [];
const walkFixture = (node) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(walkFixture); return; }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'text' && typeof value === 'string' && value.length >= 6) corpusTexts.push(value);
    walkFixture(value);
  }
};
walkFixture(fixture);
const leaked = corpusTexts.filter((text) => serialised.includes(text));
record('the-artefact-carries-no-document-text',
  corpusTexts.length >= 4 && leaked.length === 0,
  leaked.length ? `产物里出现了夹具正文：${leaked.map((text) => text.slice(0, 8)).join('、')}…`
    : `夹具里 ${corpusTexts.length} 段正文（每段 ≥ 6 字）没有一段出现在产物里：`
      + '只带计数、指纹、坐标与行号');
record('the-artefact-leaks-neither-a-path-nor-a-value',
  !/[A-Za-z]:[\\/]/.test(serialised) && !/\.runtime|node_modules/.test(serialised)
  && !serialised.includes('110101198503050039') && !serialised.includes('13800138000'),
  '相对路径、计数与指纹，没有绝对路径、没有正文、没有当事人号码');
// A check that does not explain itself is a comment, and the readers of this table are
// other programs: one line, non-empty, and short enough to stay a line.  Measured here
// rather than left to the graders downstream, so a detail built out of a stray quote
// fails where it was written instead of in a test about something else.
const shapeless = CHECKS.filter((check) => !check.detail.trim() || check.detail.includes('\n')
  || check.detail.length > 400);
record('every-check-explains-itself-in-one-line',
  CHECKS.length >= 50 && shapeless.length === 0,
  shapeless.length ? `自述不成形的检查：${shapeless.map((check) => check.id).join('、')}`
    : `${CHECKS.length} 条检查逐条自述：一行、非空、不超过 400 字`);

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'manual-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
