// The hand-written word rules (`sensitive-manual-v1`) as a contract a renderer can
// trust: which characters a rule was drawn over, how many paragraphs and pages that
// selection touches, what token replaces each hit, and what the draft is made of.
//
// The assertions are of three kinds, on purpose.  Some run the engine over the
// synthetic corpus and require the *renderer's* copy of the contract to accept every
// plan and every draft it produced - that is what makes "the panel shows what the
// engine measured" a measurement rather than a comment.  Some feed falsified plans
// and drafts to the schemas, because an identity only ever checked against correct
// input is not known to be enforced at all: `superRefine` would have to be
// *falsified* before anyone could claim it does something.  And some recompute the
// paragraph map, the hit segments, the pages and the reach with the renderer's own
// arithmetic and compare them value by value with what Python wrote - so "a selection
// sits in the paragraph it says it is in" is a statement about two independent
// readings agreeing rather than about one of them being self-consistent.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  SENSITIVE_MANUAL_BY_MATERIAL_KEYS, SENSITIVE_MANUAL_DRAFT_KEYS,
  SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS, SENSITIVE_MANUAL_DRAFT_HIT_KEYS,
  SENSITIVE_MANUAL_DRAFT_RULE_KEYS, SENSITIVE_MANUAL_DRAFT_STATS_KEYS,
  SENSITIVE_MANUAL_GUARD_CODES, SENSITIVE_MANUAL_HIT_KEYS,
  SENSITIVE_MANUAL_JOURNAL_KEYS, SENSITIVE_MANUAL_MATERIAL_KEYS,
  SENSITIVE_MANUAL_PARAGRAPH_KEYS, SENSITIVE_MANUAL_PIECE_KEYS,
  SENSITIVE_MANUAL_PLAN_KEYS, SENSITIVE_MANUAL_PLAN_STATS_KEYS,
  SENSITIVE_MANUAL_RECORD_KEYS, SENSITIVE_MANUAL_SCOPES,
  SENSITIVE_MANUAL_SCOPE_LABELS, SENSITIVE_MANUAL_SEGMENT_KEYS,
  SENSITIVE_MANUAL_SELECTION_KEYS, SENSITIVE_MANUAL_SUBSUMED_KEYS, SENSITIVE_MANUAL_TOKEN_KEYS,
  SENSITIVE_MANUAL_VERSION, manualHitSegments, manualPagesOf, manualParagraphsOf,
  manualPlainOf, manualReachOf, sensitiveManualContract, sensitiveManualContractSchema,
  sensitiveManualDraftSchema, sensitiveManualJournalSchema, sensitiveManualMessages,
  sensitiveManualPlanSchema,
} from '../../desktop/shared/manual-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/review/manual-v1.json');

