// Where the trail is kept (T06.3): one immutable file per record, a case seal
// written once, and a directory that can be read back without the process that
// wrote it.
//
// The four rules under test are all refusals rather than repairs, because a
// repair would produce a directory that still looks like a history while being a
// different one:
//
//   * re-using a file name fails, so a decision cannot be overwritten;
//   * the file name repeats the sequence number and the first 16 digits of the
//     record's own digest, so *renaming* is caught even though the contents
//     still verify;
//   * a commit whose records are not an extension of what is on disk is refused,
//     because a caller holding a different history is not merely behind;
//   * the header is written once and pins the case, so two cases cannot share a
//     directory and a re-sealed trail is refused.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DecisionJournalStore } from '../../desktop/electron/review/decision-journal-store.ts';
import { DECISION_WITNESS_RELATIVE } from '../../desktop/electron/review/decision-generation-witness.ts';
import {
  appendDecision, canonicalDecision, decisionRecordDigest, encodeDecisionJournal,
  newDecisionJournal, replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import { SENSITIVE_DECISIONS_V1 } from '../../desktop/shared/decision-contract.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { decisionActor, decisionAt, decisionLater, decisionReceipt, decisionSalt } from './fixtures/decision-case.mjs';

const listing = buildSensitiveReviewList(decisionReceipt());
const AUDIT = '04_审计与恢复';

// A real workspace on disk, because "the trail is durable" is a claim about a
// directory and not about a variable that outlived a function call.
async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 't063-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'internal'));
  await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const created = await store.create(join(root, 'publish'), '合成留痕');
  return { store, journalStore: new DecisionJournalStore(store), id: created.workspaceId,
    directory: join(store.internalRoot, created.workspaceId, AUDIT) };
}

function threeDecisions() {
  let journal = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  const [first, second, third] = listing.rows;
  journal = appendDecision(journal, listing, decisionSalt, { rowId: first.rowId, kind: 'confirm', actor: decisionActor, at: decisionAt });
  journal = appendDecision(journal, listing, decisionSalt, { rowId: second.rowId, kind: 'keep', actor: decisionActor, at: decisionAt });
  journal = appendDecision(journal, listing, decisionSalt, { rowId: third.rowId, kind: 'edit', actor: decisionActor, at: decisionLater, token: `【${third.categoryId}9】` });
  return journal;
}

const namesOf = async (directory) => (await readdir(directory)).sort();
const refused = async (promise) => {
  try { await promise; return null; } catch (error) { return error.code ?? error.name; }
};

test('a trail is one immutable file per record, plus a seal written once', async (t) => {
  const { journalStore, id, directory } = await workspace(t);
  const journal = threeDecisions();
  const summary = await journalStore.commit(id, journal);
  assert.equal(summary.appendedCount, 3);
  assert.equal(summary.recordCount, 3);
  assert.equal(summary.headDigest, journal.records[2].digest);
  const names = await namesOf(directory);
  assert.equal(names.length, 4, `${names.length} entries: ${names.join(', ')}`);
  assert.ok(names.includes('decision-v2-header.json'));
  // The name repeats the position and the record's own digest, so a file can be
  // checked against the record it holds without opening it.  (Sorted, the seal
  // comes last: it is not a record and is not counted as one.)
  const recordNames = names.filter((name) => name !== 'decision-v2-header.json');
  assert.deepEqual(recordNames, journal.records.map(
    (record) => `decision-v2-${String(record.seq).padStart(6, '0')}-${record.digest.slice(0, 16)}.json`));
  const seal = JSON.parse(await readFile(join(directory, 'decision-v2-header.json'), 'utf8'));
  assert.deepEqual(seal, { decisionsVersion: journal.decisionsVersion,
    resolutionVersion: journal.resolutionVersion, saltFingerprint: journal.saltFingerprint });
  const caseRoot = join(directory, '..');
  const witness = JSON.parse(await readFile(join(caseRoot, ...DECISION_WITNESS_RELATIVE.split('/')), 'utf8'));
  assert.equal(witness.currentGeneration, 2);
  assert.equal(witness.workspaceId, id);
});

