// WB-03.  **Crash-state reconstruction**: what the case is left holding when a write
// is interrupted, rebuilt from a real act rather than injected into the product.
//
// The method, and its limit, stated first because the two are easy to confuse.  Each
// case here runs a *real* act to completion and then removes what an interruption
// would not have written - a record file, a terminal ledger line, the batch ledger.
// What that produces is the state an interruption leaves, byte for byte, because the
// files removed are files the product wrote and nothing else is touched.  What it
// does **not** produce is evidence that the *write path* stops correctly: that needs
// an interruption at the boundary itself, and `case-review-write-interruption.test.mjs`
// is where those readings live.
//
// The states below are the ones the earlier version of this file claimed did not
// exist, and the claim is withdrawn in `docs/WB-01-接线与权限设计.md` Section 4.9.6:
// `batch.apply` commits two trails in two steps, so the window between them produces
// a readable tree that is neither what the act found nor what it meant; and records
// are written one file at a time, so any interruption leaves a prefix of the intended
// set.  That is exactly the state a crash leaves, and it is not exotic.
//
// The consistency reading is the same in every case: with nothing unsettled, the
// trail on disk is the last committed act's product; with an act unsettled, the
// unsettled row's own readings are what a recovery rule is written from.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EMPTY_TREE, treeOf } from '../../desktop/electron/case/append-store.ts';
import { parseLedger } from '../../desktop/electron/case/idempotency-ledger.ts';
import { ledgerPath } from '../../desktop/electron/case/commit-store.ts';
import { BATCH_TRAIL } from '../../desktop/electron/review/batch-journal-store.ts';
import { DECISION_TRAIL } from '../../desktop/electron/review/decision-journal-store.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { call, exists, makeReviewCase, makeReviewController, refusal } from './fixtures/review-channel-case.mjs';

const AUDIT = '04_审计与恢复';

const readLedgerRows = async (info) => {
  const path = ledgerPath(info.caseRoot);
  if (!(await exists(path))) return [];
  const parsed = parseLedger(await readFile(path, 'utf8'));
  assert.equal(parsed.ok, true, 'the ledger the product wrote must parse');
  return parsed.rows;
};
const appendRows = async (info) => (await readLedgerRows(info)).filter((row) => row.commitKind === 'append-files');
const ledgerLines = async (info) =>
  (await readFile(ledgerPath(info.caseRoot), 'utf8')).split('\n').filter((line) => line.length);
const dropLastLine = async (info) =>
  writeFile(ledgerPath(info.caseRoot), `${(await ledgerLines(info)).slice(0, -1).join('\n')}\n`);

const ownedNames = async (info, prefixes) =>
  (await readdir(join(info.caseRoot, AUDIT))).filter((name) => prefixes.some((p) => name.startsWith(p))).sort();

/** The files this action's trail is made of, read the way the product reads them. */
async function readTreeFiles(info, prefixes) {
  const names = await ownedNames(info, prefixes);
  const files = [];
  for (const name of names) files.push({ name, text: await readFile(join(info.caseRoot, AUDIT, name), 'utf8') });
  return files;
}

/** The readings the recovery rule is written in terms of, taken from the case. */
async function readings(info, prefixes = BATCH_TRAIL.prefixes) {
  const rows = await appendRows(info);
  const lastCommitted = [...rows].reverse().find((row) => row.state === 'committed') ?? null;
  const pending = rows.find((row) => row.state === 'pending'
    && !rows.some((other) => other.operationId === row.operationId && other.state !== 'pending')) ?? null;
  const files = await readTreeFiles(info, prefixes);
  return { rows, lastCommitted, pending, tree: treeOf(files), files };
}

/** The ledger and the trail agree about the case.
 *
 *  What is checkable from the ledger alone is stated exactly, and the part that is
 *  *not* is stated as such: with nothing unsettled, the trail on disk must be the
 *  last committed act's product.  With an act unsettled, the disk may legitimately
 *  hold files no committed act produced - an abandoned attempt leaves what it wrote -
 *  so there is no chain to check between rows, and pretending otherwise would be a
 *  claim about the ledger that the ledger cannot support.  What *is* readable in
 *  that state is the unsettled row's own readings, which is what the recovery rule
 *  is written in terms of. */
