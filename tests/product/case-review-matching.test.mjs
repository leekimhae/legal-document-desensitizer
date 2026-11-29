import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { appendDecision, newDecisionJournal, replayDecisions } from '../../desktop/electron/review/decision-journal.ts';
import { confirmBatch, newBatchJournal, planBatch } from '../../desktop/electron/review/batch-journal.ts';
import { decisionAt, decisionReceipt, decisionSalt } from './fixtures/decision-case.mjs';
import { call, makeReviewCase, makeReviewController, refusal } from './fixtures/review-channel-case.mjs';

async function ok(info, controller, action, fields) {
  const response = await call(info, controller, action, fields);
  assert.equal(response.ok, true, response.error?.code);
  return response.result;
}

test('matching confirm uses the source alias for different entity IDs while other names retain theirs', () => {
  const listing = buildSensitiveReviewList(decisionReceipt());
  const [source, peer] = listing.rows.filter(row => row.text === '张三');
  Object.assign(peer, { text: '张 三', entityId: 'name-3', suggestedToken: '【姓名3】' });
  const unrelated = listing.rows.find(row => row.text === '李四');
  const act = (trail, row, kind, token) => appendDecision(trail, listing, decisionSalt, {
    rowId: row.rowId, kind, token, at: decisionAt, actor: '律师',
  }, undefined, 'matching');
  const empty = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  const hasOther = act(empty, unrelated, 'confirm');
  assert.throws(() => act(hasOther, source, 'edit', unrelated.suggestedToken),
    error => error.code === 'SENSITIVE_DECISION_TOKEN_CONFLICT');
  const changed = act(hasOther, source, 'confirm');
  const entries = replayDecisions(changed, listing, decisionSalt).entries;
  assert.deepEqual([source, peer, unrelated].map(row => {
    const entry = entries.find(item => item.rowId === row.rowId);
    return [entry.state, entry.token];
  }), [['confirm', source.suggestedToken], ['edit', source.suggestedToken], ['confirm', unrelated.suggestedToken]]);
  assert.equal(act(changed, source, 'confirm').records.length, changed.records.length);
  const remaining = listing.rows.find(row => row.categoryId === 'phone');
  const batch = newBatchJournal(listing.resolutionVersion, decisionSalt);
  const selection = { kind: 'replace', method: 'confirm', axis: 'row', values: [remaining.rowId], token: null };
  const plan = planBatch(listing, changed, batch, selection, decisionSalt);
  const result = confirmBatch(listing, changed, batch, selection, plan.scopeDigest,
    { actor: '律师', at: decisionAt }, decisionSalt);
  assert.equal(result.decisions.records.at(-1).rowId, remaining.rowId);
});

test('deciding either matching occurrence persists both across documents and feeds the final release text', async () => {
  const info = await makeReviewCase('跨材料同词同步', { storageVersion: 2 });
  let controller = await makeReviewController(info);
  const listing = await ok(info, controller, 'review.list');
  const names = listing.rows.filter(row => row.text === '张三');
  assert.equal(names.length, 2);
  assert.notEqual(names[0].documentId, names[1].documentId);
  const all = { kind: 'replace', method: 'confirm', axis: 'document', values: Object.values(info.mapping), token: null };
  const plan = await ok(info, controller, 'batch.plan', all);
  let decision = await ok(info, controller, 'batch.apply', { ...all, actor: '律师', clientToken: randomUUID(),
    scopeDigest: plan.scopeDigest, expectedDecisionDigest: decisionTrailDigest({ records: [] }) });
  const publishedInputs = [];
  for (const [source, scope, kind, token, expected] of [
    [0, 'matching', 'keep', null, [null, null]],
    [1, 'matching', 'confirm', null, ['【姓名1】', '【姓名1】']],
    [0, 'matching', 'edit', '【当事人9】', ['【当事人9】', '【当事人9】']],
    [1, 'single', 'edit', '【当事人8】', ['【当事人9】', '【当事人8】']],
    [1, 'matching', 'keep', null, [null, null]],
    [0, 'matching', 'edit', '【当事人7】', ['【当事人7】', '【当事人7】']],
    [1, 'matching', 'revoke', null, [null, null]],
  ]) {
    const rowId = names[source].rowId;
    const previous = decision.entries.find(entry => entry.rowId === rowId);
    const request = { scope, kind, token, rowId, revokes: kind === 'revoke' ? previous.seq : null,
      expectedDecisionDigest: decisionTrailDigest(decision), actor: '律师', clientToken: randomUUID() };
    decision = await ok(info, controller, 'review.decide', request);
    controller = await makeReviewController(info);
    assert.deepEqual(await ok(info, controller, 'review.decide', request), decision, 'retry must not append');
    const reread = await ok(info, controller, 'review.snapshot');
    assert.deepEqual(reread.decision, decision);
    const entries = names.map(row => reread.decision.entries.find(entry => entry.rowId === row.rowId));
    assert.deepEqual(entries.map(entry => entry.token), expected);
    if (kind === 'revoke') assert.deepEqual(entries.map(entry => entry.state), ['undecided', 'undecided']);
    else publishedInputs.push({ decision: reread.decision, expected });
  }
  const materials = info.documents.map(doc => ({ ...doc, documentId: info.mapping[doc.documentId] }));
  const script = `
import json, sys
sys.path.insert(0, 'python-core')
from desensitizer_core.publish.final_text import derive_final_text
from desensitizer_core.sensitive import manual, review
docs, receipt, decisions = json.load(sys.stdin)
listing = review.findings_list(receipt)
draft = manual.compose(docs, listing, manual.new_journal(listing['reviewVersion'], 'test'), 'test')
print(json.dumps([derive_final_text(docs, receipt, decision, draft) for decision in decisions]))`;
  const results = JSON.parse(execFileSync(resolve('.runtime/paddleocr-cpu/python/python.exe'), ['-X', 'utf8', '-B', '-c', script], {
    input: JSON.stringify([materials, info.receipt, publishedInputs.map(item => item.decision)]), encoding: 'utf8' }));
  for (const [index, result] of results.entries()) for (const [place, row] of names.entries()) {
    const document = result.find(doc => doc.documentId === row.documentId);
    assert.ok(document.markdown.startsWith(materials.find(doc => doc.documentId === row.documentId).text.slice(0, row.start)
      + (publishedInputs[index].expected[place] ?? row.text)));
  }
});

test('an interrupted matching write cannot expose half its occurrences and can be retried after restart', async () => {
  const info = await makeReviewCase('同词同步中断');
  const armed = await makeReviewController(info, { faultInjection: { trailWriteFailureAfter: 2 } });
  const listing = await ok(info, armed, 'review.list');
  const request = { scope: 'matching', rowId: listing.rows.find(row => row.text === '张三').rowId,
    kind: 'keep', actor: '律师', clientToken: randomUUID(), expectedDecisionDigest: decisionTrailDigest({ records: [] }) };
  assert.equal((await call(info, armed, 'review.decide', request)).ok, false);
  const restarted = await makeReviewController(info);
  assert.ok(refusal(await call(info, restarted, 'review.snapshot')));
  const decision = await ok(info, restarted, 'review.decide', request);
  assert.equal(decision.entries.filter(entry => entry.state === 'keep').length, 2);
});