test('the state after a restart is the state before it, byte for byte', async (t) => {
  const { store, journalStore, id } = await workspace(t);
  const journal = threeDecisions();
  const before = encodeDecisionJournal(journal);
  await journalStore.commit(id, journal);
  // Nothing of the writer is kept: a second store is built over the same
  // directory, which is all a restarted application has.
  const restarted = new DecisionJournalStore(new WorkspaceStore(store.internalRoot, '0.1.0'));
  const reread = await restarted.load(id);
  assert.notEqual(reread, null);
  assert.ok(encodeDecisionJournal(reread).equals(before), 'the bytes read back are the bytes written');
  assert.deepEqual(reread, journal);
  assert.deepEqual(replayDecisions(reread, listing, decisionSalt).stats,
    replayDecisions(journal, listing, decisionSalt).stats);
  // A directory with no trail at all is not a broken trail.
  const other = await workspace(t);
  // ... and a case with an empty trail is a header and nothing else, which reads
  // back as an empty trail rather than as `null`.
  assert.equal(await other.journalStore.load(other.id), null);
  const empty = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  await other.journalStore.commit(other.id, empty);
  assert.deepEqual(await namesOf(other.directory), ['decision-v2-header.json']);
  const loadedEmpty = await other.journalStore.load(other.id);
  assert.notEqual(loadedEmpty, null);
  assert.equal(loadedEmpty.records.length, 0);
});

test('committing again appends only what the directory does not have', async (t) => {
  const { journalStore, id, directory } = await workspace(t);
  const journal = threeDecisions();
  await journalStore.commit(id, journal);
  const noop = await journalStore.commit(id, journal);
  assert.equal(noop.appendedCount, 0, 'a trail already on disk is not written twice');
  const grown = appendDecision(journal, listing, decisionSalt, { rowId: listing.rows[3].rowId,
    kind: 'keep', actor: decisionActor, at: decisionLater });
  const summary = await journalStore.commit(id, grown);
  assert.equal(summary.appendedCount, 1);
  assert.equal(summary.recordCount, 4);
  assert.equal((await namesOf(directory)).length, 5);
  assert.deepEqual(await journalStore.load(id), grown);
  // Revoking is appended like anything else: the file count only ever grows, which
  // is what makes "the withdrawal is part of the history" a property of the
  // directory rather than of the code that reads it.
  const revoked = appendDecision(grown, listing, decisionSalt, { rowId: listing.rows[0].rowId,
    kind: 'revoke', actor: decisionActor, at: decisionLater, revokes: 1 });
  assert.equal((await journalStore.commit(id, revoked)).appendedCount, 1);
  assert.equal((await namesOf(directory)).length, 6);
  const reread = await journalStore.load(id);
  assert.equal(reread.records.length, 5);
  assert.equal(reread.records[4].kind, 'revoke');
  assert.equal(replayDecisions(reread, listing, decisionSalt).entries
    .find((entry) => entry.rowId === listing.rows[0].rowId).state, 'undecided');
});

