// The findings list (`sensitive-review-v1`) as a contract a renderer can trust:
// risk is derived rather than declared, the visible list is the union of matches
// and rows awaiting confirmation, and the three refusals are producible from this
// language instead of being a vocabulary it merely knows about.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applySensitiveReviewFilter, buildSensitiveReviewList, SENSITIVE_REVIEW_AXES,
  SENSITIVE_REVIEW_PENDING_RISKS, SENSITIVE_REVIEW_RISKS, SENSITIVE_REVIEW_SELECTOR_KEYS,
  SENSITIVE_REVIEW_VERSION, sensitiveReviewContract, sensitiveReviewContractSchema,
  sensitiveReviewListSchema, sensitiveReviewMessages, sensitiveReviewViewSchema } from '../../desktop/shared/review-contract.ts';

const CATALOGUE = ['id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email', 'name',
  'organization', 'court', 'case_number', 'address', 'account'];

// All seven evidence keys are always present: the receipt contract requires the
// complete record, and a row that omitted a checked property would be claiming a
// category checks less than it does.
function evidenceOf(context = 'none') {
  return { checksum: 'not-applicable', date: 'not-applicable', plan: 'not-applicable',
    lexicon: 'not-applicable', structure: 'not-applicable', context, fold: 'none' };
}

function row(overrides) {
  const base = { rowId: 'd1#d1:0', documentId: 'd1', mentionId: 'd1:0', categoryId: 'id_card',
    ruleId: 'id_card:id18', variant: 'id18', start: 0, end: 6, length: 6, text: '123456',
    contextBefore: '', contextAfter: '', confidencePermille: 970,
    evidence: { ...evidenceOf('none'), checksum: 'valid', date: 'valid', plan: 'valid' },
    verified: true, entityId: 'id_card-1', suggestedToken: '【身份证1】', risk: 'verified', conflictIds: [] };
  return { ...base, ...overrides };
}

// The raw document is built here without validating it: the negative tests below
// need a document that is *meant* to be rejected, so validation is theirs to ask
// for rather than something this helper performs on the way past.
function listOf(rows) {
  const riskCounts = {};
  const byDocument = {};
  const byCategory = {};
  for (const item of rows) {
    riskCounts[item.risk] = (riskCounts[item.risk] ?? 0) + 1;
    byDocument[item.documentId] = (byDocument[item.documentId] ?? 0) + 1;
    byCategory[item.categoryId] = (byCategory[item.categoryId] ?? 0) + 1;
  }
  return {
    reviewVersion: SENSITIVE_REVIEW_VERSION, resolutionVersion: 'sensitive-resolution-v1',
    resolved: rows.every((item) => item.risk !== 'pending-decision'),
    rows,
    documents: [...new Set(rows.map(row => row.documentId))].map(documentId => ({ documentId, textLength: 100, textSha256: '0'.repeat(64) })),
    stats: {
      rowCount: rows.length,
      documentCount: new Set(rows.map((item) => item.documentId)).size,
      pendingCount: rows.filter((item) => item.risk !== 'verified').length,
      conflictRowCount: rows.filter((item) => item.conflictIds.length > 0).length,
      riskCounts, byDocument, byCategory,
    },
  };
}
const parsedListOf = (rows) => sensitiveReviewListSchema.parse(listOf(rows));
// Is this document rejected, and is the reason the row-level one?  A whole-document
// refusal would otherwise hide a row that should have been refused on its own.
const rowRejected = (rows) => {
  const parsed = sensitiveReviewListSchema.safeParse(listOf(rows));
  return parsed.success ? false : parsed.error.issues.some((issue) => issue.path.length > 1);
};

// Three rows: one clear, one demoted, one waiting for a decision - the three
// levels, in the two documents a filter would separate.
const CLEAR = row({});
const DEMOTED = row({ rowId: 'd1#d1:12', mentionId: 'd1:12', categoryId: 'bank_card', ruleId: 'bank_card:grouped',
  variant: 'grouped-unverified', start: 20, end: 26, text: '622200', verified: false, entityId: 'bank_card-1',
  suggestedToken: '【银行卡1】', risk: 'unverified' });
const WAITING = row({ rowId: 'd2#d2:0', documentId: 'd2', mentionId: 'd2:0', categoryId: 'name', ruleId: 'name:name-role',
  variant: 'name-role', start: 0, end: 2, length: 2, text: '张三', verified: true, entityId: null,
  suggestedToken: null, risk: 'pending-decision', conflictIds: ['c1'] });