// One call carries every script, so the cross-language comparison costs one process
// rather than one per scenario.
function engine(requests) {
  const result = spawnSync(python, ['-B', 'tools/review/manual_harness.py', 'plans'],
    { cwd: root, input: JSON.stringify({ requests }), encoding: 'utf8', windowsHide: true,
      maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).results;
}

function contract() {
  const result = spawnSync(python, ['-B', 'tools/review/manual_harness.py', 'contract'],
    { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

// Coordinates are found on the *requesting* side, one character at a time: the engine
// is not allowed to locate by search, so the only place a value's offset may come
// from is the caller that has to name one.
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

const FIXTURE_CASES = JSON.parse(await readFile(
  join(root, 'tests/product/fixtures/manual-materials.json'), 'utf8')).cases;
const MATERIALS_OF = (caseId) => FIXTURE_CASES.find((entry) => entry.caseId === caseId).materials;
const M1 = MATERIALS_OF('m1').find((material) => material.documentId === 'm1').text;
const PHONE_FIRST = span(M1, '13800138000', 0);
const PHONE_SECOND = span(M1, '13800138000', 1);
const IDENTITY = span(M1, '110101198503050039');
const NAME = span(M1, '原告李四');
const ZHANG = span(M1, '张三', 0);

const UNICODE_TEXT = '𠮷甲\n🙂甲\n🙂甲';
const UNICODE_REQUEST = ask('u1', { start: 3, end: 5 }, 'name', ALL);
const REQUESTS = [
  { id: 'unicode', materials: [{ documentId: 'u1', text: UNICODE_TEXT }], steps: [
    { op: 'plan', request: UNICODE_REQUEST }, { op: 'add', request: UNICODE_REQUEST },
    { op: 'draft' }, { op: 'revoke', ruleId: 'rule-000001' }, { op: 'draft' }] },
  // The three scopes over the same words, then a selection that crosses a paragraph
  // break, then two rules of which one is later withdrawn.
  { id: 'this', case: 'm1', steps: [{ op: 'plan', request: ask('m1', PHONE_FIRST, 'phone', THIS) },
    { op: 'add', request: ask('m1', PHONE_FIRST, 'phone', THIS) }, { op: 'draft' }, { op: 'encode' }] },
  { id: 'after', case: 'm1', steps: [{ op: 'plan', request: ask('m1', PHONE_SECOND, 'phone', AFTER) },
    { op: 'add', request: ask('m1', PHONE_SECOND, 'phone', AFTER) }, { op: 'draft' }] },
  { id: 'all', case: 'm1', steps: [{ op: 'plan', request: ask('m1', PHONE_FIRST, 'phone', ALL) },
    { op: 'add', request: ask('m1', PHONE_FIRST, 'phone', ALL) }, { op: 'draft' }, { op: 'encode' }] },
  { id: 'across', case: 'crossing',
    steps: [{ op: 'plan', request: ask('c1', { start: 4, end: 8 }, 'name', THIS) },
      { op: 'add', request: ask('c1', { start: 4, end: 8 }, 'name', THIS) }, { op: 'draft' }] },
  { id: 'identity', case: 'm1', steps: [{ op: 'plan', request: ask('m1', IDENTITY, 'id_card', THIS) },
    { op: 'add', request: ask('m1', IDENTITY, 'id_card', THIS) }, { op: 'draft' }] },
  { id: 'withdrawn', case: 'm1', steps: [{ op: 'add', request: ask('m1', ZHANG, 'name', ALL) },
    { op: 'add', request: ask('m1', NAME, 'name', THIS) },
    { op: 'revoke', ruleId: 'rule-000001' }, { op: 'draft' }, { op: 'encode' }] },
  // One per refusal an input can reach, so the vocabulary travels between the two
  // languages rather than being a list both files merely name.
  { id: 'a-phrase-inside-itself', case: 'overlap',
    steps: [{ op: 'plan', request: ask('o1', span('序号 aaa 已核对。', 'aa'), 'name', ALL) }] },
  { id: 'half-a-value', case: 'm1',
    steps: [{ op: 'plan', request: ask('m1', { start: IDENTITY.start, end: IDENTITY.start + 9 },
      'id_card', THIS) }] },
];
const ANSWERS = engine(REQUESTS);
const PLANS = ANSWERS.flatMap((answer) => answer.results.filter((step) => step.plan)
  .map((step) => ({ id: answer.id, plan: step.plan })));
const DRAFTS = ANSWERS.flatMap((answer) => answer.results.filter((step) => step.draft)
  .map((step) => ({ id: answer.id, draft: step.draft })));
const JOURNALS = ANSWERS.flatMap((answer) => answer.results.filter((step) => step.journal)
  .map((step) => ({ id: answer.id, journal: step.journal })));
const planOf = (id) => PLANS.find((entry) => entry.id === id).plan;
const draftOf = (id) => DRAFTS.find((entry) => entry.id === id).draft;

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const parsed = sensitiveManualContractSchema.safeParse(sensitiveManualContract);
  assert.equal(parsed.success, true, parsed.success ? '' : String(parsed.error.issues[0]?.message));
  assert.deepEqual(pin, JSON.parse(JSON.stringify(sensitiveManualContract)));
  const theirs = contract();
  const keys = Object.keys(pin);
  assert.equal(keys.length, 43, 'the pin carries every key the two implementations name');
  for (const key of keys) assert.deepEqual(pin[key], theirs[key], `the engine disagrees about ${key}`);
  assert.equal(pin.manualVersion, SENSITIVE_MANUAL_VERSION);
  for (const key of keys.filter((name) => name.endsWith('Keys')))
    assert.ok(Array.isArray(pin[key]) && pin[key].length > 0, `${key} must list real keys`);
  // The three scopes are three enumerations, and their order is the order the panel
  // shows them in - pinned as a literal rather than derived from the module.
  assert.deepEqual(pin.scopes, ['this-occurrence', 'from-here-on', 'every-material', 'every-unmarked']);
  assert.deepEqual(pin.scopes, [...SENSITIVE_MANUAL_SCOPES]);
  assert.deepEqual(pin.scopeLabels, SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope]));
  assert.notEqual(pin.thisScope, pin.afterScope);
  assert.notEqual(pin.afterScope, pin.allScope);
});

