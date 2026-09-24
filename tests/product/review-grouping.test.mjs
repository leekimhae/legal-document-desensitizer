import test from 'node:test';
import assert from 'node:assert/strict';

import { resolutionRestatement } from '../../desktop/renderer/src/review-grouping.ts';

test('a new grouping keeps prior lawyer choices in other categories', () => {
  const receipt = {
    documents: [{ findings: [
      { mentionId: 'm:1', categoryId: 'name', entityId: 'name-1' },
      { mentionId: 'm:2', categoryId: 'name', entityId: null },
      { mentionId: 'm:3', categoryId: 'company', entityId: 'company-1' },
      { mentionId: 'm:4', categoryId: 'company', entityId: 'company-1' },
      { mentionId: 'm:5', categoryId: 'company', entityId: null },
    ] }],
    decisions: [{ categoryId: 'company', mentionIds: ['m:3', 'm:4'] }],
  };
  assert.deepEqual(resolutionRestatement(receipt, 'name', { 'm:1': 'one', 'm:2': 'one' }), [
    { kind: 'partition', clusters: [['m:1', 'm:2']] },
    { kind: 'partition', clusters: [['m:3', 'm:4']] },
  ]);
});

test('a grouping requires one deliberate placement per mention', () => {
  const receipt = { documents: [{ findings: [
    { mentionId: 'm:1', categoryId: 'name', entityId: null },
    { mentionId: 'm:2', categoryId: 'name', entityId: null },
  ] }], decisions: [] };
  assert.throws(() => resolutionRestatement(receipt, 'name', { 'm:1': 'one' }), /每一处/);
  assert.deepEqual(resolutionRestatement(receipt, 'name', { 'm:1': 'one', 'm:2': 'two' }), [
    { kind: 'partition', clusters: [['m:1'], ['m:2']] },
  ]);
});