const ROWS = [CLEAR, DEMOTED, WAITING];

test('a row may not declare a risk that contradicts its own evidence', () => {
  // The list is a projection, so `risk` is a derived field - and the schema is
  // where "derived" is enforced rather than described.
  for (const [risk, mutation] of [['verified', { verified: false }], ['unverified', { verified: true }],
    ['pending-decision', { entityId: 'id_card-1', suggestedToken: '【身份证1】', conflictIds: [] }]]) {
    assert.equal(rowRejected([row({ ...mutation, risk })]), true,
      `${risk} must not be accepted for a row that contradicts it`);
  }
});

test('only a row with an open conflict may wait for a decision', () => {
  assert.equal(rowRejected([row({ conflictIds: ['c1'] })]), true);
  const withoutConflict = row({ entityId: null, suggestedToken: null, risk: 'pending-decision', conflictIds: [] });
  assert.equal(rowRejected([withoutConflict]), true);
});

test('a torn token pair is refused in both directions', () => {
  assert.equal(rowRejected([row({ suggestedToken: null })]), true);
  assert.equal(rowRejected([row({ entityId: null })]), true);
  assert.equal(sensitiveReviewListSchema.safeParse(listOf([row()])).success, true);
});

test('the list refuses to lose a row or scramble the documents', () => {
  const intact = parsedListOf(ROWS);
  assert.equal(sensitiveReviewListSchema.safeParse({ ...intact, stats: { ...intact.stats, rowCount: 2 } }).success, false);
  assert.equal(sensitiveReviewListSchema.safeParse({ ...intact, stats: { ...intact.stats, pendingCount: 3 } }).success, false);
  // Out of order inside one document, and a document that comes back later.
  const scrambled = [row({ start: 10, end: 16, rowId: 'd1#d1:10', mentionId: 'd1:10' }), row({})];
  assert.equal(sensitiveReviewListSchema.safeParse(listOf(scrambled)).success, false);
  const split = [row({}), row({ ...WAITING }), row({ rowId: 'd1#d1:30', mentionId: 'd1:30', start: 40, end: 46 })];
  assert.equal(sensitiveReviewListSchema.safeParse(listOf(split)).success, false);
});

test('the view is the union of what matched and what still awaits a decision', () => {
  const list = parsedListOf(ROWS);
  const view = applySensitiveReviewFilter(list, { documentIds: ['d1'] });
  assert.deepEqual(view.rows.map((item) => item.rowId), ['d1#d1:0', 'd1#d1:12', 'd2#d2:0']);
  assert.equal(view.stats.matchedCount, 2);
  assert.equal(view.stats.pinnedBySelectorCount, 1);
  assert.equal(view.stats.visibleCount, 3);
  assert.equal(view.stats.hiddenCount, 0);
  assert.equal(view.stats.pendingVisibleCount, 2);
  assert.equal(view.stats.pendingHiddenCount, 0);
  assert.equal(sensitiveReviewViewSchema.safeParse(view).success, true);
});

test('a view may not claim an awaiting row was hidden, in either spelling', () => {
  const list = parsedListOf(ROWS);
  const view = applySensitiveReviewFilter(list, { documentIds: ['d1'] });
  for (const stats of [{ pendingVisibleCount: 1 }, { pendingHiddenCount: 1 }, { matchedCount: 3 },
    { visibleCount: 2 }, { hiddenCount: 5 }, { pinnedBySelectorCount: 0 }])
    assert.equal(sensitiveReviewViewSchema.safeParse({ ...view, stats: { ...view.stats, ...stats } }).success, false,
      JSON.stringify(stats));
  // The identities recomputed from the rows catch a self-consistent lie about the
  // counts as well: matched = matched-clear + matched-pending, which the rows
  // decide.
  const lied = { ...view, rows: view.rows.filter((item) => item.risk !== 'pending-decision') };
  assert.equal(sensitiveReviewViewSchema.safeParse(lied).success, false);
});