test('the pin is a rule, not a description of itself', () => {
  const contract = sensitiveManualContractSchema.parse(sensitiveManualContract);
  // Shapes a corrected-looking pin must still be refused for: a missing scope, a
  // guard list that is not the declared one, a vocabulary in which every refusal is
  // a guard - which would make "no well-formed case raises one" say nothing - a
  // selection bound widened to the point of being no bound, and a key tuple with a
  // key the schema does not actually require.
  for (const broken of [
    { ...sensitiveManualContract, scopes: contract.scopes.slice(1) },
    { ...sensitiveManualContract, scopes: [...contract.scopes, 'from-here-on'] },
    { ...sensitiveManualContract, scopeLabels: contract.scopeLabels.slice(1) },
    { ...sensitiveManualContract, guardCodes: contract.guardCodes.slice(1) },
    { ...sensitiveManualContract, guardCodes: [...contract.codes] },
    { ...sensitiveManualContract, codes: contract.codes.slice(1) },
    { ...sensitiveManualContract, recordKinds: ['add'] },
    { ...sensitiveManualContract, maxSelectionLength: 0 },
    { ...sensitiveManualContract, selectionKeys: [...contract.selectionKeys, 'rawValue'] },
    { ...sensitiveManualContract, selectionKeys: contract.selectionKeys.slice(1) },
    { ...sensitiveManualContract, manualVersion: 'sensitive-manual-v2' },
    { ...sensitiveManualContract, tokenPattern: '^【.*】$' },
  ]) assert.equal(sensitiveManualContractSchema.safeParse(broken).success, false,
    `the pin must refuse ${JSON.stringify(broken).slice(0, 60)}`);
  assert.equal(contract.guardCodes.length, 2);
  assert.deepEqual(contract.guardCodes, [...SENSITIVE_MANUAL_GUARD_CODES]);
  // The selection bound is the length a *selection* may have, and the layer's own
  // arithmetic is what makes it checkable rather than decorative.
  assert.equal(contract.maxSelectionLength, 200);
});

