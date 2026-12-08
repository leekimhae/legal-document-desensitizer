// The batch vocabulary, the plan's identities and the ledger's shape
// (`sensitive-batch-v1`) as a contract a renderer can trust without holding a
// hash.
//
// Everything here is checked on a *real* plan and a *real* ledger produced by
// the engine's own writer from the fixture, because a shape invented in the test
// would prove the shape and nothing else.  Two things are deliberately not
// checked, for the reason the decision board gives the same two:
//
//   * the digests are compared as strings and never recomputed in this layer, so
//     an edited record whose chain was repaired passes the structure check - that
//     is the boundary, and it is demonstrated rather than described;
//   * the actor is a shape, not an identity.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SENSITIVE_BATCH_AXES, SENSITIVE_BATCH_JOURNAL_KEYS, SENSITIVE_BATCH_KINDS,
  SENSITIVE_BATCH_MERGE_KIND, SENSITIVE_BATCH_METHODS, SENSITIVE_BATCH_RECORD_KEYS,
  SENSITIVE_BATCH_REQUEST_KEYS, SENSITIVE_BATCH_VERSION, SensitiveBatchError,
  batchLedgerStructureProblem,
  sensitiveBatchActorSchema, sensitiveBatchAtSchema, sensitiveBatchCodeSchema,
  sensitiveBatchContract, sensitiveBatchContractSchema, sensitiveBatchIdSchema,
  sensitiveBatchJournalSchema, sensitiveBatchMessages, sensitiveBatchPlanSchema,
  sensitiveBatchRecordSchema, sensitiveBatchRequestSchema, sensitiveBatchTokenSchema,
} from '../../desktop/shared/batch-contract.ts';
import {
  batchRecordDigest, canonicalEntity, confirmBatch, encodeBatchJournal, newBatchJournal,
  parseBatchJournal, planBatch, replayBatches,
} from '../../desktop/electron/review/batch-journal.ts';
import {
  encodeDecisionJournal, newDecisionJournal, replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import {
  batchActor, batchAt, batchLater, batchReceipt, batchRequests, batchSalt, otherBatchSalt,
} from './fixtures/batch-case.mjs';

const listing = buildSensitiveReviewList(batchReceipt());
const requests = batchRequests(listing.rows);
const MERGE = requests[0];
const DOCUMENT_CONFIRM = requests[1];
const UNPLACED = listing.rows.find((row) => row.entityId === null);

// The five acts, carried out here, as the ledger and the trail they produce.
function carryOut() {
  let decisions = newDecisionJournal(listing.resolutionVersion, batchSalt);
  let ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const steps = [];
  for (const request of requests) {
    const plan = planBatch(listing, decisions, ledger, request, batchSalt);
    const result = confirmBatch(listing, decisions, ledger, request, plan.scopeDigest,
      { actor: batchActor, at: batchAt }, batchSalt);
    decisions = result.decisions;
    ledger = result.batches;
    steps.push({ request, plan, applied: result.applied });
  }
  return { decisions, ledger, steps };
}

test('the vocabulary is closed: two acts, two methods, five axes, five request keys', () => {
  assert.deepEqual([...SENSITIVE_BATCH_KINDS], ['merge', 'replace']);
  assert.deepEqual([...SENSITIVE_BATCH_METHODS], ['confirm', 'token']);
  assert.deepEqual([...SENSITIVE_BATCH_AXES], ['entity', 'category', 'document', 'row', 'risk']);
  assert.deepEqual([...SENSITIVE_BATCH_REQUEST_KEYS], ['kind', 'method', 'axis', 'values', 'token']);
  // `risk` is an axis so that "confirm everything verified" is an act rather
  // than twenty clicks; a level with no occurrence is then a selection that is
  // empty, which is a different refusal from a target that is unknown.
  assert.equal(SENSITIVE_BATCH_AXES.includes('risk'), true);
  assert.equal(SENSITIVE_BATCH_MERGE_KIND, 'merge');
  assert.notEqual(SENSITIVE_BATCH_MERGE_KIND, 'replace', 'the two acts are two words');
  // The pin and the declarations are the same list, so the test cannot disagree
  // with the checked-in document by being a second copy of it.
  assert.deepEqual(sensitiveBatchContract.kinds, [...SENSITIVE_BATCH_KINDS]);
  assert.deepEqual(sensitiveBatchContract.axes, [...SENSITIVE_BATCH_AXES]);
});

test('every refusal has a name, and a name nobody declared is not a name', () => {
  const codes = Object.keys(sensitiveBatchMessages);
  assert.equal(codes.length, 12);
  for (const code of codes) {
    assert.match(code, /^SENSITIVE_BATCH_[A-Z_]+$/, code);
    assert.ok(sensitiveBatchMessages[code].trim().length > 0, `${code} must explain itself`);
    assert.equal(sensitiveBatchCodeSchema.safeParse(code).success, true);
  }
  assert.deepEqual(sensitiveBatchCodeSchema.options, codes);
  for (const unknown of ['SENSITIVE_BATCH_OK', 'sensitive_batch_input_invalid', ''])
    assert.equal(sensitiveBatchCodeSchema.safeParse(unknown).success, false, unknown);
  // The two refusals that must never be one: `SCOPE_STALE` says the set moved
  // between being read and being signed, `NO_EFFECT` says the set is the one
  // that was read and changing it changes nothing.  Answering the first with the
  // second would apply an act to a scope nobody looked at.
  assert.notEqual(sensitiveBatchMessages.SENSITIVE_BATCH_SCOPE_STALE,
    sensitiveBatchMessages.SENSITIVE_BATCH_NO_EFFECT);
  // The vocabulary is guarded at the *schema*, not by the error class: like its
  // two predecessors this class trusts its type parameter, so what is asserted
  // here is that every declared name has a message the class can carry.
  assert.equal(new SensitiveBatchError().code, 'SENSITIVE_BATCH_INPUT_INVALID');
  for (const code of codes) {
    const error = new SensitiveBatchError(code);
    assert.equal(error.code, code);
    assert.equal(error.message, sensitiveBatchMessages[code]);
    assert.equal(error.name, 'SensitiveBatchError');
  }
});

test('the pin is a rule, not a description of itself', () => {
  const contract = sensitiveBatchContractSchema.parse(sensitiveBatchContract);
  assert.equal(contract.batchVersion, SENSITIVE_BATCH_VERSION);
  assert.equal(contract.schemaVersion, 1);
  // Shapes a corrected-looking pin must still be refused for: a missing key, a
  // swapped act, a level dropped from a vocabulary, a code the engine cannot
  // produce, and a pattern that drifted while still being a string.
  for (const broken of [
    { ...sensitiveBatchContract, recordKeys: SENSITIVE_BATCH_RECORD_KEYS.slice(1) },
    { ...sensitiveBatchContract, requestKeys: SENSITIVE_BATCH_REQUEST_KEYS.slice(1) },
    { ...sensitiveBatchContract, journalKeys: SENSITIVE_BATCH_JOURNAL_KEYS.slice(1) },
    { ...sensitiveBatchContract, kinds: ['merge'] },
    { ...sensitiveBatchContract, axes: SENSITIVE_BATCH_AXES.slice(1) },
    { ...sensitiveBatchContract, mergeKind: 'replace' },
    { ...sensitiveBatchContract, codes: contract.codes.slice(1) },
    { ...sensitiveBatchContract, tokenPattern: '^.+$' },
    { ...sensitiveBatchContract, batchIdPattern: '^batch-\\d+$' },
    { ...sensitiveBatchContract, batchVersion: 'sensitive-batch-v2' },
  ]) assert.equal(sensitiveBatchContractSchema.safeParse(broken).success, false,
    `the pin must refuse ${JSON.stringify(broken).slice(0, 60)}`);
});

test('an actor, a time and a batch name are shapes rather than free text', () => {
  assert.equal(sensitiveBatchActorSchema.safeParse(batchActor).success, true);
  for (const bad of ['', `刘律师${String.fromCharCode(0x0a)}助理`,
    `刘律师${String.fromCharCode(0x2028)}助理`, `刘律师${String.fromCharCode(0x2029)}助理`,
    'x'.repeat(65)])
    assert.equal(sensitiveBatchActorSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(sensitiveBatchAtSchema.safeParse(batchAt).success, true);
  // No local offset and no space-separated form: a trail whose entries carried
  // the writer's own clock reading would be reproducible in name only.
  for (const bad of ['2026-09-12T18:30:00+08:00', '2026-09-12 18:30:00', '2026-09-12T18:30:00'])
    assert.equal(sensitiveBatchAtSchema.safeParse(bad).success, false, bad);
  // A batch's name is a function of its place in the ledger, so renaming one is
  // a rewrite like any other and not an edit of a free-form label.
  assert.equal(sensitiveBatchIdSchema.safeParse('batch-000001').success, true);
  for (const bad of ['batch-1', 'batch-0000001', 'ledger-000001', 'batch-000001 '])
    assert.equal(sensitiveBatchIdSchema.safeParse(bad).success, false, bad);
  assert.equal(sensitiveBatchTokenSchema.safeParse('【姓名1】').success, true);
  for (const bad of ['姓名1', '【姓名】', '【姓名1', '【姓名1】】', '【\n1】',
    `【姓${String.fromCharCode(0x2028)}1】`, ''])
    assert.equal(sensitiveBatchTokenSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(sensitiveBatchTokenSchema.safeParse(`【${'长'.repeat(20)}1】`).success, true);
  assert.equal(sensitiveBatchTokenSchema.safeParse(`【${'长'.repeat(21)}1】`).success, false);
});

test('a request is refused by hand, in the engine\'s own order, rather than by a schema', () => {
  // The schema knows the shape; only the ordered check tells both languages to
  // fail the *same* way, which is what the acceptance compares.  Each of these
  // is one wrong thing, and the name is the engine's name for it.
  const empty = newDecisionJournal(listing.resolutionVersion, batchSalt);
  const emptyLedger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const refused = (raw) => {
    try {
      planBatch(listing, empty, emptyLedger, raw, batchSalt);
    } catch (error) {
      return error.code ?? error.name;
    }
    return null;
  };
  const base = { kind: 'replace', method: 'confirm', axis: 'row', values: [listing.rows[0].rowId],
    token: null };
  assert.equal(refused({ ...base, kind: 'purge' }), 'SENSITIVE_BATCH_KIND_INVALID');
  assert.equal(refused({ ...base, method: 'purge' }), 'SENSITIVE_BATCH_KIND_INVALID');
  assert.equal(refused({ ...base, axis: 'colour', values: ['red'] }), 'SENSITIVE_BATCH_AXIS_INVALID');
  assert.equal(refused({ ...base, values: [] }), 'SENSITIVE_BATCH_INPUT_INVALID');
  assert.equal(refused({ ...base, values: [listing.rows[0].rowId, listing.rows[0].rowId] }),
    'SENSITIVE_BATCH_INPUT_INVALID', 'a repeated value is refused, not de-duplicated');
  assert.equal(refused({ ...base, token: '【姓名1】' }), 'SENSITIVE_BATCH_TOKEN_INVALID',
    'a confirm carries no replacement of its own');
  assert.equal(refused({ ...base, method: 'token' }), 'SENSITIVE_BATCH_TOKEN_INVALID');
  assert.equal(refused({ ...base, method: 'token', token: 'nonsense' }), 'SENSITIVE_BATCH_TOKEN_INVALID');
  assert.equal(refused({ ...base, axis: 'entity', values: ['zz-9'] }), 'SENSITIVE_BATCH_TARGET_UNKNOWN');
  assert.equal(refused({ ...base, axis: 'risk', values: ['unverified'] }),
    'SENSITIVE_BATCH_SELECTION_EMPTY', 'a level with no occurrence is not an unknown target');
  assert.equal(refused({ ...base, values: [UNPLACED.rowId] }), 'SENSITIVE_BATCH_UNPLACED_SELECTED');
  // The three ways a merge is not a merge, told apart from the act itself.
  const merging = { kind: 'merge', method: 'token', axis: 'entity', token: '【姓名1】' };
  assert.equal(refused({ ...merging, values: ['name-1'] }), 'SENSITIVE_BATCH_MERGE_INCOMPLETE');
  assert.equal(refused({ ...merging, method: 'confirm', token: null, values: ['name-1', 'name-2'] }),
    'SENSITIVE_BATCH_MERGE_INCOMPLETE', 'a merge cannot accept each side\'s suggestion');
  assert.equal(refused({ ...merging, axis: 'category', values: ['name', 'phone'] }),
    'SENSITIVE_BATCH_MERGE_INCOMPLETE', 'a merge selects by entity and nothing else');
  // A key set that is not this request's keys is not a request with defaults.
  for (const raw of ['nonsense', [], {}, { ...base, extra: 1 }])
    assert.equal(refused(raw), 'SENSITIVE_BATCH_INPUT_INVALID', JSON.stringify(raw));
  assert.equal(sensitiveBatchRequestSchema.safeParse(base).success, true);
});

test('the plan is an enumeration: its counts are its lists\' lengths, and matched is changed plus in force', () => {
  const { ledger, steps } = carryOut();
  let sawUnchanged = false;
  for (const { plan } of steps) {
    const parsed = sensitiveBatchPlanSchema.parse(plan);
    assert.equal(parsed.affectedCount, parsed.affected.length);
    assert.equal(parsed.unchangedCount, parsed.unchanged.length);
    assert.equal(parsed.selectedCount, parsed.affectedCount + parsed.unchangedCount);
    assert.equal(parsed.readyAfter, parsed.undecidedAfter === 0,
      'a case is ready exactly when nothing is undecided');
    assert.ok(parsed.undecidedAfter <= parsed.undecidedBefore,
      'a batch settles rows rather than opening them');
    for (const item of parsed.unchanged) assert.equal(item.reason, 'already-in-force');
    if (parsed.unchangedCount > 0) sawUnchanged = true;
  }
  assert.ok(sawUnchanged, 'the case is built so that a selector matches more than it changes');
  assert.ok(ledger.records.length > 0);
  // A plan that disagrees with its own lists is refused, in each of the three
  // ways it could: the two counts, their sum, and the readiness flag.
  const plan = steps[0].plan;
  for (const lie of [
    { affectedCount: plan.affectedCount + 1 },
    { unchangedCount: plan.unchangedCount + 1 },
    { selectedCount: plan.selectedCount + 1 },
    { readyAfter: true, undecidedAfter: 1 },
    { undecidedAfter: plan.undecidedBefore + 1 },
  ]) assert.equal(sensitiveBatchPlanSchema.safeParse({ ...plan, ...lie }).success, false,
    `a plan claiming ${JSON.stringify(lie)} must be refused`);
});

test('the plan writes nothing, and confirmation is bound to the scope it was shown', () => {
  const decisions = newDecisionJournal(listing.resolutionVersion, batchSalt);
  const ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const before = [encodeDecisionJournal(decisions), encodeBatchJournal(ledger)];
  const first = planBatch(listing, decisions, ledger, MERGE, batchSalt);
  const again = planBatch(listing, decisions, ledger, MERGE, batchSalt);
  assert.deepEqual([encodeDecisionJournal(decisions), encodeBatchJournal(ledger)], before,
    'planning wrote no record to either journal');
  assert.equal(first.scopeDigest, again.scopeDigest, 'the same request plans the same scope twice');
  assert.deepEqual(first.affected, again.affected);
  // A digest that names a different set is refused by name rather than applied.
  assert.throws(() => confirmBatch(listing, decisions, ledger, MERGE, 'f'.repeat(64),
    { actor: batchActor, at: batchAt }, batchSalt),
  (error) => error.code === 'SENSITIVE_BATCH_SCOPE_STALE');
  // The honest confirmation still works, so the refusal above is about the
  // digest and not about the reading.
  const clicked = confirmBatch(listing, decisions, ledger, MERGE, first.scopeDigest,
    { actor: batchActor, at: batchAt }, batchSalt);
  assert.equal(clicked.batches.records.length, 1);
  assert.equal(clicked.batches.records[0].batchId, 'batch-000001');
  assert.equal(clicked.batches.records[0].scopeDigest, first.scopeDigest);
  // And the same act re-planned now changes nothing: the digest is current, so
  // this is not a stale scope but an act with no content.
  const settled = planBatch(listing, clicked.decisions, clicked.batches, MERGE, batchSalt);
  assert.equal(settled.affectedCount, 0);
  assert.throws(() => confirmBatch(listing, clicked.decisions, clicked.batches, MERGE,
    settled.scopeDigest, { actor: batchActor, at: batchAt }, batchSalt),
  (error) => error.code === 'SENSITIVE_BATCH_NO_EFFECT');
  assert.throws(() => planBatch(listing, clicked.decisions, clicked.batches, MERGE, otherBatchSalt),
    'a different salt cannot open this case');
});

test('a merge is what makes one token legal for two entities, and only a merge does', () => {
  const forged = { ...MERGE, kind: 'replace' };
  const decisions = newDecisionJournal(listing.resolutionVersion, batchSalt);
  const ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  assert.throws(() => planBatch(listing, decisions, ledger, forged, batchSalt),
    (error) => error.code === 'SENSITIVE_BATCH_CONFLICT',
    'the same values asked for as a replace would publish two people as one');
  const { decisions: after, ledger: written } = carryOut();
  const state = replayBatches(written, after);
  assert.deepEqual(state.merges, { 'name-2': 'name-1' });
  assert.deepEqual(state.mergedGroups, [{ into: 'name-1', from: ['name-1', 'name-2'] }]);
  assert.equal(state.stats.batchCount, written.records.length);
  assert.equal(state.stats.affectedCount,
    written.records.reduce((total, record) => total + record.affectedCount, 0));
  // The chain, not a hop, and a cycle refused rather than followed.
  assert.equal(canonicalEntity({ 'name-2': 'name-1', 'name-3': 'name-2' }, 'name-3'), 'name-1');
  assert.equal(canonicalEntity({}, null), null);
  assert.throws(() => canonicalEntity({ a: 'b', b: 'a' }, 'a'),
    (error) => error.code === 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
  // Every occurrence of both entities really carries the one token.
  const view = replayDecisions(after, listing, batchSalt);
  const entryOf = new Map(view.entries.map((entry) => [entry.rowId, entry]));
  const merged = listing.rows.filter((row) => ['name-1', 'name-2'].includes(row.entityId));
  assert.equal(merged.length, 2);
  assert.deepEqual([...new Set(merged.map((row) => entryOf.get(row.rowId).token))], ['【姓名1】']);
  assert.deepEqual([...new Set(merged.map((row) => entryOf.get(row.rowId).state))], ['edit']);
});

test('the ledger names the decisions it produced, and carries no value it changed', () => {
  const { decisions, ledger } = carryOut();
  for (const record of ledger.records) {
    assert.deepEqual(Object.keys(record).sort(), [...SENSITIVE_BATCH_RECORD_KEYS].sort());
    const window = decisions.records.slice(record.decisionSeqFrom - 1, record.decisionSeqTo);
    assert.equal(window.length, record.affectedCount);
    assert.equal(window[window.length - 1].digest, record.decisionDigest,
      'the batch names the last decision it wrote, so a later rewrite is visible');
    assert.ok(record.affectedCount >= 1, 'a batch that changed nothing is never a record');
    assert.equal(record.token !== null, record.method === 'token',
      'the payload and the method correspond in both directions');
    if (record.kind === SENSITIVE_BATCH_MERGE_KIND) {
      assert.equal(record.axis, 'entity');
      assert.equal(record.method, 'token');
      assert.equal(record.values.length, 2);
    }
  }
  assert.deepEqual(Object.keys(ledger).sort(), [...SENSITIVE_BATCH_JOURNAL_KEYS].sort());
  // The record's own rules are enforced by the record schema rather than merely
  // observed here: a payload that disagrees with the method, or a batch that
  // claims to have changed nothing, is a record no reader would accept.
  for (const record of ledger.records)
    assert.equal(sensitiveBatchRecordSchema.safeParse(record).success, true);
  const [firstRecord, secondRecord] = ledger.records;
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...firstRecord, affectedCount: 0 }).success, false);
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...firstRecord, seq: 0 }).success, false);
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...firstRecord, batchId: 'batch-000009' }).success, false);
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...firstRecord, actor: '' }).success, false);
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...firstRecord, entityId: 'name-1' }).success, false);
  // The two directions of "the payload matches the method", each on a record
  // that really carries the other one.
  const withToken = ledger.records.find((record) => record.method === 'token');
  const withoutToken = secondRecord;
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...withToken, token: null }).success, false);
  assert.equal(sensitiveBatchRecordSchema.safeParse({ ...withoutToken, token: '【姓名9】' }).success, false);
  const bytes = encodeBatchJournal(ledger);
  for (const row of listing.rows)
    assert.equal(bytes.includes(Buffer.from(row.text, 'utf8')), false, `the ledger leaked ${row.rowId}`);
  assert.equal(bytes.includes(Buffer.from(batchSalt, 'utf8')), false, 'the salt is not in the ledger');
  assert.equal(ledger.saltFingerprint.length, 64);
  // The record keys themselves cannot hold a value: the shape is the guarantee.
  for (const forbidden of ['text', 'entityId', 'categoryId', 'confidencePermille'])
    assert.equal(SENSITIVE_BATCH_RECORD_KEYS.includes(forbidden), false, forbidden);
  // A ledger that lost a decision it named, or was sealed for another case, is
  // refused - the record's claim and the trail have to be read together.
  const shortened = { ...decisions, records: decisions.records.slice(0, -1) };
  assert.throws(() => replayBatches(ledger, shortened),
    (error) => error.code === 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
  assert.throws(() => replayBatches(ledger, newDecisionJournal(listing.resolutionVersion, otherBatchSalt)),
    (error) => error.code === 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
});