test('the filter really removes clear rows, so the promise is not vacuous', () => {
  // A case with nothing awaiting may legitimately empty out; the promise is about
  // rows that need a person, not about never showing an empty list.  Without this
  // half, a filter that hid nothing at all would satisfy "nothing awaiting was
  // hidden" while filtering nothing.
  const cleared = parsedListOf([CLEAR, row({ rowId: 'd1#d1:30', mentionId: 'd1:30', start: 40, end: 46 })]);
  const emptied = applySensitiveReviewFilter(cleared, { risks: ['pending-decision'] });
  assert.equal(emptied.stats.visibleCount, 0);
  assert.equal(emptied.stats.matchedCount, 0);
  assert.equal(emptied.stats.hiddenCount, 2);
  // And on a case whose only row awaits confirmation, the same shape of selector
  // matches nothing while the list stays non-empty.
  const kept = applySensitiveReviewFilter(parsedListOf([DEMOTED]), { risks: ['verified'] });
  assert.equal(kept.stats.matchedCount, 0);
  assert.deepEqual(kept.rows.map((item) => item.rowId), ['d1#d1:12']);
  assert.equal(kept.stats.pinnedBySelectorCount, 1);
  assert.equal(kept.stats.pendingHiddenCount, 0);
});

test('the three axes are independent and the selector is normalised to case order', () => {
  const list = parsedListOf([...ROWS, row({ rowId: 'd2#d2:8', documentId: 'd2', mentionId: 'd2:8', categoryId: 'id_card',
    start: 8, end: 14, text: '110101' })]);
  const view = applySensitiveReviewFilter(list, { documentIds: ['d2', 'd1'], risks: ['verified', 'unverified'] });
  assert.deepEqual(view.selector.documentIds, ['d1', 'd2']);
  assert.deepEqual(view.selector.risks, ['unverified', 'verified']);
  // Only one row is a `name`, and the other row that survives is the demoted card
  // - kept because it awaits confirmation, not because it matched.
  const byCategory = applySensitiveReviewFilter(list, { categoryIds: ['name'] });
  assert.deepEqual(byCategory.rows.map((item) => item.rowId), ['d1#d1:12', 'd2#d2:0']);
  assert.equal(byCategory.stats.matchedCount, 1);
  assert.equal(byCategory.stats.pinnedBySelectorCount, 1);
  assert.equal(SENSITIVE_REVIEW_AXES.length, 3);
  assert.deepEqual([...SENSITIVE_REVIEW_SELECTOR_KEYS], ['risks', 'documentIds', 'categoryIds']);
});

test('an unconstrained selector hides nothing', () => {
  const list = parsedListOf(ROWS);
  for (const selector of [undefined, null, {}]) {
    const view = applySensitiveReviewFilter(list, selector);
    assert.equal(view.unconstrained, true);
    assert.deepEqual(view.selector, {});
    assert.equal(view.stats.hiddenCount, 0);
    assert.equal(view.rows.length, list.rows.length);
  }
});