test('every refusal has a name, and the guards are not input refusals', () => {
  const codes = Object.keys(sensitiveManualMessages);
  assert.ok(codes.length >= 12, `${codes.length} refusals`);
  for (const code of codes) {
    assert.match(code, /^SENSITIVE_MANUAL_[A-Z_]+$/, code);
    assert.ok(sensitiveManualMessages[code].trim().length > 0, `${code} must explain itself`);
  }
  for (const guard of SENSITIVE_MANUAL_GUARD_CODES) assert.ok(codes.includes(guard), guard);
  // The two the task names, in this layer's words: the token did not replace the hit,
  // and a stretch between two hits changed.
  assert.ok(SENSITIVE_MANUAL_GUARD_CODES.includes('SENSITIVE_MANUAL_HIT_NOT_REPLACED'));
  assert.ok(SENSITIVE_MANUAL_GUARD_CODES.includes('SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED'));
  assert.notEqual(sensitiveManualMessages.SENSITIVE_MANUAL_HIT_NOT_REPLACED,
    sensitiveManualMessages.SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED);
  // The refusals an input actually reached, named by this layer's own vocabulary and
  // never by a guard code: a guard cannot be produced by a request.
  const reached = new Set(ANSWERS.flatMap((answer) => answer.results
    .filter((step) => step.error).map((step) => step.error)));
  assert.ok(reached.has('SENSITIVE_MANUAL_HITS_OVERLAP'), [...reached].join(','));
  assert.ok(reached.has('SENSITIVE_MANUAL_ENTITY_PARTIAL'), [...reached].join(','));
  for (const code of reached) {
    assert.ok(codes.includes(code), code);
    assert.equal(SENSITIVE_MANUAL_GUARD_CODES.includes(code), false, `${code} must not be a guard`);
  }
});

test('every plan and every draft the engine produced satisfies the renderer\'s schema', () => {
  assert.ok(PLANS.length >= 5 && DRAFTS.length >= 4, `${PLANS.length} plans, ${DRAFTS.length} drafts`);
  for (const { id, plan } of PLANS) {
    const parsed = sensitiveManualPlanSchema.safeParse(plan);
    assert.equal(parsed.success, true, `${id}: ${parsed.success ? '' : String(parsed.error.issues[0]?.message)}`);
  }
  for (const { id, draft } of DRAFTS) {
    const parsed = sensitiveManualDraftSchema.safeParse(draft);
    assert.equal(parsed.success, true, `${id}: ${parsed.success ? '' : String(parsed.error.issues[0]?.message)}`);
  }
  // The state a step change hands back is read by the journal's own schema, so "read
  // it back and you have the same state" is enforced by the shared layer too.
  assert.ok(JOURNALS.length >= 2);
  for (const { id, journal } of JOURNALS) {
    const parsed = sensitiveManualJournalSchema.safeParse(JSON.parse(journal));
    assert.equal(parsed.success, true, `${id}: ${parsed.success ? '' : String(parsed.error.issues[0]?.message)}`);
  }
});

