// WB-03.  A decision must not survive a regrouping - the **runtime reproduction**.
//
// The business rule under test, as ruled: what the lawyer approved is the concrete
// review result *at that moment*, and once the entity relation or the actual
// substitution changes, the old decision must not silently approve the new result.
//
// **This file is a reproduction, not a fixed expectation.**  Every reading below has
// its *prediction written above it*, because the question is where the rule holds and
// where it does not, and an assertion written after a run records whatever happened
// rather than testing anything.  Where the prediction is that the product does **not**
// deliver the rule, the assertion fixes the **current** behaviour and the comment says
// so in the same breath: the reading is a measurement, not an approval.  §4.9.2's four
// assertions are **not** satisfied here and this file does not claim they are; the
// design for the fix is WB-01 §4.9.8 (under review, not implemented).
//
// Everything goes through the **real controller and the real engine**
// (`fixtures/case-engine-chain.mjs`).  A probe over the engine's own resolution layer
// (`.runtime/probe/wb03-name-mentions.py`) was used only to pick material the scanner
// reports names in - a probe is not evidence about the controller, and none is used as
// evidence here.
//
// The predictions, in one place, so that a disagreement is visible as a disagreement:
//
//   decision state       still accepted, row still `confirm`  binding covers the row's
//                                                             own text and the documents'
//                                                             digests, and a regrouping
//                                                             moves neither
//   substitution         the two tokens collapse to one, and   the state takes the token
//                        the state reports the current one     of the row as it is *now*
//   old decisionDigest   **accepted**                          the regrouping never
//                                                             touches the decision journal
//   old scopeDigest      `SENSITIVE_BATCH_SCOPE_STALE`         `scopeDigestOf` covers
//                                                             `nextToken`, which for a
//                                                             `confirm` batch is the
//                                                             *row's* current token
//   old resolutionDigest `SENSITIVE_RESOLUTION_STALE`          the slot holds a new receipt
//   restart              identical, field for field            the state is on disk

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { commitContainerSchema } from '../../desktop/electron/case/commit-container.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { SENSITIVE_POLICY_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { PASSPHRASE, defaultPolicy, digestOf, grantRecoveryRoot, host, makeCase, makeController,
  prepareSid, root, scanRequest, send } from './fixtures/case-engine-chain.mjs';

const AUDIT = '04_审计与恢复';

/** Two anchored names.  The anchors are not decoration: the probe reads the harness's
 *  default text as one phone mention and no names at all, so material without an anchor
 *  word has no `name` grouping to re-group. */
const MATERIAL = '原告张三，到庭。被告李四，到庭。\n';

const request = (info, action, extra) => ({
  protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId, action, ...extra,
});

const stateOf = async (controller, info) => {
  const response = await send(controller, request(info, 'decisions.state'));
  assert.equal(response.ok, true, `decisions.state refused: ${JSON.stringify(response)}`);
  return response.result;
};

const listOf = async (controller, info) => {
  const response = await send(controller, request(info, 'review.list'));
  assert.equal(response.ok, true, `review.list refused: ${JSON.stringify(response)}`);
  return response.result;
};

/** The name rows, in row-id order, so `before` and `after` line up index for index. */
const namesIn = (list) => list.rows.filter((row) => row.categoryId === 'name')
  .sort((left, right) => (left.rowId < right.rowId ? -1 : 1));