test('a selector that could answer a different question is refused by name', () => {
  const list = parsedListOf(ROWS);
  const refusals = {};
  for (const [label, selector] of [['unknown-document', { documentIds: ['nope'] }],
    ['unknown-category', { categoryIds: ['court'] }], ['empty-risks', { risks: [] }],
    ['empty-documents', { documentIds: [] }], ['unknown-axis', { files: ['d1'] }],
    ['duplicate-value', { risks: ['verified', 'verified'] }], ['unknown-risk', { risks: ['nope'] }]]) {
    try { applySensitiveReviewFilter(list, selector); refusals[label] = null; }
    catch (error) { refusals[label] = error.code; }
  }
  assert.equal(refusals['unknown-document'], 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN');
  assert.equal(refusals['unknown-category'], 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN');
  for (const label of ['empty-risks', 'empty-documents', 'unknown-axis', 'duplicate-value', 'unknown-risk'])
    assert.equal(refusals[label], 'SENSITIVE_REVIEW_FILTER_INVALID', label);
  // An input that is not a list at all is the third code, and it is reachable
  // from this language rather than only from the engine.
  for (const input of [null, {}, { reviewVersion: SENSITIVE_REVIEW_VERSION, rows: [{ rowId: 'x', risk: 'nope' }] }]) {
    assert.throws(() => applySensitiveReviewFilter(input, {}), (error) => error.code === 'SENSITIVE_REVIEW_INPUT_INVALID');
  }
  for (const [code, message] of Object.entries(sensitiveReviewMessages)) {
    assert.match(message, /\S/, code);
    assert.match(code, /^SENSITIVE_REVIEW_/);
  }
});

test('the projection refuses a receipt it could not render honestly', () => {
  for (const receipt of [null, {}, { resolutionVersion: 'nope' },
    { resolutionVersion: 'sensitive-resolution-v1', documents: [] },
    { resolutionVersion: 'sensitive-resolution-v1', documents: [{ documentId: 'd1', textLength: 26, textSha256: '0'.repeat(64), findings: [{}] }] }]) {
    assert.throws(() => buildSensitiveReviewList(receipt), (error) => error.code === 'SENSITIVE_REVIEW_INPUT_INVALID',
      JSON.stringify(receipt));
  }
  const torn = { resolutionVersion: 'sensitive-resolution-v1', resolved: true, conflicts: [],
    documents: [{ documentId: 'd1', textLength: 26, textSha256: '0'.repeat(64), findings: [{ mentionId: 'd1:0', categoryId: 'bank_card',
      ruleId: 'bank_card:plain', variant: 'plain', start: 0, end: 4, text: '1234', confidencePermille: 700,
      evidence: {}, verified: true, entityId: 'bank_card-1', suggestedToken: null }] }] };
  assert.throws(() => buildSensitiveReviewList(torn), (error) => error.code === 'SENSITIVE_REVIEW_INPUT_INVALID');
});

test('the projection builds one row per occurrence and derives every level', () => {
  const receipt = { resolutionVersion: 'sensitive-resolution-v1', resolved: false,
    conflicts: [{ conflictId: 'c1', mentionIds: ['d2:0'] }],
    documents: [{ documentId: 'd1', textLength: 26, textSha256: '0'.repeat(64), findings: [
      { mentionId: 'd1:0', categoryId: 'id_card', ruleId: 'id_card:id18', variant: 'id18', start: 0, end: 6,
        text: '123456', confidencePermille: 970, verified: true, entityId: 'id_card-1',
        suggestedToken: '【身份证1】', evidence: evidenceOf('none') },
      { mentionId: 'd1:12', categoryId: 'bank_card', ruleId: 'bank_card:grouped', variant: 'grouped-unverified',
        start: 20, end: 26, text: '622200', confidencePermille: 500, verified: false, entityId: 'bank_card-1',
        suggestedToken: '【银行卡1】', evidence: { ...evidenceOf('none'), checksum: 'failed' } }] },
    { documentId: 'd2', textLength: 2, textSha256: '0'.repeat(64), findings: [
      { mentionId: 'd2:0', categoryId: 'name', ruleId: 'name:name-role', variant: 'name-role', start: 0, end: 2,
        text: '张三', confidencePermille: 880, verified: true, entityId: null, suggestedToken: null,
        evidence: evidenceOf('confirmed') }] }] };
  const list = buildSensitiveReviewList(receipt);
  assert.equal(list.resolved, false);
  assert.deepEqual(list.rows.map((item) => item.risk), ['verified', 'unverified', 'pending-decision']);
  assert.deepEqual(list.rows.map((item) => item.rowId), ['d1#d1:0', 'd1#d1:12', 'd2#d2:0']);
  assert.deepEqual(list.rows[2].conflictIds, ['c1']);
  assert.deepEqual(list.stats.riskCounts, { verified: 1, unverified: 1, 'pending-decision': 1 });
  assert.equal(list.stats.pendingCount, 2);
  assert.equal(list.stats.conflictRowCount, 1);
  assert.equal(list.stats.documentCount, 2);
});

test('the pin is valid under its own schema and the awaiting levels head the vocabulary', () => {
  const parsed = sensitiveReviewContractSchema.safeParse(sensitiveReviewContract);
  assert.equal(parsed.success, true, parsed.success ? '' : String(parsed.error.issues[0]?.message));
  assert.deepEqual([...SENSITIVE_REVIEW_PENDING_RISKS],
    [...SENSITIVE_REVIEW_RISKS].slice(0, SENSITIVE_REVIEW_PENDING_RISKS.length));
  assert.deepEqual([...SENSITIVE_REVIEW_RISKS], ['pending-decision', 'unverified', 'verified']);
  // The catalogue behind the category axis is the engine's own, in its order: a
  // selector normalised here and a selector normalised there must agree.
  assert.deepEqual(sensitiveReviewContract.codes, Object.keys(sensitiveReviewMessages));
  assert.equal(CATALOGUE.length, 12);
});
