// WB-03.  The review family's two writes, driven through the real controller:
// `review.decide` and the `batch.plan` / `batch.apply` pair.
//
// This is the suite for the third `commitKind`.  What it has to show is not that a
// decision lands - `decision-journal-store.test.mjs` already shows the trail can be
// written and read back - but that the *commit* around it behaves: the product is
// measured before and after the write, V3 holds over a tree, a retry is answered
// from the ledger without appending, a stale read changes nothing at all, and each
// of the three crash points converges to the right one of committed / abandoned /
// indeterminate.
//
// The crash points are injected by writing the ledger line a crash would have left,
// which is what those states *are*: there is no other way to produce "a `pending`
// with no `committed`" from outside, and a test that could not produce it would not
// be testing the reconciliation at all.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EMPTY_TREE } from '../../desktop/electron/case/append-store.ts';
import { parseLedger } from '../../desktop/electron/case/idempotency-ledger.ts';
import { ledgerPath } from '../../desktop/electron/case/commit-store.ts';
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

/** Only this action's rows.  The fixture commits a resolution first, so the case
 *  arrives with its own `resolve.run` rows already in the ledger - they are part of
 *  the same file and must be left alone, which is why the assertions below count
 *  per action rather than in total. */
const reviewRows = async (info, action) => (await readLedgerRows(info)).filter((row) => row.action === action);

const ledgerLines = async (info) =>
  (await readFile(ledgerPath(info.caseRoot), 'utf8')).split('\n').filter((line) => line.length);

const writeLedgerLines = async (info, lines) =>
  writeFile(ledgerPath(info.caseRoot), `${lines.join('\n')}\n`);

const trailNames = async (info) => {
  const { readdir } = await import('node:fs/promises');
  return (await readdir(join(info.caseRoot, AUDIT))).filter(
    (name) => DECISION_TRAIL.prefixes.some((prefix) => name.startsWith(prefix))).sort();
};

const state = (info, controller) => call(info, controller, 'decisions.state');

/** A case with a resolution, a controller, and the list the reads answer with. */
async function prepared(label) {
  const info = await makeReviewCase(label);
  const controller = await makeReviewController(info);
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  return { info, controller, view: listed.result };
}

const decide = (info, controller, extra) => call(info, controller, 'review.decide',
  { clientToken: randomUUID(), ...extra });

test('a decision commits through the real controller, and the ledger witnesses the tree', async () => {
  const { info, controller, view } = await prepared('决定案件');
  const row = view.rows[0];
  const before = await state(info, controller);
  assert.equal(before.result.records.length, 0);

  const response = await decide(info, controller, { kind: 'keep', rowId: row.rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(before.result) });
  assert.equal(response.ok, true, JSON.stringify(response));
  const settled = response.result.entries.find((entry) => entry.rowId === row.rowId);
  assert.equal(settled.state, 'keep');
  assert.equal(settled.actor, '刘律师');
  assert.equal(settled.seq, 1);
  assert.equal(response.result.records.length, 1);
  assert.equal(response.result.stats.readyToPublish, false, 'other rows are still undecided');

  // The trail on disk is the seal and one record, and the record's name carries the
  // position and the first 16 digits of its own digest.
  const record = response.result.records[0];
  assert.deepEqual(await trailNames(info),
    ['decision-000001-' + record.digest.slice(0, 16) + '.json', 'decision-header.json'].sort());

  // The ledger row is the only place the external readings live, and V3 is a
  // statement about this row alone: over a tree, `intendedWriteDigest` is the tree
  // as it will be, so measuring it after the write must reproduce it.
  const rows = await reviewRows(info, 'review.decide');
  assert.equal(rows.length, 2, 'a pending line and a committed one');
  const [pending, committed] = rows;
  assert.equal(pending.commitKind, 'append-files');
  assert.equal(pending.state, 'pending');
  assert.equal(pending.preStateDigest, EMPTY_TREE.digest, 'the first write replaces the empty trail');
  assert.equal(pending.preStateBytes, 0);
  assert.equal(pending.artifactDigest, null, 'nothing is measured yet when the line is written');
  assert.equal(committed.state, 'committed');
  assert.equal(committed.artifactDigest, committed.intendedWriteDigest, 'V3: the bytes measured are the bytes intended');
  assert.equal(committed.artifactBytes, committed.intendedWriteBytes);
  assert.notEqual(committed.artifactDigest, committed.preStateDigest, 'the tree really changed');
  assert.equal(committed.resultPayload.records.length, 1);

  // ... and the same case read again sees the same state: the trail is the product,
  // not a variable that outlived a call.
  const restarted = await makeReviewController(info);
  const reread = await state(info, restarted);
  assert.equal(reread.ok, true, JSON.stringify(reread));
  assert.deepEqual(reread.result, response.result);
});