async function assertLedgerMatchesTrail(info, prefixes = BATCH_TRAIL.prefixes) {
  const { rows, files, lastCommitted, pending } = await readings(info, prefixes);
  const tree = treeOf(files);
  if (pending === null) {
    assert.equal(tree.digest, lastCommitted === null ? EMPTY_TREE.digest : lastCommitted.artifactDigest,
      'with nothing unsettled, the trail on disk is the last committed act’s product');
  } else {
    assert.match(pending.preStateDigest, /^[0-9a-f]{64}$/, 'the unsettled act records the tree it found');
    assert.match(pending.intendedWriteDigest, /^[0-9a-f]{64}$/, 'and the tree it meant');
  }
  return { rows, files, lastCommitted, pending, tree };
}

async function prepared(label) {
  const info = await makeReviewCase(label);
  const controller = await makeReviewController(info);
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  return { info, controller, view: listed.result };
}

test('a half-written act that can be re-run is finished, with no second copy of anything', async () => {
  // The one partial state a single-record act can leave: the seal landed and the
  // record did not.  It is a legal, readable trail - a sealed case with no records -
  // and it is *neither* the pre-state (which was nothing at all) *nor* the intended
  // state.  A later act cannot produce it, because its pre-state is the previous
  // act's trail; the first act of a case is where this window is.
  const { info, controller, view } = await prepared('半写');
  const request = { clientToken: randomUUID(), kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest({ records: [] }) };
  const first = await call(info, controller, 'review.decide', request);
  assert.equal(first.ok, true, JSON.stringify(first));
  const before = await ownedNames(info, DECISION_TRAIL.prefixes);
  assert.equal(before.length, 2);
  await rm(join(info.caseRoot, AUDIT, before.find((name) => name.startsWith('decision-v2-0'))));
  await dropLastLine(info);

  const partial = await readings(info);
  assert.deepEqual(partial.files.map((file) => file.name), ['decision-v2-header.json']);
  assert.equal(partial.pending !== null, true, 'the act is still unsettled');
  assert.notEqual(partial.tree.digest, partial.pending.preStateDigest,
    'the seal alone is already a different tree');
  assert.notEqual(partial.tree.digest, partial.pending.intendedWriteDigest, 'and not the intended one');

  // The same token finishes it.  `review.decide`'s record is a function of the
  // request, the listing, the salt and the trail, so re-running writes exactly the
  // missing record: one record per act, never two for one decision.
  const finished = await call(info, controller, 'review.decide', request);
  assert.equal(finished.ok, true, JSON.stringify(finished));
  assert.equal(finished.result.records.length, 1);
  const names = await ownedNames(info, DECISION_TRAIL.prefixes);
  assert.equal(names.length, 2, `a seal and one record: ${names.join(', ')}`);
  assert.equal(names.filter((name) => name.startsWith('decision-v2-000001')).length, 1);
  // Completed *in place*: no `abandoned` line, because the act did partly apply and
  // `abandoned` means "the product equals the pre-state, so it did not".
  assert.equal((await appendRows(info)).map((row) => row.state).join(','), 'pending,committed');
  const settled = await assertLedgerMatchesTrail(info);
  assert.equal(settled.rows.filter((row) => row.state === 'committed').length, 1);
});

/** Take a real batch act apart at one of its two windows, and hand back what the
 *  case is left holding.  `between` decides which: `records` removes the act's last
 *  record, `ledgers` removes the batch ledger.  Both leave a legal trail that is a
 *  *proper part* of what the act intended - which is exactly the state the earlier
 *  claim that no such state exists was wrong about. */
