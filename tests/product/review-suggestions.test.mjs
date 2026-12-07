import assert from 'node:assert/strict';
import test from 'node:test';
import { SENSITIVE_BATCH_MAX_VALUES } from '../../desktop/shared/batch-contract.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { acceptSuggestions, suggestedRows } from '../../desktop/renderer/src/review-suggestions.ts';

const row = (id, token = '【企业1】') => ({ rowId: id, suggestedToken: token });
const trail = { records: [], entries: [] };
const planFor = selection => ({
  affected: selection.values.map(rowId => ({ rowId, stateBefore: 'undecided', nextKind: 'confirm', nextToken: '【企业1】' })),
  unchangedCount: 0, scopeDigest: selection.values.join(','),
});

test('whole-case suggestions keep earlier decisions, edited tokens and unplaced rows', () => {
  const rows = ['pending', 'kept', 'edited', 'confirmed', 'unplaced'].map(id => row(id, id === 'unplaced' ? null : '【企业1】'));
  const entries = ['undecided', 'kept', 'edited', 'confirmed', 'undecided'].map((state, i) => ({ rowId: rows[i].rowId, state }));
  assert.deepEqual(suggestedRows({ rows }, { entries }).map(item => item.rowId), ['pending']);
});

test('large cases use row-scoped plans within the protocol limit and CAS the preceding committed trail', async () => {
  const rows = Array.from({ length: 2 * SENSITIVE_BATCH_MAX_VALUES + 7 }, (_, i) => row(String(i)));
  const writes = [];
  const committed = await acceptSuggestions(rows, trail, {
    async plan(selection) { return planFor(selection); },
    async apply(selection, digest, expected) {
      writes.push({ selection, digest, expected });
      return { records: [{ digest: 'commit-' + writes.length }] };
    },
  });
  assert.deepEqual(writes.map(a => a.selection.values.length), [SENSITIVE_BATCH_MAX_VALUES, SENSITIVE_BATCH_MAX_VALUES, 7]);
  assert.deepEqual(writes.map(a => a.expected), [decisionTrailDigest(trail), 'commit-1', 'commit-2']);
  assert.equal(decisionTrailDigest(committed), 'commit-3', 'the final confirmed decision view drives the comparison');
  assert.deepEqual(writes.flatMap(a => a.selection.values), rows.map(item => item.rowId));
  for (const { selection, digest } of writes) {
    assert.equal(selection.axis, 'row');
    assert.equal(selection.method, 'confirm');
    assert.equal(digest, selection.values.join(','));
  }
});

test('changed row, existing keep, changed alias or duplicate in a new plan stops before any write', async () => {
  const rows = [row('a'), row('b')];
  for (const changed of [{ rowId: 'c' }, { rowId: 'a' }, { stateBefore: 'kept' }, { nextKind: 'edit' }, { nextToken: '【企业2】' }]) {
    let calls = 0;
    await assert.rejects(acceptSuggestions(rows, trail, {
      async plan(selection) {
        const plan = planFor(selection);
        Object.assign(plan.affected[1], changed);
        return plan;
      },
      async apply() { calls++; },
    }), /已变化/);
    assert.equal(calls, 0);
  }
});

test('failure partway through leaves completed chunks intact and never retries a write on its own', async () => {
  const rows = Array.from({ length: SENSITIVE_BATCH_MAX_VALUES + 66 }, (_, i) => row(String(i)));
  const written = [];
  let calls = 0;
  await assert.rejects(acceptSuggestions(rows, trail, {
    async plan(selection) { return planFor(selection); },
    async apply(selection) {
      calls++;
      if (calls === 2) throw new Error('stale');
      written.push(...selection.values);
      return { records: [{ digest: 'first' }] };
    },
  }), /stale/);
  assert.equal(written.length, SENSITIVE_BATCH_MAX_VALUES);
  assert.equal(calls, 2);
  const entries = rows.map(({ rowId }) => ({ rowId, state: written.includes(rowId) ? 'confirmed' : 'undecided' }));
  assert.equal(suggestedRows({ rows }, { entries }).length, 66);
});