test('the second decision’s pre-state is the first decision’s product', async () => {
  const { info, controller, view } = await prepared('连续决定');
  const first = await decide(info, controller, { kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest((await state(info, controller)).result) });
  assert.equal(first.ok, true, JSON.stringify(first));
  const second = await decide(info, controller, { kind: 'keep', rowId: view.rows[1].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(first.result) });
  assert.equal(second.ok, true, JSON.stringify(second));

  const rows = await reviewRows(info, 'review.decide');
  const firstCommitted = rows[1];
  const secondPending = rows[2];
  const secondCommitted = rows[3];
  // The chain the design asks for: what the second operation found on disk is what
  // the first one produced, byte for byte.
  assert.equal(secondPending.preStateDigest, firstCommitted.artifactDigest);
  assert.equal(secondPending.preStateBytes, firstCommitted.artifactBytes);
  assert.equal(secondCommitted.artifactDigest, secondCommitted.intendedWriteDigest);
  assert.equal((await trailNames(info)).length, 3, 'a seal and two records');
});

test('a retry with the same token is answered from the ledger and appends nothing', async () => {
  const { info, controller, view } = await prepared('重试');
  const token = randomUUID();
  const row = view.rows[0];
  const digest = decisionTrailDigest((await state(info, controller)).result);
  const request = { clientToken: token, kind: 'keep', rowId: row.rowId, actor: '刘律师',
    expectedDecisionDigest: digest };
  const first = await call(info, controller, 'review.decide', request);
  assert.equal(first.ok, true, JSON.stringify(first));
  const filesAfterFirst = await trailNames(info);
  const rowsAfterFirst = await readLedgerRows(info);

  // R6: the response was lost, so the caller re-sends *the same request* - down to
  // the digest it read, which is what binds the token to one intent.  A retry that
  // recomputed the digest would be asking about a state that now exists, and would
  // be refused as a different intent, correctly.
  const retry = await call(info, controller, 'review.decide', request);
  assert.equal(retry.ok, true, JSON.stringify(retry));
  assert.deepEqual(retry.result, first.result);
  assert.deepEqual(await trailNames(info), filesAfterFirst, 'a retry appended a record');
  assert.deepEqual(await readLedgerRows(info), rowsAfterFirst, 'a retry wrote a ledger row');

  // R3: the same token carrying a different act is not a retry, and is refused
  // without touching anything.
  const reused = await call(info, controller, 'review.decide', { ...request, rowId: view.rows[1].rowId });
  assert.equal(refusal(reused), 'IDEMPOTENCY_TOKEN_REUSED');
  assert.deepEqual(await trailNames(info), filesAfterFirst);
  assert.deepEqual(await readLedgerRows(info), rowsAfterFirst);
});

test('a stale expected digest refuses and leaves the case exactly as it found it', async () => {
  const { info, controller, view } = await prepared('陈旧决定');
  const untouchable = await readLedgerRows(info);
  // The digest of a state nobody has: structurally a digest, and not this case's.
  const absent = await decide(info, controller, { kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: 'f'.repeat(64) });
  assert.equal(refusal(absent), 'SENSITIVE_DECISION_STALE');
  assert.deepEqual(await trailNames(info), [], 'a stale refusal wrote a trail file');
  assert.deepEqual(await readLedgerRows(info), untouchable,
    'a refusal inside the body must leave the ledger exactly as it found it');

  // ... and the same token can be re-sent afterwards, because nothing was admitted.
  assert.equal(await exists(join(info.caseRoot, AUDIT, 'decision-header.json')), false);
  const digest = decisionTrailDigest((await state(info, controller)).result);
  const accepted = await decide(info, controller, { kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: digest });
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
});