async function interruptedBatch(label, between) {
  const { info, controller, view } = await prepared(label);
  const documents = [...new Set(view.rows.map((row) => row.documentId))].sort();
  const plan = await call(info, controller, 'batch.plan', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const request = { kind: 'replace', method: 'confirm', axis: 'document', values: [documents[0]],
    token: null, scopeDigest: plan.result.scopeDigest, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest({ records: [] }), clientToken: randomUUID() };
  const applied = await call(info, controller, 'batch.apply', request);
  assert.equal(applied.ok, true, JSON.stringify(applied));
  assert.ok(applied.result.records.length >= 2,
    'this case must drive more than one record, or the record window would be empty');

  const whole = await ownedNames(info, BATCH_TRAIL.prefixes);
  // The seal is named `decision-v2-header.json`, which also starts with `decision-`:
  // taking it for a record would make the "interruption" a missing seal instead.
  const records = whole.filter((name) => name.startsWith('decision-v2-0'));
  if (between === 'records') await rm(join(info.caseRoot, AUDIT, records[records.length - 1]));
  else for (const name of whole.filter((name) => name.startsWith('batch-')))
    await rm(join(info.caseRoot, AUDIT, name));
  await dropLastLine(info);
  return { info, controller, request, applied, documents, plan };
}

test('a batch interrupted between its records blocks, and says which refusal', async () => {
  const { info, controller, request, applied } = await interruptedBatch('记录中断', 'records');
  const state = await readings(info);
  assert.equal(state.pending !== null, true, 'the act is unsettled');
  assert.notEqual(state.tree.digest, state.pending.intendedWriteDigest, 'not the intended tree');
  assert.notEqual(state.tree.digest, state.pending.preStateDigest, 'and not the pre-state either');
  assert.ok(state.files.some((file) => file.name.startsWith('batch-')),
    'the batch ledger is there, because this window is inside the records');

  const files = await ownedNames(info, BATCH_TRAIL.prefixes);
  const rows = await appendRows(info);
  // A new intent is refused by the **gate** - not by a scope check, and not by
  // staleness: nothing this layer can read says whether the lawyer wanted the part
  // that landed.
  const fresh = await call(info, controller, 'batch.apply', { ...request, clientToken: randomUUID(),
    expectedDecisionDigest: decisionTrailDigest(applied.result) });
  assert.equal(refusal(fresh), 'IDEMPOTENCY_INDETERMINATE');
  const sameToken = await call(info, controller, 'batch.apply', request);
  assert.equal(refusal(sameToken), 'DUPLICATE_IN_FLIGHT',
    'the same token gets the in-flight answer, which is what `commitReplace` gives this state');
  assert.deepEqual(await ownedNames(info, BATCH_TRAIL.prefixes), files, 'a refusal wrote a file');
  assert.deepEqual(await appendRows(info), rows, 'a refusal wrote a ledger row');
});

test('a batch interrupted between its two ledgers blocks the same way', async () => {
  const { info, controller, request, applied } = await interruptedBatch('两本台账之间', 'ledgers');
  const state = await readings(info);
  assert.equal(await exists(join(info.caseRoot, AUDIT, 'batch-header.json')), false,
    'the batch ledger never landed');
  assert.ok(state.files.some((file) => file.name.startsWith('decision-v2-0')),
    'the decisions the act drove are on disk');
  // The case now holds decisions that no batch ledger accounts for.  That is the
  // disagreement an operator acts on, and it is *visible*: the trail on disk is not
  // the last committed act's product.
  const committedProduct = state.lastCommitted === null ? EMPTY_TREE.digest : state.lastCommitted.artifactDigest;
  assert.notEqual(state.tree.digest, committedProduct,
    'the trail on disk is not what any committed act produced');
  const mismatch = await assertLedgerMatchesTrail(info).then(() => null, (error) => error.message);
  assert.equal(mismatch, null, 'an unsettled act is a state the helper describes rather than rejects');

  const rows = await appendRows(info);
  const files = await ownedNames(info, BATCH_TRAIL.prefixes);
  assert.equal(refusal(await call(info, controller, 'batch.apply', { ...request,
    clientToken: randomUUID(), expectedDecisionDigest: decisionTrailDigest(applied.result) })),
  'IDEMPOTENCY_INDETERMINATE');
  assert.deepEqual(await appendRows(info), rows);
  assert.deepEqual(await ownedNames(info, BATCH_TRAIL.prefixes), files);
});

test('an unsettled batch blocks fresh review reads and writes even with the actual decision digest', async () => {
  const { info, controller, view } = await prepared('先读后写');
  const documents = [...new Set(view.rows.map((row) => row.documentId))].sort();
  const plan = await call(info, controller, 'batch.plan', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null });
  const applied = await call(info, controller, 'batch.apply', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null, scopeDigest: plan.result.scopeDigest,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest({ records: [] }), clientToken: randomUUID() });
  assert.equal(applied.ok, true, JSON.stringify(applied));
  for (const name of await ownedNames(info, BATCH_TRAIL.prefixes))
    if (name.startsWith('batch-')) await rm(join(info.caseRoot, AUDIT, name));
  await dropLastLine(info);

  // All decision records are still present. Their head matches the actual
  // result above, but the batch itself has no terminal ledger line.
  const before = await assertLedgerMatchesTrail(info);
  assert.ok(before.pending);
  for (const action of ['decisions.state', 'review.snapshot'])
    assert.equal(refusal(await call(info, controller, action)), 'IDEMPOTENCY_INDETERMINATE');
  const write = await call(info, controller, 'batch.apply', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null, scopeDigest: plan.result.scopeDigest,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(applied.result), clientToken: randomUUID() });
  assert.equal(refusal(write), 'IDEMPOTENCY_INDETERMINATE',
    'the gate must answer, not the digest comparison');
  assert.notEqual(refusal(write), 'SENSITIVE_DECISION_STALE');
  assert.deepEqual(await assertLedgerMatchesTrail(info), before);
});