test('a rewritten, renamed or unreadable record is refused rather than skipped', async (t) => {
  const { journalStore, id, directory } = await workspace(t);
  const journal = threeDecisions();
  await journalStore.commit(id, journal);
  const names = (await namesOf(directory)).filter((name) => name !== 'decision-v2-header.json');
  const [second, third] = [names[1], names[2]];

  // Renaming a record: the contents still verify, so only the name can catch it.
  await rename(join(directory, second), join(directory, `decision-000009-${second.slice(-21)}`));
  assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE', 'a renamed record must be refused');
  await rename(join(directory, `decision-000009-${second.slice(-21)}`), join(directory, second));
  assert.deepEqual(await journalStore.load(id), journal, 'restoring the name restores the trail');

  // A name that claims to be a record but does not match the pattern would
  // silently shorten the history, which is the one failure this layout exists to
  // make impossible.
  await writeFile(join(directory, 'decision-latest.json'), '{}');
  assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE');
  await rm(join(directory, 'decision-latest.json'));

  // A file that belongs to another board is ignored rather than read as one.
  await writeFile(join(directory, 'notes.txt'), 'not a decision');
  assert.deepEqual(await journalStore.load(id), journal);
  await rm(join(directory, 'notes.txt'));

  // Editing a record's own digest link: caught where a hash exists, because the
  // record no longer digests to the name it carries.
  const original = await readFile(join(directory, third), 'utf8');
  const forged = JSON.parse(original);
  forged.rowId = journal.records[0].rowId;
  await writeFile(join(directory, third), `${JSON.stringify(forged)}\n`);
  assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE');
  await writeFile(join(directory, third), original);
  assert.deepEqual(await journalStore.load(id), journal);

  // Unreadable JSON, and valid JSON that is not a record at all: each one is
  // refused on its own, rather than the last one standing in for the rest.
  for (const bytes of ['{ not json', '[]', '"a string"', '', '\u0000\n']) {
    await writeFile(join(directory, third), bytes);
    assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE', JSON.stringify(bytes));
    await writeFile(join(directory, third), original);
    assert.deepEqual(await journalStore.load(id), journal, `the trail came back after ${JSON.stringify(bytes)}`);
  }
  assert.equal((await namesOf(directory)).filter((name) => name === 'decision-v2-header.json').length, 1,
    'every refusal above left the seal exactly where it was');
});

test('the seal refuses a second case, a second salt and a trail that is not an extension', async (t) => {
  const { journalStore, id } = await workspace(t);
  const journal = threeDecisions();
  await journalStore.commit(id, journal);

  // A different case seal: another salt would digest the same value into a name
  // that binds nothing, and two cases sharing one directory is not a merge.
  const otherCase = newDecisionJournal(listing.resolutionVersion, 'synthetic-case-salt-0002');
  assert.equal(await refused(journalStore.commit(id, otherCase)), 'INVALID_RESPONSE');
  // A trail for another resolution is not a trail at all: the version is pinned,
  // so it is refused before the directory is ever consulted.
  assert.throws(() => newDecisionJournal('sensitive-resolution-v2', decisionSalt),
    (error) => error.code === 'SENSITIVE_DECISION_JOURNAL_TAMPERED');

  // Two callers who each decided something *different* after the same history.
  // The one that commits second is holding a different past, not a stale copy of
  // this one, and appending its record would give the directory two histories
  // under one seal.
  const mine = appendDecision(journal, listing, decisionSalt, { rowId: listing.rows[3].rowId,
    kind: 'keep', actor: decisionActor, at: decisionLater });
  const theirs = appendDecision(journal, listing, decisionSalt, { rowId: listing.rows[4].rowId,
    kind: 'keep', actor: decisionActor, at: decisionLater });
  assert.equal((await journalStore.commit(id, mine)).appendedCount, 1);
  assert.equal(await refused(journalStore.commit(id, theirs)), 'INVALID_RESPONSE');
  assert.deepEqual(await journalStore.load(id), mine, 'the directory still holds exactly one history');

  // A shorter trail, and a record edited in place: the first is a different past,
  // the second does not even parse, and both are refused.
  assert.equal(await refused(journalStore.commit(id, { ...journal, records: journal.records.slice(0, 2) })),
    'INVALID_RESPONSE');
  const divergent = structuredClone(mine);
  divergent.records[1].actor = 'somebody else';
  assert.equal(await refused(journalStore.commit(id, divergent)), 'INVALID_RESPONSE');
  // An object that is not a journal at all never reaches the directory.
  for (const notAJournal of [null, {}, { decisionsVersion: 'sensitive-decisions-v1', records: [] }])
    assert.equal(await refused(journalStore.commit(id, notAJournal)), 'INVALID_RESPONSE',
      JSON.stringify(notAJournal));
  // And the trail that was there is untouched by every refusal above.
  assert.deepEqual(await journalStore.load(id), mine);
});