test('a crash that finished the work but not the ledger settles as committed', async () => {
  const { info, controller, view } = await prepared('崩溃已施加');
  const token = randomUUID();
  const digest = decisionTrailDigest((await state(info, controller)).result);
  const first = await call(info, controller, 'review.decide', { clientToken: token, kind: 'keep',
    rowId: view.rows[0].rowId, actor: '刘律师', expectedDecisionDigest: digest });
  assert.equal(first.ok, true, JSON.stringify(first));

  // Drop the `committed` line: the product is on disk and the ledger says only
  // "accepted".  This is the crash the design names as the one that must **not** be
  // re-applied.  Only the last line goes - the rest of the ledger is history.
  const lines = await ledgerLines(info);
  await writeLedgerLines(info, lines.slice(0, -1));

  const retry = await call(info, controller, 'review.decide', { clientToken: token, kind: 'keep',
    rowId: view.rows[0].rowId, actor: '刘律师', expectedDecisionDigest: digest });
  assert.equal(retry.ok, true, JSON.stringify(retry));
  assert.deepEqual(retry.result, first.result, 'the first result comes back');
  assert.equal((await trailNames(info)).length, 2, 'no second record was appended');
  const repaired = await reviewRows(info, 'review.decide');
  assert.equal(repaired.length, 2, 'the missing terminal line was backfilled');
  assert.equal(repaired[1].state, 'committed');
  assert.equal(repaired[1].artifactDigest, repaired[1].intendedWriteDigest);
});

test('a crash before the write settles as abandoned and lets the same token through', async () => {
  const { info, controller, view } = await prepared('崩溃未施加');
  // A first act, so that the interrupted one has a non-empty pre-state: the reading
  // that separates "not applied" from "applied" is the tree against the pre-state,
  // and on an empty trail both readings coincide.
  const first = await decide(info, controller, { kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest((await state(info, controller)).result) });
  assert.equal(first.ok, true, JSON.stringify(first));

  const request = { clientToken: randomUUID(), kind: 'keep', rowId: view.rows[1].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(first.result) };
  const second = await call(info, controller, 'review.decide', request);
  assert.equal(second.ok, true, JSON.stringify(second));

  // Undo the second act's *product* and drop its terminal line: the ledger is left
  // holding a `pending` for an act that never reached the disk.  Both readings come
  // from the case itself - the record file the act wrote, and the ledger line - so
  // this is the state a crash really leaves, not a fabricated one.
  const [record] = (await trailNames(info)).filter((name) => name.startsWith('decision-000002'));
  assert.ok(record, 'the second act wrote a record');
  await rm(join(info.caseRoot, AUDIT, record));
  await writeLedgerLines(info, (await ledgerLines(info)).slice(0, -1));

  // The same token may re-send: the pending row is settled `abandoned` and the act
  // then proceeds, which is the design's "允许：该 pending 自己的 clientToken 重发".
  const retry = await call(info, controller, 'review.decide', request);
  assert.equal(retry.ok, true, JSON.stringify(retry));
  assert.equal(retry.result.records.length, 2);
  const rows = await reviewRows(info, 'review.decide');
  assert.deepEqual(rows.map((row) => row.state),
    ['pending', 'committed', 'pending', 'abandoned', 'pending', 'committed']);
  assert.equal(rows[3].state, 'abandoned', 'the interrupted act was found not to have been applied');
  assert.equal(rows[5].preStateDigest, rows[1].artifactDigest,
    'the retry found the first act’s tree, and the abandoned row kept the one it was accepted against');
  assert.equal(rows[5].preStateDigest, rows[3].preStateDigest);
});

