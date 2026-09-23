import assert from 'node:assert/strict';
import test from 'node:test';

import { SENSITIVE_DECISIONS_VERSION } from '../../desktop/shared/decision-contract.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { appendDecision, newDecisionJournal, replayDecisions } from '../../desktop/electron/review/decision-journal.ts';
import { decisionActor, decisionAt, decisionReceipt, decisionSalt } from './fixtures/decision-case.mjs';

const listing = buildSensitiveReviewList(decisionReceipt());
const old = {
  decisionsVersion: 'sensitive-decisions-v1', resolutionVersion: listing.resolutionVersion,
  saltFingerprint: '4dfc0c53936f17194466f86094a8d4df5d533b3010e7a86a52c54ad3e02ed20a',
  records: [{ seq: 1, rowId: 'p1#p1:3', kind: 'confirm', actor: '刘律师', at: '2026-09-12T18:30:00Z',
    token: null, revokes: null,
    valueDigest: '7ce0075268d668b6debb37966bbe1e78c72778d64a54ffe52aa32d3371c3cd6f',
    previousDigest: null, digest: 'd76ff49ab1d70c738f4f1eb41066e0656f2841df7fb2a03f81055372e1f987d2' }],
};

const decide = (journal, rowId, kind = 'confirm') => appendDecision(journal, listing, decisionSalt,
  { rowId, kind, actor: decisionActor, at: decisionAt });
const state = (journal, atListing = listing, rowId) => replayDecisions(journal, atListing, decisionSalt)
  .entries.find((entry) => entry.rowId === rowId).state;

test('a verified v1 trail remains history but never approves a current row', () => {
  assert.equal(state(old, listing, old.records[0].rowId), 'undecided');
  const next = decide(old, old.records[0].rowId);
  assert.equal(next.decisionsVersion, SENSITIVE_DECISIONS_VERSION);
  assert.equal(next.legacyRecordCount, 1);
  assert.equal(next.records[0].digest, old.records[0].digest);
  assert.equal(next.records[1].seq, 2);
  assert.equal(state(next, listing, old.records[0].rowId), 'confirm');
});

test('v2 binding invalidates only rows whose membership or substitution changed', () => {
  let journal = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  assert.equal(journal.decisionsVersion, SENSITIVE_DECISIONS_VERSION);
  for (const rowId of ['p1#p1:3', 'p1#p1:1107', 'p3#p3:10']) journal = decide(journal, rowId);
  assert.match(journal.records[0].contextDigest, /^[a-f0-9]{64}$/);

  const regrouped = structuredClone(listing);
  const joined = regrouped.rows.find((row) => row.rowId === 'p3#p3:2');
  joined.entityId = 'name-1';
  joined.suggestedToken = '【姓名1】';
  assert.equal(state(journal, regrouped, 'p1#p1:3'), 'undecided', 'group member changed with same entity id');
  assert.equal(state(journal, regrouped, 'p1#p1:1107'), 'confirm', 'unrelated same-document row remains');
  assert.equal(state(journal, regrouped, 'p3#p3:10'), 'confirm', 'other-document row remains');

  const renamed = structuredClone(listing);
  renamed.rows.find((row) => row.rowId === 'p1#p1:1107').entityId = 'phone-99';
  assert.equal(state(journal, renamed, 'p1#p1:1107'), 'confirm', 'entityId alone is not the binding');
});

test('a value mismatch refuses and a revoke never revives an earlier decision', () => {
  let journal = decide(newDecisionJournal(listing.resolutionVersion, decisionSalt), 'p1#p1:3');
  const altered = structuredClone(listing);
  altered.rows.find((row) => row.rowId === 'p1#p1:3').text = '王五';
  assert.throws(() => replayDecisions(journal, altered, decisionSalt),
    (error) => error.code === 'SENSITIVE_DECISION_VALUE_MISMATCH');
  const malformed = structuredClone(journal);
  delete malformed.records[0].contextDigest;
  assert.throws(() => replayDecisions(malformed, listing, decisionSalt),
    (error) => error.code === 'SENSITIVE_DECISION_JOURNAL_TAMPERED');

  journal = appendDecision(journal, listing, decisionSalt,
    { rowId: 'p1#p1:3', kind: 'edit', token: '【姓名9】', actor: decisionActor, at: decisionAt });
  journal = appendDecision(journal, listing, decisionSalt,
    { rowId: 'p1#p1:3', kind: 'revoke', revokes: 2, actor: decisionActor, at: decisionAt });
  assert.equal(journal.records[2].contextDigest, null);
  assert.equal(state(journal, listing, 'p1#p1:3'), 'undecided');
  const regrouped = structuredClone(listing);
  regrouped.rows.find((row) => row.rowId === 'p3#p3:2').entityId = 'name-1';
  assert.equal(state(journal, regrouped, 'p1#p1:3'), 'undecided');
});
