import assert from 'node:assert/strict';
import test from 'node:test';
import * as processPolicy from '../../tools/regression/test-process.mjs';

const ordinary = 480_000;
const budget = (file, requested = ordinary, windowBudget = Infinity) => {
  assert.equal(typeof processPolicy.regressionFileBudget, 'function');
  return processPolicy.regressionFileBudget(file, requested, windowBudget);
};

// Removing the safe-text exception would again cut off both category readings
// at eight minutes, before the real AppContainer chain can finish.
test('safe-text case preparation can finish beyond the ordinary eight-minute cutoff', () => {
  assert.ok(budget('tests/product/release-safe-text-case.test.mjs') >= 35 * 60 * 1000);
});

test('region chain has margin beyond the measured 39-minute-47-second run', () => {
  assert.ok(budget('tests/product/region-case-chain.test.mjs') >= 45 * 60 * 1000);
});

test('six sequential native recovery scenarios fit their existing case deadlines', () => {
  // The first case runs recovery and two rollbacks (360s); the remaining five
  // have 180s, 180s, 120s, 120s and 120s deadlines. The file was killed at 480s
  // while its last scenario still owned a native journal, before those deadlines.
  const caseDeadlines = 360_000 + 180_000 + 180_000 + 120_000 + 120_000 + 120_000;
  assert.ok(budget('tests/product/release-recover-engine-session.test.mjs') >= caseDeadlines + 120_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
  assert.equal(budget('tests/product/release-recover-engine-session.test.mjs', ordinary, 60_000), 60_000);
});

test('ordinary files retain the requested limit and a larger explicit limit is respected', () => {
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 1_000), 1_000);
  const larger = 60 * 60 * 1000;
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', larger), larger);
});

test('zero explicitly disables a per-file limit even for a long native chain', () => {
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', 0), 0);
  assert.equal(budget('tests/product/region-case-chain.test.mjs', 0), 0);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 0), 0);
});

test('a finite run window still bounds a file with an explicitly unlimited wait', () => {
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', 0, 60_000), 60_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 0, 60_000), 60_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 30_000, 60_000), 30_000);
});
