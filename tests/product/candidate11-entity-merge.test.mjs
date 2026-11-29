import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { sensitiveBatchRequestSchema } from '../../desktop/shared/batch-contract.ts';
import { confirmBatch, newBatchJournal, planBatch, replayBatches } from '../../desktop/electron/review/batch-journal.ts';
import { appendDecision, newDecisionJournal, replayDecisions } from '../../desktop/electron/review/decision-journal.ts';
import { batchActor as actor, batchAt as at, batchReceipt, batchSalt as salt } from './fixtures/batch-case.mjs';
import { reviewMergeChoices } from '../../desktop/renderer/src/review-merge-choices.ts';

test('the list groups every occurrence by entity and shows retained text, edited aliases and pending names', () => {
  const listing = { rows: [
    ['r1', 'organization-1', '合成企业', '【企业1】', 'organization'],
    ['r2', 'organization-1', '合成企业', '【企业1】', 'organization'],
    ['r3', 'name-1', '示例甲', '【姓名1】', 'name'],
    ['r4', null, '示例乙', null, 'name'],
    ['r5', 'phone-1', '000', '【电话1】', 'phone'],
  ].map(([rowId, entityId, text, suggestedToken, categoryId]) => ({ rowId, entityId, text, suggestedToken, categoryId })) };
  const decision = { entries: ['edit', 'edit', 'keep', 'undecided', 'undecided'].map((state, i) =>
    ({ rowId: listing.rows[i].rowId, state, token: state === 'edit' ? '【企业99】' : null })) };
  const choices = reviewMergeChoices(listing, decision);
  assert.deepEqual(choices.map(c => [c.category, c.entityId, c.description, c.preferred]), [
    ['organization', 'organization-1', '合成企业 → 【企业99】（共 2 处）', '【企业99】'],
    ['name', 'name-1', '示例甲 → 保留原文（共 1 处）', '【姓名1】'],
    ['name', null, '示例乙 → 待分组（共 1 处）', null],
  ]);
});

test('identical printed tokens still record an explicit merger when the entities were distinct', () => {
  const listing = buildSensitiveReviewList(batchReceipt());
  const [name] = listing.rows.filter(row => row.entityId === 'name-1');
  const decisions = appendDecision(newDecisionJournal(listing.resolutionVersion, salt), listing, salt,
    { rowId: name.rowId, kind: 'confirm', actor, at }, undefined, 'matching');
  const batches = newBatchJournal(listing.resolutionVersion, salt);
  const request = { kind: 'merge', axis: 'entity', method: 'token', values: ['name-1', 'name-2'], token: name.suggestedToken };
  const plan = planBatch(listing, decisions, batches, request, salt);
  const saved = confirmBatch(listing, decisions, batches, request, plan.scopeDigest, { actor, at }, salt);
  assert.deepEqual(replayBatches(saved.batches, saved.decisions).merges, { 'name-2': 'name-1' });
  assert.equal(planBatch(listing, saved.decisions, saved.batches, request, salt).affectedCount, 0);
});

test('three previously confirmed company names merge in one batch, including all files and earlier aliases', () => {
  const listing = buildSensitiveReviewList(batchReceipt());
  const names = ['金桥百信有限公司', '金桥百信公司', '金桥百信', '金桥集团'];
  const ordinals = [1, 2, 3, 1, 2, 4, 4];
  listing.rows.forEach((row, index) => {
    const ordinal = ordinals[index];
    Object.assign(row, { text: names[ordinal - 1], categoryId: 'organization',
      suggestedToken: `【企业${ordinal}】`, entityId: `organization-${ordinal}` });
  });
  let decisions = newDecisionJournal(listing.resolutionVersion, salt);
  let batches = newBatchJournal(listing.resolutionVersion, salt);
  function apply(request) {
    const plan = planBatch(listing, decisions, batches, sensitiveBatchRequestSchema.parse(request), salt);
    const saved = confirmBatch(listing, decisions, batches, request, plan.scopeDigest, { actor, at }, salt);
    decisions = saved.decisions;
    batches = saved.batches;
    return plan;
  }
  apply({ kind: 'replace', method: 'confirm', axis: 'category', values: ['organization'], token: null });
  const merge = (ids, token) => ({ kind: 'merge', method: 'token', axis: 'entity',
    values: ids.map(id => `organization-${id}`), token });
  const first = apply(merge([2, 1, 3], '【客户88】'));
  assert.equal(first.selectedCount, 5);
  assert.ok(first.documents.length > 1);
  assert.equal(batches.records.length, 2);
  assert.equal(batches.records.at(-1).affectedCount, 5);
  assert.deepEqual(replayBatches(structuredClone(batches), structuredClone(decisions)).merges,
    { 'organization-1': 'organization-2', 'organization-3': 'organization-2' });
  assert.deepEqual(replayDecisions(decisions, listing, salt).entries.map(row => row.token),
    ordinals.map(ordinal => ordinal === 4 ? '【企业4】' : '【客户88】'));
  assert.equal(apply(merge([4, 1], '【企业4】')).selectedCount, 7);
  assert.deepEqual(replayDecisions(decisions, listing, salt).entries.map(row => row.token),
    Array(7).fill('【企业4】'));
});