test('records without a seal are damaged, and the refusal does not wait on a digest', async () => {
  const { info, controller, view } = await prepared('无封印');
  const digest = decisionTrailDigest({ records: [] });
  const first = await call(info, controller, 'review.decide', { clientToken: randomUUID(), kind: 'keep',
    rowId: view.rows[0].rowId, actor: '刘律师', expectedDecisionDigest: digest });
  assert.equal(first.ok, true, JSON.stringify(first));

  await rm(join(info.caseRoot, AUDIT, 'decision-v2-header.json'));
  // The record is still there and still readable; only the seal that binds the case
  // to it is gone.
  assert.equal((await ownedNames(info, DECISION_TRAIL.prefixes)).some((n) => n.startsWith('decision-v2-0')), true);

  // Reading refuses rather than reporting an empty trail: "no records" and "records
  // nobody can bind" are different statements about the case.
  assert.equal(refusal(await call(info, controller, 'decisions.state')),
    'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  // ... and the write refuses for the *same* reason even though the digest it is
  // handed is the correct one for the trail that is there.  A refusal that only
  // happened because the caller's digest was old would be a refusal for the wrong
  // reason, and would let a caller who read afresh walk into the damage.
  const fresh = decisionTrailDigest({ records: [] });
  const write = await call(info, controller, 'review.decide', { clientToken: randomUUID(), kind: 'keep',
    rowId: view.rows[1].rowId, actor: '刘律师', expectedDecisionDigest: fresh });
  assert.equal(refusal(write), 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  assert.notEqual(refusal(write), 'SENSITIVE_DECISION_STALE');
});

test('the readings a recovery rule needs are all on the case', async () => {
  // The rule is executable only if its inputs are readable, so this asserts the
  // inputs rather than the prose: the unsettled row names the tree it found and the
  // tree it meant, the trail's file names are readable, and the tree on disk can be
  // recomputed from them.
  const { info, controller, view } = await prepared('恢复读数');
  const request = { clientToken: randomUUID(), kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest({ records: [] }) };
  assert.equal((await call(info, controller, 'review.decide', request)).ok, true);
  const names = await ownedNames(info, DECISION_TRAIL.prefixes);
  await rm(join(info.caseRoot, AUDIT, names.find((name) => name.startsWith('decision-'))));
  await dropLastLine(info);

  const { pending, tree, files } = await readings(info);
  assert.ok(pending !== null, 'an unsettled row is readable, which is what a rule starts from');
  assert.match(pending.preStateDigest, /^[0-9a-f]{64}$/, 'the tree the act found is recorded');
  assert.match(pending.intendedWriteDigest, /^[0-9a-f]{64}$/, 'the tree it meant is recorded');
  assert.equal(pending.preStateBytes, 0, 'and how much was there is recorded too');
  assert.equal(pending.artifactDigest, null, 'nothing was measured, because nothing settled');
  assert.equal(files.length, 1, 'the tree on disk can be enumerated by name');

  // The three readings decide the rule's cases, and this is the one that applies
  // here: a proper part of the intent, on an act that can be re-run.
  const recomputed = treeOf(files);
  assert.equal(recomputed.digest, tree.digest, 'the tree digest can be recomputed from the names and bytes');
  assert.notEqual(recomputed.digest, pending.intendedWriteDigest, 'not the intended tree, so not applied');
  assert.notEqual(recomputed.digest, pending.preStateDigest, 'not the pre-state either, so not untouched');
});