test('the structure check reads the chain as strings, and that is the boundary', () => {
  const { ledger } = carryOut();
  assert.equal(batchLedgerStructureProblem(ledger), null);
  assert.equal(sensitiveBatchJournalSchema.safeParse(ledger).success, true);
  assert.equal(batchLedgerStructureProblem({ ...ledger, records: ledger.records.slice(1) }),
    'Batch 1 is out of sequence');
  assert.equal(batchLedgerStructureProblem({ ...ledger, records: [...ledger.records].reverse() }),
    'Batch 1 is out of sequence');
  assert.equal(batchLedgerStructureProblem({ ...ledger, note: 'somebody added a field' }),
    'The ledger does not carry exactly its own keys');
  assert.equal(batchLedgerStructureProblem({ ...ledger, records: 'many' }), 'The records are not a list');
  for (const notALedger of [null, [], 'ledger', 7, { batchVersion: SENSITIVE_BATCH_VERSION }])
    assert.ok(batchLedgerStructureProblem(notALedger), JSON.stringify(notALedger));
  const unlinked = { ...ledger, records: [ledger.records[0],
    { ...ledger.records[1], previousDigest: 'b'.repeat(64) }, ...ledger.records.slice(2)] };
  assert.equal(batchLedgerStructureProblem(unlinked), 'Batch 2 does not link to the one before it');
  // Edit a record's contents and repair the whole chain around it.  The shared
  // layer compares digests as strings and is meant to pass this; the side that
  // recomputes them cannot tell it apart either, because the forgery rewrote the
  // history consistently - which is the boundary, stated rather than implied.
  const repaired = structuredClone(ledger);
  repaired.records[0].actor = 'somebody else';
  repaired.records.forEach((record, index) => {
    if (index > 0) record.previousDigest = repaired.records[index - 1].digest;
    record.digest = batchRecordDigest(record);
  });
  assert.equal(batchLedgerStructureProblem(repaired), null,
    'the renderer can prove the ledger was not rewritten, not that a record means what it says');
  assert.equal(parseBatchJournal(repaired).records[0].actor, 'somebody else');
  // What the reader *does* catch is a record that no longer digests to the name
  // it carries - and the honest ledger is accepted by both, so the refusal is
  // about the forgery rather than about the reading.
  const unrepaired = structuredClone(ledger);
  unrepaired.records[0].actor = 'somebody else';
  assert.throws(() => parseBatchJournal(unrepaired),
    (error) => error.code === 'SENSITIVE_BATCH_JOURNAL_TAMPERED');
  assert.deepEqual(parseBatchJournal(ledger), ledger);
  assert.equal(batchRecordDigest(ledger.records[0]), ledger.records[0].digest);
});

