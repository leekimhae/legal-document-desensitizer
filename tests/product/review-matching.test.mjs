import assert from 'node:assert/strict';
import test from 'node:test';
import { matchingDecisionChanges, matchingReviewRows } from '../../desktop/shared/review-matching.ts';
import { saveReviewDecision } from '../../desktop/renderer/src/save-review-decision.ts';
import { caseFailure } from '../../desktop/shared/case-contract.ts';

const row = (rowId, text, entityId, suggestedToken) => ({ rowId, text, entityId, suggestedToken });
const rows = [
  row('doc1#a', 'ＡＢ 法律中心', 'org1', '【企业1】'),
  row('doc2#a', 'ab法律中心', 'org2', '【企业2】'),
  row('doc2#b', '中心简称', 'org1', '【企业1】'),
  row('doc3#a', 'ＡＢ 法律中心', null, null),
  row('doc3#b', '其他中心', null, null),
];
const entries = rows.map(({ rowId }) => ({ rowId, state: 'undecided', token: null, seq: null }));
const change = (rowId, kind, token = null, revokes = null) => ({ rowId, kind, token, revokes });

test('同步范围包含跨材料同原文和同实体的别名，空实体不会将其他项纳入', () => {
  assert.deepEqual(matchingReviewRows(rows, 'doc1#a').map(r => r.rowId), rows.slice(0, 4).map(r => r.rowId));
  assert.deepEqual(matchingReviewRows(rows, 'doc3#a').map(r => r.rowId), ['doc1#a', 'doc2#a', 'doc3#a']);
  assert.deepEqual(matchingReviewRows(rows, 'absent'), []);
});

test('确认采用所点击的代称，保留、修改和撤销忽略已经一致的项', () => {
  const group = rows.slice(0, 4);
  assert.deepEqual(matchingDecisionChanges(rows, entries, 'doc1#a', 'confirm', null), [
    change('doc1#a', 'confirm'), change('doc2#a', 'edit', '【企业1】'),
    change('doc2#b', 'confirm'), change('doc3#a', 'edit', '【企业1】'),
  ]);
  const saved = entries.map((entry, i) => i === 0 ? { ...entry, state: 'keep', seq: 9 } : entry);
  assert.deepEqual(matchingDecisionChanges(rows, saved, 'doc1#a', 'keep', null),
    group.slice(1).map(r => change(r.rowId, 'keep')));
  assert.deepEqual(matchingDecisionChanges(rows, saved, 'doc1#a', 'edit', '【企业8】'),
    group.map(r => change(r.rowId, 'edit', '【企业8】')));
  assert.deepEqual(matchingDecisionChanges(rows, saved, 'doc1#a', 'revoke', null),
    [change('doc1#a', 'revoke', null, 9)]);
});

test('写入应答丢失后只重试同一个决定一次，切换案件与业务拒绝不重试', async () => {
  for (const reason of ['lost', 'IDEMPOTENCY_INDETERMINATE', 'FORBIDDEN', 'switched']) {
    const request = { action: 'review.decide', requestId: crypto.randomUUID(), workspaceId: 'workspace',
      scope: 'matching', clientToken: crypto.randomUUID(), reviewContextDigest: 'a'.repeat(64),
      expectedDecisionDigest: 'b'.repeat(64), kind: 'edit', rowId: 'doc#a', token: '【企业8】' };
    const calls = [];
    const send = async input => {
      calls.push(input);
      if (reason === 'lost' || reason === 'switched') throw Error('response lost');
      return caseFailure(input.requestId, reason);
    };
    await assert.rejects(saveReviewDecision(request, send, () => !(reason === 'switched' && calls.length)));
    assert.equal(calls.length, reason === 'FORBIDDEN' || reason === 'switched' ? 1 : 2);
    if (calls.length === 2) {
      assert.notEqual(calls[1].requestId, calls[0].requestId);
      assert.deepEqual({ ...calls[1], requestId: calls[0].requestId }, calls[0]);
    }
  }
});