test('an old v1 generation stays inert while a v2 write preserves its files and sequence', async (t) => {
  const { journalStore, id, directory } = await workspace(t);
  const first = structuredClone(threeDecisions().records[0]);
  delete first.contextDigest;
  first.digest = decisionRecordDigest(first, SENSITIVE_DECISIONS_V1);
  const legacy = { decisionsVersion: SENSITIVE_DECISIONS_V1, resolutionVersion: listing.resolutionVersion,
    saltFingerprint: newDecisionJournal(listing.resolutionVersion, decisionSalt).saltFingerprint,
    records: [first] };
  const v1Header = { decisionsVersion: legacy.decisionsVersion,
    resolutionVersion: legacy.resolutionVersion, saltFingerprint: legacy.saltFingerprint };
  const v1Name = `decision-000001-${first.digest.slice(0, 16)}.json`;
  await writeFile(join(directory, 'decision-header.json'), `${canonicalDecision(v1Header)}\n`);
  await writeFile(join(directory, v1Name), `${canonicalDecision(first)}\n`);
  const before = await journalStore.load(id);
  assert.deepEqual(before, legacy);
  assert.equal(replayDecisions(before, listing, decisionSalt).entries
    .find((entry) => entry.rowId === first.rowId).state, 'undecided');

  const upgraded = appendDecision(before, listing, decisionSalt, {
    rowId: first.rowId, kind: 'confirm', actor: decisionActor, at: decisionLater });
  await journalStore.commit(id, upgraded);
  assert.equal(upgraded.legacyRecordCount, 1);
  assert.equal(upgraded.records[1].seq, 2);
  assert.deepEqual(await journalStore.load(id), upgraded);
  assert.equal(await readFile(join(directory, v1Name), 'utf8'), `${canonicalDecision(first)}\n`);
  assert.equal(replayDecisions(upgraded, listing, decisionSalt).entries
    .find((entry) => entry.rowId === first.rowId).state, 'confirm');
});

test('ordinary reads refuse a missing v2 generation or its independent witness', async (t) => {
  const { journalStore, id, directory } = await workspace(t);
  await journalStore.commit(id, threeDecisions());
  const witnessPath = join(directory, '..', ...DECISION_WITNESS_RELATIVE.split('/'));
  const witnessBytes = await readFile(witnessPath);
  await rm(witnessPath);
  assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE', 'v2 without witness is refused');
  await writeFile(witnessPath, witnessBytes);
  const v2 = (await namesOf(directory)).filter((name) => name.startsWith('decision-v2-'));
  const saved = await Promise.all(v2.map(async (name) => [name, await readFile(join(directory, name))]));
  for (const [name] of saved) await rm(join(directory, name));
  assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE', 'witness without v2 is refused');
  for (const [name, bytes] of saved) await writeFile(join(directory, name), bytes);
  assert.equal((await journalStore.load(id)).records.length, 3);
});

test('deleting the whole audit directory cannot turn a witnessed v2 case into an empty one', async (t) => {
  const { journalStore, id, directory } = await workspace(t);
  await journalStore.commit(id, threeDecisions());
  for (const name of await namesOf(directory)) await rm(join(directory, name));
  await rmdir(directory);
  assert.equal(await refused(journalStore.load(id)), 'INVALID_RESPONSE');
});

test('witness promoted before the v2 header makes an interrupted creation visible', async (t) => {
  const { store, id, directory } = await workspace(t);
  const stopped = new DecisionJournalStore(store, { failAfterWrites: 0 });
  await assert.rejects(stopped.commit(id, threeDecisions()), /the write stopped after 0 file/);
  const witnessPath = join(directory, '..', ...DECISION_WITNESS_RELATIVE.split('/'));
  assert.equal(JSON.parse(await readFile(witnessPath, 'utf8')).currentGeneration, 2);
  assert.deepEqual(await namesOf(directory), []);
  assert.equal(await refused(new DecisionJournalStore(store).load(id)), 'INVALID_RESPONSE');
});