test('the case reaches ready through the batch path, and what is not settled keeps it blocked', () => {
  const { decisions } = carryOut();
  const view = replayDecisions(decisions, listing, batchSalt);
  assert.equal(view.stats.rowCount, listing.rows.length);
  assert.equal(view.stats.undecidedCount, 0);
  assert.equal(view.stats.readyToPublish, true);
  assert.equal(view.stats.unplacedSettledCount, 1, 'the occurrence nobody placed was named by a token');
  // The same acts one short of the end: the unplaced row is what holds the case
  // up, so a plan that stops before it reports a case that is still blocked.
  let partial = newDecisionJournal(listing.resolutionVersion, batchSalt);
  let partialLedger = newBatchJournal(listing.resolutionVersion, batchSalt);
  for (const request of requests.slice(0, -1)) {
    const plan = planBatch(listing, partial, partialLedger, request, batchSalt);
    const result = confirmBatch(listing, partial, partialLedger, request, plan.scopeDigest,
      { actor: batchActor, at: batchAt }, batchSalt);
    partial = result.decisions;
    partialLedger = result.batches;
  }
  const blocked = replayDecisions(partial, listing, batchSalt);
  assert.equal(blocked.stats.undecidedCount, 1);
  assert.equal(blocked.stats.readyToPublish, false);
  const last = planBatch(listing, partial, partialLedger, requests[requests.length - 1], batchSalt);
  assert.equal(last.stateBefore, 'blocked');
  assert.deepEqual([last.undecidedBefore, last.undecidedAfter], [1, 0]);
  assert.equal(last.readyAfter, true);
});