test('the shared layer refuses a plan or a draft that lies', () => {
  const source = planOf('all');
  const crossing = planOf('across');
  const draft = draftOf('withdrawn');
  const FALSIFIED = [
    // A paragraph list that is not the text split on its newlines, and a list whose
    // pieces do not tile it: the map is what every other coordinate is read against.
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
    ['a selection whose paragraph count is not how many it touches', source, (plan) => {
      plan.selection.paragraphCount += 1;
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
    ['a material the plan carried but never reached', source, (plan) => {
      plan.materials[0].hits = [];
      plan.affectedMaterialCount -= 1;
      plan.hitCount -= 1;
      plan.crossMaterialHitCount -= 1;
    }],
    ['a plan labelled with a scope it was not asked for', source, (plan) => {
      plan.scopeLabel = plan.scopeLabel === SENSITIVE_MANUAL_SCOPE_LABELS['every-material']
        ? SENSITIVE_MANUAL_SCOPE_LABELS['this-occurrence'] : SENSITIVE_MANUAL_SCOPE_LABELS['every-material'];
    }],
    ['a key the layer does not have', source, (plan) => {
      plan.selection.rawValue = '13800138000';
    }],
    // The draft's half.  Each of these is a draft that looks like a finished case
    // while the words a rule claims are gone are still on the page.
    ['a draft whose token pieces are not its hits', draft, (value) => {
      const document = value.documents.find((entry) => entry.pieces.some((piece) => piece.kind === 'token'));
      document.pieces.find((entry) => entry.kind === 'token').text = '【别的1】';
    }],
    ['a draft with a hit nothing replaced', draft, (value) => {
      const document = value.documents.find((entry) => entry.pieces.some((piece) => piece.kind === 'token'));
      const index = document.pieces.findIndex((entry) => entry.kind === 'token');
      document.text = document.pieces.filter((entry) => entry !== document.pieces[index])
        .map((entry) => entry.text).join('');
      document.pieces.splice(index, 1);
    }],
    ['a draft that redacts with a rule that is not in force', draft, (value) => {
      value.rules.find((rule) => rule.inForce).inForce = false;
    }],
    ['a rule that both stands and was withdrawn', draft, (value) => {
      value.rules.find((rule) => rule.revokedBy !== null).inForce = true;
    }],
    ['a draft that leaves a material out of its own account', draft, (value) => {
      value.byMaterial.splice(1, 1);
    }],
    ['a per-material count that is not that material\'s hits', draft, (value) => {
      value.byMaterial[0].hitCount += 1;
    }],
    ['a draft whose pieces do not read back as its text', draft, (value) => {
      value.documents[0].text += '。';
    }],
    ['a statistic that is not the sum of what it counts', draft, (value) => {
      value.stats.tokenCount += 1;
    }],
  ];
  const uncaught = [];
  for (const [name, subject, falsify] of FALSIFIED) {
    const copy = structuredClone(subject);
    falsify(copy);
    // Which contract an entry belongs to is the *subject* it is applied to, not a
    // word in its name: a falsification of the draft is handed to the draft's schema,
    // so an entry cannot pass by being checked against the wrong document.
    const schema = subject === draft ? sensitiveManualDraftSchema : sensitiveManualPlanSchema;
    if (schema.safeParse(copy).success) uncaught.push(`${name}（${schema === sensitiveManualPlanSchema ? 'plan' : 'draft'}）`);
  }
  assert.deepEqual(uncaught, [], `没有被拒：${uncaught.join('、')}`);
  assert.ok(FALSIFIED.length >= 20, `${FALSIFIED.length} falsifications`);
  // And the honest documents of the same shapes are accepted, so the table above is
  // not simply a schema that refuses everything.
  assert.equal(sensitiveManualPlanSchema.safeParse(source).success, true);
  assert.equal(sensitiveManualPlanSchema.safeParse(crossing).success, true);
  assert.equal(sensitiveManualDraftSchema.safeParse(draft).success, true);
});

test('the paragraph map, the segments, the pages and the reach are one arithmetic in both languages', () => {
  // The same numbers arrived at by two readers, one of which cannot see the other's
  // answer.  Compared as data rather than as text: Python prints every object with
  // its keys in alphabetical order, so two equal paragraph lists printed by two
  // languages disagree about the order of `index`, `textStart` and `length`.
  const canonical = (value) => {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value !== null && typeof value === 'object')
      return `{${Object.keys(value).sort()
        .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
    return JSON.stringify(value);
  };
  let paragraphs = 0;
  let segments = 0;
  for (const { id, plan } of PLANS) {
    for (const material of plan.materials) {
      paragraphs += material.paragraphs.length;
      const mine = manualParagraphsOf(material.text);
      assert.equal(canonical(mine), canonical(material.paragraphs), `${id}/${material.documentId}`);
      assert.equal(mine.map((paragraph) => Array.from(material.text).slice(paragraph.textStart,
        paragraph.textStart + paragraph.length).join('')).join('\n'), material.text,
        `${id}/${material.documentId}: the paragraphs rejoin to the text`);
      for (const hit of material.hits) {
        segments += hit.segments.length;
        assert.equal(canonical(manualHitSegments(material.paragraphs, hit.start, hit.end)),
          canonical(hit.segments), `${id}/${material.documentId}: segments of [${hit.start}, ${hit.end})`);
        assert.equal(Array.from(material.text).slice(hit.start, hit.end).join(''), hit.text, `${id}: the words at the hit`);
        assert.equal(canonical(manualPagesOf(material.pages, hit.start, hit.end)), canonical(hit.pages), id);
      }
      const selection = plan.selection;
      if (selection.documentId !== material.documentId) continue;
      assert.equal(selection.end - selection.start, selection.length, id);
      assert.equal(Array.from(material.text).slice(selection.start, selection.end).join(''), selection.text, id);
      assert.equal(canonical(manualPagesOf(material.pages, selection.start, selection.end)),
        canonical(selection.pages), `${id}: the pages of the selection`);
      assert.equal(manualHitSegments(material.paragraphs, selection.start, selection.end).length,
        selection.paragraphCount, `${id}: the selection's paragraph count`);
    }
    // The reach, counted from the enumeration and compared with the engine's own
    // statistic - two numbers computed by two languages.
    const reach = manualReachOf(plan);
    assert.equal(reach.total, plan.stats.redactedCharacterCount, id);
    for (const row of reach.byMaterial)
      assert.equal(row.characters, plan.byMaterial.find((entry) => entry.documentId === row.documentId)
        ?.redactedCharacterCount, `${id}/${row.documentId}`);
  }
  assert.ok(paragraphs >= 8 && segments >= 6, `${paragraphs} paragraphs, ${segments} segments`);
});

