// The decision vocabulary and the trail's shape (`sensitive-decisions-v1`) as a
// contract a renderer can trust without holding a hash.
//
// Two things are deliberately *not* checked here, because the renderer cannot
// check them and a contract that pretended otherwise would be lying:
//
//   * the digests are compared as strings and never recomputed, so a trail whose
//     contents were edited *and whose links were repaired* passes the structure
//     check - that is the boundary, and it is demonstrated rather than described;
//   * the actor is a shape, not an identity - this layer can refuse an empty
//     name, never a false one.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISION_KINDS,
  SENSITIVE_DECISION_JOURNAL_KEYS, SENSITIVE_DECISION_KEEP_KIND, SENSITIVE_DECISION_MAX_ACTOR,
  SENSITIVE_DECISION_MAX_RECORDS, SENSITIVE_DECISION_RECORD_KEYS, SENSITIVE_DECISION_REVOKE_KIND,
  SENSITIVE_DECISION_ROW_STATES, SENSITIVE_DECISION_SETTLING_KINDS, SENSITIVE_DECISION_UNDECIDED,
  decisionJournalStructureProblem, sensitiveDecisionActorSchema, sensitiveDecisionCodeSchema,
  sensitiveDecisionContract, sensitiveDecisionContractSchema, sensitiveDecisionEntrySchema,
  sensitiveDecisionJournalSchema, sensitiveDecisionMessages, sensitiveDecisionRecordSchema,
  sensitiveDecisionTokenSchema, sensitiveDecisionViewSchema,
} from '../../desktop/shared/decision-contract.ts';
import {
  appendDecision, decodeDecisionJournal, encodeDecisionJournal, newDecisionJournal, parseDecisionJournal,
  replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { decisionActor, decisionAt, decisionReceipt, decisionSalt } from './fixtures/decision-case.mjs';

const listing = buildSensitiveReviewList(decisionReceipt());
const [first, second] = listing.rows;

// A trail of two decisions, written by the engine's own writer so that the
// records under test are the ones a case really produces rather than a shape
// invented here.
function twoRecords() {
  let journal = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  journal = appendDecision(journal, listing, decisionSalt,
    { rowId: first.rowId, kind: 'confirm', actor: decisionActor, at: decisionAt });
  journal = appendDecision(journal, listing, decisionSalt,
    { rowId: second.rowId, kind: 'keep', actor: decisionActor, at: decisionAt });
  return journal;
}

test('the vocabulary is closed, and it is asymmetric on purpose', () => {
  assert.deepEqual([...SENSITIVE_DECISION_KINDS], ['confirm', 'keep', 'edit', 'revoke']);
  // Revoking is an act but settles nothing: it is what puts a row back among the
  // undecided, so counting it as a settling act would make the withdrawn row look
  // answered by the very record that withdrew it.
  assert.deepEqual([...SENSITIVE_DECISION_SETTLING_KINDS], ['confirm', 'keep', 'edit']);
  assert.equal(SENSITIVE_DECISION_SETTLING_KINDS.includes(SENSITIVE_DECISION_REVOKE_KIND), false);
  assert.equal(SENSITIVE_DECISION_KEEP_KIND, 'keep');
  // "Undecided" is the absence of an act, so it is a row state and never a kind.
  assert.equal(SENSITIVE_DECISION_KINDS.includes(SENSITIVE_DECISION_UNDECIDED), false);
  assert.deepEqual([...SENSITIVE_DECISION_ROW_STATES],
    [...SENSITIVE_DECISION_SETTLING_KINDS, SENSITIVE_DECISION_UNDECIDED]);
  const contract = sensitiveDecisionContractSchema.parse(sensitiveDecisionContract);
  assert.equal(contract.decisionsVersion, SENSITIVE_DECISIONS_VERSION);
  // The two consequences above are rules in the schema, not comments: a pin that
  // listed a revoke as settling, or undecided as an act, is refused.
  for (const broken of [
    { ...sensitiveDecisionContract, settlingKinds: [...SENSITIVE_DECISION_SETTLING_KINDS, 'revoke'] },
    { ...sensitiveDecisionContract, kinds: [...SENSITIVE_DECISION_KINDS, 'undecided'] },
    { ...sensitiveDecisionContract, recordKeys: SENSITIVE_DECISION_RECORD_KEYS.slice(1) },
    { ...sensitiveDecisionContract, codes: sensitiveDecisionContract.codes.slice(1) },
    { ...sensitiveDecisionContract, decisionsVersion: 'sensitive-decisions-v3' },
  ]) assert.equal(sensitiveDecisionContractSchema.safeParse(broken).success, false,
    `the pin must refuse ${JSON.stringify(broken).slice(0, 60)}`);
});

test('every refusal has a name, and a name nobody declared is not a name', () => {
  const codes = Object.keys(sensitiveDecisionMessages);
  assert.equal(codes.length, 10);
  assert.match(sensitiveDecisionMessages.SENSITIVE_DECISION_LIMIT_EXCEEDED, /10 万条/u);
  for (const code of codes) {
    assert.match(code, /^SENSITIVE_DECISION_[A-Z_]+$/, code);
    assert.ok(sensitiveDecisionMessages[code].trim().length > 0, `${code} must explain itself`);
    assert.equal(sensitiveDecisionCodeSchema.safeParse(code).success, true);
  }
  assert.deepEqual(sensitiveDecisionCodeSchema.options, codes);
  for (const unknown of ['SENSITIVE_DECISION_OK', 'sensitive_decision_input_invalid', ''])
    assert.equal(sensitiveDecisionCodeSchema.safeParse(unknown).success, false, unknown);
  // The two shapes a name may not have: a control character or a line separator.
  // U+2028/U+2029 are named separately because `JSON.stringify` escapes them
  // while Python's `ensure_ascii=False` does not, so the same identity would be
  // digested into two different names by the two implementations.
  assert.equal(sensitiveDecisionActorSchema.safeParse('刘律师').success, true);
  assert.equal(sensitiveDecisionActorSchema.safeParse(`刘律师${String.fromCharCode(0x0a)}助理`).success, false);
  assert.equal(sensitiveDecisionActorSchema.safeParse(`刘律师${String.fromCharCode(0x2028)}助理`).success, false);
  assert.equal(sensitiveDecisionActorSchema.safeParse(`刘律师${String.fromCharCode(0x2029)}助理`).success, false);
  assert.equal(sensitiveDecisionActorSchema.safeParse('').success, false);
  assert.equal(sensitiveDecisionActorSchema.safeParse('x'.repeat(SENSITIVE_DECISION_MAX_ACTOR + 1)).success, false);
  assert.equal(SENSITIVE_DECISION_MAX_ACTOR, 64);
});

test('a record carries exactly its own keys, and its payload matches its kind in both directions', () => {
  const journal = twoRecords();
  assert.deepEqual(Object.keys(journal.records[0]).sort(), [...SENSITIVE_DECISION_RECORD_KEYS].sort());
  assert.deepEqual(Object.keys(journal).sort(), [...SENSITIVE_DECISION_JOURNAL_KEYS].sort());
  const settled = sensitiveDecisionRecordSchema.parse(journal.records[0]);
  assert.equal(settled.kind, 'confirm');
  // A `confirm` carries no token of its own: the replacement is the suggestion
  // the case already held, so the record says "accept that one" and holds no
  // value that could differ from it.  The token appears on the *entry*, which is
  // derived, not here.
  assert.equal(settled.token, null);
  assert.equal(journal.records[0].token, null);
  // `confirm` carries no withdrawal either: the two payload fields belong to
  // different acts, and a record holding both would be two decisions in one.
  assert.equal(settled.revokes, null);
  assert.equal(journal.records[0].previousDigest, null, 'the first record follows nothing');
  assert.equal(journal.records[1].previousDigest, journal.records[0].digest, 'and each next one links back');
  const extras = [
    { token: null, revokes: null },      // an edit with nothing to substitute
    { token: '【姓名9】', revokes: 1 },   // an edit that also withdraws
    { token: '【姓名9】' },               // a keep carrying a token
    { token: '【姓名1】' },               // a confirm carrying a token
    { token: null, revokes: null },      // a revoke that withdraws nothing
    { token: null, revokes: 9 },         // a revoke of a record that does not exist yet
    { token: '【姓名1】', revokes: 1 },   // a revoke carrying a token
  ];
  const kinds = ['edit', 'edit', 'keep', 'confirm', 'revoke', 'revoke', 'revoke'];
  kinds.forEach((kind, index) => {
    const candidate = { ...journal.records[0], kind, ...extras[index] };
    if (kind === 'revoke') candidate.revokes = extras[index].revokes;
    assert.equal(sensitiveDecisionRecordSchema.safeParse(candidate).success, false,
      `${kind} must refuse ${JSON.stringify(extras[index])}`);
  });
  for (const [field, value] of [['seq', 0], ['seq', 1.5], ['digest', 'not-a-digest'],
    ['previousDigest', 'A'.repeat(64)], ['at', '2026-09-12T18:30:00+08:00'],
    ['at', '2026-09-12 18:30:00'], ['token', 'name-9'], ['rowId', 'nodots#']]) {
    const candidate = { ...journal.records[0], [field]: value };
    if (field === 'token') candidate.kind = 'edit';
    assert.equal(sensitiveDecisionRecordSchema.safeParse(candidate).success, false, `${field}=${value}`);
  }
  assert.equal(sensitiveDecisionTokenSchema.safeParse('【姓名9】').success, true);
  // A token is not free text: it is the shape the engine emits, and a record that
  // could hold anything would let a decision smuggle a value into the trail.  The
  // shape is about the *delimiters*, not about the label's content - the same
  // `_TOKEN` the engine compiles admits any character but the two delimiters and
  // the two line separators, and requires the digits to end the inside.  The test
  // therefore names what is excluded rather than inventing a narrower rule.
  for (const bad of ['姓名9', '【姓名】', '【姓名9', '【姓名9】】', '【\n9】',
    `【姓${String.fromCharCode(0x2028)}9】`, `【姓${String.fromCharCode(0x2029)}9】`, ''])
    assert.equal(sensitiveDecisionTokenSchema.safeParse(bad).success, false, JSON.stringify(bad));
  // The inside is at most 26 characters and has to end in a digit: the pattern
  // absorbs label(1..20) then digits(1..6), and nothing more.  A run of digits
  // longer than six is therefore *not* refused by itself - it simply becomes part
  // of the label - so the ceiling is measured on the whole inside rather than on
  // a digit run the pattern does not actually bound.
  assert.equal(sensitiveDecisionTokenSchema.safeParse(`【${'9'.repeat(26)}】`).success, true);
  assert.equal(sensitiveDecisionTokenSchema.safeParse(`【${'9'.repeat(27)}】`).success, false,
    'the inside has a length ceiling');
  assert.equal(sensitiveDecisionTokenSchema.safeParse(`【${'长'.repeat(20)}9】`).success, true);
  assert.equal(sensitiveDecisionTokenSchema.safeParse(`【${'长'.repeat(21)}9】`).success, false);
  assert.equal(sensitiveDecisionTokenSchema.safeParse('【姓名1234567】').success, true,
    'a long digit run lands in the label, which is why the ceiling is on the inside');
});

test('the chain is 1..n with no gap, and every record links to the one before it', () => {
  const journal = twoRecords();
  assert.equal(decisionJournalStructureProblem(journal), null);
  assert.equal(sensitiveDecisionJournalSchema.safeParse(journal).success, true);
  const drop = (index) => ({ ...journal, records: journal.records.filter((_, at) => at !== index) });
  assert.match(decisionJournalStructureProblem(drop(0)), /out of sequence/);
  const swap = { ...journal, records: [...journal.records].reverse() };
  assert.match(decisionJournalStructureProblem(swap), /out of sequence/);
  // A record deleted from the middle is caught by the sequence, and a record
  // whose link was pointed elsewhere is caught by the link - two different
  // rewrites, two different reasons.
  const unlinked = { ...journal, records: [journal.records[0], { ...journal.records[1], previousDigest: 'b'.repeat(64) }] };
  assert.match(decisionJournalStructureProblem(unlinked), /does not link/);
  const extraKey = { ...journal, note: 'somebody added a field' };
  assert.equal(sensitiveDecisionJournalSchema.safeParse(extraKey).success, false);
  assert.match(decisionJournalStructureProblem(extraKey), /exactly its own keys/);
  for (const notAJournal of [null, [], 'trail', 7, { decisionsVersion: SENSITIVE_DECISIONS_VERSION }])
    assert.ok(decisionJournalStructureProblem(notAJournal), JSON.stringify(notAJournal));
  assert.equal(decisionJournalStructureProblem({ ...journal, records: 'many' }), 'The records are not a list');
  // The length ceiling is a refusal rather than a truncation: a trail that was
  // silently shortened would read as a case with fewer decisions in it.
  const tooLong = Array.from({ length: SENSITIVE_DECISION_MAX_RECORDS + 1 }, () => journal.records[0]);
  assert.equal(sensitiveDecisionJournalSchema.safeParse({ ...journal, records: tooLong }).success, false);
});

test('the renderer cannot tell an edited trail from a rewritten one, and that is the boundary', () => {
  const journal = twoRecords();
  // Edit the *contents* of the first record and repair the chain around it: the
  // digest is recomputed nowhere in this language, so two strings that agree are
  // all the structure check can go on.
  const forged = structuredClone(journal);
  forged.records[0].kind = 'keep';
  forged.records[0].token = null;
  forged.records[0].digest = 'c'.repeat(64);
  forged.records[1].previousDigest = 'c'.repeat(64);
  assert.notEqual(forged.records[0].digest, journal.records[0].digest, 'the forgery really changed something');
  assert.equal(decisionJournalStructureProblem(forged), null,
    'the shared layer compares digests as strings and is meant to pass this');
  assert.equal(sensitiveDecisionJournalSchema.safeParse(forged).success, true,
    'a repaired trail is structurally well-formed, which is not the same as true');
  // The same bytes, read where a hash exists: the record no longer digests to the
  // name it carries, so the whole trail is refused by name.
  const bytes = Buffer.from(`${JSON.stringify({ ...forged, records: forged.records })}\n`, 'utf8');
  assert.throws(() => parseDecisionJournal(JSON.parse(bytes.toString('utf8'))),
    (error) => error.code === 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  // And the honest trail is accepted by both, so the refusal above is about the
  // forgery and not about the reading.
  assert.equal(sensitiveDecisionJournalSchema.safeParse(journal).success, true);
  assert.deepEqual(parseDecisionJournal(journal), journal);
  assert.deepEqual(decodeDecisionJournal(encodeDecisionJournal(journal)), journal);
});

test('a case is publishable exactly when nothing is still undecided', () => {
  const journal = twoRecords();
  const view = sensitiveDecisionViewSchema.parse(replayDecisions(journal, listing, decisionSalt));
  assert.equal(view.stats.rowCount, view.entries.length);
  assert.equal(view.stats.recordCount, view.records.length);
  // Deriving the two flags from the entries rather than restating them: this is
  // the rule that makes "nobody has decided this case" impossible to read as
  // "everything was kept".
  const undecided = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_UNDECIDED).length;
  assert.ok(undecided > 0, 'the case under test really has rows nobody has decided');
  assert.equal(view.stats.undecidedCount, undecided);
  assert.equal(view.stats.readyToPublish, undecided === 0);
  assert.equal(view.stats.readyToPublish, false);
  assert.equal(view.stats.settledCount, view.entries.length - undecided);
  assert.equal(view.stats.keptCount, view.entries.filter((entry) => entry.state === 'keep').length);
  assert.equal(view.stats.revokedRecordCount,
    view.records.filter((record) => record.kind === SENSITIVE_DECISION_REVOKE_KIND).length);
  for (const lie of [
    { stats: { ...view.stats, readyToPublish: true } },
    { stats: { ...view.stats, undecidedCount: 0 } },
    { stats: { ...view.stats, rowCount: view.stats.rowCount + 1 } },
    { stats: { ...view.stats, byKind: { ...view.stats.byKind, keep: 99 } } },
  ]) assert.equal(sensitiveDecisionViewSchema.safeParse({ ...view, ...lie }).success, false,
    'a view that claims a conclusion the entries do not support must be refused');
});

test('a row is settled by an actor and a time, or by nobody at all', () => {
  const view = replayDecisions(twoRecords(), listing, decisionSalt);
  for (const entry of view.entries) {
    assert.equal(sensitiveDecisionEntrySchema.safeParse(entry).success, true, entry.rowId);
    const settled = entry.state !== SENSITIVE_DECISION_UNDECIDED;
    assert.equal(settled, entry.seq !== null && entry.actor !== null && entry.at !== null,
      `${entry.rowId}: a settled row names the record that settled it`);
    assert.equal(entry.token !== null, entry.state === 'confirm' || entry.state === 'edit',
      `${entry.rowId}: only a replaced value has a token`);
    assert.equal(entry.placed, entry.entityId !== null);
  }
  const row = view.entries[0];
  // A decision nobody made: a settled state with no actor is refused, and so is
  // an undecided row that names one.
  assert.equal(sensitiveDecisionEntrySchema.safeParse(
    { ...row, state: 'confirm', actor: null }).success, false);
  const waiting = view.entries.find((entry) => entry.state === SENSITIVE_DECISION_UNDECIDED);
  assert.equal(sensitiveDecisionEntrySchema.safeParse(
    { ...waiting, actor: decisionActor }).success, false);
  assert.equal(sensitiveDecisionEntrySchema.safeParse(
    { ...row, state: 'undecided', token: row.token }).success, false);
});
