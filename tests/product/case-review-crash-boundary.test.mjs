// WB-03.  The boundary, and what a **new instance** makes of what it left behind.
//
// Two readings, and neither of them is a reconstruction:
//
//   * a trail the store cannot reconcile is refused **before the act contributes
//     anything** - no record, and not even an accepted line, because the trail is read
//     before the write is admitted.  A refusal that still wrote a ledger row would be
//     an admission the case never made.  A second, independent instance of the product
//     refuses it the same way, which is what "the state is on disk, not in memory"
//     means; and once the obstruction is gone the same act goes through, writing a
//     record whose time comes from the accepted line rather than from the clock.
//   * a batch that stopped part-way is **blocked**, and stays blocked for a new token.
//
// **Not injected here, and therefore not claimed**: a filesystem failure *inside* the
// store's write, where the first file lands and a later one cannot be created.  Every
// reachable trail problem is caught by the read that precedes the write, and the
// write's own file names are not predictable enough from outside to block one of them
// selectively - so that window is currently covered by argument and by the
// `writeTrail` seam (which `commitAppendFiles` exposes and the commit's own tests can
// drive), not by a reading taken from the product.  Named here rather than left for a
// reader to assume otherwise.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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
const appendRows = async (info) => (await readLedgerRows(info)).filter((row) => row.commitKind === 'append-files');
const trailNames = async (info) => {
  const { readdir } = await import('node:fs/promises');
  return (await readdir(join(info.caseRoot, AUDIT)))
    .filter((name) => DECISION_TRAIL.prefixes.some((prefix) => name.startsWith(prefix))).sort();
};
const decide = (info, controller, extra) => call(info, controller, 'review.decide',
  { kind: 'keep', actor: '刘律师', ...extra });

async function prepared(label) {
  const info = await makeReviewCase(label);
  const controller = await makeReviewController(info);
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  return { info, controller, view: listed.result };
}

/** The commit, driven directly, so that a test can interrupt *the write* rather than
 *  reconstruct what an interruption would have left.  The body mirrors what the
 *  controller's own body does - build the act's journal from the case's salt and
 *  listing, with the act's own time - because the subject here is the commit's proof,
 *  not the controller's plumbing; `drift` reports an `inputDigest` that is not the
 *  row's, which is how a recomputation that is *not* the original act is simulated. */
async function harness(info, view) {
  // The salt is created the way the first write creates it - the harness takes the
  // product's own route rather than making a file up.
  const ensured = await ensureReviewSalt(info.caseRoot, { hasTrail: false });
  assert.equal(ensured.kind, 'ok');
  const salt = reviewSaltValue(ensured.record);
  const listing = buildSensitiveReviewList(info.receipt);
  const { DecisionJournalStore } = await import('../../desktop/electron/review/decision-journal-store.ts');
  const store = new DecisionJournalStore(new WorkspaceStore(info.store.internalRoot, '1.0.0'));
  const build = (act, drift) => {
    const journal = appendDecision(newDecisionJournal(listing.resolutionVersion, salt), listing, salt,
      { rowId: view.rows[0].rowId, kind: 'keep', actor: '刘律师', at: act.startedAt });
    return { inputDigest: drift ? 'f'.repeat(64) : 'e'.repeat(64), stableDigest: 'd'.repeat(64),
      resultPayload: { records: [] }, files: decisionTrailFiles(journal) };
  };
  return {
    store, listing, salt, build,
    request: {
      caseRoot: info.caseRoot, action: 'review.decide', trail: DECISION_TRAIL,
      workspaceId: info.workspaceId, token: randomUUID(), requestId: randomUUID(),
      requestDigest: 'c'.repeat(64), completableFromPartial: true,
      trailProblemCode: 'SENSITIVE_DECISION_JOURNAL_TAMPERED',
      body: async (_broker, act) => build(act, false),
      writeTrail: async () => {
        await store.commit(info.workspaceId, appendDecision(newDecisionJournal(listing.resolutionVersion, salt),
          listing, salt, { rowId: view.rows[0].rowId, kind: 'keep', actor: '刘律师',
            at: (await appendRows(info))[0].startedAt }));
      },
    },
  };
}