test('a selection may cross a paragraph break but not begin or end on one', () => {
  // The corpus's crossing case is the measurement: it begins in one paragraph and
  // ends in the next, so its single hit has two segments that rejoin through the
  // newline between them - which is what "the map stays faithful across a break"
  // means for a reader who has to highlight it.
  const crossing = planOf('across');
  const material = crossing.materials[0];
  const hit = material.hits[0];
  assert.equal(crossing.selection.paragraphCount, 2);
  assert.equal(hit.segments.length, 2);
  assert.equal(hit.firstParagraph, hit.segments[0].paragraphIndex);
  assert.equal(hit.lastParagraph, hit.segments.at(-1).paragraphIndex);
  assert.equal(hit.segments[0].start, hit.start);
  assert.equal(hit.segments.at(-1).end, hit.end);
  assert.equal(Array.from(material.text).slice(hit.start, hit.end).join(''), hit.text);
  // The split is at the paragraph's own end, not at a searched-for character: the
  // first piece stops where the first paragraph stops, and the second begins after
  // the newline that separated them.
  const first = material.paragraphs[hit.segments[0].paragraphIndex];
  assert.equal(hit.segments[0].end, first.textStart + first.length);
  assert.equal(material.text[hit.segments[0].end], '\n');
  assert.equal(hit.segments[1].start, hit.segments[0].end + 1);
  // The other direction of the same sentence, measured on the refusals: a selection
  // that begins or ends on the newline is refused, so a caller cannot silently get a
  // paragraph count that does not match what it selected.
  const onTheBreak = engine([{ id: 'on-the-break', case: 'crossing',
    steps: [{ op: 'plan', request: ask('c1', { start: 5, end: 7 }, 'name', THIS) }] }]);
  const error = onTheBreak[0].results[0].error;
  assert.equal(error, 'SENSITIVE_MANUAL_SELECTION_INVALID', JSON.stringify(onTheBreak[0].results[0]));
});

