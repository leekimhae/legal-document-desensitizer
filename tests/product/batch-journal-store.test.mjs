// Where the batch ledgers are kept (WB-03 / T06.4): one immutable file per act,
// in the same directory as the decision trail and under the same four rules.
//
// This file exists because "the batch act was recorded" and "the directory can be
// read back by a process that did not write it" are two different claims, and the
// second is the one a restart tests.  The decisions store has had this test since
// T06.3; the batch ledger had no store at all until WB-03, so before this file
// the only thing holding a confirmed batch was the memory of whoever computed it.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BatchJournalStore } from '../../desktop/electron/review/batch-journal-store.ts';
import {
  confirmBatch, encodeBatchJournal, newBatchJournal, planBatch, replayBatches,
} from '../../desktop/electron/review/batch-journal.ts';
import { newDecisionJournal } from '../../desktop/electron/review/decision-journal.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { batchActor, batchAt, batchReceipt, batchRequests, batchSalt } from './fixtures/batch-case.mjs';

const listing = buildSensitiveReviewList(batchReceipt());
const AUDIT = '04_审计与恢复';

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-batch-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'internal'));
  await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const created = await store.create(join(root, 'publish'), '合成批量留痕');
  return { store, ledgerStore: new BatchJournalStore(store), id: created.workspaceId,
    directory: join(store.internalRoot, created.workspaceId, AUDIT) };
}

/** Take the first `count` acts through the same call the acceptance uses, so the
 *  ledger under test is one the product could have produced.  Nothing here
 *  fabricates a record: each act goes through `planBatch` and `confirmBatch`,
 *  which is what "the file holds an act somebody confirmed" has to mean. */
function takeActs(count) {
  let decisions = newDecisionJournal(listing.resolutionVersion, batchSalt);
  let ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const requests = batchRequests(listing.rows);
  for (const request of requests.slice(0, count)) {
    const plan = planBatch(listing, decisions, ledger, request, batchSalt);
    const result = confirmBatch(listing, decisions, ledger, request, plan.scopeDigest,
      { actor: batchActor, at: batchAt }, batchSalt);
    decisions = result.decisions;
    ledger = result.batches;
  }
  return { ledger, decisions };
}

const namesOf = async (directory) => (await readdir(directory)).sort();
const refused = async (promise) => {
  try { await promise; return null; } catch (error) { return error.code ?? error.name; }
};

test('a ledger is one immutable file per act, plus a seal written once', async (t) => {
  const { ledgerStore, id, directory } = await workspace(t);
  const { ledger } = takeActs(2);
  assert.equal(ledger.records.length, 2);
  const summary = await ledgerStore.commit(id, ledger);
  assert.equal(summary.appendedCount, 2);
  assert.equal(summary.recordCount, 2);
  assert.equal(summary.headDigest, ledger.records[1].digest);

  const names = await namesOf(directory);
  assert.equal(names.length, 3, `${names.length} entries: ${names.join(', ')}`);
  assert.ok(names.includes('batch-header.json'));
  // The decision trail's own names are absent: this directory holds both ledgers
  // and the two naming schemes are what keeps them apart.
  assert.equal(names.some((name) => name.startsWith('decision-')), false);
  assert.deepEqual(names.filter((name) => name !== 'batch-header.json'), ledger.records.map(
    (record) => `batch-${String(record.seq).padStart(6, '0')}-${String(record.digest).slice(0, 16)}.json`));
  const seal = JSON.parse(await readFile(join(directory, 'batch-header.json'), 'utf8'));
  assert.deepEqual(seal, { batchVersion: ledger.batchVersion, decisionsVersion: ledger.decisionsVersion,
    resolutionVersion: ledger.resolutionVersion, saltFingerprint: ledger.saltFingerprint });
});

test('the state after a restart is the state before it, byte for byte', async (t) => {
  const { store, ledgerStore, id } = await workspace(t);
  const { ledger, decisions } = takeActs(3);
  const before = encodeBatchJournal(ledger);
  await ledgerStore.commit(id, ledger);
  // Nothing of the writer is kept: a second store over the same directory is all
  // a restarted application has.
  const restarted = new BatchJournalStore(new WorkspaceStore(store.internalRoot, '0.1.0'));
  const reread = await restarted.load(id);
  assert.notEqual(reread, null);
  assert.ok(encodeBatchJournal(reread).equals(before), 'the bytes read back are the bytes written');
  assert.deepEqual(reread, ledger);
  // The reading that matters: the merges a restart still declares, and the window
  // each act claims over the decision trail - checked against the trail itself,
  // so a batch that pointed at records the trail does not hold would refuse here.
  assert.deepEqual(replayBatches(reread, decisions).merges, replayBatches(ledger, decisions).merges);
  assert.equal(replayBatches(reread, decisions).stats.batchCount, 3);

  // A directory with no ledger at all is not a broken ledger.
  const other = await workspace(t);
  assert.equal(await other.ledgerStore.load(other.id), null);
  const empty = newBatchJournal(listing.resolutionVersion, batchSalt);
  await other.ledgerStore.commit(other.id, empty);
  assert.deepEqual(await namesOf(other.directory), ['batch-header.json']);
  const loadedEmpty = await other.ledgerStore.load(other.id);
  assert.notEqual(loadedEmpty, null);
  assert.equal(loadedEmpty.records.length, 0);
});

