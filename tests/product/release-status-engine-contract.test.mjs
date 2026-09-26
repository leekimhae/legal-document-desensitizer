import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectorGrantTtl } from '../../desktop/electron/release/release-engine-session.ts';

test('inspector lease covers prepare, bounded work, cleanup and host termination', () => {
  assert.equal(inspectorGrantTtl(60_000), 285_000);
  assert.equal(inspectorGrantTtl(600_000), 825_000);
  assert.throws(() => inspectorGrantTtl(600_001));
  assert.throws(() => inspectorGrantTtl(0));
});