test('a decision does not survive a regrouping: the runtime reading', {
  skip: process.platform !== 'win32' || !existsSync(host),
  timeout: 900_000,
}, async () => {
  const info = await makeCase('重分组复现', { text: MATERIAL });
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  const sid = prepareSid(randomUUID(), root, recoveryRoot);
  grantRecoveryRoot(recoveryRoot, sid);
  // A collector, because one leg below is `vault.seal` and without one that action
  // refuses for the missing prompt *before* it ever looks at a digest.
  const collected = [];
  const controller = await makeController(info, async () => {
    const secret = Buffer.from(PASSPHRASE, 'utf8');
    collected.push(secret);
    return secret;
  });

  // --- policy.set -> scan.run -> resolve.run, all through the engine ---------
  const policy = await send(controller, request(info, 'policy.set', {
    clientToken: randomUUID(), expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name'] } }));
  assert.equal(policy.ok, true, `policy.set refused: ${JSON.stringify(policy)}`);

  const scan = await send(controller, scanRequest(info, { policyDigest: policy.result.policyDigest }));
  assert.equal(scan.ok, true, `scan.run refused: ${JSON.stringify(scan)}`);
  const scanContainer = commitContainerSchema.parse(
    JSON.parse(await readFile(join(info.caseRoot, AUDIT, 'scan', 'receipt.commit.json'), 'utf8')));

  const resolved = await send(controller, request(info, 'resolve.run', {
    clientToken: randomUUID(), scanReceiptDigest: digestOf(scanContainer.payload) }));
  assert.equal(resolved.ok, true, `resolve.run refused: ${JSON.stringify(resolved)}`);

  const resolveFile = join(info.caseRoot, AUDIT, 'resolve', 'receipt.commit.json');
  const containerBefore = commitContainerSchema.parse(JSON.parse(await readFile(resolveFile, 'utf8')));
  const resolutionDigestBefore = digestOf(containerBefore.payload);

  const listBefore = await listOf(controller, info);
  const namesBefore = namesIn(listBefore);
  assert.equal(namesBefore.length, 2, `the case must start with two name rows: ${JSON.stringify(namesBefore)}`);
  assert.equal(new Set(namesBefore.map((row) => row.suggestedToken)).size, 2,
    'the two names must begin on different tokens, or "the substitution moved" would be unmeasurable');
  const tokensBefore = namesBefore.map((row) => row.suggestedToken);

  // The batch plan is taken **now**, before any decision exists for these rows: a row
  // whose standing decision already names the token the batch would apply is counted
  // `unchanged`, drops out of `affected`, and then its own `nextToken` never enters the
  // scope digest - which would make the batch leg below measure nothing.
  const plan = await send(controller, request(info, 'batch.plan', {
    kind: 'replace', method: 'confirm', axis: 'document', values: [namesBefore[0].documentId], token: null }));
  assert.equal(plan.ok, true, `batch.plan refused: ${JSON.stringify(plan)}`);
  assert.equal(plan.result.affectedCount, 2, `both names must be in scope: ${JSON.stringify(plan.result.affected)}`);
  const scopeDigestBefore = plan.result.scopeDigest;

  // --- the decision the lawyer makes: confirm what the engine proposes -------
  const target = namesBefore[1];
  const decided = await send(controller, request(info, 'review.decide', {
    clientToken: randomUUID(), kind: 'confirm', rowId: target.rowId, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest({ records: [] }) }));
  assert.equal(decided.ok, true, `review.decide refused: ${JSON.stringify(decided)}`);
  const afterDecision = decided.result;
  assert.equal(afterDecision.records.length, 1);
  const recordAtDecision = afterDecision.records[0];
  const entryAtDecision = afterDecision.entries.find((entry) => entry.rowId === target.rowId);
  assert.equal(entryAtDecision.state, 'confirm', 'the decision under test must be in force');

  // Read before the regrouping, and the whole question is whether they move: the digest
  // a renderer would send back, and the digest of the trail tail it was taken from.
  const decisionDigestBeforeMerge = decisionTrailDigest(afterDecision);
  assert.equal(decisionDigestBeforeMerge, recordAtDecision.digest,
    'the digest an honest renderer sends is the trail tail, and that is the record it just made');

  // --- the regrouping, through the engine -----------------------------------
  const regrouped = await send(controller, request(info, 'resolve.decide', {
    clientToken: randomUUID(),
    decisions: [{ kind: 'partition', clusters: [namesBefore.map((row) => row.mentionId)] }],
    expectedResolutionDigest: resolutionDigestBefore }));
  assert.equal(regrouped.ok, true, `resolve.decide refused: ${JSON.stringify(regrouped)}`);
  assert.notEqual(digestOf(regrouped.result), resolutionDigestBefore,
    'the case must actually be under a different resolution, or nothing below is about a regrouping');

  // --- reading 1: the decision state ----------------------------------------
  // PREDICTION: accepted, and the row is still `confirm`.  The binding covers the row's
  // own text and the documents' digests, and a regrouping moves neither.
  const stateAfter = await stateOf(controller, info);
  const entryAfter = stateAfter.entries.find((entry) => entry.rowId === target.rowId);
  assert.equal(entryAfter.state, 'confirm',
    'PREDICTION MISSED if this reads undecided: the regrouping is supposed to leave the row in force');
  assert.equal(stateAfter.records.length, 1, 'and the history is retained, which it is');
  assert.equal(stateAfter.records[0].valueDigest, recordAtDecision.valueDigest,
    'the mechanism, measured: the regrouping leaves the bound value digest byte for byte alone');
  assert.equal(stateAfter.records[0].digest, recordAtDecision.digest,
    'and the record is untouched, so nothing about "the result changed" reaches the reader');
  assert.equal(stateAfter.records[0].token, null,
    'and a `confirm` stores no token at all, so the record cannot name the substitution it approved');

  // --- reading 2: the substitution that is actually in force -----------------
  // PREDICTION: the two tokens collapse to one, and the state reports the token of the
  // row as it is *now*.  Which of the two survives is the engine's choice, so every
  // assertion here is about the pair and about the read, never about one side of it.
  const listAfter = await listOf(controller, info);
  const namesAfter = namesIn(listAfter);
  const tokensAfter = namesAfter.map((row) => row.suggestedToken);
  assert.equal(new Set(tokensAfter).size, 1, 'PREDICTION MISSED if the two names still carry two tokens');
  assert.notDeepEqual(tokensAfter, tokensBefore,
    'the substitution in force is not the pair the lawyer was looking at when they confirmed');
  const moved = namesBefore.filter((row, index) => row.suggestedToken !== tokensAfter[index]).length;
  assert.ok(moved >= 1, 'and at least one of the two moved, or the pair could not have collapsed');
  // What `entries[].token` means, read rather than assumed: it is the token **in force
  // by a decision**, not the engine's proposal.  A row nobody has decided answers
  // `null` while `review.list` proposes a token for it - so the state is the lawyer's
  // side of the case and the listing is the engine's, and the two are not the same
  // column.  (This assertion started out wider than that, asserting the proposal for
  // every row, and the first run of this file failed here: the reading was right and
  // the expectation was wrong.)
  for (const entry of stateAfter.entries) {
    const row = namesAfter.find((each) => each.rowId === entry.rowId);
    if (entry.state === 'undecided') {
      assert.equal(entry.token, null, 'a row with nothing in force reports no token in force');
      assert.notEqual(row.suggestedToken, null, 'while the listing does propose one for it');
      continue;
    }
    assert.equal(entry.token, row.suggestedToken,
      'a row with a decision in force reports the token of the row as it is now, read at read time');
  }

  // --- reading 4: after a restart -------------------------------------------
  // PREDICTION: identical, field for field.  Taken before the legs that write, so the
  // comparison is against the state just read.
  const restarted = await makeController(info, async () => Buffer.from(PASSPHRASE, 'utf8'));
  assert.deepEqual(await stateOf(restarted, info), stateAfter,
    'PREDICTION MISSED if these differ: the state is supposed to be on disk, not in the process');

  // --- reading 3: the old requests -------------------------------------------
  // The batch first, because the decision replay below writes and would move the trail
  // tail that this leg's own gate reads.
  //
  // PREDICTION: `SENSITIVE_BATCH_SCOPE_STALE`.  `scopeDigestOf` covers each affected
  // row's `nextToken`, and for a `confirm` batch that is the *row's* current token -
  // which the merge moved for at least one of the two.
  const applied = await send(controller, request(info, 'batch.apply', {
    kind: 'replace', method: 'confirm', axis: 'document', values: [namesBefore[0].documentId], token: null,
    scopeDigest: scopeDigestBefore, actor: '刘律师',
    expectedDecisionDigest: decisionDigestBeforeMerge, clientToken: randomUUID() }));
  assert.equal(applied.ok, false, `a batch against the superseded grouping was accepted: ${JSON.stringify(applied)}`);
  assert.equal(applied.error.code, 'SENSITIVE_BATCH_SCOPE_STALE',
    'PREDICTION MISSED if this is another code: the refusal has to come from the staleness gate itself');

  // PREDICTION: **accepted**.  The regrouping never touches the decision journal, so the
  // digest the renderer read is still the trail's tail and the read-before-write gate has
  // nothing to compare that would see the difference.  This is the reading the design has
  // to change: the gate must also check the review context the page was rendered against.
  const replayed = await send(controller, request(info, 'review.decide', {
    clientToken: randomUUID(), kind: 'keep', rowId: namesAfter[0].rowId, actor: '刘律师',
    expectedDecisionDigest: decisionDigestBeforeMerge }));
  assert.equal(replayed.ok, true,
    'PREDICTION MISSED if this was refused: then the gate does see the regrouping, and this reading is wrong');
  assert.equal(decisionDigestBeforeMerge, decisionTrailDigest(stateAfter),
    'and the reason is visible: the trail tail never moved, so an old page\'s digest is still "current"');

  // PREDICTION: `SENSITIVE_RESOLUTION_STALE` and no prompt.  The one leg of the original
  // four that a regrouping does invalidate, because the slot holds a receipt whose digest
  // the old page cannot know.
  const seal = await send(controller, request(info, 'vault.seal', {
    clientToken: randomUUID(), resolutionDigest: resolutionDigestBefore }));
  assert.equal(seal.ok, false, `a seal against the superseded resolution was accepted: ${JSON.stringify(seal)}`);
  assert.equal(seal.error.code, 'SENSITIVE_RESOLUTION_STALE');
  assert.equal(collected.length, 0, 'the stale seal asked for a passphrase it was never going to use');
});

// The business rule's own clause, as ruled: a `revoke` keeps its effect, and **nothing
// about a regrouping may bring a withdrawn decision back**.  It is written as its own
// test because the failure mode is a *fix* rather than the current code: an
// implementation that dropped records failing their binding and then recomputed the
// effective set would drop the revoked record and let an earlier one stand again.  So
// this is the guard a rebinding change has to keep passing.
test('a regrouping does not bring a withdrawn decision back', {
  skip: process.platform !== 'win32' || !existsSync(host),
  timeout: 900_000,
}, async () => {
  const info = await makeCase('撤销不复活', { text: MATERIAL });
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  grantRecoveryRoot(recoveryRoot, prepareSid(randomUUID(), root, recoveryRoot));
  const controller = await makeController(info, undefined);

  const policy = await send(controller, request(info, 'policy.set', {
    clientToken: randomUUID(), expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name'] } }));
  assert.equal(policy.ok, true, `policy.set refused: ${JSON.stringify(policy)}`);
  const scan = await send(controller, scanRequest(info, { policyDigest: policy.result.policyDigest }));
  assert.equal(scan.ok, true, `scan.run refused: ${JSON.stringify(scan)}`);
  const scanContainer = commitContainerSchema.parse(
    JSON.parse(await readFile(join(info.caseRoot, AUDIT, 'scan', 'receipt.commit.json'), 'utf8')));
  const resolved = await send(controller, request(info, 'resolve.run', {
    clientToken: randomUUID(), scanReceiptDigest: digestOf(scanContainer.payload) }));
  assert.equal(resolved.ok, true, `resolve.run refused: ${JSON.stringify(resolved)}`);
  const resolveFile = join(info.caseRoot, AUDIT, 'resolve', 'receipt.commit.json');
  const containerBefore = commitContainerSchema.parse(JSON.parse(await readFile(resolveFile, 'utf8')));
  const resolutionDigestBefore = digestOf(containerBefore.payload);

  const names = namesIn(await listOf(controller, info));
  assert.equal(names.length, 2, `the case must start with two name rows: ${JSON.stringify(names)}`);
  const target = names[1];

  // One decision, then its withdrawal.  The row must be undecided before the regrouping
  // as well - otherwise "still undecided after" would prove nothing about the revoke.
  const decided = await send(controller, request(info, 'review.decide', {
    clientToken: randomUUID(), kind: 'confirm', rowId: target.rowId, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest({ records: [] }) }));
  assert.equal(decided.ok, true, `review.decide refused: ${JSON.stringify(decided)}`);
  const revoked = await send(controller, request(info, 'review.decide', {
    clientToken: randomUUID(), kind: 'revoke', rowId: target.rowId, revokes: 1, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest(decided.result) }));
  assert.equal(revoked.ok, true, `the revoke was refused: ${JSON.stringify(revoked)}`);
  const beforeMerge = revoked.result;
  const entryBefore = beforeMerge.entries.find((entry) => entry.rowId === target.rowId);
  assert.equal(entryBefore.state, 'undecided', 'the withdrawal must have taken effect before the regrouping');
  assert.equal(entryBefore.seq, null, 'and nothing stands in its place yet');
  assert.equal(entryBefore.revokedSeq, 2, 'the withdrawal that is in force is the second record');
  assert.equal(beforeMerge.records.length, 2, 'both records are kept: the decision and its withdrawal');

  const regrouped = await send(controller, request(info, 'resolve.decide', {
    clientToken: randomUUID(),
    decisions: [{ kind: 'partition', clusters: [names.map((row) => row.mentionId)] }],
    expectedResolutionDigest: resolutionDigestBefore }));
  assert.equal(regrouped.ok, true, `resolve.decide refused: ${JSON.stringify(regrouped)}`);

  // PREDICTION: accepted, still undecided, and the withdrawal still named.  A withdrawn
  // decision is not a candidate to be restored by anything the regrouping does.
  const afterMerge = await stateOf(controller, info);
  const entryAfter = afterMerge.entries.find((entry) => entry.rowId === target.rowId);
  assert.equal(entryAfter.state, 'undecided',
    'PREDICTION MISSED if this reads `confirm`: that is the withdrawn decision coming back');
  assert.equal(entryAfter.seq, null, 'and it is not standing again under another number');
  assert.equal(entryAfter.revokedSeq, 2, 'the withdrawal in force is the same record as before the regrouping');
  assert.deepEqual(afterMerge.records, beforeMerge.records,
    'and both records are still there, in the same order, summing to the same trail');
});