test('the shape pins require the keys the schemas read', async () => {
  // The pins are what the renderer validates against, so a key dropped from a shape
  // has to show up here rather than at runtime - and the key tuple exported from the
  // module is the same list, which is what makes "the shape pin is derived from the
  // schema" a measurement.
  const plans = JSON.parse(await readFile(join(root, 'contracts/review/manual-plan-v1.json'), 'utf8'));
  const drafts = JSON.parse(await readFile(join(root, 'contracts/review/manual-draft-v1.json'), 'utf8'));
  // A `required` list is a set here, compared against the key tuple the module exports
  // from the shape itself: a field added to a shape without the pin following it, or a
  // key pinned that no schema requires, is a mismatch in one direction or the other.
  const sets = (node, tuple, what) => {
    assert.ok(node, `${what} must be in the shape pin`);
    assert.equal(node.additionalProperties, false, `${what} must refuse unknown keys`);
    assert.deepEqual([...node.required].slice().sort(), [...tuple].slice().sort(), what);
  };
  const material = plans.properties.materials.items;
  const hit = material.properties.hits.items;
  // A material's page map is either a list of declared pages or nothing at all - a
  // material that declares no pages puts its hits on no page rather than on page one.
  const pageMap = material.properties.pages.anyOf;
  assert.equal(pageMap.length, 2);
  assert.equal(pageMap[1].type, 'null');
  sets(plans, SENSITIVE_MANUAL_PLAN_KEYS, 'the plan');
  sets(plans.properties.selection, SENSITIVE_MANUAL_SELECTION_KEYS, 'the selection');
  sets(plans.properties.stats, SENSITIVE_MANUAL_PLAN_STATS_KEYS, 'the plan statistics');
  sets(plans.properties.token, SENSITIVE_MANUAL_TOKEN_KEYS, 'the token field');
  sets(material, SENSITIVE_MANUAL_MATERIAL_KEYS, 'a material');
  sets(material.properties.paragraphs.items, SENSITIVE_MANUAL_PARAGRAPH_KEYS, 'a paragraph');
  sets(pageMap[0].items, ['page', 'start', 'end'], 'a page');
  sets(hit, SENSITIVE_MANUAL_HIT_KEYS, 'a hit');
  sets(hit.properties.segments.items, SENSITIVE_MANUAL_SEGMENT_KEYS, 'a segment');
  sets(plans.properties.byMaterial.items, SENSITIVE_MANUAL_BY_MATERIAL_KEYS, 'a per-material row');
  sets(plans.properties.subsumed.items, SENSITIVE_MANUAL_SUBSUMED_KEYS, 'a subsumed row');
  sets(drafts, SENSITIVE_MANUAL_DRAFT_KEYS.filter(key => key !== 'keptHits'), 'the draft');
  assert.deepEqual(drafts.properties.keptHits.items, drafts.properties.hits.items);
  sets(drafts.properties.documents.items, SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS, 'a draft document');
  sets(drafts.properties.documents.items.properties.pieces.items, SENSITIVE_MANUAL_PIECE_KEYS, 'a piece');
  sets(drafts.properties.rules.items, SENSITIVE_MANUAL_DRAFT_RULE_KEYS, 'a draft rule');
  sets(drafts.properties.hits.items, SENSITIVE_MANUAL_DRAFT_HIT_KEYS, 'a draft hit');
  sets(drafts.properties.stats, SENSITIVE_MANUAL_DRAFT_STATS_KEYS, 'the draft statistics');
  // The bounds that carry a rule of this layer rather than a safety margin: a
  // selection is bounded, a paragraph count is at least one (a selection that touches
  // no paragraph has nowhere to be shown), and a hit covers at least one character.
  assert.equal(plans.properties.selection.properties.length.maximum, sensitiveManualContract.maxSelectionLength);
  assert.equal(plans.properties.selection.properties.paragraphCount.minimum, 1);
  assert.equal(hit.properties.segments.minItems, 1);
  assert.equal(material.properties.hits.maxItems, sensitiveManualContract.maxHitsPerRule);
  assert.equal(drafts.properties.documents.maxItems, sensitiveManualContract.maxDocuments);
  // The journal's keys and a record's keys are different documents, so a record read
  // as a journal is a failing parse rather than a trail with one entry.  The journal
  // carries the three versions, the salt's fingerprint and the records - and nothing
  // else, which is what makes "the trail holds no selected words" a shape as well as
  // a promise.
  assert.deepEqual([...SENSITIVE_MANUAL_JOURNAL_KEYS].slice().sort(),
    ['manualVersion', 'records', 'resolutionVersion', 'reviewVersion', 'saltFingerprint'].slice().sort());
  assert.ok(SENSITIVE_MANUAL_RECORD_KEYS.length >= 8, SENSITIVE_MANUAL_RECORD_KEYS.join(','));
});