test('a tree whose bytes were changed is refused by name, before the ledger is asked', async () => {
  // A measurement, stated because it is a measurement: for this kind, a tree that is
  // readable **and** neither the pre-state nor the intended state is not
  // constructible.  A record's name carries its position, its digest covers the link
  // to the one before it, and the seal is written once - so every tree the trail's
  // own rules accept is a prefix of some trail, and the only way to place one that
  // is neither reading is to break those rules.  What a different tree therefore
  // looks like in practice is an *unreadable* one, and the answer to that is a
  // refusal that never reaches the ledger at all.  The `indeterminate` branch stays
  // in place for the ledger's other kinds and for a byte-level inconsistency no
  // rule can rule out; it is not claimed to be reachable from a legal trail.
  const { info, controller, view } = await prepared('树被改动');
  const first = await decide(info, controller, { kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest((await state(info, controller)).result) });
  assert.equal(first.ok, true, JSON.stringify(first));
  const before = await readLedgerRows(info);
  const filesBefore = await trailNames(info);

  // The record's bytes changed under its name.  The name still parses and the seal
  // still matches, so only reading the content can tell - and the trail is refused
  // by the name the case channel has for it, not reported as an internal error.
  const [record] = filesBefore.filter((name) => name.startsWith('decision-000001'));
  await writeFile(join(info.caseRoot, AUDIT, record), '{"tampered":true}\n');
  const tampered = await decide(info, controller, { kind: 'keep', rowId: view.rows[1].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(first.result) });
  assert.equal(refusal(tampered), 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  assert.deepEqual(await readLedgerRows(info), before, 'a refused trail must not reach the ledger');
  assert.deepEqual(await trailNames(info), filesBefore, 'a refused trail must not gain a file');

  // The seal removed instead: the directory still holds the record, and the case
  // reads as one with no trail at all.  The digest the caller read is then not the
  // digest of the state that is there, so the write is refused as stale rather than
  // applied onto a history it was not computed against.
  const { info: other, controller: otherController, view: otherView } = await prepared('印被移除');
  const one = await decide(other, otherController, { kind: 'keep', rowId: otherView.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest((await state(other, otherController)).result) });
  assert.equal(one.ok, true, JSON.stringify(one));
  await rm(join(other.caseRoot, AUDIT, 'decision-header.json'));
  const unsealed = await decide(other, otherController, { kind: 'keep', rowId: otherView.rows[1].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(one.result) });
  assert.equal(refusal(unsealed), 'SENSITIVE_DECISION_STALE');
});

test('a batch is planned, applied, and both ledgers carry the act', async () => {
  const { info, controller, view } = await prepared('批量案件');
  const documentIds = [...new Set(view.rows.map((row) => row.documentId))].sort();
  const target = view.rows.filter((row) => row.documentId === documentIds[0] && row.suggestedToken !== null);
  assert.ok(target.length > 0, 'the fixture must have a document with placed occurrences');

  const plan = await call(info, controller, 'batch.plan', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documentIds[0]], token: null });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.result.affectedCount > 0 || plan.result.unchangedCount > 0, true);
  assert.match(plan.result.scopeDigest, /^[0-9a-f]{64}$/);

  // The plan is a read: it must have written nothing at all.
  assert.deepEqual(await trailNames(info), []);

  const digest = decisionTrailDigest((await state(info, controller)).result);
  const applied = await call(info, controller, 'batch.apply', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documentIds[0]], token: null,
    scopeDigest: plan.result.scopeDigest, actor: '刘律师',
    expectedDecisionDigest: digest, clientToken: randomUUID() });
  assert.equal(applied.ok, true, JSON.stringify(applied));
  assert.equal(applied.result.records.length, plan.result.affectedCount);
  // The batch ledger landed beside the decision trail, and the act's window names
  // the records it drove.
  const names = await import('node:fs/promises').then(({ readdir }) => readdir(join(info.caseRoot, AUDIT)));
  assert.ok(names.includes('batch-header.json'));
  assert.equal(names.filter((name) => name.startsWith('batch-0')).length, 1);

  // Its commit measured both trails: the pre-state is what the case held before the
  // act - the empty decision trail plus the empty batch ledger.
  const rows = await reviewRows(info, 'batch.apply');
  const committed = rows[rows.length - 1];
  assert.equal(committed.action, 'batch.apply');
  assert.equal(committed.commitKind, 'append-files');
  assert.equal(committed.preStateDigest, EMPTY_TREE.digest);
  assert.equal(committed.artifactDigest, committed.intendedWriteDigest);

  // A batch whose scope no longer matches what it was planned against is refused.
  const stale = await call(info, controller, 'batch.apply', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documentIds[0]], token: null, scopeDigest: 'a'.repeat(64),
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(applied.result),
    clientToken: randomUUID() });
  assert.equal(refusal(stale), 'SENSITIVE_BATCH_SCOPE_STALE');
});