test('a trail the boundary cannot accept refuses the act before it writes anything', async () => {
  const { info, controller, view } = await prepared('边界被拒');
  const request = { clientToken: randomUUID(), kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest({ records: [] }) };

  // Something is in the trail's way that the store cannot reconcile.  The act is
  // refused with the name the case channel has for it, **before it contributes
  // anything**: no record, and not even an accepted line, because the trail is read
  // before the write is admitted.  A refusal that still wrote a ledger row would be
  // an admission the case never made.
  await writeFile(join(info.caseRoot, AUDIT, 'decision-header.json'), '{"not":"a seal"}\n');
  const refused = await call(info, controller, 'review.decide', request);
  assert.equal(refused.ok, false, 'a write that could not be made must not report success');
  assert.equal(refusal(refused), 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  assert.deepEqual(await appendRows(info), [], 'the refusal wrote no ledger row');
  assert.deepEqual(await trailNames(info), ['decision-header.json'], 'and no file of its own');

  // A second instance of the product - a fresh store, a fresh controller - reads the
  // same case, with nothing carried over in memory, and refuses it the same way.
  const restarted = await makeReviewController(info);
  assert.equal(refusal(await call(info, restarted, 'review.decide', request)),
    'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  assert.equal(refusal(await call(info, restarted, 'decisions.state')),
    'SENSITIVE_DECISION_JOURNAL_TAMPERED', 'and reading it refuses too, rather than reporting an empty trail');
  assert.deepEqual(await appendRows(info), [], 'the second instance wrote nothing either');

  // With the obstruction gone the same act goes through, and the record it writes
  // carries the accepted line's time - the reading that makes an act the same act
  // however long after a crash it is resumed.
  await rm(join(info.caseRoot, AUDIT, 'decision-header.json'));
  const finished = await call(info, restarted, 'review.decide', request);
  assert.equal(finished.ok, true, JSON.stringify(finished));
  const settled = await appendRows(info);
  assert.deepEqual(settled.map((row) => row.state), ['pending', 'committed']);
  assert.equal(settled[1].artifactDigest, settled[1].intendedWriteDigest, 'V3 over the written tree');
  const names = await trailNames(info);
  assert.equal(names.length, 2, 'a seal and one record: ' + names.join(', '));
  const recordName = names.find((name) => name.startsWith('decision-0'));
  const record = JSON.parse(await readFile(join(info.caseRoot, AUDIT, recordName), 'utf8'));
  assert.equal(record.at, settled[0].startedAt,
    'the record time comes from the accepted line, not from the attempt that writes it');
  assert.equal(recordName, 'decision-000001-' + record.digest.slice(0, 16) + '.json',
    'and its name repeats its own position and digest');
});

test('a batch that stopped part-way is blocked rather than completed by a fresh intent', async () => {
  // The counterpart of the first test, and the reason `completableFromPartial` is a
  // per-action fact rather than a rule: `batch.apply`'s records come from a plan
  // recomputed against the trail, so against a partly advanced trail the plan is
  // smaller and the original files cannot be reproduced at all.
  const { info, controller, view } = await prepared('批量不可续');
  const documents = [...new Set(view.rows.map((row) => row.documentId))].sort();
  const plan = await call(info, controller, 'batch.plan', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const request = { kind: 'replace', method: 'confirm', axis: 'document', values: [documents[0]],
    token: null, scopeDigest: plan.result.scopeDigest, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest({ records: [] }), clientToken: randomUUID() };
  assert.equal((await call(info, controller, 'batch.apply', request)).ok, true);
  const records = (await trailNames(info)).filter((name) => name.startsWith('decision-0'));
  assert.ok(records.length >= 2, 'this case must drive more than one record');
  await rm(join(info.caseRoot, AUDIT, records[records.length - 1]));
  const lines = (await readFile(ledgerPath(info.caseRoot), 'utf8')).split('\n').filter((line) => line.length);
  await writeFile(ledgerPath(info.caseRoot), lines.slice(0, -1).join('\n') + '\n');

  const before = await appendRows(info);
  const files = await trailNames(info);
  assert.equal(refusal(await call(info, controller, 'batch.apply', { ...request,
    clientToken: randomUUID(), expectedDecisionDigest: decisionTrailDigest({ records: [] }) })),
  'IDEMPOTENCY_INDETERMINATE');
  assert.deepEqual(await appendRows(info), before, 'a refusal wrote no ledger row');
  assert.deepEqual(await trailNames(info), files, 'and no file, and removed none');
});

test('the real writer stopping after one file leaves a part, and a new instance finishes it', async () => {
  const { info, view } = await prepared('写入中断一件');
  const request = { clientToken: randomUUID(), kind: 'keep', rowId: view.rows[0].rowId,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest({ records: [] }) };

  // The store's own write loop is stopped after one file - the seal - at the line
  // where it would call the broker.  Everything else is the product: the real
  // serialisation, the real file writes, the real commit around them.
  const armed = await makeReviewController(info, { faultInjection: { trailWriteFailureAfter: 1 } });
  const stopped = await call(info, armed, 'review.decide', request);
  assert.equal(stopped.ok, false, 'a write that was cut short must not report success');

  // Four readings, one per claim.
  const rows = await appendRows(info);
  assert.deepEqual(rows.map((row) => row.state), ['pending'], 'the accepted line is on disk');
  assert.equal(rows[0].artifactDigest, null, 'and nothing has been measured');
  const names = await trailNames(info);
  assert.deepEqual(names, ['decision-header.json'], 'one of the two intended files is on disk');
  assert.equal(names.some((name) => name.startsWith('decision-0')), false, 'the record after it was not written');
  assert.equal(rows.some((row) => row.state === 'committed' || row.state === 'abandoned'), false,
    'and no terminal state was committed');

  // A new store and a new controller, unarmed: the same act, resumed.
  const fresh = await makeReviewController(info);
  const finished = await call(info, fresh, 'review.decide', request);
  assert.equal(finished.ok, true, JSON.stringify(finished));
  assert.equal(finished.result.records.length, 1);
  const settled = await appendRows(info);
  assert.deepEqual(settled.map((row) => row.state), ['pending', 'committed']);
  const after = await trailNames(info);
  assert.equal(after.length, 2, 'the missing file was written, and only it: ' + after.join(', '));
  assert.equal(after.filter((name) => name.startsWith('decision-0')).length, 1, 'no second copy of the record');
  const record = JSON.parse(await readFile(join(info.caseRoot, AUDIT, after.find((n) => n.startsWith('decision-0'))), 'utf8'));
  assert.equal(record.at, settled[0].startedAt, 'with the act’s own time, out of the accepted line');
  assert.equal(settled[1].artifactDigest, settled[1].intendedWriteDigest, 'V3 over the completed tree');
});

test('a multi-file act stopped part-way is kept as evidence and blocks', async () => {
  const { info, view } = await prepared('写入中断多件');
  const clean = await makeReviewController(info);
  const documents = [...new Set(view.rows.map((row) => row.documentId))].sort();
  const plan = await call(info, clean, 'batch.plan', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const request = { kind: 'replace', method: 'confirm', axis: 'document', values: [documents[0]],
    token: null, scopeDigest: plan.result.scopeDigest, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest({ records: [] }), clientToken: randomUUID() };

  // The batch writes a *set*: the seal, one record per affected occurrence and then
  // the batch ledger.  Stopped after three files, what is on disk is a proper part of
  // it - and, unlike a single-record act, a part that cannot be reproduced.
  const armed = await makeReviewController(info, { faultInjection: { trailWriteFailureAfter: 3 } });
  const stopped = await call(info, armed, 'batch.apply', request);
  assert.equal(stopped.ok, false, 'a write that was cut short must not report success');
  const rows = await appendRows(info);
  assert.deepEqual(rows.map((row) => row.state), ['pending'], 'the accepted line is on disk');
  const names = await trailNames(info);
  assert.equal(names.length, 3, 'the seal and two records: ' + names.join(', '));
  assert.equal(names.filter((name) => name.startsWith('decision-0')).length, 2, 'two of the records are there');
  assert.equal(names.some((name) => name.startsWith('batch-')), false, 'and the batch ledger is not');
  assert.equal(rows.some((row) => row.state !== 'pending'), false, 'no terminal state was committed');

  // Recovery on a new store and a new controller: the part is *not* completed and not
  // undone.  The evidence stays exactly where it is, and the two arrivals are told so.
  const fresh = await makeReviewController(info);
  assert.equal((await call(info, fresh, 'batch.apply', request)).error.code, 'DUPLICATE_IN_FLIGHT',
    'the same token is told the act is still in flight');
  assert.equal((await call(info, fresh, 'batch.apply', { ...request, clientToken: randomUUID(),
    expectedDecisionDigest: decisionTrailDigest({ records: [] }) })).error.code, 'IDEMPOTENCY_INDETERMINATE',
  'and a new intent is refused by the gate, not settled by it');
  assert.deepEqual(await appendRows(info), rows, 'nothing was added to the ledger');
  assert.deepEqual(await trailNames(info), names, 'and nothing was written or removed in the trail');
});