test('an act nobody took writes nothing, and an act the case cannot hold is refused', () => {
  // A confirmation is signed by an actor at a time; the layer refuses an empty
  // name or a malformed clock rather than inventing either.
  const decisions = newDecisionJournal(listing.resolutionVersion, batchSalt);
  const ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const plan = planBatch(listing, decisions, ledger, DOCUMENT_CONFIRM, batchSalt);
  for (const input of [{ actor: '', at: batchAt }, { actor: batchActor, at: 'yesterday' },
    { actor: batchActor, at: '2026-09-12T18:30:00+08:00' }]) {
    assert.throws(() => confirmBatch(listing, decisions, ledger, DOCUMENT_CONFIRM, plan.scopeDigest,
      input, batchSalt), (error) => error.code === 'SENSITIVE_BATCH_INPUT_INVALID');
  }
  // A later clock is a different reading of the same act, and both are records.
  const result = confirmBatch(listing, decisions, ledger, DOCUMENT_CONFIRM, plan.scopeDigest,
    { actor: batchActor, at: batchLater }, batchSalt);
  assert.equal(result.decisions.records[0].at, batchLater);
  assert.equal(result.batches.records[0].at, batchLater);
});

test('a single row-scoped batch confirms more than 64 suggestions without hitting the old cap', () => {
  const baseRow = listing.rows.find((item) => item.suggestedToken !== null);
  assert.ok(baseRow);
  const spanLen = baseRow.end - baseRow.start;
  const rows = Array.from({ length: 250 }, (_, index) => ({
    ...baseRow,
    rowId: `${baseRow.documentId}#${baseRow.categoryId}:${index * 20}`,
    mentionId: `${baseRow.documentId}:${index * 20}`,
    start: index * 20,
    end: index * 20 + spanLen,
  }));
  const largeListing = {
    ...listing,
    documents: listing.documents.map((doc) => doc.documentId === baseRow.documentId
      ? { ...doc, textLength: 250 * 20 + spanLen } : doc),
    rows,
    stats: {
      rowCount: 250, placedCount: 250, unplacedCount: 0,
      byCategory: { [baseRow.categoryId]: 250 },
      byRisk: { [baseRow.risk]: 250 },
      byDocument: { [baseRow.documentId]: 250 },
      conflictRowCount: 0,
    },
  };
  const decisions = newDecisionJournal(largeListing.resolutionVersion, batchSalt);
  const ledger = newBatchJournal(largeListing.resolutionVersion, batchSalt);
  const request = { kind: 'replace', method: 'confirm', axis: 'row', values: rows.map((r) => r.rowId), token: null };
  const plan = planBatch(largeListing, decisions, ledger, request, batchSalt);
  assert.equal(plan.affectedCount, 250);
  const result = confirmBatch(largeListing, decisions, ledger, request, plan.scopeDigest,
    { actor: batchActor, at: batchAt }, batchSalt);
  const view = replayDecisions(result.decisions, largeListing, batchSalt);
  assert.equal(view.stats.undecidedCount, 0);
  assert.equal(view.stats.settledCount, 250);
});