test('the draft is the source minus the hits, plus one token per hit', () => {
  // Measured on the pieces the engine produced and on this side's own reading of the
  // source, so "the words a rule claims are gone" is a comparison rather than a
  // restatement of the draft.
  const draft = draftOf('withdrawn');
  const source = MATERIALS_OF('m1');
  const textOf = (documentId) => source.find((material) => material.documentId === documentId).text;
  let pieces = 0;
  for (const document of draft.documents) {
    assert.equal(document.text, document.pieces.map((piece) => piece.text).join(''), document.documentId);
    assert.equal(document.length, Array.from(document.text).length, document.documentId);
    pieces += document.pieces.length;
    const mine = draft.hits.filter((hit) => hit.documentId === document.documentId)
      .sort((left, right) => left.start - right.start);
    const plain = document.pieces.filter((piece) => piece.kind === 'plain').map((piece) => piece.text).join('');
    assert.equal(plain, manualPlainOf(textOf(document.documentId), mine), document.documentId);
    assert.deepEqual(document.pieces.filter((piece) => piece.kind === 'token').map((piece) => piece.ruleId),
      mine.map((hit) => hit.ruleId), document.documentId);
    assert.equal(document.replacedHitCount, mine.length, document.documentId);
    assert.equal(document.redactedCharacterCount, mine.reduce((total, hit) => total + (hit.end - hit.start), 0));
  }
  assert.equal(draft.stats.tokenCount, draft.hits.length);
  assert.equal(draft.stats.replacedHitCount, draft.hits.length);
  assert.equal(draft.stats.redactedCharacterCount,
    draft.hits.reduce((total, hit) => total + (hit.end - hit.start), 0));
  assert.equal(draft.stats.draftLength, draft.documents.reduce((total, document) => total + document.length, 0));
  assert.ok(pieces >= 4, `${pieces} pieces`);
  // Withdrawing one rule leaves the other's words gone and the withdrawn rule's words
  // back - the two directions of "a withdrawal is one rule's".
  const m1 = draft.documents.find((document) => document.documentId === 'm1').text;
  assert.equal(m1.includes('张三'), true, 'the withdrawn rule\'s words came back');
  assert.equal(m1.includes('原告李四'), false, 'the rule still standing kept its words gone');
  assert.equal(m1.includes('13800138000'), true, 'the case\'s phone was never covered by either rule');
});

test('Unicode plans, repeated hits and revoke drafts retain canonical scalar positions', () => {
  const plan = planOf('unicode');
  assert.ok(plan, JSON.stringify(ANSWERS.find(answer => answer.id === 'unicode').results.map(step => step.error)));
  assert.equal(plan.selection.text, '🙂甲');
  assert.equal(plan.selection.start, 3); assert.equal(plan.selection.end, 5);
  assert.equal(plan.selection.length, 2);
  assert.deepEqual(plan.materials[0].hits.map(hit => [hit.start, hit.end]), [[3, 5], [6, 8]]);
  const drafts = DRAFTS.filter(item => item.id === 'unicode').map(item => item.draft);
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].documents[0].text, '𠮷甲\n【姓名1】\n【姓名1】');
  assert.equal(drafts[1].documents[0].text, UNICODE_TEXT);
  for (const draft of drafts) assert.equal(sensitiveManualDraftSchema.safeParse(draft).success, true);
  const wrongSpan = structuredClone(plan); wrongSpan.materials[0].hits[0].start += 1;
  assert.equal(sensitiveManualPlanSchema.safeParse(wrongSpan).success, false);
  const lone = structuredClone(plan); lone.materials[0].text += '\uD800';
  assert.equal(sensitiveManualPlanSchema.safeParse(lone).success, false);
});