test('committing again appends only what the directory does not have', async (t) => {
  const { ledgerStore, id, directory } = await workspace(t);
  const { ledger } = takeActs(1);
  await ledgerStore.commit(id, ledger);
  const noop = await ledgerStore.commit(id, ledger);
  assert.equal(noop.appendedCount, 0, 'a ledger already on disk is not written twice');
  const { ledger: grown } = takeActs(3);
  assert.equal((await ledgerStore.commit(id, grown)).appendedCount, 2);
  assert.equal((await namesOf(directory)).length, 4);
  assert.deepEqual(await ledgerStore.load(id), grown);
});

test('a rewritten, renamed or unreadable act is refused rather than skipped', async (t) => {
  const { ledgerStore, id, directory } = await workspace(t);
  const { ledger } = takeActs(2);
  await ledgerStore.commit(id, ledger);
  const names = (await namesOf(directory)).filter((name) => name !== 'batch-header.json');
  const second = names[1];

  await rename(join(directory, second), join(directory, `batch-000009-${second.slice(-21)}`));
  assert.equal(await refused(ledgerStore.load(id)), 'INVALID_RESPONSE', 'a renamed act must be refused');
  await rename(join(directory, `batch-000009-${second.slice(-21)}`), join(directory, second));
  assert.deepEqual(await ledgerStore.load(id), ledger, 'restoring the name restores the ledger');

  // A name that claims to be an act but does not match the pattern would shorten
  // the history silently.
  await writeFile(join(directory, 'batch-latest.json'), '{}');
  assert.equal(await refused(ledgerStore.load(id)), 'INVALID_RESPONSE');
  await rm(join(directory, 'batch-latest.json'));

  // A file that belongs to the decision trail is ignored rather than read as an
  // act: the two ledgers share this directory on purpose.
  await writeFile(join(directory, 'decision-header.json'), '{}');
  assert.deepEqual(await ledgerStore.load(id), ledger);
  await rm(join(directory, 'decision-header.json'));

  const original = await readFile(join(directory, second), 'utf8');
  for (const bytes of ['{ not json', '[]', '"a string"', '', '\u0000\n']) {
    await writeFile(join(directory, second), bytes);
    assert.equal(await refused(ledgerStore.load(id)), 'INVALID_RESPONSE', JSON.stringify(bytes));
    await writeFile(join(directory, second), original);
    assert.deepEqual(await ledgerStore.load(id), ledger, `the ledger came back after ${JSON.stringify(bytes)}`);
  }
});

test('the seal refuses a second case, and a ledger that is not an extension', async (t) => {
  const { ledgerStore, id } = await workspace(t);
  const { ledger } = takeActs(2);
  await ledgerStore.commit(id, ledger);

  // A different case seal: another salt would digest the same value into a name
  // that binds nothing.
  const otherCase = newBatchJournal(listing.resolutionVersion, 'synthetic-batch-salt-0002');
  assert.equal(await refused(ledgerStore.commit(id, otherCase)), 'INVALID_RESPONSE');

  // A shorter ledger, and an act edited in place: the first is a different past,
  // the second does not even parse.
  assert.equal(await refused(ledgerStore.commit(id, { ...ledger, records: ledger.records.slice(0, 1) })),
    'INVALID_RESPONSE');
  const divergent = structuredClone(ledger);
  divergent.records[0].actor = 'somebody else';
  assert.equal(await refused(ledgerStore.commit(id, divergent)), 'INVALID_RESPONSE');
  for (const notALedger of [null, {}, { batchVersion: 'sensitive-batch-v1', records: [] }])
    assert.equal(await refused(ledgerStore.commit(id, notALedger)), 'INVALID_RESPONSE',
      JSON.stringify(notALedger));
  assert.deepEqual(await ledgerStore.load(id), ledger, 'every refusal above left the ledger untouched');
});
