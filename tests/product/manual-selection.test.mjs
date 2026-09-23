import assert from 'node:assert/strict';
import test from 'node:test';
import { manualSelectionOffsets } from '../../desktop/renderer/src/manual-selection.ts';

test('manual selection translates DOM UTF-16 offsets to Python character offsets', () => {
  const text = '甲😀保密事项。';
  assert.deepEqual(manualSelectionOffsets(text, 3, 7), { start: 2, end: 6 });
  assert.deepEqual(manualSelectionOffsets(text, 1, 3), { start: 1, end: 2 });
  assert.throws(() => manualSelectionOffsets(text, 2, 7), /splits a Unicode/);
  assert.throws(() => manualSelectionOffsets(text, 1, 2), /splits a Unicode/);
});
